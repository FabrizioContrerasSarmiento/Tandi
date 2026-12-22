package main

import (
	"bytes"
	"errors"
	"github.com/jackc/pgx/v5"
	"image/jpeg"
	"net/http"
	"strconv"
)

// Re-encoding strips camera metadata and prevents serving arbitrary uploads.
func normalizePhotos(images [][]byte) ([][]byte, error) {
	bad := problem{400, "Choose up to three smaller photos."}
	if len(images) > 3 {
		return nil, bad
	}
	out := make([][]byte, 0, len(images))
	for _, raw := range images {
		if len(raw) > 700000 {
			return nil, bad
		}
		cfg, err := jpeg.DecodeConfig(bytes.NewReader(raw))
		if err != nil || cfg.Width > 1280 || cfg.Height > 1280 {
			return nil, bad
		}
		im, err := jpeg.Decode(bytes.NewReader(raw))
		if err != nil {
			return nil, bad
		}
		var buf bytes.Buffer
		if jpeg.Encode(&buf, im, &jpeg.Options{Quality: 85}) != nil {
			return nil, bad
		}
		out = append(out, buf.Bytes())
	}
	return out, nil
}
func (a *app) photo(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, e := requestID(r)
	slot, err := strconv.Atoi(r.PathValue("slot"))
	if e != nil || err != nil || slot < 1 || slot > 3 {
		return nil, invalid
	}
	rowSQL := `SELECT photos[$2] FROM requests WHERE id=$1`
	args := []any{id, slot}
	if r.Pattern == "GET /api/offers/{id}/photos/{slot}" {
		rowSQL = `SELECT f.photos[$2] FROM offers f JOIN requests r ON r.id=f.request_id WHERE f.id=$1 AND $3 IN(r.buyer,f.seller)`
		args = append(args, uid)
	}
	var photo []byte
	err = a.db.QueryRow(r.Context(), rowSQL, args...).Scan(&photo)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && len(photo) == 0 {
		return nil, missing
	}
	return photo, err
}

type thread struct {
	ID     int64  `json:"id"`
	Title  string `json:"title"`
	Sender string `json:"sender"`
	Count  int    `json:"count"`
	Last   int64  `json:"last"`
}

const participants = ` FROM messages m JOIN orders o ON o.id=m.order_id JOIN requests r ON r.id=o.request_id JOIN offers f ON f.id=o.offer_id JOIN users u ON u.id=m.author WHERE m.author<>$1 AND $1 IN(r.buyer,f.seller) AND m.read_at IS NULL `

func (a *app) inbox(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	rows, err := a.db.Query(r.Context(), `SELECT r.id,r.title,u.name,count(*),max(m.id)`+participants+` GROUP BY r.id,u.name ORDER BY max(m.id) DESC`, uid)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[thread])
}
func (a *app) read(r *http.Request, _ *http.Cookie, uid int64) (any, error) {
	id, err := requestID(r)
	var input struct{ Through int64 }
	if err != nil || decode(r, &input) != nil || input.Through < 1 {
		return nil, invalid
	}
	_, err = a.db.Exec(r.Context(), `UPDATE messages SET read_at=now() WHERE id IN (SELECT m.id`+participants+`AND r.id=$2 AND m.id<=$3)`, uid, id, input.Through)
	return nil, err
}
