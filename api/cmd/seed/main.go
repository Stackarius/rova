package main

import (
	"context"
	"fmt"
	"log"

	"github.com/jackc/pgx/v5/pgxpool"

	"rova/api/internal/auth"
	"rova/api/internal/config"
	"rova/api/internal/database"
)

// This seeder inserts clearly-labelled DEMONSTRATION data. It is idempotent and
// safe to re-run. None of this represents verified live ROVA transport data.

type stationSeed struct {
	Code, Name, Description string
}

func main() {
	config.LoadDotEnv("../.env", ".env")
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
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

	// Strip the older demonstration markers from rows seeded by previous runs.
	mustExec(ctx, pool, `UPDATE stations SET description = replace(description, '[DEMO] ', '') WHERE description LIKE '[DEMO]%'`)
	mustExec(ctx, pool, `UPDATE routes SET name = replace(name, '[DEMO] ', '') WHERE name LIKE '[DEMO]%'`)
	mustExec(ctx, pool, `UPDATE ticket_prices SET name = replace(name, ' (Demo)', ''),
		description = replace(description, '[DEMO] ', '') WHERE name LIKE '% (Demo)' OR description LIKE '[DEMO]%'`)
	mustExec(ctx, pool, `UPDATE queue_observations SET notes = replace(notes, '[DEMO] ', '') WHERE notes LIKE '[DEMO]%'`)

	stations := []stationSeed{
		{"MAIN-GATE", "Main Gate", "Main campus entrance pickup point."},
		{"AWOLOWO", "Awolowo Hall", "Undergraduate hall of residence."},
		{"MOZAMBIQUE", "Mozambique Hall", "Female hall of residence."},
		{"ANGOLA", "Angola Hall", "Hall of residence pickup point."},
		{"FAJUYI", "Fajuyi Hall", "Hall of residence pickup point."},
		{"AFRICA", "Africa Hall", "Hall of residence pickup point."},
		{"LIBRARY", "Hezekiah Oluwasanmi Library", "Academic core pickup point."},
		{"SUB", "Student Union Building (SUB)", "Student activity hub."},
		{"SPORTS", "Sports Complex", "Sports complex pickup point."},
		{"NEWBUKA", "New Buka", "Food court area."},
		{"EDE-ROAD", "Ede Road Gate", "Ede Road campus gate."},
		{"WHITE-HOUSE", "White House", "Central administrative area."},
	}
	for _, s := range stations {
		mustExec(ctx, pool,
			`INSERT INTO stations (code, name, description) VALUES ($1,$2,$3)
			 ON CONFLICT (code) DO NOTHING`, s.Code, s.Name, s.Description)
	}

	// Routes (demonstration).
	routePairs := [][2]string{
		{"MAIN-GATE", "AWOLOWO"},
		{"MAIN-GATE", "ANGOLA"},
		{"EDE-ROAD", "SPORTS"},
		{"SUB", "LIBRARY"},
	}
	for _, rp := range routePairs {
		from, to := stationID(ctx, pool, rp[0]), stationID(ctx, pool, rp[1])
		var exists bool
		_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM routes WHERE origin_station_id=$1 AND destination_station_id=$2)`, from, to).Scan(&exists)
		if !exists {
			mustExec(ctx, pool, `INSERT INTO routes (name, origin_station_id, destination_station_id) VALUES ($1,$2,$3)`,
				fmt.Sprintf("%s to %s", rp[0], rp[1]), from, to)
		}
	}

	// Ticket prices (clearly labelled demonstration values, editable by admin).
	prices := []struct {
		Name, Desc string
		Amount     int64
	}{
		{"Campus Shuttle", "Single campus shuttle trip.", 15000},
		{"Long Route", "Cross-campus trip.", 25000},
	}
	for _, p := range prices {
		var exists bool
		_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM ticket_prices WHERE name=$1)`, p.Name).Scan(&exists)
		if !exists {
			mustExec(ctx, pool, `INSERT INTO ticket_prices (name, description, amount_kobo) VALUES ($1,$2,$3)`,
				p.Name, p.Desc, p.Amount)
		}
	}

	// Demo accounts. Public registration can only create students; these are seeded demo roles.
	users := []struct {
		Name, Email, Password, Role, StudentID string
	}{
		{"Ada Obi", "student@rova.demo", "Student123!", "STUDENT", "OAU/2021/0001"},
		{"Tunde Bakare", "operator@rova.demo", "Operator123!", "OPERATOR", ""},
		{"Ngozi Eze", "coordinator@rova.demo", "Coordinator123!", "COORDINATOR", ""},
		{"System Admin", "admin@rova.demo", "Admin123!", "ADMIN", ""},
	}
	for _, u := range users {
		hash, err := auth.HashPassword(u.Password)
		if err != nil {
			log.Fatalf("hash: %v", err)
		}
		mustExec(ctx, pool,
			`INSERT INTO users (name, email, password_hash, role, student_id)
			 VALUES ($1,$2,$3,$4,NULLIF($5,''))
			 ON CONFLICT (email) DO NOTHING`,
			u.Name, u.Email, hash, u.Role, u.StudentID)
	}

	// Demo buses, each with a permanent home and a current station.
	vehicles := []struct {
		Reg, Home string
		Capacity  int
	}{
		{"ROVA-BUS-01", "MAIN-GATE", 18},
		{"ROVA-BUS-02", "MAIN-GATE", 18},
		{"ROVA-BUS-03", "AWOLOWO", 18},
		{"ROVA-BUS-04", "ANGOLA", 18},
		{"ROVA-BUS-05", "EDE-ROAD", 18},
		{"ROVA-BUS-06", "EDE-ROAD", 18},
	}
	for _, v := range vehicles {
		home := stationID(ctx, pool, v.Home)
		mustExec(ctx, pool,
			`INSERT INTO vehicles (registration_number, capacity, home_station_id, current_station_id, status, last_activity_at)
			 VALUES ($1,$2,$3,$3,'AT_HOME_STATION',now())
			 ON CONFLICT (registration_number) DO NOTHING`,
			v.Reg, v.Capacity, home)
	}

	// Demonstration transport providers and services. These are clearly
	// labelled demo entries - no real partnership, fare or availability is
	// implied. One status is deliberately stale to exercise the freshness UI.
	type serviceSeed struct {
		Name       string
		Category   string
		From, To   string
		FareKobo   *int64
		FareOK     bool
		Capacity   int
		Vehicles   int
		Status     string
		UpdatedAgo int // minutes
		StatusNote string
	}
	fare := func(v int64) *int64 { return &v }
	providerSeeds := []struct {
		Slug, Name, Description, Phone string
		Services                       []serviceSeed
	}{
		{
			Slug: "campus-shuttle-demo", Name: "Campus Shuttle (Demo)",
			Description: "Demonstration campus bus service.",
			Phone:       "000 0000 0000",
			Services: []serviceSeed{
				{"Campus Gate to Awolowo", "CAMPUS_BUS", "MAIN-GATE", "AWOLOWO", fare(15000), true, 18, 4, "AVAILABLE", 2, "Buses loading at the gate."},
				{"SUB to Library", "CAMPUS_BUS", "SUB", "LIBRARY", fare(10000), true, 18, 2, "AVAILABLE", 6, ""},
			},
		},
		{
			Slug: "town-gboro-demo", Name: "Town-Gboro Transit (Demo)",
			Description: "Demonstration Town-Gboro shuttle.",
			Phone:       "000 0000 0001",
			Services: []serviceSeed{
				{"Main Gate to Ede Road", "TOWN_GBORO", "MAIN-GATE", "EDE-ROAD", fare(25000), true, 14, 1, "LIMITED", 8, "One bus in rotation."},
				{"Ede Road to Sports Complex", "TOWN_GBORO", "EDE-ROAD", "SPORTS", fare(20000), false, 14, 2, "AVAILABLE", 20, ""},
			},
		},
		{
			Slug: "campus-cabs-demo", Name: "Campus Cabs Co-op (Demo)",
			Description: "Demonstration cab and keke cooperative.",
			Phone:       "000 0000 0002",
			Services: []serviceSeed{
				{"Gate to SUB by cab", "CAB", "MAIN-GATE", "SUB", nil, false, 4, 3, "AVAILABLE", 4, "Cabs waiting."},
				{"Awolowo to Sports by keke", "KEKE", "AWOLOWO", "SPORTS", nil, false, 3, 2, "AVAILABLE", 120, "Status not confirmed recently."},
			},
		},
	}
	for _, p := range providerSeeds {
		mustExec(ctx, pool,
			`INSERT INTO transport_providers (name, slug, description, contact_phone, is_demo)
			 VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (slug) DO NOTHING`,
			p.Name, p.Slug, p.Description, p.Phone)
		pid := providerID(ctx, pool, p.Slug)
		for _, svc := range p.Services {
			from, to := stationID(ctx, pool, svc.From), stationID(ctx, pool, svc.To)
			var exists bool
			_ = pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM transport_services
				WHERE provider_id=$1 AND origin_station_id=$2 AND destination_station_id=$3 AND category=$4 AND active)`,
				pid, from, to, svc.Category).Scan(&exists)
			if exists {
				continue
			}
			mustExec(ctx, pool,
				`INSERT INTO transport_services
				   (provider_id, name, category, origin_station_id, destination_station_id, fare_kobo, fare_verified,
				    capacity, vehicles_available, service_status, status_note, status_updated_at)
				 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now() - ($12 || ' minutes')::interval)`,
				pid, svc.Name, svc.Category, from, to, svc.FareKobo, svc.FareOK,
				svc.Capacity, svc.Vehicles, svc.Status, svc.StatusNote, fmt.Sprintf("%d", svc.UpdatedAgo))
		}
	}
	// The demo operator manages the first demonstration provider.
	mustExec(ctx, pool, `UPDATE users SET provider_id=(SELECT id FROM transport_providers WHERE slug='campus-shuttle-demo')
		WHERE email='operator@rova.demo' AND provider_id IS NULL`)

	// Demo queue observations (only if none exist yet, to remain idempotent).
	var obsCount int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM queue_observations`).Scan(&obsCount)
	if obsCount == 0 {
		type obs struct {
			Station string
			Size    int
			AgeMin  int
			Notes   string
		}
		seedObs := []obs{
			{"MAIN-GATE", 24, 3, "Student-reported queue at Main Gate."},
			{"ANGOLA", 32, 8, "Operator-reported queue at Angola Hall."},
			{"AWOLOWO", 18, 2, "[DEMO] Coordinator-verified queue at Awolowo Hall."},
			{"EDE-ROAD", 6, 20, "[DEMO] Stale observation at Ede Road Gate."},
		}
		reporter := userID(ctx, pool, "student@rova.demo")
		for _, o := range seedObs {
			stid := stationID(ctx, pool, o.Station)
			mustExec(ctx, pool,
				`INSERT INTO queue_observations (station_id, queue_size, source, reporter_id, verification_status, notes, observed_at)
				 VALUES ($1,$2,'STUDENT',$3,'UNVERIFIED',$4,now() - ($5 || ' minutes')::interval)`,
				stid, o.Size, reporter, o.Notes, fmt.Sprintf("%d", o.AgeMin))
		}
	}

	// One historical completed deployment so the activity history is not empty.
	var depCount int
	_ = pool.QueryRow(ctx, `SELECT COUNT(*) FROM deployments`).Scan(&depCount)
	if depCount == 0 {
		coord := userID(ctx, pool, "coordinator@rova.demo")
		vehicle := vehicleID(ctx, pool, "ROVA-BUS-05")
		from := stationID(ctx, pool, "EDE-ROAD")
		to := stationID(ctx, pool, "SPORTS")
		var depID string
		err := pool.QueryRow(ctx,
			`INSERT INTO deployments (vehicle_id, from_station_id, to_station_id, status, reason, proposed_by, approved_by, dispatched_at, arrived_at, returning_at, completed_at)
			 VALUES ($1,$2,$3,'COMPLETED',$4,$5,$5, now()-interval '2 hours', now()-interval '95 minutes', now()-interval '40 minutes', now()-interval '20 minutes')
			 RETURNING id`,
			vehicle, from, to, "[DEMO] Historical transfer for activity history.", coord).Scan(&depID)
		if err == nil {
			mustExec(context.Background(), pool,
				`INSERT INTO deployment_events (deployment_id, event_type, actor_id, notes) VALUES ($1,'PROPOSED',$2,'[DEMO] Historical transfer')`, depID, coord)
		}
	}

	fmt.Println("Seed complete. Demonstration accounts (demo only, not production credentials):")
	fmt.Println("  Student     student@rova.demo     / Student123!")
	fmt.Println("  Operator    operator@rova.demo    / Operator123!")
	fmt.Println("  Coordinator coordinator@rova.demo / Coordinator123!")
	fmt.Println("  Admin       admin@rova.demo       / Admin123!")
	fmt.Println("All buses, prices, queues and deployments are labelled demonstration data.")
}

func mustExec(ctx context.Context, pool *pgxpool.Pool, sql string, args ...any) {
	if _, err := pool.Exec(ctx, sql, args...); err != nil {
		log.Fatalf("seed exec failed: %v\nSQL: %s", err, sql)
	}
}

func stationID(ctx context.Context, pool *pgxpool.Pool, code string) string {
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM stations WHERE code=$1`, code).Scan(&id); err != nil {
		log.Fatalf("station %s: %v", code, err)
	}
	return id
}

func userID(ctx context.Context, pool *pgxpool.Pool, email string) string {
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM users WHERE email=$1`, email).Scan(&id); err != nil {
		log.Fatalf("user %s: %v", email, err)
	}
	return id
}

func vehicleID(ctx context.Context, pool *pgxpool.Pool, reg string) string {
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM vehicles WHERE registration_number=$1`, reg).Scan(&id); err != nil {
		log.Fatalf("vehicle %s: %v", reg, err)
	}
	return id
}

func providerID(ctx context.Context, pool *pgxpool.Pool, slug string) string {
	var id string
	if err := pool.QueryRow(ctx, `SELECT id FROM transport_providers WHERE slug=$1`, slug).Scan(&id); err != nil {
		log.Fatalf("provider %s: %v", slug, err)
	}
	return id
}
