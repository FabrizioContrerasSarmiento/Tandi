package main

import (
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strings"
)

func (a *app) query(r *http.Request, sql string, args ...any) (any, error) {
	var data json.RawMessage
	err := a.db.QueryRow(r.Context(), sql, args...).Scan(&data)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, missing
	}
	return data, err
}

func (a *app) person(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, err := requestID(r)
	if err != nil {
		return nil, err
	}
	return a.query(r, `SELECT json_build_object('id',id,'name',name,'bio',bio,'avatar',avatar IS NOT NULL,
 'rating',(SELECT round(avg(stars),1) FROM reviews WHERE recipient=$1),
 'count',(SELECT count(*) FROM reviews WHERE recipient=$1),
 'deals',(SELECT count(*) FROM orders o JOIN requests r ON r.id=o.request_id JOIN offers f ON f.id=o.offer_id WHERE o.received AND o.paid AND $1 IN(r.buyer,f.seller)),
 'reviews',coalesce((SELECT json_agg(t) FROM (SELECT u.name,v.stars,v.comment FROM reviews v JOIN users u ON u.id=v.author WHERE recipient=$1 ORDER BY order_id DESC LIMIT 25)t),'[]'))
 FROM users WHERE id=$1`, id)
}
func (a *app) avatar(r *http.Request, _ *http.Cookie, _ int64) (any, error) {
	id, err := requestID(r)
	if err != nil {
		return nil, err
	}
	var photo []byte
	err = a.db.QueryRow(r.Context(), "SELECT avatar FROM users WHERE id=$1 AND avatar IS NOT NULL", id).Scan(&photo)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, missing
	}
	return photo, err
}
func (a *app) editProfile(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	var v struct {
		Name, Bio string
		Photos    [][]byte
	}
	if decode(r, &v) != nil || !valid(v.Name, 60) || len(v.Bio) > 600 || len(v.Photos) > 1 {
		return nil, invalid
	}
	photos, err := normalizePhotos(v.Photos)
	if err != nil {
		return nil, err
	}
	_, err = a.db.Exec(r.Context(), `UPDATE users SET name=$2,bio=$3,avatar=CASE WHEN $4 THEN ($5::bytea[])[1] ELSE avatar END WHERE id=$1`, uid, strings.TrimSpace(v.Name), strings.TrimSpace(v.Bio), v.Photos != nil, photos)
	return nil, err
}
func (a *app) favorite(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, err := requestID(r)
	var v struct{ Saved bool }
	if err != nil || decode(r, &v) != nil {
		return nil, invalid
	}
	sql := "DELETE FROM favorites WHERE owner=$1 AND request_id=$2"
	if v.Saved {
		sql = "INSERT INTO favorites SELECT $1,id FROM requests WHERE id=$2 ON CONFLICT DO NOTHING"
	}
	_, err = a.db.Exec(r.Context(), sql, uid, id)
	return nil, err
}
func (a *app) searches(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	if r.Method == "POST" {
		var v struct {
			Query, Category, Sorting string
			Remove                   bool
		}
		if decode(r, &v) != nil || len(v.Query) > 400 || len(v.Category) > 60 || len(v.Sorting) > 20 {
			return nil, invalid
		}
		sql := `INSERT INTO searches VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`
		if v.Remove {
			sql = `DELETE FROM searches WHERE owner=$1 AND query=$2 AND category=$3 AND sorting=$4`
		}
		_, err := a.db.Exec(r.Context(), sql, uid, strings.TrimSpace(v.Query), v.Category, v.Sorting)
		if err != nil {
			return nil, err
		}
	}
	return a.query(r, `SELECT coalesce(json_agg(t),'[]') FROM (SELECT query,category,sorting FROM searches WHERE owner=$1 ORDER BY query,category)t`, uid)
}
func (a *app) center(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	if r.Method == "POST" {
		var v struct{ Through, ID int64 }
		if decode(r, &v) != nil {
			return nil, invalid
		}
		_, err := a.db.Exec(r.Context(), "UPDATE alerts SET seen=true WHERE recipient=$1 AND (id<=$2 OR id=$3) AND NOT seen", uid, v.Through, v.ID)
		return nil, err
	}
	return a.query(r, `SELECT json_build_object('events',coalesce((SELECT json_agg(t) FROM
(SELECT a.id,a.request_id AS request,a.event,a.seen,r.title FROM alerts a JOIN requests r ON r.id=a.request_id WHERE recipient=$1 ORDER BY a.id DESC LIMIT 60)t),'[]'),
'chats',coalesce((SELECT json_agg(t) FROM (SELECT r.id,r.title,u.name,
 (SELECT body FROM messages WHERE order_id=o.id ORDER BY id DESC LIMIT 1) AS preview,
 (SELECT count(*) FROM messages WHERE order_id=o.id AND author<>$1 AND read_at IS NULL) AS unread
 FROM orders o JOIN requests r ON r.id=o.request_id JOIN offers f ON f.id=o.offer_id
 JOIN users u ON u.id=CASE WHEN r.buyer=$1 THEN f.seller ELSE r.buyer END
 WHERE $1 IN(r.buyer,f.seller) ORDER BY (SELECT max(id) FROM messages WHERE order_id=o.id) DESC NULLS LAST,o.id DESC)t),'[]'))`, uid)
}
func (a *app) negotiate(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	var v struct {
		OfferID, Price, Revision, Amount int64
		Action                           string
	}
	if decode(r, &v) != nil || v.Amount < 1 || v.Amount > 100000000 {
		return nil, invalid
	}
	return a.change(r, func(tx pgx.Tx, id, buyer, limit int64) (any, error) {
		if v.Amount > limit {
			return nil, invalid
		}
		sql := `UPDATE offers SET revision=revision+1, `
		switch v.Action {
		case "counter":
			if uid != buyer || v.Amount >= v.Price {
				return nil, forbidden
			}
			sql += `counter=$4 WHERE seller<>$5`
		case "agree", "decline":
			if uid == buyer {
				return nil, forbidden
			}
			if v.Action == "agree" {
				sql += `price=$4, `
			}
			sql += `counter=NULL WHERE seller=$5 AND counter=$4`
		default:
			return nil, invalid
		}
		tag, err := tx.Exec(r.Context(), sql+` AND id=$1 AND request_id=$2 AND revision=$3 AND price=$6 AND NOT EXISTS(SELECT 1 FROM orders WHERE request_id=$2)`, v.OfferID, id, v.Revision, v.Amount, uid, v.Price)
		if err == nil && tag.RowsAffected() != 1 {
			return nil, problem{409, "This offer changed. Refresh to review it."}
		}
		return nil, err
	})
}
