package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"rova/api/internal/coordination"
)

// Coordination endpoints must be coordinator/admin only. Without a token the
// JWT middleware rejects before any database access; the 403 role check for
// students/operators is covered by scripts/e2e.mjs against a live API.
func TestCoordinationRequiresAuthentication(t *testing.T) {
	s := newTestServer()
	h := s.Routes()
	paths := []struct{ method, path string }{
		{http.MethodGet, "/api/v1/coordination/overview"},
		{http.MethodGet, "/api/v1/coordination/recommendations"},
		{http.MethodGet, "/api/v1/coordination/recommendations/11111111-1111-1111-1111-111111111111"},
		{http.MethodGet, "/api/v1/coordination/stations/11111111-1111-1111-1111-111111111111/pressure"},
		{http.MethodPost, "/api/v1/coordination/recommendations/11111111-1111-1111-1111-111111111111/dismiss"},
		{http.MethodPost, "/api/v1/coordination/recommendations/11111111-1111-1111-1111-111111111111/resolve"},
	}
	for _, item := range paths {
		req := httptest.NewRequest(item.method, item.path, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s %s: got %d, want 401", item.method, item.path, rec.Code)
		}
	}
}

func TestParseCoordinationFilter(t *testing.T) {
	cases := []struct {
		name       string
		query      string
		wantStatus string
		wantLimit  int
		wantErr    bool
	}{
		{"defaults to open", "", string(coordination.StatusOpen), 20, false},
		{"all statuses", "?status=all", "", 20, false},
		{"status lowercased", "?status=dismissed", "DISMISSED", 20, false},
		{"invalid status", "?status=bogus", "", 20, true},
		{"invalid priority", "?priority=urgent", "", 20, true},
		{"invalid type", "?type=TELEPORT", "", 20, true},
		{"invalid station", "?stationId=nope", "", 20, true},
		{"limit clamped", "?limit=9999", string(coordination.StatusOpen), 100, false},
		{"valid filters", "?status=OPEN&priority=high&type=increase_capacity", "OPEN", 20, false},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodGet, "/api/v1/coordination/recommendations"+tc.query, nil)
		f, err := parseCoordinationFilter(req)
		if tc.wantErr {
			if err == nil {
				t.Errorf("%s: expected an error", tc.name)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s: unexpected error %v", tc.name, err)
			continue
		}
		if f.Status != tc.wantStatus {
			t.Errorf("%s: status = %q, want %q", tc.name, f.Status, tc.wantStatus)
		}
		if f.Limit != tc.wantLimit {
			t.Errorf("%s: limit = %d, want %d", tc.name, f.Limit, tc.wantLimit)
		}
	}
}
