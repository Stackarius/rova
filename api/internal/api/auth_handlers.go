package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"rova/api/internal/auth"
	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

type registerRequest struct {
	Name      string `json:"name"`
	Email     string `json:"email"`
	Password  string `json:"password"`
	StudentID string `json:"studentId"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	req.StudentID = strings.TrimSpace(req.StudentID)

	if len(req.Name) < 2 {
		httpx.Error(w, httpx.BadRequest("name is required"))
		return
	}
	if !strings.Contains(req.Email, "@") || len(req.Email) < 5 {
		httpx.Error(w, httpx.BadRequest("a valid email is required"))
		return
	}
	if len(req.Password) < 8 {
		httpx.Error(w, httpx.BadRequest("password must be at least 8 characters"))
		return
	}

	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		httpx.Error(w, err)
		return
	}

	// Public registration always creates a STUDENT. Elevated roles are assigned by an admin.
	var u domain.User
	err = s.pool.QueryRow(r.Context(),
		`INSERT INTO users (name, email, password_hash, role, student_id)
		 VALUES ($1,$2,$3,'STUDENT',$4)
		 RETURNING id, name, email, role, COALESCE(student_id,''), created_at`,
		req.Name, req.Email, hash, nullIfEmpty(req.StudentID)).
		Scan(&u.ID, &u.Name, &u.Email, &u.Role, &u.StudentID, &u.CreatedAt)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			httpx.Error(w, httpx.Conflict("an account with that email already exists"))
			return
		}
		httpx.Error(w, err)
		return
	}

	token, exp, err := s.tokens.Issue(u)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "auth.register", "user", u.ID, map[string]any{"email": u.Email})
	httpx.JSON(w, http.StatusCreated, map[string]any{"token": token, "expiresAt": exp, "user": u})
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))

	var u domain.User
	err := s.pool.QueryRow(r.Context(),
		`SELECT id, name, email, role, COALESCE(student_id,''), password_hash, created_at
		 FROM users WHERE email=$1`, email).
		Scan(&u.ID, &u.Name, &u.Email, &u.Role, &u.StudentID, &u.PasswordHash, &u.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !auth.CheckPassword(u.PasswordHash, req.Password)) {
		httpx.Error(w, httpx.Unauthorized("invalid email or password"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if !auth.CheckPassword(u.PasswordHash, req.Password) {
		httpx.Error(w, httpx.Unauthorized("invalid email or password"))
		return
	}

	token, exp, err := s.tokens.Issue(u)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"token": token, "expiresAt": exp, "user": u})
}

type changePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

// handleChangePassword verifies the current password before replacing it, so a
// stolen token alone cannot lock the owner out.
func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req changePasswordRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if len(req.NewPassword) < 8 {
		httpx.Error(w, httpx.BadRequest("new password must be at least 8 characters"))
		return
	}
	if req.NewPassword == req.CurrentPassword {
		httpx.Error(w, httpx.BadRequest("new password must be different from the current one"))
		return
	}
	if !auth.CheckPassword(u.PasswordHash, req.CurrentPassword) {
		httpx.Error(w, httpx.Unauthorized("current password is incorrect"))
		return
	}
	hash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if _, err := s.pool.Exec(r.Context(),
		`UPDATE users SET password_hash=$1, updated_at=now() WHERE id=$2`, hash, u.ID); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "auth.change_password", "user", u.ID, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"changed": true})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	httpx.JSON(w, http.StatusOK, map[string]any{"user": u})
}

func nullIfEmpty(v string) any {
	if v == "" {
		return nil
	}
	return v
}
