package api

import (
	"net/http"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

func (s *Server) handleListStations(w http.ResponseWriter, r *http.Request) {
	// Reference data: short private cache cuts repeat fetches between screens.
	w.Header().Set("Cache-Control", "private, max-age=30")
	rows, err := s.pool.Query(r.Context(),
		`SELECT id, name, code, description, active, created_at FROM stations ORDER BY name ASC`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	stations := []domain.Station{}
	for rows.Next() {
		var st domain.Station
		if err := rows.Scan(&st.ID, &st.Name, &st.Code, &st.Description, &st.Active, &st.CreatedAt); err != nil {
			httpx.Error(w, err)
			return
		}
		stations = append(stations, st)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"stations": stations})
}
