package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestValidation(t *testing.T) {
	for _, s := range []string{"", "   ", "hello\x00", "ééé"} {
		if valid(s, 2) {
			t.Errorf("unexpected valid %q", s)
		}
	}
	if !valid("ñó", 2) {
		t.Error("count characters, not bytes")
	}
	for _, body := range []string{`{"price":9.9}`, `{"extra":1}`, `{}{}`} {
		r := httptest.NewRequest("POST", "/", strings.NewReader(body))
		if decode(r, &struct{ Price int64 }{}) == nil {
			t.Errorf("unexpected valid %q", body)
		}
	}
}

// Every run uses an isolated schema, including when multiple tests share a database.
func TestMarketplace(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_DATABASE_URL to run the integration test")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, url)
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	name := fmt.Sprintf("test_%d", time.Now().UnixNano())
	if _, e = db.Exec(ctx, "CREATE SCHEMA "+name); e != nil {
		t.Fatal(e)
	}
	defer db.Exec(ctx, "DROP SCHEMA "+name+" CASCADE")
	cfg := db.Config()
	cfg.ConnConfig.RuntimeParams["search_path"] = name
	pool, e := pgxpool.NewWithConfig(ctx, cfg)
	if e != nil {
		t.Fatal(e)
	}
	defer pool.Close()
	for range 2 {
		if _, e = pool.Exec(ctx, schema); e != nil {
			t.Fatal(e)
		}
	}
	const origin = "http://localhost:3000"
	h := (&app{pool, origin, make(chan struct{}, 4)}).routes()
	call := func(c *http.Cookie, path, body string) *httptest.ResponseRecorder {
		method := "POST"
		if body == "" {
			method = "GET"
		}
		r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		if c != nil {
			r.AddCookie(c)
		}
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Tandi", "1")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	check := func(w *httptest.ResponseRecorder, status int) string {
		t.Helper()
		if w.Code != status {
			t.Fatalf("want %d got %d %s", status, w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	credentials := func(i int) string {
		return fmt.Sprintf(`{"name":"User %d","email":"u%d@example.com","password":"test password 24"}`, i, i)
	}
	var users []*http.Cookie
	for i := range 3 {
		w := call(nil, "register", credentials(i))
		check(w, 200)
		users = append(users, w.Result().Cookies()[0])
	}
	buyer, s1, s2 := users[0], users[1], users[2]
	check(call(nil, "register", credentials(0)), 409)
	check(call(buyer, "logout", "{}"), 200)
	check(call(buyer, "requests", "{}"), 401)
	login := call(nil, "login", credentials(0))
	check(login, 200)
	buyer = login.Result().Cookies()[0]
	const req = `{"title":"Laptop","category":"Electronics","condition":"New","location":"CABA","description":"Lightweight laptop","budget":50000}`
	check(call(buyer, "requests", req), 200)
	check(call(buyer, "requests", req), 200)
	check(call(s1, "requests/2/cancel", "{}"), 403)
	check(call(buyer, "requests/2/cancel", "{}"), 200)
	const bid = `{"price":40000,"terms":"Ready today"}`
	check(call(s1, "requests/2/offers", bid), 409)
	check(call(buyer, "requests/1/offers", bid), 403)
	check(call(s1, "requests/1/offers", `{"price":51000,"terms":"Ready"}`), 400)
	check(call(s1, "requests/1/offers", bid), 200)
	check(call(s2, "requests/1/offers", bid), 200)
	check(call(s1, "requests/1/offers", `{"price":39000,"terms":"Next week"}`), 200)
	if strings.Contains(check(call(nil, "requests/1", ""), 200), "Next week") || strings.Contains(check(call(s2, "requests/1", ""), 200), "Next week") {
		t.Fatal("leaked quote")
	}
	var data struct{ Offers []offer }
	if e = json.Unmarshal([]byte(check(call(buyer, "requests/1", ""), 200)), &data); e != nil || len(data.Offers) != 2 {
		t.Fatal("wrong quote count", e)
	}
	check(call(buyer, "requests/1/accept", `{"offerId":1,"price":40000,"terms":"Ready today"}`), 409)
	decisions := []string{`{"offerId":1,"price":39000,"terms":"Next week"}`, `{"offerId":2,"price":40000,"terms":"Ready today"}`}
	check(call(s2, "requests/1/accept", decisions[0]), 403)
	type result struct{ idx, status int }
	results := make(chan result, 2)
	for i, d := range decisions {
		go func() { results <- result{i, call(buyer, "requests/1/accept", d).Code} }()
	}
	winner, loser := <-results, <-results
	if winner.status != 200 {
		winner, loser = loser, winner
	}
	if winner.status != 200 || loser.status != 409 {
		t.Fatal(winner, loser)
	}
	check(call(buyer, "requests/1/accept", decisions[winner.idx]), 200)
	check(call(s1, "requests/1/offers", bid), 409)
	check(call(buyer, "requests/1/cancel", "{}"), 409)
	check(call(users[winner.idx+1], "requests/1/messages", `{"body":"Private text"}`), 200)
	check(call(users[loser.idx+1], "requests/1/messages", `{"body":"Private text"}`), 403)
	if strings.Contains(check(call(users[loser.idx+1], "requests/1", ""), 200), "Private text") || !strings.Contains(check(call(buyer, "requests/1", ""), 200), "Private text") {
		t.Fatal("chat isolation")
	}
	for _, p := range []string{"requests?scope=buying&q=laptop", "requests?scope=selling", "requests?sort=offers", "requests?category=Electronics"} {
		check(call(buyer, p, ""), 200)
	}
	check(call(nil, "inbox", ""), 401)
	check(call(users[loser.idx+1], "requests/1/read", `{"through":1}`), 200)
	if !strings.Contains(check(call(buyer, "inbox", ""), 200), `"count":1`) || strings.Contains(check(call(users[loser.idx+1], "inbox", ""), 200), "Laptop") {
		t.Fatal("unread visibility")
	}
	check(call(buyer, "requests/1/read", `{"through":1}`), 200)
	if strings.Contains(check(call(buyer, "inbox", ""), 200), "Laptop") {
		t.Fatal("still unread")
	}
	check(call(buyer, "requests", req[:len(req)-1]+`,"mode":"hidden"}`), 200)
	for _, viewer := range []*http.Cookie{nil, s1} {
		if strings.Contains(check(call(viewer, "requests/3", ""), 200), "50000") {
			t.Fatal("hidden budget leaked")
		}
	}
	check(call(s1, "requests/3/offers", `{"price":51000,"terms":"Ready"}`), 200)
	check(call(buyer, "requests", req[:len(req)-1]+`,"mode":"flexible"}`), 200)
	check(call(s1, "requests/4/offers", `{"price":51000,"terms":"Ready"}`), 200)
	check(call(s1, "requests/4/offers", `{"price":51000,"terms":"Ready","photos":["ZmFrZQ=="]}`), 400)
	var photo bytes.Buffer
	if err := jpeg.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 4, 4)), nil); err != nil {
		t.Fatal(err)
	}
	payload, _ := json.Marshal(map[string]any{"price": 51000, "terms": "Ready", "photos": [][]byte{photo.Bytes()}})
	var changed struct{ ID int64 }
	if err := json.Unmarshal([]byte(check(call(s1, "requests/4/offers", string(payload)), 200)), &changed); err != nil {
		t.Fatal(err)
	}
	photoPath := fmt.Sprintf("offers/%d/photos/1", changed.ID)
	check(call(nil, photoPath, ""), 401)
	check(call(s2, photoPath, ""), 404)
	check(call(buyer, photoPath, ""), 200)
	check(call(s1, photoPath, ""), 200)
	check(call(buyer, "requests/4/accept", fmt.Sprintf(`{"offerId":%d,"price":51000,"terms":"Ready","revision":0}`, changed.ID)), 409)
	seller, outsider := users[winner.idx+1], users[loser.idx+1]
	const order = "requests/1/order"
	const method = `{"action":"method","value":"Bank transfer"}`
	const review = `{"action":"review","stars":5,"value":"Great!"}`
	check(call(outsider, order, method), 403)
	check(call(seller, order, method), 403)
	check(call(buyer, order, review), 400)
	check(call(buyer, order, method), 200)
	check(call(buyer, order, `{"action":"issue","value":"Wrong item"}`), 200)
	check(call(seller, order, `{"action":"resolve"}`), 403)
	check(call(seller, order, `{"action":"paid"}`), 409)
	check(call(buyer, order, `{"action":"resolve"}`), 200)
	check(call(buyer, order, `{"action":"paid"}`), 403)
	check(call(seller, order, `{"action":"paid"}`), 200)
	check(call(buyer, order, `{"action":"receive"}`), 403)
	check(call(seller, order, `{"action":"ship","value":"Picked up"}`), 200)
	check(call(buyer, order, `{"action":"receive"}`), 200)
	check(call(buyer, order, review), 200)
	check(call(buyer, order, review), 400)
	check(call(seller, order, review), 200)
	if !strings.Contains(check(call(buyer, "requests?scope=orders", ""), 200), "Completed") || strings.Contains(check(call(outsider, "requests?scope=orders", ""), 200), "Completed") {
		t.Fatal("order visibility")
	}
	if strings.Contains(check(call(outsider, "center", ""), 200), "Private text") {
		t.Fatal("center leaked message")
	}
	if !strings.Contains(check(call(seller, "center", ""), 200), "Your offer was accepted") {
		t.Fatal("missing alert")
	}
	var count int
	if e = pool.QueryRow(ctx, "SELECT count(*) FROM orders").Scan(&count); e != nil || count != 1 {
		t.Fatal(count, e)
	}
}
