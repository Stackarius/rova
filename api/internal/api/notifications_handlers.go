package api

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

// notifyUser records a normal-priority in-app notification.
func (s *Server) notifyUser(ctx context.Context, userID, kind, title, body string, data map[string]any) {
	s.notifyUserPriority(ctx, userID, kind, title, body, "NORMAL", data)
}

// notifyUserPriority records an in-app notification and, for HIGH/CRITICAL
// alerts only, pushes it to the user's subscribed devices (when VAPID keys are
// configured). Low-value events stay in the feed instead of buzzing a phone.
func (s *Server) notifyUserPriority(ctx context.Context, userID, kind, title, body, priority string, data map[string]any) {
	if data == nil {
		data = map[string]any{}
	}
	payload, _ := json.Marshal(data)
	var id string
	if err := s.pool.QueryRow(ctx,
		`INSERT INTO notifications (user_id, type, title, body, data, priority)
		 VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
		userID, kind, title, body, payload, priority).Scan(&id); err != nil {
		log.Printf("notify %s: %v", kind, err)
		return
	}
	if priority == "HIGH" || priority == "CRITICAL" {
		s.sendPushAsync(userID, title, body, data)
	}
}

func (s *Server) pushConfigured() bool {
	return s.cfg != nil && s.cfg.VAPIDPublicKey != "" && s.cfg.VAPIDPrivateKey != ""
}

// sendPushAsync delivers a push off the request path. Failures only log: a
// missed push must never fail the underlying financial or queue operation.
func (s *Server) sendPushAsync(userID, title, body string, data map[string]any) {
	if !s.pushConfigured() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := s.sendPush(ctx, userID, title, body, data); err != nil {
			log.Printf("push to %s: %v", userID, err)
		}
	}()
}

func (s *Server) sendPush(ctx context.Context, userID, title, body string, data map[string]any) error {
	rows, err := s.pool.Query(ctx,
		`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id=$1`, userID)
	if err != nil {
		return err
	}
	type sub struct{ endpoint, p256dh, auth string }
	subs := []sub{}
	for rows.Next() {
		var item sub
		if err := rows.Scan(&item.endpoint, &item.p256dh, &item.auth); err == nil {
			subs = append(subs, item)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	payload, _ := json.Marshal(map[string]any{"title": title, "body": body, "data": data})
	for _, item := range subs {
		resp, err := webpush.SendNotification(payload, &webpush.Subscription{
			Endpoint: item.endpoint,
			Keys:     webpush.Keys{P256dh: item.p256dh, Auth: item.auth},
		}, &webpush.Options{
			Subscriber:      s.cfg.VAPIDSubject,
			VAPIDPublicKey:  s.cfg.VAPIDPublicKey,
			VAPIDPrivateKey: s.cfg.VAPIDPrivateKey,
			TTL:             300,
		})
		if err != nil {
			continue
		}
		resp.Body.Close()
		// Expired or unsubscribed endpoints are pruned.
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone {
			_, _ = s.pool.Exec(ctx, `DELETE FROM push_subscriptions WHERE endpoint=$1`, item.endpoint)
		}
	}
	return nil
}

// notifyQueueMovement tells riders behind a departure that the line moved.
// Best-effort and capped so one event cannot fan out without bound.
func (s *Server) notifyQueueMovement(ctx context.Context, stationID string, departedPosition int) {
	rows, err := s.pool.Query(ctx,
		`SELECT qc.user_id, qc.sort_key::int, st.name
		 FROM queue_check_ins qc
		 JOIN stations st ON st.id = qc.station_id
		 WHERE qc.station_id=$1 AND qc.status='ACTIVE' AND qc.sort_key > $2
		 ORDER BY qc.sort_key ASC
		 LIMIT 20`, stationID, departedPosition)
	if err != nil {
		log.Printf("queue notifications: %v", err)
		return
	}
	type rider struct {
		userID      string
		position    int
		stationName string
	}
	riders := []rider{}
	for rows.Next() {
		var item rider
		if err := rows.Scan(&item.userID, &item.position, &item.stationName); err == nil {
			riders = append(riders, item)
		}
	}
	rows.Close()

	for _, item := range riders {
		title := "Queue moving at " + item.stationName
		body := "Someone ahead of you left the line."
		if item.position <= 3 {
			title = "You're near the front"
			body = "You are #" + strconv.Itoa(item.position) + " in line at " + item.stationName + "."
		}
		s.notifyUser(ctx, item.userID, "QUEUE_MOVED", title, body, map[string]any{
			"stationId": stationID,
			"url":       "/app/stations",
		})
	}
}

func (s *Server) handleListNotifications(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	limit := queryInt(r, "limit", 20, 1, 100)
	offset := queryInt(r, "offset", 0, 0, 1_000_000)

	rows, err := s.pool.Query(r.Context(),
		`SELECT id, user_id, type, title, body, data, priority, read_at, created_at
		 FROM notifications WHERE user_id=$1
		 ORDER BY created_at DESC LIMIT $2 OFFSET $3`, u.ID, limit+1, offset)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	list := []domain.Notification{}
	for rows.Next() {
		var n domain.Notification
		var raw []byte
		if err := rows.Scan(&n.ID, &n.UserID, &n.Type, &n.Title, &n.Body, &raw, &n.Priority, &n.ReadAt, &n.CreatedAt); err != nil {
			rows.Close()
			httpx.Error(w, err)
			return
		}
		_ = json.Unmarshal(raw, &n.Data)
		list = append(list, n)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		httpx.Error(w, err)
		return
	}
	hasMore := len(list) > limit
	if hasMore {
		list = list[:limit]
	}
	var unread int
	if err := s.pool.QueryRow(r.Context(),
		`SELECT COUNT(*) FROM notifications WHERE user_id=$1 AND read_at IS NULL`, u.ID).Scan(&unread); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"notifications": list,
		"unread":        unread,
		"hasMore":       hasMore,
		"limit":         limit,
		"offset":        offset,
	})
}

func (s *Server) handleMarkNotificationRead(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid notification id"))
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE notifications SET read_at=now() WHERE id=$1 AND user_id=$2 AND read_at IS NULL`, id, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"read": tag.RowsAffected() > 0})
}

func (s *Server) handleMarkAllNotificationsRead(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	tag, err := s.pool.Exec(r.Context(),
		`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"marked": tag.RowsAffected()})
}

func (s *Server) handlePushConfig(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, http.StatusOK, map[string]any{
		"enabled":   s.pushConfigured(),
		"publicKey": s.cfg.VAPIDPublicKey,
	})
}

type pushSubscribeRequest struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

func (s *Server) handlePushSubscribe(w http.ResponseWriter, r *http.Request) {
	if !s.pushConfigured() {
		httpx.Error(w, httpx.NewError(http.StatusServiceUnavailable, "PUSH_NOT_CONFIGURED", "push notifications are not configured"))
		return
	}
	u := currentUser(r)
	var req pushSubscribeRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.Endpoint == "" || req.Keys.P256dh == "" || req.Keys.Auth == "" {
		httpx.Error(w, httpx.BadRequest("endpoint and keys are required"))
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
		 VALUES ($1,$2,$3,$4)
		 ON CONFLICT (endpoint) DO UPDATE
		 SET user_id=$1, p256dh=$3, auth=$4, updated_at=now()`,
		u.ID, req.Endpoint, req.Keys.P256dh, req.Keys.Auth); err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"subscribed": true})
}

func (s *Server) handlePushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req pushSubscribeRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	tag, err := s.pool.Exec(r.Context(),
		`DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id=$2`, req.Endpoint, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"unsubscribed": tag.RowsAffected() > 0})
}
