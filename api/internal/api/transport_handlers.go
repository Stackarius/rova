package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"rova/api/internal/domain"
	"rova/api/internal/httpx"
)

// Transport catalogue: students discover providers and services here, while
// operators/coordinators maintain them. Availability is derived server-side and
// always carries a freshness label; a stale report is never shown as current.

const transportServiceSelect = `
SELECT ts.id, ts.provider_id, tp.name, tp.description, tp.is_demo, ts.name, ts.category,
       ts.origin_station_id, o.name, ts.destination_station_id, d.name, COALESCE(ts.route_id::text, ''),
       ts.fare_kobo, ts.fare_verified, ts.capacity,
       ts.vehicles_available, ts.service_status, ts.status_note, ts.status_updated_at,
       ts.active, ts.created_at, ts.updated_at
FROM transport_services ts
JOIN transport_providers tp ON tp.id = ts.provider_id
JOIN stations o ON o.id = ts.origin_station_id
JOIN stations d ON d.id = ts.destination_station_id`

func (s *Server) queryTransportServices(ctx context.Context, where string, args ...any) ([]domain.TransportService, error) {
	q := transportServiceSelect
	if where != "" {
		q += " WHERE " + where
	}
	q += " ORDER BY o.name ASC, ts.category ASC, tp.name ASC"
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := time.Now()
	services := []domain.TransportService{}
	for rows.Next() {
		var svc domain.TransportService
		if err := rows.Scan(
			&svc.ID, &svc.ProviderID, &svc.ProviderName, &svc.ProviderDescription, &svc.ProviderIsDemo,
			&svc.Name, &svc.Category, &svc.OriginStationID, &svc.OriginStationName,
			&svc.DestinationStationID, &svc.DestinationStationName, &svc.RouteID,
			&svc.FareKobo, &svc.FareVerified, &svc.Capacity, &svc.VehiclesAvailable,
			&svc.ServiceStatus, &svc.StatusNote, &svc.StatusUpdatedAt, &svc.Active,
			&svc.CreatedAt, &svc.UpdatedAt,
		); err != nil {
			return nil, err
		}
		svc.Availability, svc.Freshness = domain.DeriveAvailability(
			svc.Active, svc.ServiceStatus, svc.VehiclesAvailable, svc.StatusUpdatedAt, now)
		services = append(services, svc)
	}
	return services, rows.Err()
}

func (s *Server) getTransportService(ctx context.Context, id string) (domain.TransportService, error) {
	list, err := s.queryTransportServices(ctx, "ts.id = $1", id)
	if err != nil {
		return domain.TransportService{}, err
	}
	if len(list) == 0 {
		return domain.TransportService{}, httpx.NotFound("transport service not found")
	}
	return list[0], nil
}

// --- discovery ---

func (s *Server) handleListTransportServices(w http.ResponseWriter, r *http.Request) {
	origin := strings.TrimSpace(r.URL.Query().Get("originStationId"))
	destination := strings.TrimSpace(r.URL.Query().Get("destinationStationId"))
	category := strings.TrimSpace(r.URL.Query().Get("category"))
	providerID := strings.TrimSpace(r.URL.Query().Get("providerId"))

	for name, id := range map[string]string{"originStationId": origin, "destinationStationId": destination, "providerId": providerID} {
		if id != "" && !validUUID(id) {
			httpx.Error(w, httpx.BadRequest(name+" must be a valid UUID"))
			return
		}
	}
	if category != "" && !domain.TransportCategory(category).Valid() {
		httpx.Error(w, httpx.BadRequest("unknown transport category"))
		return
	}

	services, err := s.queryTransportServices(r.Context(), `
		ts.active AND tp.active
		AND ($1 = '' OR ts.origin_station_id::text = $1)
		AND ($2 = '' OR ts.destination_station_id::text = $2)
		AND ($3 = '' OR ts.category = $3)
		AND ($4 = '' OR ts.provider_id::text = $4)`,
		origin, destination, category, providerID)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	// Students only ever see a fare that a coordinator has verified. Provider
	// management endpoints use the raw value so an operator can edit its own
	// proposed fare.
	for i := range services {
		if !services[i].FareVerified {
			services[i].FareKobo = nil
		}
	}
	w.Header().Set("Cache-Control", "private, max-age=15")
	httpx.JSON(w, http.StatusOK, map[string]any{"services": services, "generatedAt": time.Now().UTC()})
}

func (s *Server) handleListTransportProviders(w http.ResponseWriter, r *http.Request) {
	rows, err := s.pool.Query(r.Context(),
		`SELECT p.id, p.name, p.slug, p.description, p.contact_phone, p.active, p.is_demo, p.created_at, p.updated_at,
		        (SELECT count(*) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active),
		        COALESCE((SELECT array_agg(DISTINCT ts.category) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active), '{}')
		 FROM transport_providers p
		 WHERE p.active
		 ORDER BY p.name ASC`)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	defer rows.Close()

	providers := []domain.TransportProvider{}
	for rows.Next() {
		p, err := scanTransportProvider(rows)
		if err != nil {
			httpx.Error(w, err)
			return
		}
		providers = append(providers, p)
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"providers": providers})
}

// --- provider console ---

func (s *Server) handleProviderProfile(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	canManageAll := u.Role == domain.RoleCoordinator || u.Role == domain.RoleAdmin

	var linked *domain.TransportProvider
	if u.ProviderID != "" {
		p, err := s.loadTransportProvider(r.Context(), u.ProviderID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			httpx.Error(w, err)
			return
		}
		if err == nil {
			linked = &p
		}
	}

	providers := []domain.TransportProvider{}
	if canManageAll {
		rows, err := s.pool.Query(r.Context(),
			`SELECT p.id, p.name, p.slug, p.description, p.contact_phone, p.active, p.is_demo, p.created_at, p.updated_at,
			        (SELECT count(*) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active),
			        COALESCE((SELECT array_agg(DISTINCT ts.category) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active), '{}')
			 FROM transport_providers p ORDER BY p.name ASC`)
		if err != nil {
			httpx.Error(w, err)
			return
		}
		defer rows.Close()
		for rows.Next() {
			p, err := scanTransportProvider(rows)
			if err != nil {
				httpx.Error(w, err)
				return
			}
			providers = append(providers, p)
		}
	} else if linked != nil {
		providers = append(providers, *linked)
	}

	httpx.JSON(w, http.StatusOK, map[string]any{
		"provider":     linked,
		"providers":    providers,
		"canManageAll": canManageAll,
	})
}

func (s *Server) handleListProviderServices(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var services []domain.TransportService
	var err error
	if u.Role == domain.RoleCoordinator || u.Role == domain.RoleAdmin {
		// Coordinators manage every provider, including inactive ones they may
		// want to re-enable, so no provider-active filter here.
		services, err = s.queryTransportServices(r.Context(), "")
	} else if u.ProviderID != "" {
		services, err = s.queryTransportServices(r.Context(), "ts.provider_id = $1", u.ProviderID)
	} else {
		services = []domain.TransportService{}
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"services": services})
}

type createTransportProviderRequest struct {
	Name         string `json:"name"`
	Description  string `json:"description"`
	ContactPhone string `json:"contactPhone"`
}

var phonePattern = regexp.MustCompile(`^[0-9+()\-. ]{5,30}$`)

func (s *Server) handleCreateTransportProvider(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req createTransportProviderRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	name, verr := cleanText("name", req.Name, 2, 80)
	if verr != nil {
		httpx.Error(w, verr)
		return
	}
	description := strings.TrimSpace(req.Description)
	if len([]rune(description)) > 300 {
		httpx.Error(w, httpx.BadRequest("description must be at most 300 characters"))
		return
	}
	phone := strings.TrimSpace(req.ContactPhone)
	if phone != "" && !phonePattern.MatchString(phone) {
		httpx.Error(w, httpx.BadRequest("contactPhone must be 5-30 digits, spaces or + - ( ) ."))
		return
	}
	if u.Role == domain.RoleOperator && u.ProviderID != "" {
		httpx.Error(w, httpx.Conflict("your account is already linked to a transport provider"))
		return
	}

	slug := slugify(name) + "-" + mustRandomHex(3)
	var id string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO transport_providers (name, slug, description, contact_phone, created_by)
		 VALUES ($1,$2,$3,$4,$5) RETURNING id`,
		name, slug, description, phone, u.ID).Scan(&id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	// An operator who registers a provider manages it from then on.
	if u.Role == domain.RoleOperator {
		if _, err := s.pool.Exec(r.Context(), `UPDATE users SET provider_id=$1, updated_at=now() WHERE id=$2`, id, u.ID); err != nil {
			httpx.Error(w, err)
			return
		}
	}
	s.audit(r.Context(), u.ID, "transport.provider.create", "transport_provider", id, map[string]any{"name": name})
	p, err := s.loadTransportProvider(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"provider": p})
}

type updateTransportProviderRequest struct {
	Name         *string `json:"name"`
	Description  *string `json:"description"`
	ContactPhone *string `json:"contactPhone"`
	Active       *bool   `json:"active"`
}

func (s *Server) handleUpdateTransportProvider(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid provider id"))
		return
	}
	if ok, err := s.canManageProvider(r.Context(), u, id); err != nil {
		httpx.Error(w, err)
		return
	} else if !ok {
		httpx.Error(w, httpx.Forbidden("you can only manage your own transport provider"))
		return
	}

	var req updateTransportProviderRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	sets := []string{}
	args := []any{}
	add := func(column string, value any) {
		args = append(args, value)
		sets = append(sets, fmt.Sprintf("%s=$%d", column, len(args)))
	}
	if req.Name != nil {
		name, verr := cleanText("name", *req.Name, 2, 80)
		if verr != nil {
			httpx.Error(w, verr)
			return
		}
		add("name", name)
	}
	if req.Description != nil {
		desc := strings.TrimSpace(*req.Description)
		if len([]rune(desc)) > 300 {
			httpx.Error(w, httpx.BadRequest("description must be at most 300 characters"))
			return
		}
		add("description", desc)
	}
	if req.ContactPhone != nil {
		phone := strings.TrimSpace(*req.ContactPhone)
		if phone != "" && !phonePattern.MatchString(phone) {
			httpx.Error(w, httpx.BadRequest("contactPhone must be 5-30 digits, spaces or + - ( ) ."))
			return
		}
		add("contact_phone", phone)
	}
	if req.Active != nil {
		if u.Role == domain.RoleOperator {
			httpx.Error(w, httpx.Forbidden("only coordinators or admins can change a provider's active state"))
			return
		}
		add("active", *req.Active)
	}
	if len(sets) == 0 {
		httpx.Error(w, httpx.BadRequest("nothing to update"))
		return
	}
	args = append(args, id)
	_, err := s.pool.Exec(r.Context(),
		"UPDATE transport_providers SET "+strings.Join(sets, ", ")+", updated_at=now() WHERE id=$"+strconv.Itoa(len(args)), args...)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "transport.provider.update", "transport_provider", id, nil)
	p, err := s.loadTransportProvider(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"provider": p})
}

type createTransportServiceRequest struct {
	ProviderID           string `json:"providerId"`
	Name                 string `json:"name"`
	Category             string `json:"category"`
	OriginStationID      string `json:"originStationId"`
	DestinationStationID string `json:"destinationStationId"`
	RouteID              string `json:"routeId"`
	FareKobo             *int64 `json:"fareKobo"`
	Capacity             *int   `json:"capacity"`
}

func (s *Server) handleCreateProviderService(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	var req createTransportServiceRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	providerID := strings.TrimSpace(req.ProviderID)
	if u.Role == domain.RoleOperator {
		providerID = u.ProviderID
	}
	if providerID == "" {
		httpx.Error(w, httpx.BadRequest("register a transport provider before adding services"))
		return
	}
	if !validUUID(providerID) {
		httpx.Error(w, httpx.BadRequest("providerId must be a valid UUID"))
		return
	}
	if ok, err := s.canManageProvider(r.Context(), u, providerID); err != nil {
		httpx.Error(w, err)
		return
	} else if !ok {
		httpx.Error(w, httpx.Forbidden("you can only manage your own transport provider"))
		return
	}

	name, verr := cleanText("name", req.Name, 2, 80)
	if verr != nil {
		httpx.Error(w, verr)
		return
	}
	category := domain.TransportCategory(strings.TrimSpace(req.Category))
	if !category.Valid() {
		httpx.Error(w, httpx.BadRequest("category must be one of CAMPUS_BUS, TOWN_GBORO, CAB, KEKE, OTHER"))
		return
	}
	origin, destination, routeID, verr := s.validateServiceEndpoints(r.Context(), req.OriginStationID, req.DestinationStationID, req.RouteID)
	if verr != nil {
		httpx.Error(w, verr)
		return
	}
	if err := validateFare(req.FareKobo); err != nil {
		httpx.Error(w, err)
		return
	}
	if err := validateCapacity(req.Capacity); err != nil {
		httpx.Error(w, err)
		return
	}

	var id string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO transport_services
		   (provider_id, name, category, origin_station_id, destination_station_id, route_id, fare_kobo, capacity,
		    service_status, status_updated_at, status_updated_by)
		 VALUES ($1,$2,$3,$4,$5,NULLIF($6,'')::uuid,$7,$8,'UNAVAILABLE',now(),$9)
		 RETURNING id`,
		providerID, name, category, origin, destination, routeID, req.FareKobo, req.Capacity, u.ID).Scan(&id)
	if isUniqueViolation(err) {
		httpx.Error(w, httpx.Conflict("this provider already lists an active service for that route and category"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "transport.service.create", "transport_service", id, map[string]any{"name": name, "category": category})
	svc, err := s.getTransportService(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusCreated, map[string]any{"service": svc})
}

type updateTransportServiceRequest struct {
	Name                 *string `json:"name"`
	Category             *string `json:"category"`
	OriginStationID      *string `json:"originStationId"`
	DestinationStationID *string `json:"destinationStationId"`
	RouteID              *string `json:"routeId"`
	FareKobo             *int64  `json:"fareKobo"`
	ClearFare            *bool   `json:"clearFare"`
	Capacity             *int    `json:"capacity"`
	Active               *bool   `json:"active"`
	FareVerified         *bool   `json:"fareVerified"`
}

func (s *Server) handleUpdateProviderService(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid service id"))
		return
	}
	providerID, err := s.serviceProviderID(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("transport service not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if ok, err := s.canManageProvider(r.Context(), u, providerID); err != nil {
		httpx.Error(w, err)
		return
	} else if !ok {
		httpx.Error(w, httpx.Forbidden("you can only manage your own transport services"))
		return
	}

	var req updateTransportServiceRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.FareVerified != nil && *req.FareVerified && u.Role == domain.RoleOperator {
		httpx.Error(w, httpx.Forbidden("only coordinators or admins can verify a fare"))
		return
	}

	// Work out the effective endpoints first so validation sees the merged row.
	var curOrigin, curDestination, curRoute string
	if err := s.pool.QueryRow(r.Context(),
		`SELECT origin_station_id::text, destination_station_id::text, COALESCE(route_id::text,'') FROM transport_services WHERE id=$1`, id).
		Scan(&curOrigin, &curDestination, &curRoute); err != nil {
		httpx.Error(w, err)
		return
	}
	origin, destination, route := curOrigin, curDestination, curRoute
	if req.OriginStationID != nil {
		origin = *req.OriginStationID
	}
	if req.DestinationStationID != nil {
		destination = *req.DestinationStationID
	}
	if req.RouteID != nil {
		route = *req.RouteID
	}
	origin, destination, route, verr := s.validateServiceEndpoints(r.Context(), origin, destination, route)
	if verr != nil {
		httpx.Error(w, verr)
		return
	}

	sets := []string{}
	args := []any{}
	add := func(column string, value any) {
		args = append(args, value)
		sets = append(sets, fmt.Sprintf("%s=$%d", column, len(args)))
	}
	if req.Name != nil {
		name, verr := cleanText("name", *req.Name, 2, 80)
		if verr != nil {
			httpx.Error(w, verr)
			return
		}
		add("name", name)
	}
	if req.Category != nil {
		category := domain.TransportCategory(strings.TrimSpace(*req.Category))
		if !category.Valid() {
			httpx.Error(w, httpx.BadRequest("unknown transport category"))
			return
		}
		add("category", category)
	}
	if req.OriginStationID != nil {
		add("origin_station_id", origin)
	}
	if req.DestinationStationID != nil {
		add("destination_station_id", destination)
	}
	if req.RouteID != nil {
		args = append(args, route)
		sets = append(sets, fmt.Sprintf("route_id=NULLIF($%d,'')::uuid", len(args)))
	}
	fareChanged := false
	if req.ClearFare != nil && *req.ClearFare {
		add("fare_kobo", nil)
		fareChanged = true
	} else if req.FareKobo != nil {
		if err := validateFare(req.FareKobo); err != nil {
			httpx.Error(w, err)
			return
		}
		add("fare_kobo", *req.FareKobo)
		fareChanged = true
	}
	if req.Capacity != nil {
		if err := validateCapacity(req.Capacity); err != nil {
			httpx.Error(w, err)
			return
		}
		add("capacity", *req.Capacity)
	}
	if req.Active != nil {
		add("active", *req.Active)
	}
	if req.FareVerified != nil {
		if *req.FareVerified {
			if fareChanged && req.FareKobo == nil {
				httpx.Error(w, httpx.BadRequest("a fare must be set before it can be verified"))
				return
			}
			if !fareChanged {
				var fare *int64
				if err := s.pool.QueryRow(r.Context(), `SELECT fare_kobo FROM transport_services WHERE id=$1`, id).Scan(&fare); err != nil {
					httpx.Error(w, err)
					return
				}
				if fare == nil {
					httpx.Error(w, httpx.BadRequest("a fare must be set before it can be verified"))
					return
				}
			}
		}
		add("fare_verified", *req.FareVerified)
	} else if fareChanged {
		// A changed fare is no longer the value that was verified.
		sets = append(sets, "fare_verified=false")
	}
	if len(sets) == 0 {
		httpx.Error(w, httpx.BadRequest("nothing to update"))
		return
	}
	args = append(args, id)
	_, err = s.pool.Exec(r.Context(),
		"UPDATE transport_services SET "+strings.Join(sets, ", ")+", updated_at=now() WHERE id=$"+strconv.Itoa(len(args)), args...)
	if isUniqueViolation(err) {
		httpx.Error(w, httpx.Conflict("this provider already lists an active service for that route and category"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "transport.service.update", "transport_service", id, nil)
	svc, err := s.getTransportService(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"service": svc})
}

type updateTransportServiceStatusRequest struct {
	VehiclesAvailable *int    `json:"vehiclesAvailable"`
	ServiceStatus     *string `json:"serviceStatus"`
	Capacity          *int    `json:"capacity"`
	StatusNote        *string `json:"statusNote"`
}

func (s *Server) handleUpdateProviderServiceStatus(w http.ResponseWriter, r *http.Request) {
	u := currentUser(r)
	id := r.PathValue("id")
	if !validUUID(id) {
		httpx.Error(w, httpx.BadRequest("invalid service id"))
		return
	}
	providerID, err := s.serviceProviderID(r.Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		httpx.Error(w, httpx.NotFound("transport service not found"))
		return
	}
	if err != nil {
		httpx.Error(w, err)
		return
	}
	if ok, err := s.canManageProvider(r.Context(), u, providerID); err != nil {
		httpx.Error(w, err)
		return
	} else if !ok {
		httpx.Error(w, httpx.Forbidden("you can only manage your own transport services"))
		return
	}

	var req updateTransportServiceStatusRequest
	if err := httpx.Decode(r, &req); err != nil {
		httpx.Error(w, err)
		return
	}
	if req.VehiclesAvailable == nil && req.ServiceStatus == nil && req.Capacity == nil && req.StatusNote == nil {
		httpx.Error(w, httpx.BadRequest("nothing to update"))
		return
	}
	sets := []string{"status_updated_at=now()", "status_updated_by=$1", "updated_at=now()"}
	args := []any{u.ID}
	add := func(column string, value any) {
		args = append(args, value)
		sets = append(sets, fmt.Sprintf("%s=$%d", column, len(args)))
	}
	if req.VehiclesAvailable != nil {
		if *req.VehiclesAvailable < 0 || *req.VehiclesAvailable > 500 {
			httpx.Error(w, httpx.BadRequest("vehiclesAvailable must be between 0 and 500"))
			return
		}
		add("vehicles_available", *req.VehiclesAvailable)
	}
	if req.ServiceStatus != nil {
		status := domain.ServiceStatus(strings.TrimSpace(*req.ServiceStatus))
		if !status.Valid() {
			httpx.Error(w, httpx.BadRequest("serviceStatus must be AVAILABLE, LIMITED or UNAVAILABLE"))
			return
		}
		add("service_status", status)
	}
	if req.Capacity != nil {
		if err := validateCapacity(req.Capacity); err != nil {
			httpx.Error(w, err)
			return
		}
		add("capacity", *req.Capacity)
	}
	if req.StatusNote != nil {
		note := strings.TrimSpace(*req.StatusNote)
		if len([]rune(note)) > 200 {
			httpx.Error(w, httpx.BadRequest("statusNote must be at most 200 characters"))
			return
		}
		add("status_note", note)
	}
	args = append(args, id)
	if _, err := s.pool.Exec(r.Context(),
		"UPDATE transport_services SET "+strings.Join(sets, ", ")+" WHERE id=$"+strconv.Itoa(len(args)), args...); err != nil {
		httpx.Error(w, err)
		return
	}
	s.audit(r.Context(), u.ID, "transport.service.status", "transport_service", id, map[string]any{
		"vehiclesAvailable": req.VehiclesAvailable, "serviceStatus": req.ServiceStatus,
	})
	svc, err := s.getTransportService(r.Context(), id)
	if err != nil {
		httpx.Error(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, map[string]any{"service": svc})
}

// --- helpers ---

func (s *Server) loadTransportProvider(ctx context.Context, id string) (domain.TransportProvider, error) {
	var p domain.TransportProvider
	var categories []string
	err := s.pool.QueryRow(ctx,
		`SELECT p.id, p.name, p.slug, p.description, p.contact_phone, p.active, p.is_demo, p.created_at, p.updated_at,
		        (SELECT count(*) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active),
		        COALESCE((SELECT array_agg(DISTINCT ts.category) FROM transport_services ts WHERE ts.provider_id = p.id AND ts.active), '{}')
		 FROM transport_providers p WHERE p.id=$1`, id).
		Scan(&p.ID, &p.Name, &p.Slug, &p.Description, &p.ContactPhone, &p.Active, &p.IsDemo,
			&p.CreatedAt, &p.UpdatedAt, &p.ServiceCount, &categories)
	if err != nil {
		return p, err
	}
	p.Categories = toCategories(categories)
	return p, nil
}

func scanTransportProvider(rows pgx.Rows) (domain.TransportProvider, error) {
	var p domain.TransportProvider
	var categories []string
	if err := rows.Scan(&p.ID, &p.Name, &p.Slug, &p.Description, &p.ContactPhone, &p.Active, &p.IsDemo,
		&p.CreatedAt, &p.UpdatedAt, &p.ServiceCount, &categories); err != nil {
		return p, err
	}
	p.Categories = toCategories(categories)
	return p, nil
}

func toCategories(raw []string) []domain.TransportCategory {
	out := make([]domain.TransportCategory, 0, len(raw))
	for _, c := range raw {
		out = append(out, domain.TransportCategory(c))
	}
	return out
}

// canManageProvider reports whether u may edit the given provider. Operators
// are limited to the provider their account is linked to; coordinators and
// admins manage every provider.
func (s *Server) canManageProvider(ctx context.Context, u domain.User, providerID string) (bool, error) {
	switch u.Role {
	case domain.RoleCoordinator, domain.RoleAdmin:
		var exists bool
		if err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM transport_providers WHERE id=$1)`, providerID).Scan(&exists); err != nil {
			return false, err
		}
		return exists, nil
	case domain.RoleOperator:
		return u.ProviderID != "" && u.ProviderID == providerID, nil
	}
	return false, nil
}

func (s *Server) serviceProviderID(ctx context.Context, serviceID string) (string, error) {
	var providerID string
	err := s.pool.QueryRow(ctx, `SELECT provider_id::text FROM transport_services WHERE id=$1`, serviceID).Scan(&providerID)
	return providerID, err
}

// validateServiceEndpoints checks the stations (and optional route) exist and
// that a service does not go from a station to itself.
func (s *Server) validateServiceEndpoints(ctx context.Context, origin, destination, routeID string) (string, string, string, error) {
	origin = strings.TrimSpace(origin)
	destination = strings.TrimSpace(destination)
	routeID = strings.TrimSpace(routeID)
	if !validUUID(origin) || !validUUID(destination) {
		return "", "", "", httpx.BadRequest("originStationId and destinationStationId are required UUIDs")
	}
	if origin == destination {
		return "", "", "", httpx.BadRequest("origin and destination stations must differ")
	}
	var count int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM stations WHERE id = ANY($1::uuid[]) AND active`,
		[]string{origin, destination}).Scan(&count); err != nil {
		return "", "", "", err
	}
	if count != 2 {
		return "", "", "", httpx.BadRequest("origin and destination must be active stations")
	}
	if routeID != "" {
		if !validUUID(routeID) {
			return "", "", "", httpx.BadRequest("routeId must be a valid UUID")
		}
		var ro, rd string
		err := s.pool.QueryRow(ctx, `SELECT origin_station_id::text, destination_station_id::text FROM routes WHERE id=$1`, routeID).Scan(&ro, &rd)
		if errors.Is(err, pgx.ErrNoRows) {
			return "", "", "", httpx.BadRequest("route not found")
		}
		if err != nil {
			return "", "", "", err
		}
		if ro != origin || rd != destination {
			return "", "", "", httpx.BadRequest("route does not match the service origin and destination")
		}
	}
	return origin, destination, routeID, nil
}

func validateFare(fare *int64) error {
	if fare == nil {
		return nil
	}
	if *fare < 0 || *fare > 10_000_000 {
		return httpx.BadRequest("fareKobo must be between 0 and 10,000,000")
	}
	return nil
}

func validateCapacity(capacity *int) error {
	if capacity == nil {
		return nil
	}
	if *capacity < 1 || *capacity > 500 {
		return httpx.BadRequest("capacity must be between 1 and 500")
	}
	return nil
}

func cleanText(field, value string, min, max int) (string, error) {
	value = strings.TrimSpace(value)
	n := len([]rune(value))
	if n < min || n > max {
		return "", httpx.BadRequest(fmt.Sprintf("%s must be %d-%d characters", field, min, max))
	}
	return value, nil
}

func slugify(value string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(value) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		case !lastDash:
			b.WriteByte('-')
			lastDash = true
		}
	}
	out := strings.Trim(b.String(), "-")
	if out == "" {
		out = "provider"
	}
	return out
}

func mustRandomHex(n int) string {
	v, err := randomHex(n)
	if err != nil {
		return strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	return v
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}
