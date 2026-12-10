package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"oauseat/api/internal/domain"
)

func TestHashAndCheckPassword(t *testing.T) {
	hash, err := HashPassword("Student123!")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if hash == "Student123!" {
		t.Fatal("password was not hashed")
	}
	if !CheckPassword(hash, "Student123!") {
		t.Fatal("correct password rejected")
	}
	if CheckPassword(hash, "wrong-password") {
		t.Fatal("incorrect password accepted")
	}
}

func TestIssueAndParse(t *testing.T) {
	m := NewManager("test-secret", 2*time.Hour)
	u := domain.User{ID: "u-1", Name: "Ada Obi", Email: "ada@example.com", Role: domain.RoleStudent}

	tok, exp, err := m.Issue(u)
	if err != nil {
		t.Fatalf("Issue: %v", err)
	}
	if tok == "" {
		t.Fatal("empty token")
	}
	if time.Until(exp) < time.Hour {
		t.Fatalf("unexpected expiry: %v", exp)
	}

	claims, err := m.Parse(tok)
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if claims.Subject != u.ID || claims.Role != string(u.Role) || claims.Email != u.Email || claims.Name != u.Name {
		t.Fatalf("claims mismatch: %+v", claims)
	}
}

func TestParseRejectsWrongSecret(t *testing.T) {
	issuer := NewManager("secret-a", time.Hour)
	tok, _, err := issuer.Issue(domain.User{ID: "u-1", Role: domain.RoleStudent})
	if err != nil {
		t.Fatalf("Issue: %v", err)
	}
	if _, err := NewManager("secret-b", time.Hour).Parse(tok); err == nil {
		t.Fatal("token signed with a different secret was accepted")
	}
}

func TestParseRejectsUnexpectedAlgorithm(t *testing.T) {
	m := NewManager("secret", time.Hour)
	claims := Claims{
		Role: string(domain.RoleAdmin),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   "u-1",
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Hour)),
		},
	}
	bad, err := jwt.NewWithClaims(jwt.SigningMethodHS512, claims).SignedString([]byte("secret"))
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	if _, err := m.Parse(bad); err == nil {
		t.Fatal("token with an unexpected signing algorithm was accepted")
	}
}

func TestRequireRole(t *testing.T) {
	allow := RequireRole(domain.RoleCoordinator, domain.RoleAdmin)

	t.Run("allowed", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), userKey, domain.User{ID: "u-1", Role: domain.RoleCoordinator})
		req := httptest.NewRequest(http.MethodGet, "/", nil).WithContext(ctx)
		rec := httptest.NewRecorder()
		allow(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusOK)
		})).ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("got %d, want 200", rec.Code)
		}
	})

	t.Run("forbidden", func(t *testing.T) {
		ctx := context.WithValue(context.Background(), userKey, domain.User{ID: "u-2", Role: domain.RoleStudent})
		req := httptest.NewRequest(http.MethodGet, "/", nil).WithContext(ctx)
		rec := httptest.NewRecorder()
		allow(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			t.Fatal("handler must not run for a forbidden role")
		})).ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("got %d, want 403", rec.Code)
		}
	})

	t.Run("no user", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/", nil)
		rec := httptest.NewRecorder()
		allow(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			t.Fatal("handler must not run without a user")
		})).ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("got %d, want 401", rec.Code)
		}
	})
}
