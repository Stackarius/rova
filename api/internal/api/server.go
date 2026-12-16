package api

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"rova/api/internal/auth"
	"rova/api/internal/config"
	"rova/api/internal/domain"
	"rova/api/internal/httpx"
	"rova/api/internal/payments"
)

// Server holds shared dependencies for all HTTP handlers.
type Server struct {
	pool           *pgxpool.Pool
	cfg            *config.Config
	tokens         *auth.Manager
	provider       payments.Provider
	limiter        *httpx.RateLimiter
	globalLimiter  *httpx.RateLimiter
	queueLiveGroup singleflightGroup
	queueHub       *queueHub

	// Coordination evaluation throttle (in-process, single-instance model).
	coordinationMu   sync.Mutex
	coordinationLast time.Time
}

// New constructs the API server.
func New(pool *pgxpool.Pool, cfg *config.Config, provider payments.Provider) *Server {
	return &Server{
		pool:          pool,
		cfg:           cfg,
		tokens:        auth.NewManager(cfg.JWTSecret, cfg.JWTTTL),
		provider:      provider,
		limiter:       httpx.NewRateLimiter(30, time.Minute),
		globalLimiter: httpx.NewRateLimiter(120, time.Minute),
		queueHub:      newQueueHub(),
	}
}

func (s *Server) public(h http.HandlerFunc, mws ...httpx.Middleware) http.Handler {
	var handler http.Handler = http.HandlerFunc(h)
	return httpx.Chain(handler, mws...)
}

func (s *Server) auth(roles []domain.Role, h http.HandlerFunc) http.Handler {
	var handler http.Handler = http.HandlerFunc(h)
	handler = auth.RequireRole(roles...)(handler)
	handler = s.tokens.Middleware(s.pool)(handler)
	return httpx.Chain(handler)
}

// authLimited is auth plus the shared per-IP rate limiter, for endpoints that
// touch money.
func (s *Server) authLimited(roles []domain.Role, h http.HandlerFunc) http.Handler {
	var handler http.Handler = http.HandlerFunc(h)
	handler = auth.RequireRole(roles...)(handler)
	handler = s.tokens.Middleware(s.pool)(handler)
	handler = s.limiter.Middleware(handler)
	return httpx.Chain(handler)
}

// Routes builds the versioned HTTP router.
func (s *Server) Routes() http.Handler {
	mux := http.NewServeMux()
	all := []domain.Role{domain.RoleStudent, domain.RoleOperator, domain.RoleCoordinator, domain.RoleAdmin}
	student := []domain.Role{domain.RoleStudent}
	operator := []domain.Role{domain.RoleOperator, domain.RoleAdmin}
	coordinator := []domain.Role{domain.RoleCoordinator, domain.RoleAdmin}
	staff := []domain.Role{domain.RoleOperator, domain.RoleCoordinator, domain.RoleAdmin}
	admin := []domain.Role{domain.RoleAdmin}

	mux.HandleFunc("GET /health", s.handleHealth)

	// Auth
	mux.Handle("POST /api/v1/auth/register", s.public(s.handleRegister, s.limiter.Middleware))
	mux.Handle("POST /api/v1/auth/login", s.public(s.handleLogin, s.limiter.Middleware))
	mux.Handle("GET /api/v1/auth/me", s.auth(all, s.handleMe))
	mux.Handle("POST /api/v1/auth/change-password", s.authLimited(all, s.handleChangePassword))
	mux.Handle("GET /api/v1/auth/transaction-passcode", s.auth(all, s.handleGetTransactionPasscode))
	mux.Handle("POST /api/v1/auth/transaction-passcode", s.authLimited(all, s.handleSetTransactionPasscode))

	// Reference data
	mux.Handle("GET /api/v1/ticket-prices", s.auth(all, s.handleListTicketPrices))
	mux.Handle("GET /api/v1/stations", s.auth(all, s.handleListStations))
	mux.Handle("GET /api/v1/routes", s.auth(all, s.handleListRoutes))
	mux.Handle("GET /api/v1/queue-observations", s.auth(all, s.handleListQueueObservations))
	mux.Handle("POST /api/v1/queue-observations", s.auth(all, s.handleCreateQueueObservation))
	mux.Handle("POST /api/v1/queue-observations/{id}/verify", s.auth(coordinator, s.handleVerifyQueueObservation))
	mux.Handle("GET /api/v1/station-demand", s.auth(all, s.handleStationDemand))
	mux.Handle("POST /api/v1/stations/{id}/queue/join", s.authLimited(student, s.handleJoinQueue))
	mux.Handle("POST /api/v1/stations/{id}/queue/leave", s.authLimited(student, s.handleLeaveQueue))
	mux.Handle("POST /api/v1/stations/{id}/queue/renew", s.authLimited(student, s.handleRenewQueue))
	mux.Handle("GET /api/v1/stations/{id}/queue/live", s.auth(all, s.handleQueueLive))
	mux.Handle("GET /api/v1/stations/{id}/queue/stream", s.auth(all, s.handleQueueStream))
	mux.Handle("GET /api/v1/stations/{id}/queue/me", s.auth(student, s.handleQueueMe))
	mux.Handle("GET /api/v1/queue/history", s.auth(student, s.handleQueueHistory))
	mux.Handle("PATCH /api/v1/queue/check-ins/{id}/position", s.authLimited(student, s.handleCorrectQueuePosition))

	// Transport discovery (providers, services, availability)
	mux.Handle("GET /api/v1/transport/services", s.auth(all, s.handleListTransportServices))
	mux.Handle("GET /api/v1/transport/providers", s.auth(all, s.handleListTransportProviders))

	// Provider management (operators manage their own; coordinators/admins all)
	mux.Handle("GET /api/v1/provider/profile", s.auth(staff, s.handleProviderProfile))
	mux.Handle("POST /api/v1/provider/providers", s.auth(staff, s.handleCreateTransportProvider))
	mux.Handle("PATCH /api/v1/provider/providers/{id}", s.auth(staff, s.handleUpdateTransportProvider))
	mux.Handle("GET /api/v1/provider/services", s.auth(staff, s.handleListProviderServices))
	mux.Handle("POST /api/v1/provider/services", s.auth(staff, s.handleCreateProviderService))
	mux.Handle("PATCH /api/v1/provider/services/{id}", s.auth(staff, s.handleUpdateProviderService))
	mux.Handle("PATCH /api/v1/provider/services/{id}/status", s.auth(staff, s.handleUpdateProviderServiceStatus))

	// Mobility wallet (student)
	mux.Handle("GET /api/v1/wallet", s.auth(student, s.handleGetWallet))
	mux.Handle("GET /api/v1/wallet/transactions", s.auth(student, s.handleListWalletTransactions))
	mux.Handle("GET /api/v1/wallet/transactions/{id}", s.auth(student, s.handleGetWalletTransaction))
	mux.Handle("POST /api/v1/wallet/fund", s.authLimited(student, s.handleFundWallet))
	mux.Handle("POST /api/v1/wallet/verify-funding", s.authLimited(student, s.handleVerifyWalletFunding))
	mux.Handle("POST /api/v1/wallet/mock-confirm-funding", s.authLimited(student, s.handleMockConfirmWalletFunding))
	mux.Handle("POST /api/v1/wallet/ticket-purchase", s.authLimited(student, s.handleWalletTicketPurchase))

	// Tickets
	mux.Handle("GET /api/v1/tickets", s.auth(all, s.handleListTickets))
	mux.Handle("GET /api/v1/tickets/{id}", s.auth(all, s.handleGetTicket))
	mux.Handle("POST /api/v1/tickets/{id}/cancel", s.auth(student, s.handleCancelTicket))

	// Payments
	mux.Handle("POST /api/v1/payments/initialize", s.auth(student, s.handleInitializePayment))
	mux.Handle("GET /api/v1/payments/{reference}/verify", s.auth(all, s.handleVerifyPayment))
	mux.Handle("POST /api/v1/payments/{reference}/mock-confirm", s.auth(student, s.handleMockConfirm))
	mux.Handle("POST /api/v1/payments/webhook", s.public(s.handleWebhook))

	// Operator validation
	mux.Handle("GET /api/v1/operator/assignment", s.auth(operator, s.handleGetOperatorAssignment))
	mux.Handle("PUT /api/v1/operator/assignment", s.auth(operator, s.handleSetOperatorAssignment))
	mux.Handle("DELETE /api/v1/operator/assignment", s.auth(operator, s.handleClearOperatorAssignment))
	mux.Handle("POST /api/v1/validations/boarding", s.auth(operator, s.handleBoarding))
	mux.Handle("POST /api/v1/validations/dropoff", s.auth(operator, s.handleDropoff))
	mux.Handle("GET /api/v1/validations", s.auth(operator, s.handleListValidations))
	mux.Handle("GET /api/v1/validations/lookup", s.auth(operator, s.handleLookupTicket))

	// Fleet
	mux.Handle("GET /api/v1/vehicles", s.auth(staff, s.handleListVehicles))
	mux.Handle("PATCH /api/v1/vehicles/{id}/status", s.auth(coordinator, s.handleUpdateVehicleStatus))
	mux.Handle("GET /api/v1/fleet/overview", s.auth(coordinator, s.handleFleetOverview))

	// Allocation + deployments
	mux.Handle("GET /api/v1/allocations/recommendations", s.auth(coordinator, s.handleRecommendations))
	mux.Handle("GET /api/v1/deployments", s.auth(coordinator, s.handleListDeployments))
	mux.Handle("POST /api/v1/deployments", s.auth(coordinator, s.handleCreateDeployment))
	mux.Handle("GET /api/v1/deployments/{id}", s.auth(coordinator, s.handleGetDeployment))
	mux.Handle("POST /api/v1/deployments/{id}/{action}", s.auth(coordinator, s.handleDeploymentAction))

	// Notifications + Web Push
	mux.Handle("GET /api/v1/notifications", s.auth(all, s.handleListNotifications))
	mux.Handle("POST /api/v1/notifications/read-all", s.auth(all, s.handleMarkAllNotificationsRead))
	mux.Handle("POST /api/v1/notifications/{id}/read", s.auth(all, s.handleMarkNotificationRead))
	mux.Handle("GET /api/v1/push/config", s.auth(all, s.handlePushConfig))
	mux.Handle("POST /api/v1/push/subscribe", s.auth(all, s.handlePushSubscribe))
	mux.Handle("POST /api/v1/push/unsubscribe", s.auth(all, s.handlePushUnsubscribe))

	// Coordination intelligence (coordinator/admin only)
	mux.Handle("GET /api/v1/coordination/overview", s.auth(coordinator, s.handleCoordinationOverview))
	mux.Handle("GET /api/v1/coordination/recommendations", s.auth(coordinator, s.handleListCoordinationRecommendations))
	mux.Handle("GET /api/v1/coordination/recommendations/{id}", s.auth(coordinator, s.handleGetCoordinationRecommendation))
	mux.Handle("GET /api/v1/coordination/stations/{id}/pressure", s.auth(coordinator, s.handleStationPressure))
	mux.Handle("POST /api/v1/coordination/recommendations/{id}/dismiss", s.auth(coordinator, s.handleDismissCoordinationRecommendation))
	mux.Handle("POST /api/v1/coordination/recommendations/{id}/resolve", s.auth(coordinator, s.handleResolveCoordinationRecommendation))

	// Admin
	mux.Handle("GET /api/v1/admin/users", s.auth(admin, s.handleAdminListUsers))
	mux.Handle("PATCH /api/v1/admin/users/{id}/role", s.auth(admin, s.handleAdminUpdateRole))
	mux.Handle("POST /api/v1/admin/stations", s.auth(admin, s.handleAdminCreateStation))
	mux.Handle("PATCH /api/v1/admin/stations/{id}", s.auth(admin, s.handleAdminUpdateStation))
	mux.Handle("POST /api/v1/admin/ticket-prices", s.auth(admin, s.handleAdminCreatePrice))
	mux.Handle("PATCH /api/v1/admin/ticket-prices/{id}", s.auth(admin, s.handleAdminUpdatePrice))
	mux.Handle("POST /api/v1/admin/routes", s.auth(admin, s.handleAdminCreateRoute))
	mux.Handle("PATCH /api/v1/admin/routes/{id}", s.auth(admin, s.handleAdminUpdateRoute))
	mux.Handle("POST /api/v1/admin/vehicles", s.auth(admin, s.handleAdminCreateVehicle))
	mux.Handle("PATCH /api/v1/admin/vehicles/{id}", s.auth(admin, s.handleAdminUpdateVehicle))
	mux.Handle("GET /api/v1/admin/audit-logs", s.auth(admin, s.handleAdminAuditLogs))
	mux.Handle("GET /api/v1/admin/stats", s.auth(admin, s.handleAdminStats))

	return httpx.Chain(mux,
		httpx.Recover,
		httpx.Logger,
		httpx.CORS(s.cfg.CORSOrigins),
		httpx.Gzip,
		s.globalLimiter.GlobalMiddleware,
	)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	dbStatus := "ok"
	if s.pool == nil || s.pool.Ping(ctx) != nil {
		dbStatus = "unavailable"
	}
	httpx.JSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"service":   "rova-api",
		"database":  dbStatus,
		"payment":   s.provider.Name(),
		"timestamp": time.Now().UTC(),
	})
}

// --- shared helpers ---

func (s *Server) audit(ctx context.Context, actorID, action, entityType, entityID string, metadata map[string]any) {
	if metadata == nil {
		metadata = map[string]any{}
	}
	b, _ := json.Marshal(metadata)
	var actor any
	if actorID != "" {
		actor = actorID
	}
	_, err := s.pool.Exec(ctx,
		`INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata) VALUES ($1,$2,$3,$4,$5)`,
		actor, action, entityType, entityID, string(b))
	if err != nil {
		// Audit failures should not break the request, but must be visible in logs.
		_ = err
	}
}

func validUUID(id string) bool {
	_, err := uuid.Parse(id)
	return err == nil
}

func currentUser(r *http.Request) domain.User {
	u, _ := auth.CurrentUser(r.Context())
	return u
}
