package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"net/mail"
	"strings"
)

type profile struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

func digest(s string) []byte { v := sha256.Sum256([]byte(s)); return v[:] }
func (a *app) current(r *http.Request) (int64, error) {
	c, e := r.Cookie("tandi_session")
	if e != nil {
		return 0, nil
	}
	var uid int64
	e = a.db.QueryRow(r.Context(), "SELECT user_id FROM sessions WHERE digest=$1 AND expires>now()", digest(c.Value)).Scan(&uid)
	if errors.Is(e, pgx.ErrNoRows) {
		return 0, nil
	}
	return uid, e
}
func (a *app) me(r *http.Request, _ *http.Cookie, id int64) (any, error) {
	if id == 0 {
		return nil, nil
	}
	u := profile{ID: id}
	err := a.db.QueryRow(r.Context(), "SELECT name FROM users WHERE id=$1", id).Scan(&u.Name)
	return u, err
}
func (a *app) auth(r *http.Request, c *http.Cookie, _ int64) (any, error) {
	var f struct{ Name, Email, Password string }
	if decode(r, &f) != nil {
		return nil, invalid
	}
	f.Email = strings.ToLower(strings.TrimSpace(f.Email))
	f.Name = strings.TrimSpace(f.Name)
	addr, e := mail.ParseAddress(f.Email)
	if e != nil || addr.Address != f.Email || len(f.Email) > 254 || len(f.Password) < 10 || len(f.Password) > 72 {
		return nil, problem{400, "Use a valid email and a password of 10–72 bytes."}
	}
	select {
	case a.authSlots <- struct{}{}:
		defer func() { <-a.authSlots }()
	default:
		return nil, problem{429, "Please try again shortly."}
	}
	ctx := r.Context()
	var u profile
	var hash string
	signup := r.URL.Path == "/api/register"
	if signup {
		if !valid(f.Name, 60) {
			return nil, invalid
		}
		h, e := bcrypt.GenerateFromPassword([]byte(f.Password), 12)
		if e != nil {
			return nil, e
		}
		hash = string(h)
	} else {
		e = a.db.QueryRow(ctx, "SELECT id,name,password_hash FROM users WHERE email=$1", f.Email).Scan(&u.ID, &u.Name, &hash)
		if e != nil && !errors.Is(e, pgx.ErrNoRows) {
			return nil, e
		}
		if e != nil || bcrypt.CompareHashAndPassword([]byte(hash), []byte(f.Password)) != nil {
			return nil, problem{401, "Email or password is incorrect."}
		}
	}
	tx, e := a.db.Begin(ctx)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback(ctx)
	if signup {
		e = tx.QueryRow(ctx, "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name", f.Name, f.Email, hash).Scan(&u.ID, &u.Name)
		var pe *pgconn.PgError
		if errors.As(e, &pe) && pe.Code == "23505" {
			return nil, problem{409, "Email already registered. Sign in instead."}
		}
		if e != nil {
			return nil, e
		}
	}
	raw := make([]byte, 32)
	rand.Read(raw)
	c.Value = hex.EncodeToString(raw)
	c.MaxAge = 604800
	var old []byte
	if prev, err := r.Cookie(c.Name); err == nil {
		old = digest(prev.Value)
	}
	if _, e = tx.Exec(ctx, "DELETE FROM sessions WHERE expires<=now() OR digest=$1", old); e != nil {
		return nil, e
	}
	if _, e = tx.Exec(ctx, "INSERT INTO sessions(digest,user_id,expires) VALUES($1,$2,now()+interval '7 days')", digest(c.Value), u.ID); e != nil {
		return nil, e
	}
	return u, tx.Commit(ctx)
}
func (a *app) logout(r *http.Request, c *http.Cookie, _ int64) (any, error) {
	c.MaxAge = -1
	if old, e := r.Cookie(c.Name); e == nil {
		_, e = a.db.Exec(r.Context(), "DELETE FROM sessions WHERE digest=$1", digest(old.Value))
		return nil, e
	}
	return nil, nil
}
