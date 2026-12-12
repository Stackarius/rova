package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"oauseat/api/internal/api"
	"oauseat/api/internal/config"
	"oauseat/api/internal/database"
	"oauseat/api/internal/payments"
)

func main() {
	config.LoadDotEnv("../.env", ".env", ".env.local")

	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}

	provider, err := payments.New(cfg.PaymentProvider, cfg.NovacBaseURL, cfg.NovacAPIKey, cfg.NovacWebhookIPs)
	if err != nil {
		log.Fatalf("payment provider: %v", err)
	}

	ctx := context.Background()
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	defer pool.Close()

	if err := database.Migrate(ctx, pool); err != nil {
		log.Fatalf("migrate: %v", err)
	}

	srv := api.New(pool, cfg, provider)

	// Periodic housekeeping (expired tickets, abandoned checkouts) runs
	// alongside the HTTP server and stops on shutdown.
	maintCtx, stopMaintenance := context.WithCancel(context.Background())
	defer stopMaintenance()
	go srv.RunMaintenance(maintCtx, 5*time.Minute)

	httpServer := &http.Server{
		Addr:              cfg.APIAddr,
		Handler:           srv.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		log.Printf("OAU Seat API listening on %s (payment provider: %s)", cfg.APIAddr, provider.Name())
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	log.Println("shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown error: %v", err)
	}
	log.Println("server stopped")
}
