package config

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// Config holds runtime configuration read from the environment.
type Config struct {
	DatabaseURL     string
	APIAddr         string
	CORSOrigins     []string
	JWTSecret       string
	JWTTTL          time.Duration
	TicketValidity  time.Duration
	PaymentProvider string
	NovacBaseURL    string
	NovacAPIKey     string
	NovacWebhookKey string
	PublicWebURL    string
}

// Load reads configuration from environment variables and validates required values.
func Load() (*Config, error) {
	cfg := &Config{
		DatabaseURL:     os.Getenv("DATABASE_URL"),
		APIAddr:         envOr("API_ADDR", ":8080"),
		CORSOrigins:     splitCSV(envOr("CORS_ORIGINS", "http://localhost:3000")),
		JWTSecret:       os.Getenv("JWT_SECRET"),
		PaymentProvider: envOr("PAYMENT_PROVIDER", "mock"),
		NovacBaseURL:    os.Getenv("NOVAC_BASE_URL"),
		NovacAPIKey:     os.Getenv("NOVAC_API_KEY"),
		NovacWebhookKey: os.Getenv("NOVAC_WEBHOOK_SECRET"),
		PublicWebURL:    envOr("PUBLIC_WEB_URL", "http://localhost:3000"),
	}

	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.JWTSecret == "" {
		return nil, fmt.Errorf("JWT_SECRET is required")
	}

	hours, err := strconv.Atoi(envOr("JWT_TTL_HOURS", "72"))
	if err != nil || hours <= 0 {
		return nil, fmt.Errorf("JWT_TTL_HOURS must be a positive integer")
	}
	cfg.JWTTTL = time.Duration(hours) * time.Hour

	validityHours, err := strconv.Atoi(envOr("TICKET_VALIDITY_HOURS", "24"))
	if err != nil || validityHours <= 0 {
		return nil, fmt.Errorf("TICKET_VALIDITY_HOURS must be a positive integer")
	}
	cfg.TicketValidity = time.Duration(validityHours) * time.Hour

	return cfg, nil
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// LoadDotEnv loads simple KEY=VALUE pairs from the first existing file path.
// Existing process environment variables always take precedence.
func LoadDotEnv(paths ...string) {
	for _, path := range paths {
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		scanner := bufio.NewScanner(f)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			eq := strings.Index(line, "=")
			if eq <= 0 {
				continue
			}
			key := strings.TrimSpace(line[:eq])
			val := strings.TrimSpace(line[eq+1:])
			val = strings.Trim(val, `"'`)
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, val)
			}
		}
		f.Close()
		return
	}
}
