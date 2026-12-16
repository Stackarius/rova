package api

import (
	"net/http"
	"strings"
	"time"

	"rova/api/internal/auth"
	"rova/api/internal/httpx"
)

const (
	// passcodeMaxAttempts is how many wrong entries are allowed before the
	// passcode locks. A 4-6 digit code has low entropy, so the lock is the
	// real protection, not bcrypt alone.
	passcodeMaxAttempts = 5
	passcodeLockWindow  = 5 * time.Minute
	passcodeMinLength   = 4
	passcodeMaxLength   = 6
)

// passcodeProblem returns a human message when a proposed passcode is weak.
func passcodeProblem(passcode string) string {
	if len(passcode) < passcodeMinLength || len(passcode) > passcodeMaxLength {
		return "passcode must be 4 to 6 digits"
	}
	allSame := true
	for i, c := range passcode {
		if c < '0' || c > '9' {
			return "passcode must be 4 to 6 digits"
		}
		if i > 0 && byte(c) != passcode[0] {
			allSame = false
		}
	}
	if allSame {
		return "passcode cannot be the same digit repeated"
	}
	return ""
}

type passcodeStatus struct {
	Set       bool
	UpdatedAt *time.Time
	LockedAt  *time.Time
}

func (s *Server) passcodeStatus(r *http.Request, userID string) (passcodeStatus, error) {
	var status passcodeStatus
	var hash *string
	err := s.pool.QueryRow(r.Context(),
		`SELECT transaction_passcode_hash, transaction_passcode_updated_at, transaction_passcode_locked_until
		 FROM users WHERE id=$1`, userID).
		Scan(&hash, &status.UpdatedAt, &status.LockedAt)
	if err != nil {
		return status, err
	}
	status.Set = hash != nil && *hash != ""
	return status, nil
}

func (s *Server) handleGetTransactionPasscode(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	status, err := s.passcodeStatus(r, u.ID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	resp := map[string]any{"set": status.Set}
	if status.UpdatedAt != nil {
		resp["updatedAt"] = status.UpdatedAt
	}
	if status.LockedAt != nil && status.LockedAt.After(time.Now()) {
		resp["lockedUntil"] = status.LockedAt
	}
	httpx.JSON(w, http.StatusOK, resp)
}

type setPasscodeRequest struct {
	NewPasscode     string `json:"newPasscode"`
	CurrentPasscode string `json:"currentPasscode"`
	Password        string `json:"password"`
}

// handleSetTransactionPasscode creates or changes the transaction passcode.
// The first passcode (and any reset) requires the account password; a change
// requires the current passcode (the password is accepted as a fallback so a
// forgotten passcode can be recovered).
func (s *Server) handleSetTransactionPasscode(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req setPasscodeRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	newPasscode := strings.TrimSpace(req.NewPasscode)
	if problem := passcodeProblem(newPasscode); problem != "" {
		httpx.Error(w, httpx.BadRequest(problem))
		return
	}

	var hash *string
	var lockedUntil *time.Time
	err := s.pool.QueryRow(r.Context(),
		`SELECT transaction_passcode_hash, transaction_passcode_locked_until FROM users WHERE id=$1`, u.ID).
		Scan(&hash, &lockedUntil)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if lockedUntil != nil && lockedUntil.After(time.Now()) {
		httpx.Error(w, httpx.NewError(http.StatusTooManyRequests, "PASSCODE_LOCKED",
			"Too many wrong attempts. Try again in a few minutes."))
		return
	}

	authorized := false
	if hash == nil || *hash == "" {
		authorized = req.Password != "" && auth.CheckPassword(u.PasswordHash, req.Password)
		if !authorized {
			httpx.Error(w, httpx.Unauthorized("enter your account password to set a passcode"))
			return
		}
	} else {
		if req.CurrentPasscode != "" && auth.CheckPassword(*hash, req.CurrentPasscode) {
			authorized = true
		} else if req.Password != "" && auth.CheckPassword(u.PasswordHash, req.Password) {
			authorized = true
		}
		if !authorized {
			httpx.Error(w, httpx.Unauthorized("current passcode is incorrect"))
			return
		}
	}

	newHash, err := auth.HashPassword(newPasscode)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET transaction_passcode_hash=$1, transaction_passcode_updated_at=now(),
		        transaction_passcode_failed_attempts=0, transaction_passcode_locked_until=NULL,
		        updated_at=now()
		 WHERE id=$2`, newHash, u.ID); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "auth.set_transaction_passcode", "user", u.ID, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"set": true})
}

// requireTransactionPasscode verifies the passcode supplied with a money
// request. It writes the error response itself and reports whether the request
// may continue. Every failure is counted; the passcode locks after too many.
func (s *Server) requireTransactionPasscode(w http.ResponseWriter, r *http.Request, passcode string) bool {
	u := currentUser(r)
	passcode = strings.TrimSpace(passcode)

	var hash *string
	var lockedUntil *time.Time
	err := s.pool.QueryRow(r.Context(),
		`SELECT transaction_passcode_hash, transaction_passcode_locked_until FROM users WHERE id=$1`, u.ID).
		Scan(&hash, &lockedUntil)
	if err != nil {
		httpx.Error(w, err)
		return false
	}
	if hash == nil || *hash == "" {
		httpx.Error(w, httpx.NewError(http.StatusForbidden, "PASSCODE_REQUIRED",
			"Set a transaction passcode in Profile & settings before making payments."))
		return false
	}
	if lockedUntil != nil && lockedUntil.After(time.Now()) {
		httpx.Error(w, httpx.NewError(http.StatusTooManyRequests, "PASSCODE_LOCKED",
			"Too many wrong attempts. Try again in a few minutes."))
		return false
	}

	if !auth.CheckPassword(*hash, passcode) {
		_, _ = s.pool.Exec(r.Context(),
			`UPDATE users SET
			   transaction_passcode_failed_attempts = transaction_passcode_failed_attempts + 1,
			   transaction_passcode_locked_until = CASE
			     WHEN transaction_passcode_failed_attempts + 1 >= $2 THEN now() + $3::interval
			     ELSE transaction_passcode_locked_until END
			 WHERE id=$1`,
			u.ID, passcodeMaxAttempts, passcodeLockWindow.String())
		httpx.Error(w, httpx.NewError(http.StatusUnauthorized, "PASSCODE_INVALID",
			"Transaction passcode is incorrect."))
		return false
	}

	_, _ = s.pool.Exec(r.Context(),
		`UPDATE users SET transaction_passcode_failed_attempts=0, transaction_passcode_locked_until=NULL
		 WHERE id=$1`, u.ID)
	return true
}
