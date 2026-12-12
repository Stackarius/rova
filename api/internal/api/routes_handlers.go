package api

import (
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"rova/api/internal/httpx"
)

// Route is a named origin→destination connection between two stations.
type Route struct {
	ID                   string `json:"id"`
	Name                 string `json:"name"`
	OriginStationID      string `json:"originStationId"`
	OriginStationName    string `json:"originStationName,omitempty"`
	DestinationStationID string `json:"destinationStationId"`
	DestinationName      string `json:"destinationStationName,omitempty"`
	Active               bool   `json:"active"`
	CreatedAt            any    `json:"createdAt"`
}

const routeSelect = `SELECT r.id, r.name, r.origin_station_id, o.name, r.destination_station_id, d.name,
	r.active, r.created_at
	FROM routes r
	JOIN stations o ON o.id = r.origin_station_id
	JOIN stations d ON d.id = r.destination_station_id`

func scanRoute(row pgx.Row, rt *Route) error {
	return row.Scan(&rt.ID, &rt.Name, &rt.OriginStationID, &rt.OriginStationName,
		&rt.DestinationStationID, &rt.DestinationName, &rt.Active, &rt.CreatedAt)
}

func (s *Server) handleListRoutes(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, max-age=30")
	rows, err := s.pool.Query(r.Context(), routeSelect+` ORDER BY r.name ASC`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	routes := []Route{}
	for rows.Next() {
		var rt Route
		if err := scanRoute(rows, &rt); err != nil {
			httpx.Error(w, err)
			return
		}
		routes = append(routes, rt)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"routes": routes})
}

type createRouteRequest struct {
	Name                 string `json:"name"`
	OriginStationID      string `json:"originStationId"`
	DestinationStationID string `json:"destinationStationId"`
}

func (s *Server) handleAdminCreateRoute(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	var req createRouteRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		httpx.Error(w, httpx.BadRequest("name is required"))
		return
	}
	if !validUUID(req.OriginStationID) || !validUUID(req.DestinationStationID) {
		httpx.Error(w, httpx.BadRequest("valid originStationId and destinationStationId are required"))
		return
	}
	if req.OriginStationID == req.DestinationStationID {
		httpx.Error(w, httpx.BadRequest("origin and destination must be different stations"))
		return
	}

	var rt Route
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO routes (name, origin_station_id, destination_station_id)
		 VALUES ($1,$2,$3) RETURNING id`, req.Name, req.OriginStationID, req.DestinationStationID).
		Scan(&rt.ID)
	if err != nil {
		httpx.Error(w, httpx.Conflict("could not create route: "+err.Error()))
		return
	}
	if err := scanRoute(s.pool.QueryRow(r.Context(), routeSelect+` WHERE r.id=$1`, rt.ID), &rt); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "route.create", "route", rt.ID, map[string]any{"name": rt.Name})
	httpx.JSON(w, http.StatusCreated, map[string]any{"route": rt})
}

type updateRouteRequest struct {
	Name   *string `json:"name"`
	Active *bool   `json:"active"`
}

func (s *Server) handleAdminUpdateRoute(w http.ResponseWriter, r *http.Request) {
	actor := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid route id"))
		return
	}
	var req updateRouteRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	var updatedID string
	err := s.pool.QueryRow(r.Context(),
		`UPDATE routes SET
		   name = COALESCE($1, name),
		   active = COALESCE($2, active)
		 WHERE id=$3
		 RETURNING id`,
		req.Name, req.Active, id).Scan(&updatedID)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("route not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	var rt Route
	if err := scanRoute(s.pool.QueryRow(r.Context(), routeSelect+` WHERE r.id=$1`, updatedID), &rt); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), actor.ID, "route.update", "route", id, nil)
	httpx.JSON(w, http.StatusOK, map[string]any{"route": rt})
}
