package main

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type requestInput struct {
	Mode        string `json:"mode"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Location    string `json:"location"`
	Category    string `json:"category"`
	Condition   string `json:"condition"`
	Budget      int64  `json:"budget"` // USD cents
}
type listing struct {
	requestInput
	Status     string `json:"status"`
	BuyerID    int64  `json:"buyerId"`
	Saved      bool   `json:"saved"`
	Buyer      string `json:"buyer"`
	PhotoCount int    `json:"photoCount"`
	ID         int64  `json:"id"`
	Mine       bool   `json:"mine"`
	Offered    bool   `json:"offered"`
	Count      int    `json:"count"`
	State      string `json:"state"`
	Won        bool   `json:"won"`
}
type offer struct {
	ID         int64   `json:"id"`
	Rating     float64 `json:"rating"`
	Avatar     bool    `json:"avatar"`
	SellerID   int64   `json:"sellerId"`
	Counter    int64   `json:"counter"`
	Seller     string  `json:"seller"`
	Price      int64   `json:"price"`
	Terms      string  `json:"terms"`
	PhotoCount int     `json:"photoCount"`
	Revision   int64   `json:"revision"`
	Accepted   bool    `json:"accepted"`
}

func valid(s string, max int) bool {
	return strings.TrimSpace(s) != "" && !strings.ContainsRune(s, 0) && utf8.RuneCountInString(s) <= max
}
func requestID(r *http.Request) (int64, error) {
	id, e := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if e != nil || id < 1 {
		return 0, invalid
	}
	return id, nil
}

func (a *app) create(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	var in struct {
		requestInput
		Photos [][]byte
	}
	if decode(r, &in) != nil {
		return nil, invalid
	}
	if in.Mode == "" {
		in.Mode = "strict"
	}
	if in.Mode != "strict" && in.Mode != "flexible" && in.Mode != "hidden" {
		return nil, invalid
	}
	photos, err := normalizePhotos(in.Photos)
	if err != nil {
		return nil, err
	}
	in.Title = strings.TrimSpace(in.Title)
	in.Description = strings.TrimSpace(in.Description)
	in.Location = strings.TrimSpace(in.Location)
	if !valid(in.Title, 100) || !valid(in.Description, 500) || !valid(in.Location, 80) || in.Budget < 1 || in.Budget > 100000000 {
		return nil, invalid
	}
	switch in.Category {
	case "Electronics", "Home & living", "Vehicles", "Services", "Sports", "Other":
	default:
		return nil, invalid
	}
	switch in.Condition {
	case "New or used", "New", "Used", "Service":
	default:
		return nil, invalid
	}
	if (in.Category == "Services") != (in.Condition == "Service") {
		return nil, invalid
	}
	var id int64
	e := a.db.QueryRow(r.Context(), `INSERT INTO requests(buyer,title,description,location,category,condition,budget,mode,photos)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, uid, in.Title, in.Description, in.Location, in.Category, in.Condition, in.Budget, in.Mode, photos).Scan(&id)
	return map[string]int64{"id": id}, e
}

// Public listings include counts only. The buyer sees every quote in details.
// A seller sees only their own quote, even after an order has been created.
const listingSQL = `SELECT r.id,r.title,r.description,r.location,r.category,r.condition,CASE WHEN r.mode='hidden' AND r.buyer<>$1 THEN NULL ELSE r.budget END AS visible_budget,
 r.mode,CASE WHEN o.id IS NOT NULL AND (r.buyer=$1 OR o.offer_id=mine.id) THEN
 CASE WHEN o.issue<>'' THEN 'Issue open' WHEN o.received AND o.paid THEN 'Completed' WHEN NOT o.paid THEN 'Awaiting payment' ELSE 'Awaiting delivery' END ELSE '' END,r.buyer,EXISTS(SELECT 1 FROM favorites WHERE owner=$1 AND request_id=r.id),u.name,cardinality(r.photos),
 r.buyer=$1, mine.id IS NOT NULL,(SELECT count(*) FROM offers WHERE request_id=r.id) AS offer_count,
 CASE WHEN o.id IS NOT NULL THEN 'accepted' WHEN r.cancelled THEN 'cancelled' ELSE 'open' END,
 COALESCE(o.offer_id=mine.id,false)
 FROM requests r JOIN users u ON u.id=r.buyer LEFT JOIN orders o ON o.request_id=r.id
 LEFT JOIN offers mine ON mine.request_id=r.id AND mine.seller=$1 `

func scanListing(row pgx.Row) (listing, error) {
	var l listing
	var budget *int64
	e := row.Scan(&l.ID, &l.Title, &l.Description, &l.Location, &l.Category, &l.Condition, &budget, &l.Mode, &l.Status, &l.BuyerID, &l.Saved, &l.Buyer, &l.PhotoCount,
		&l.Mine, &l.Offered, &l.Count, &l.State, &l.Won)
	if errors.Is(e, pgx.ErrNoRows) {
		e = missing
	}
	if budget != nil {
		l.Budget = *budget
	}
	return l, e
}
func (a *app) list(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	q := r.URL.Query()
	scope := q.Get("scope")
	filter := "o.id IS NULL AND NOT r.cancelled"
	if scope == "orders" || scope == "favorites" || scope == "buying" || scope == "selling" {
		if uid == 0 {
			return nil, problem{401, "Sign in to see your activity."}
		}
		if scope == "orders" {
			filter = "o.id IS NOT NULL AND (r.buyer=$1 OR mine.id=o.offer_id)"
		} else if scope == "favorites" {
			filter = "EXISTS(SELECT 1 FROM favorites WHERE owner=$1 AND request_id=r.id)"
		} else if scope == "buying" {
			filter = "r.buyer=$1"
		} else {
			filter = "mine.id IS NOT NULL"
		}
	} else if scope != "" {
		return nil, invalid
	}
	order := "r.id DESC"
	switch q.Get("sort") {
	case "low":
		order = "visible_budget NULLS LAST,r.id DESC"
	case "high":
		order = "visible_budget DESC NULLS LAST,r.id DESC"
	case "offers":
		order = "offer_count DESC,r.id DESC"
	}
	offset, _ := strconv.Atoi(q.Get("offset"))
	if offset < 0 || offset > 1000000 || len(q.Get("q")) > 400 {
		return nil, invalid
	}
	rows, e := a.db.Query(r.Context(), listingSQL+" WHERE "+filter+`
 AND ($2='' OR r.category=$2)
 AND strpos(lower(r.title||' '||r.description||' '||r.location),lower($3))>0
 ORDER BY `+order+" LIMIT 13 OFFSET $4", uid, q.Get("category"), strings.TrimSpace(q.Get("q")), offset)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	items := []listing{}
	for rows.Next() {
		l, e := scanListing(rows)
		if e != nil {
			return nil, e
		}
		items = append(items, l)
	}
	more := len(items) > 12
	if more {
		items = items[:12]
	}
	return map[string]any{"items": items, "more": more}, rows.Err()
}
func (a *app) details(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, e := requestID(r)
	if e != nil {
		return nil, e
	}
	ctx := r.Context()
	tx, e := a.db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if e != nil {
		return nil, e
	}
	defer tx.Rollback(ctx)
	l, e := scanListing(tx.QueryRow(ctx, listingSQL+" WHERE r.id=$2", uid, id))
	if e != nil {
		return nil, e
	}
	rows, e := tx.Query(ctx, `SELECT f.id,coalesce((SELECT round(avg(stars),1) FROM reviews WHERE recipient=f.seller),0)::float8,u.avatar IS NOT NULL,f.seller,coalesce(f.counter,0),u.name,f.price,f.terms,cardinality(f.photos),f.revision,o.id IS NOT NULL FROM offers f
 JOIN users u ON u.id=f.seller LEFT JOIN orders o ON o.offer_id=f.id
 WHERE f.request_id=$1 AND ($2 OR f.seller=$3) ORDER BY f.price,f.id`, id, l.Mine, uid)
	if e != nil {
		return nil, e
	}
	offers, e := pgx.CollectRows(rows, pgx.RowToStructByPos[offer])
	if e != nil {
		return nil, e
	}
	var orderID int64
	var deal purchase
	messages := []message{}
	if l.State == "accepted" && (l.Mine || l.Won) {
		deal, e = loadPurchase(r, tx, id, uid, false)
		orderID = deal.ID
		if e != nil {
			return nil, e
		}
		rows, e = tx.Query(ctx, `SELECT m.id,u.name,m.body,m.author=$2,m.created_at FROM messages m JOIN users u ON u.id=m.author WHERE m.order_id=$1 ORDER BY m.id DESC LIMIT 100`, orderID, uid)
		if e != nil {
			return nil, e
		}
		messages, e = pgx.CollectRows(rows, pgx.RowToStructByPos[message])
		if e != nil {
			return nil, e
		}
	}
	return map[string]any{"request": l, "offers": offers, "messages": messages, "orderId": orderID, "deal": deal}, tx.Commit(ctx)
}
