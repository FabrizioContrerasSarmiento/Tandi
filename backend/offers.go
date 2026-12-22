package main

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type message struct {
	ID      int64     `json:"id"`
	Name    string    `json:"name"`
	Body    string    `json:"body"`
	Mine    bool      `json:"mine"`
	Created time.Time `json:"created"`
}

// Every decision on a request takes the same row lock. Read the order in a
// second statement after acquiring the lock so we see any concurrent commit.
type decision func(pgx.Tx, int64, int64, int64) (any, error)

func (a *app) change(r *http.Request, apply decision) (any, error) {
	id, e := requestID(r)
	if e != nil {
		return nil, e
	}
	ctx := r.Context()
	tx, e := a.db.Begin(ctx)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback(ctx)
	var buyer, budget int64
	var cancelled bool
	e = tx.QueryRow(ctx, "SELECT buyer,budget,cancelled FROM requests WHERE id=$1 FOR UPDATE", id).Scan(&buyer, &budget, &cancelled)
	if errors.Is(e, pgx.ErrNoRows) {
		return nil, missing
	}
	if e != nil {
		return nil, e
	}
	if cancelled {
		return nil, problem{409, "The request was cancelled."}
	}
	result, e := apply(tx, id, buyer, budget)
	if e != nil {
		return nil, e
	}
	return result, tx.Commit(ctx)
}

func (a *app) submit(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	var f struct {
		Price int64
		Terms string
	}
	if decode(r, &f) != nil || !valid(f.Terms, 300) || f.Price < 1 || f.Price > 100000000 {
		return nil, invalid
	}
	return a.change(r, func(tx pgx.Tx, id, buyer, budget int64) (any, error) {
		if uid == buyer {
			return nil, forbidden
		}
		if f.Price > budget {
			return nil, problem{400, "The price exceeds the buyer’s maximum budget."}
		}
		var offerID int64
		e := tx.QueryRow(r.Context(), `INSERT INTO offers(request_id,seller,price,terms)
 SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM orders WHERE request_id=$1)
 ON CONFLICT (request_id,seller) DO UPDATE SET price=excluded.price,terms=excluded.terms
 RETURNING id`, id, uid, f.Price, strings.TrimSpace(f.Terms)).Scan(&offerID)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, closed
		}
		return map[string]int64{"id": offerID}, e
	})
}

func (a *app) accept(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	// Require the exact price and terms reviewed by the buyer, even on retries.
	var f struct {
		OfferID, Price int64
		Terms          string
	}
	if decode(r, &f) != nil || f.OfferID < 1 || f.Price < 1 || !valid(f.Terms, 300) {
		return nil, invalid
	}
	return a.change(r, func(tx pgx.Tx, id, buyer, _ int64) (any, error) {
		if uid != buyer {
			return nil, forbidden
		}
		var orderID int64
		e := tx.QueryRow(r.Context(), `INSERT INTO orders(request_id,offer_id)
 SELECT request_id,id FROM offers WHERE request_id=$1 AND id=$2 AND price=$3 AND terms=$4
 ON CONFLICT(request_id) DO UPDATE SET offer_id=orders.offer_id WHERE orders.offer_id=excluded.offer_id
 RETURNING id`, id, f.OfferID, f.Price, f.Terms).Scan(&orderID)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil, problem{409, "The offer changed or is no longer available. Refresh and review it again."}
		}
		return map[string]int64{"orderId": orderID}, e
	})
}
func (a *app) cancel(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	return a.change(r, func(tx pgx.Tx, id, buyer, _ int64) (any, error) {
		if uid != buyer {
			return nil, forbidden
		}
		tag, e := tx.Exec(r.Context(), "UPDATE requests SET cancelled=true WHERE id=$1 AND NOT EXISTS(SELECT 1 FROM orders WHERE request_id=$1)", id)
		if e == nil && tag.RowsAffected() == 0 {
			return nil, closed
		}
		return nil, e
	})
}
func (a *app) sendMessage(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, e := requestID(r)
	if e != nil {
		return nil, e
	}
	var f struct{ Body string }
	if decode(r, &f) != nil || !valid(f.Body, 1000) {
		return nil, invalid
	}
	tag, e := a.db.Exec(r.Context(), `INSERT INTO messages(order_id,author,body)
 SELECT o.id,$2,$3 FROM orders o JOIN requests r ON r.id=o.request_id
 JOIN offers f ON f.id=o.offer_id WHERE o.request_id=$1 AND ($2=r.buyer OR $2=f.seller)`, id, uid, strings.TrimSpace(f.Body))
	if e == nil && tag.RowsAffected() == 0 {
		return nil, forbidden
	}
	return nil, e
}
