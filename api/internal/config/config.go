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
	// NovacWebhookIPs are the source addresses allowed to call the webhook.
	NovacWebhookIPs    []string
	PublicWebURL       string
	QueueCheckInTTL    time.Duration
	QueueSpacingMetres float64
	// QueueBaselineBoardings is the expected boardings per hour used when
	// calibrating queue spacing from observed throughput.
	QueueBaselineBoardings float64
	// Wallet funding bounds, in kobo.
	WalletMinFundingKobo int64
	WalletMaxFundingKobo int64
	// Web Push (VAPID). Push is disabled unless both keys are set.
	VAPIDPublicKey  string
	VAPIDPrivateKey string
	VAPIDSubject    string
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
		NovacWebhookIPs: splitCSV(envOr("NOVAC_WEBHOOK_IPS", "18.233.137.110")),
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

	// 0 means tickets never expire on a timer: they are consumed by use.
	validityHours, err := strconv.Atoi(envOr("TICKET_VALIDITY_HOURS", "0"))
	if err != nil || validityHours < 0 {
		return nil, fmt.Errorf("TICKET_VALIDITY_HOURS must be zero (no time expiry) or a positive integer")
	}
	cfg.TicketValidity = time.Duration(validityHours) * time.Hour

	queueTTLMinutes, err := strconv.Atoi(envOr("QUEUE_CHECKIN_TTL_MINUTES", "30"))
	if err != nil || queueTTLMinutes <= 0 {
		return nil, fmt.Errorf("QUEUE_CHECKIN_TTL_MINUTES must be a positive integer")
	}
	cfg.QueueCheckInTTL = time.Duration(queueTTLMinutes) * time.Minute

	spacing, err := strconv.ParseFloat(envOr("QUEUE_SPACING_METRES", "0.8"), 64)
	if err != nil || spacing <= 0 {
		return nil, fmt.Errorf("QUEUE_SPACING_METRES must be positive")
	}
	cfg.QueueSpacingMetres = spacing

	baseline, err := strconv.ParseFloat(envOr("QUEUE_BASELINE_BOARDINGS_PER_HOUR", "40"), 64)
	if err != nil || baseline <= 0 {
		return nil, fmt.Errorf("QUEUE_BASELINE_BOARDINGS_PER_HOUR must be positive")
	}
	cfg.QueueBaselineBoardings = baseline

	minFunding, err := strconv.ParseInt(envOr("WALLET_MIN_FUNDING_KOBO", "10000"), 10, 64)
	if err != nil || minFunding <= 0 {
		return nil, fmt.Errorf("WALLET_MIN_FUNDING_KOBO must be a positive integer")
	}
	maxFunding, err := strconv.ParseInt(envOr("WALLET_MAX_FUNDING_KOBO", "5000000"), 10, 64)
	if err != nil || maxFunding < minFunding {
		return nil, fmt.Errorf("WALLET_MAX_FUNDING_KOBO must be an integer >= WALLET_MIN_FUNDING_KOBO")
	}
	cfg.WalletMinFundingKobo = minFunding
	cfg.WalletMaxFundingKobo = maxFunding

	cfg.VAPIDPublicKey = os.Getenv("VAPID_PUBLIC_KEY")
	cfg.VAPIDPrivateKey = os.Getenv("VAPID_PRIVATE_KEY")
	cfg.VAPIDSubject = envOr("VAPID_SUBJECT", "mailto:ops@rova.example")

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
