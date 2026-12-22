package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestCheckout(t *testing.T) {
	t.Setenv("STRIPE_SECRET_KEY", "sk_live_invalid")
	t.Setenv("STRIPE_ACCOUNTS", `{"7":"acct_seller"}`)
	if account(7) != "" {
		t.Fatal("live keys must be rejected")
	}
	t.Setenv("STRIPE_SECRET_KEY", "sk_test_example")
	if account(8) != "" {
		t.Fatal("unconfigured seller")
	}
	old := gateway
	defer func() { gateway = old }()
	total := 35000
	gateway = &http.Client{Transport: fakeTransport(func(r *http.Request) (*http.Response, error) {
		if r.Header.Get("Stripe-Account") != "acct_seller" || r.URL.Host != "api.stripe.com" {
			t.Fatal("wrong payment destination")
		}
		if r.Method == "POST" && (r.Header.Get("Idempotency-Key") != "tandi-4-1" || r.FormValue("line_items[0][price_data][unit_amount]") != "35000") {
			t.Fatal("checkout parameters")
		}
		if r.Method == "GET" && !strings.HasSuffix(r.URL.Path, "/cs_test_1") {
			t.Fatal("wrong session")
		}
		body := fmt.Sprintf(`{"id":"cs_test_1","status":"complete","client_reference_id":"tandi-4-1","amount_total":%d,"payment_status":"paid","currency":"usd"}`, total)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	a := app{origin: "http://localhost:3001"}
	r := httptest.NewRequest("POST", "/", nil)
	p := purchase{ID: 4, Price: 35000, Seller: 7, attempt: 1}
	s, err := a.stripe(r, p, 9)
	if err != nil {
		t.Fatal(err)
	}
	p.session = s.ID
	if _, err = a.stripe(r, p, 9); err != nil {
		t.Fatal(err)
	}
	total--
	if _, err = a.stripe(r, p, 9); err == nil {
		t.Fatal("accepted wrong total")
	}
}
