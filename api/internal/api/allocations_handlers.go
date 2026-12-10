package api

import (
	"net/http"
	"time"

	"oauseat/api/internal/domain"
	"oauseat/api/internal/httpx"
)

func (s *Server) handleRecommendations(w http.ResponseWriter, r *http.Request) {
	// Latest observation per active station.
	rows, err := s.pool.Query(r.Context(), `
		SELECT st.id, st.name,
		       COALESCE(lo.queue_size, 0),
		       COALESCE(EXTRACT(EPOCH FROM (now() - lo.observed_at))/60, 999999)::int,
		       (lo.id IS NOT NULL)
		FROM stations st
		LEFT JOIN LATERAL (
			SELECT id, queue_size, observed_at FROM queue_observations q
			WHERE q.station_id = st.id ORDER BY q.observed_at DESC LIMIT 1
		) lo ON TRUE
		WHERE st.active = TRUE`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	demands := []domain.StationDemand{}
	for rows.Next() {
		var d domain.StationDemand
		if err := rows.Scan(&d.StationID, &d.StationName, &d.QueueSize, &d.AgeMinutes, &d.HasObservation); err != nil {
			rows.Close()
			httpx.Error(w, err)
			return
		}
		demands = append(demands, d)
	}
	rows.Close()

	vrows, err := s.pool.Query(r.Context(),
		`SELECT id, registration_number, capacity, current_station_id, status, (active_deployment_id IS NOT NULL)
		 FROM vehicles`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer vrows.Close()

	vehicles := []domain.AllocVehicle{}
	for vrows.Next() {
		var v domain.AllocVehicle
		if err := vrows.Scan(&v.ID, &v.RegistrationNumber, &v.Capacity, &v.StationID, &v.Status, &v.HasActiveDeployment); err != nil {
			httpx.Error(w, err)
			return
		}
		vehicles = append(vehicles, v)
	}

	recs := domain.GenerateRecommendations(demands, vehicles)
	if recs == nil {
		recs = []domain.Recommendation{}
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"recommendations": recs,
		"generatedAt":     time.Now().UTC(),
		"disclaimer":      "Advisory only. A coordinator must approve and dispatch any transfer.",
	})
}
