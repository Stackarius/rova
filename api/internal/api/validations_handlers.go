package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

type validateRequest struct {
	QRToken    string `json:"qrToken"`
	TicketCode string `json:"ticketCode"`
	VehicleID  string `json:"vehicleId"`
	StationID  string `json:"stationId"`
}

type validationResult struct {
	Result       string `json:"result"`
	Message      string `json:"message"`
	TicketCode   string `json:"ticketCode,omitempty"`
	TicketStatus string `json:"ticketStatus,omitempty"`
	TicketType   string `json:"ticketType,omitempty"`
	StudentName  string `json:"studentName,omitempty"`
}

func (s *Server) handleBoarding(w http.ResponseWriter, r *http.Request) {
	s.handleValidation(w, r, domain.ValidationBoarding)
}

func (s *Server) handleDropoff(w http.ResponseWriter, r *http.Request) {
	s.handleValidation(w, r, domain.ValidationDropoff)
}

func (s *Server) handleValidation(w http.ResponseWriter, r *http.Request, vt domain.ValidationType) {
	u := currentUser(r)
	var req validateRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	token := strings.TrimSpace(req.QRToken)
	code := strings.TrimSpace(req.TicketCode)
	if token == "" && code == "" {
		httpx.Error(w, httpx.BadRequest("qrToken or ticketCode is required"))
		return
	}
	if !validUUID(req.VehicleID) {
		httpx.Error(w, httpx.BadRequest("valid vehicleId is required"))
		return
	}
	if !validUUID(req.StationID) {
		httpx.Error(w, httpx.BadRequest("valid stationId is required"))
		return
	}

	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer tx.Rollback(r.Context())

	// Validate references up front.
	var vehicleExists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM vehicles WHERE id=$1 AND status <> 'OUT_OF_SERVICE')`, req.VehicleID).Scan(&vehicleExists); err != nil {
		httpx.Error(w, err)
		return
	}
	if !vehicleExists {
		httpx.Error(w, httpx.BadRequest("vehicle not found or out of service"))
		return
	}
	var stationExists bool
	if err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM stations WHERE id=$1)`, req.StationID).Scan(&stationExists); err != nil {
		httpx.Error(w, err)
		return
	}
	if !stationExists {
		httpx.Error(w, httpx.BadRequest("station not found"))
		return
	}

	var t domain.Ticket
	err = tx.QueryRow(r.Context(),
		`SELECT t.id, t.ticket_code, t.user_id, t.ticket_price_id, t.payment_id, t.price_kobo,
		        t.currency, t.status, t.qr_token, tp.name, t.issued_at, t.expires_at, t.redeemed_at, t.created_at
		 FROM tickets t JOIN ticket_prices tp ON tp.id=t.ticket_price_id
		 WHERE t.qr_token=$1 OR t.ticket_code=$2
		 FOR UPDATE`, token, code).Scan(
		&t.ID, &t.TicketCode, &t.UserID, &t.TicketPriceID, &t.PaymentID, &t.PriceKobo,
		&t.Currency, &t.Status, &t.QRToken, &t.TicketType, &t.IssuedAt, &t.ExpiresAt, &t.RedeemedAt, &t.CreatedAt)

	if errors.Is(err, pgx.ErrNoRows) {
		// Record an unattributed failed scan for the operator's history.
		_, _ = tx.Exec(r.Context(),
			`INSERT INTO ticket_validations (ticket_id, operator_id, vehicle_id, station_id, type, result, reason)
			 VALUES (NULL,$1,$2,$3,$4,'REJECTED','Ticket not found')`,
			u.ID, req.VehicleID, req.StationID, vt)
		_ = tx.Commit(r.Context())
		httpx.Error(w, httpx.NewError(http.StatusNotFound, "TICKET_REJECTED", "Ticket not found. It may be invalid or from another system."))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	// An overdue ACTIVE ticket is expired; flip it and reject the scan.
	if domain.IsTicketExpired(t.Status, t.ExpiresAt, time.Now()) {
		if _, err := tx.Exec(r.Context(),
			`UPDATE tickets SET status='EXPIRED', updated_at=now() WHERE id=$1`, t.ID); err != nil {
			httpx.Error(w, err)
			return
		}
		_, _ = tx.Exec(r.Context(),
			`INSERT INTO ticket_validations (ticket_id, operator_id, vehicle_id, station_id, type, result, reason)
			 VALUES ($1,$2,$3,$4,$5,'REJECTED','Ticket has expired')`,
			t.ID, u.ID, req.VehicleID, req.StationID, vt)
		_ = tx.Commit(r.Context())
		apiErr := httpx.NewError(http.StatusConflict, "TICKET_REJECTED", "Ticket has expired.")
		apiErr.Details = map[string]any{"ticketCode": t.TicketCode, "ticketStatus": string(domain.TicketExpired)}
		httpx.Error(w, apiErr)
		return
	}

	// Enforce the state machine. Invalid transitions are recorded and rejected.
	nextStatus, terr := domain.NextTicketStatus(t.Status, vt)
	if terr != nil {
		reason := rejectionReason(t.Status, vt)
		_, _ = tx.Exec(r.Context(),
			`INSERT INTO ticket_validations (ticket_id, operator_id, vehicle_id, station_id, type, result, reason)
			 VALUES ($1,$2,$3,$4,$5,'REJECTED',$6)`,
			t.ID, u.ID, req.VehicleID, req.StationID, vt, reason)
		_ = tx.Commit(r.Context())
		apiErr := httpx.NewError(http.StatusConflict, "TICKET_REJECTED", reason)
		apiErr.Details = map[string]any{"ticketCode": t.TicketCode, "ticketStatus": string(t.Status)}
		httpx.Error(w, apiErr)
		return
	}

	var ticketUpdated domain.Ticket
	if vt == domain.ValidationBoarding {
		err = tx.QueryRow(r.Context(),
			`UPDATE tickets SET status=$1, updated_at=now() WHERE id=$2
			 RETURNING status, redeemed_at`, nextStatus, t.ID).Scan(&ticketUpdated.Status, &ticketUpdated.RedeemedAt)
	} else {
		err = tx.QueryRow(r.Context(),
			`UPDATE tickets SET status=$1, redeemed_at=now(), updated_at=now() WHERE id=$2
			 RETURNING status, redeemed_at`, nextStatus, t.ID).Scan(&ticketUpdated.Status, &ticketUpdated.RedeemedAt)
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}

	var studentName string
	_ = tx.QueryRow(r.Context(), `SELECT name FROM users WHERE id=$1`, t.UserID).Scan(&studentName)

	_, err = tx.Exec(r.Context(),
		`INSERT INTO ticket_validations (ticket_id, operator_id, vehicle_id, station_id, type, result, reason)
		 VALUES ($1,$2,$3,$4,$5,'ACCEPTED','')`,
		t.ID, u.ID, req.VehicleID, req.StationID, vt)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if vt == domain.ValidationBoarding {
		position, err := removeBoardedPassenger(r.Context(), tx, req.StationID, t.UserID)
		if err != nil {
			httpx.Error(w, err)
			return
		}
		if position > 0 {
			s.queueHub.publish(req.StationID)
			s.notifyQueueMovement(r.Context(), req.StationID, position)
		}
	}

	if err := tx.Commit(r.Context()); err != nil {
		httpx.Error(w, err)
		return
	}

	message := "BOARDING CONFIRMED"
	if vt == domain.ValidationDropoff {
		message = "TRIP COMPLETED"
	}
	s.audit(r.Context(), u.ID, "ticket."+strings.ToLower(string(vt)), "ticket", t.ID,
		map[string]any{"vehicleId": req.VehicleID, "stationId": req.StationID})

	httpx.JSON(w, http.StatusOK, map[string]any{
		"result": validationResult{
			Result:       "ACCEPTED",
			Message:      message,
			TicketCode:   t.TicketCode,
			TicketStatus: string(nextStatus),
			TicketType:   t.TicketType,
			StudentName:  studentName,
		},
	})
}

func rejectionReason(status domain.TicketStatus, vt domain.ValidationType) string {
	if vt == domain.ValidationBoarding {
		switch status {
		case domain.TicketInUse:
			return "Ticket already boarded. Use drop-off validation at the destination."
		case domain.TicketRedeemed:
			return "Ticket has already been used and completed."
		case domain.TicketCancelled:
			return "Ticket was cancelled."
		case domain.TicketExpired:
			return "Ticket has expired."
		}
		return "Ticket is not eligible for boarding (status: " + string(status) + ")."
	}
	switch status {
	case domain.TicketActive:
		return "Ticket has not been boarded yet. Scan for boarding first."
	case domain.TicketRedeemed:
		return "Trip already completed for this ticket."
	case domain.TicketCancelled:
		return "Ticket was cancelled."
	case domain.TicketExpired:
		return "Ticket has expired."
	}
	return "Ticket is not eligible for drop-off (status: " + string(status) + ")."
}

func (s *Server) handleListValidations(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	limit := queryInt(r, "limit", 50, 1, 200)

	q := `SELECT v.id, COALESCE(v.ticket_id::text,''), COALESCE(t.ticket_code,''),
	             v.operator_id, v.vehicle_id, v.station_id, v.type, v.result, v.reason, v.created_at
	      FROM ticket_validations v LEFT JOIN tickets t ON t.id=v.ticket_id`
	args := []any{}
	if u.Role == domain.RoleOperator {
		q += ` WHERE v.operator_id=$1`
		args = append(args, u.ID)
	}
	args = append(args, limit)
	q += ` ORDER BY v.created_at DESC LIMIT $` + itoa(len(args))

	rows, err := s.pool.Query(r.Context(), q, args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	items := []domain.Validation{}
	for rows.Next() {
		var v domain.Validation
		if err := rows.Scan(&v.ID, &v.TicketID, &v.TicketCode, &v.OperatorID, &v.VehicleID, &v.StationID,
			&v.Type, &v.Result, &v.Reason, &v.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		items = append(items, v)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"validations": items})
}

// handleLookupTicket supports the operator's manual fallback when a camera is unavailable.
func (s *Server) handleLookupTicket(w http.ResponseWriter, r *http.Request) {
	code := strings.TrimSpace(r.URL.Query().Get("code"))
	if code == "" {
		httpx.Error(w, httpx.BadRequest("code query parameter is required"))
		return
	}
	var codeOut, status, ticketType, studentName string
	var price int64
	err := s.pool.QueryRow(r.Context(),
		`SELECT t.ticket_code, t.status, tp.name, u.name, t.price_kobo
		 FROM tickets t JOIN ticket_prices tp ON tp.id=t.ticket_price_id JOIN users u ON u.id=t.user_id
		 WHERE t.qr_token=$1 OR t.ticket_code=$1`, code).
		Scan(&codeOut, &status, &ticketType, &studentName, &price)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("ticket not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"ticket": map[string]any{
		"ticketCode": codeOut, "status": status, "ticketType": ticketType,
		"studentName": studentName, "priceKobo": price,
	}})
}
