package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

//go:embed schema.sql
var schema string

type app struct {
	db        *pgxpool.Pool
	origin    string
	authSlots chan struct{}
}
type problem struct {
	status  int
	message string
}

func (p problem) Error() string { return p.message }

var invalid = problem{400, "Check the submitted fields."}
var forbidden = problem{403, "You cannot perform this action."}
var missing = problem{404, "Request or offer not found."}
var closed = problem{409, "An offer was already accepted."}

type endpoint func(*http.Request, *http.Cookie, int64) (any, error)

func decode(r *http.Request, v any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		return invalid
	}
	return nil
}
func respond(w http.ResponseWriter, v any, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		var p problem
		if !errors.As(err, &p) {
			log.Printf("API error: %v", err)
			p = problem{500, "Service temporarily unavailable."}
		}
		w.WriteHeader(p.status)
		v = map[string]string{"error": p.message}
	}
	json.NewEncoder(w).Encode(v)
}
func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	register := func(pattern string, protected bool, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if r.Method == "POST" && (r.Header.Get("Origin") != a.origin || r.Header.Get("X-Tandi") != "1") {
				respond(w, nil, forbidden)
				return
			}
			limit := int64(16384)
			if pattern == "POST /api/profile" || pattern == "POST /api/requests" || pattern == "POST /api/requests/{id}/offers" {
				limit = 3 << 20
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
			defer cancel()
			r = r.WithContext(ctx)
			uid, err := a.current(r)
			if err != nil {
				respond(w, nil, err)
				return
			}
			if protected && uid == 0 {
				respond(w, nil, problem{401, "Sign in to continue."})
				return
			}
			c := &http.Cookie{Name: "tandi_session", Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: strings.HasPrefix(a.origin, "https://")}
			data, err := fn(r, c, uid)
			if err == nil && c.MaxAge != 0 {
				http.SetCookie(w, c)
			}
			if photo, ok := data.([]byte); ok && err == nil {
				w.Header().Set("Content-Type", "image/jpeg")
				w.Header().Set("Cache-Control", "private, no-store")
				w.Write(photo)
				return
			}
			respond(w, data, err)
		})
	}
	register("GET /api/people/{id}", false, a.person)
	register("GET /api/people/{id}/avatar", false, a.avatar)
	register("POST /api/profile", true, a.editProfile)
	register("POST /api/requests/{id}/favorite", true, a.favorite)
	register("GET /api/searches", true, a.searches)
	register("POST /api/searches", true, a.searches)
	register("GET /api/center", true, a.center)
	register("POST /api/center", true, a.center)
	register("POST /api/requests/{id}/negotiate", true, a.negotiate)
	register("POST /api/requests/{id}/order", true, a.orderAction)
	register("GET /api/inbox", true, a.inbox)
	register("POST /api/requests/{id}/read", true, a.read)
	register("GET /api/requests/{id}/photos/{slot}", false, a.photo)
	register("GET /api/offers/{id}/photos/{slot}", true, a.photo)
	register("GET /api/me", false, a.me)
	register("POST /api/register", false, a.auth)
	register("POST /api/login", false, a.auth)
	register("POST /api/logout", false, a.logout)
	register("GET /api/requests", false, a.list)
	register("POST /api/requests", true, a.create)
	register("GET /api/requests/{id}", false, a.details)
	register("POST /api/requests/{id}/offers", true, a.submit)
	register("POST /api/requests/{id}/accept", true, a.accept)
	register("POST /api/requests/{id}/cancel", true, a.cancel)
	register("POST /api/requests/{id}/messages", true, a.sendMessage)
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) { respond(w, "ok", a.db.Ping(r.Context())) })
	return mux
}
func main() {
	origin := os.Getenv("APP_ORIGIN")
	if origin == "" {
		origin = "http://localhost:3000"
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(ctx, schema); err != nil {
		log.Fatal(err)
	}
	a := &app{db, origin, make(chan struct{}, 4)}
	srv := http.Server{Addr: ":8080", Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second}
	log.Print("Tandi API listening on :8080")
	log.Fatal(srv.ListenAndServe())
}
