package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type purchase struct {
	ID       int64  `json:"id"`
	Buyer    int64  `json:"buyer"`
	Seller   int64  `json:"seller"`
	Price    int64  `json:"price"`
	Method   string `json:"method"`
	Paid     bool   `json:"paid"`
	Tracking string `json:"tracking"`
	Received bool   `json:"received"`
	Reviewed bool   `json:"reviewed"`
	Card     bool   `json:"card"`
	Issue    string `json:"issue"`
	Reporter *int64 `json:"reporter"`
	session  string
	attempt  int
}

func account(seller int64) string {
	var accounts map[string]string
	if !strings.HasPrefix(os.Getenv("STRIPE_SECRET_KEY"), "sk_test_") || json.Unmarshal([]byte(os.Getenv("STRIPE_ACCOUNTS")), &accounts) != nil {
		return ""
	}
	return accounts[strconv.FormatInt(seller, 10)]
}

func loadPurchase(r *http.Request, tx pgx.Tx, id, uid int64, lock bool) (purchase, error) {
	var p purchase
	sql := `SELECT o.id,r.buyer,f.seller,f.price,o.method,o.paid,o.tracking,o.received,
 EXISTS(SELECT 1 FROM reviews WHERE order_id=o.id AND author=$2),o.checkout,o.attempt,o.issue,o.reporter
 FROM orders o JOIN offers f ON f.id=o.offer_id JOIN requests r ON r.id=o.request_id WHERE o.request_id=$1 AND $2 IN(r.buyer,f.seller)`
	if lock {
		sql += " FOR UPDATE OF o"
	}
	err := tx.QueryRow(r.Context(), sql, id, uid).Scan(&p.ID, &p.Buyer, &p.Seller, &p.Price, &p.Method, &p.Paid, &p.Tracking, &p.Received, &p.Reviewed, &p.session, &p.attempt, &p.Issue, &p.Reporter)
	if errors.Is(err, pgx.ErrNoRows) {
		err = forbidden
	}
	p.Card = strings.HasPrefix(account(p.Seller), "acct_") && p.Price >= 50 && p.Price <= 99999999
	return p, err
}

type sessionInfo struct {
	ID, URL, Status, Currency string
	Payment                   string `json:"payment_status"`
	Total                     int64  `json:"amount_total"`
	Reference                 string `json:"client_reference_id"`
}

var gateway = &http.Client{Timeout: 7 * time.Second}

func (a *app) stripe(r *http.Request, p purchase, requestID int64) (sessionInfo, error) {
	var result sessionInfo
	endpoint := "https://api.stripe.com/v1/checkout/sessions"
	method := "GET"
	ref := fmt.Sprintf("tandi-%d-%d", p.ID, p.attempt)
	form := url.Values{}
	if p.session == "" {
		method = "POST"
		back := fmt.Sprintf("%s/?order=%d", a.origin, requestID)
		form = url.Values{"mode": {"payment"}, "client_reference_id": {ref}, "success_url": {back}, "cancel_url": {back}, "payment_method_types[]": {"card"}, "line_items[0][quantity]": {"1"}, "line_items[0][price_data][currency]": {"usd"}, "line_items[0][price_data][unit_amount]": {fmt.Sprint(p.Price)}, "line_items[0][price_data][product_data][name]": {fmt.Sprintf("Tandi order #%d", p.ID)}}
	} else {
		endpoint += "/" + url.PathEscape(p.session)
	}
	req, err := http.NewRequestWithContext(r.Context(), method, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return result, err
	}
	req.SetBasicAuth(os.Getenv("STRIPE_SECRET_KEY"), "")
	req.Header.Set("Stripe-Account", account(p.Seller))
	if method == "POST" {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("Idempotency-Key", ref)
	}
	res, err := gateway.Do(req)
	fail := problem{502, "Unable to verify checkout. Try again later."}
	if err != nil {
		return result, fail
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&result) != nil || result.Reference != ref || result.Currency != "usd" || result.Total != p.Price || result.ID == "" || p.session != "" && result.ID != p.session {
		return result, fail
	}
	return result, nil
}

func (a *app) orderAction(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, err := requestID(r)
	var v struct {
		Action, Value string
		Stars         int
	}
	if err != nil || decode(r, &v) != nil {
		return nil, invalid
	}
	ctx := r.Context()
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	p, err := loadPurchase(r, tx, id, uid, true)
	if err != nil {
		return nil, err
	}
	buyer := uid == p.Buyer
	var redirect string
	if p.Issue != "" && v.Action != "resolve" {
		return nil, problem{409, "Resolve the open issue first."}
	}
	switch v.Action {
	case "issue":
		if !valid(v.Value, 400) || p.Paid && p.Received {
			return nil, invalid
		}
		p.Issue = strings.TrimSpace(v.Value)
		p.Reporter = &uid
	case "resolve":
		if p.Reporter == nil || *p.Reporter != uid {
			return nil, forbidden
		}
		p.Issue = ""
		p.Reporter = nil
	case "method":
		if !buyer || p.Paid || p.Method != "" || p.session != "" || (v.Value != "Cash" && v.Value != "Bank transfer") {
			return nil, forbidden
		}
		p.Method = v.Value
	case "checkout":
		if !p.Card || p.Paid || (!buyer && p.session == "") || p.Method != "" && p.Method != "Card" {
			return nil, forbidden
		}
		s, e := a.stripe(r, p, id)
		if e != nil {
			return nil, e
		}
		p.Method = "Card"
		p.session = s.ID
		switch {
		case s.Payment == "paid" && s.Status == "complete":
			p.Paid = true
		case s.Status == "expired":
			p.Method = ""
			p.session = ""
			p.attempt++
		case s.Status == "open" && buyer && strings.HasPrefix(s.URL, "https://checkout.stripe.com/"):
			redirect = s.URL
		default:
			return nil, problem{409, "Payment is not confirmed yet."}
		}
	case "paid":
		if buyer || p.Paid || p.Method == "" || p.Method == "Card" {
			return nil, forbidden
		}
		p.Paid = true
	case "ship":
		if buyer || p.Received || !valid(v.Value, 140) {
			return nil, forbidden
		}
		p.Tracking = strings.TrimSpace(v.Value)
	case "receive":
		if !buyer || p.Received || p.Tracking == "" {
			return nil, forbidden
		}
		p.Received = true
	case "review":
		if !p.Paid || !p.Received || p.Reviewed || !valid(v.Value, 400) || v.Stars < 1 || v.Stars > 5 {
			return nil, invalid
		}
		recipient := p.Buyer
		if buyer {
			recipient = p.Seller
		}
		_, err = tx.Exec(ctx, "INSERT INTO reviews VALUES($1,$2,$3,$4,$5)", p.ID, uid, recipient, v.Stars, strings.TrimSpace(v.Value))
		if err != nil {
			return nil, err
		}
	default:
		return nil, invalid
	}
	_, err = tx.Exec(ctx, "UPDATE orders SET method=$2,paid=$3,tracking=$4,received=$5,checkout=$6,attempt=$7,issue=$8,reporter=$9 WHERE id=$1", p.ID, p.Method, p.Paid, p.Tracking, p.Received, p.session, p.attempt, p.Issue, p.Reporter)
	if err != nil {
		return nil, err
	}
	return map[string]string{"url": redirect}, tx.Commit(ctx)
}
