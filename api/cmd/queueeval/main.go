// Command queueeval replays a queue event stream through the legacy estimator
// and the new queueest estimator, then compares them against ground truth.
//
// Inputs:
//   - --events events.jsonl [--truth truth.csv]
//   - --dir <folder> with one subfolder per scenario (events.jsonl + truth.csv)
//   - --db --from RFC3339 --to RFC3339 (reads queue_* tables)
//
// It writes a Markdown report and a CSV, and exits nonzero when the new
// estimator is worse than legacy on size MAE in any scenario (CI gate).
package main

import (
	"bufio"
	"context"
	"encoding/csv"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"rova/api/internal/config"
	"rova/api/internal/queueest"
)

func main() {
	eventsPath := flag.String("events", "", "events.jsonl path ('-' = stdin; empty = stdin when piped)")
	truthPath := flag.String("truth", "", "truth.csv path (default truth.csv when present)")
	dir := flag.String("dir", "", "directory of scenario subdirs, each with events.jsonl and truth.csv")
	step := flag.Duration("step", time.Minute, "sampling step")
	reportPath := flag.String("report", "report.md", "markdown report output")
	csvPath := flag.String("csv", "report.csv", "csv output")
	sweep := flag.Bool("sweep", false, "grid-search estimator params over the --dir datasets")
	dbMode := flag.Bool("db", false, "read events from the database instead of a file")
	from := flag.String("from", "", "db mode start (RFC3339)")
	to := flag.String("to", "", "db mode end (RFC3339)")
	station := flag.String("station", "", "only this station id")
	flag.Parse()

	params := queueest.DefaultParams().ApplyEnv(os.Getenv)

	if *sweep {
		datasets := loadDir(*dir)
		sweepParams(datasets, *step)
		return
	}

	var datasets []*dataset
	switch {
	case *dbMode:
		datasets = append(datasets, loadDB(*from, *to, *station))
	case *dir != "":
		datasets = loadDir(*dir)
	default:
		datasets = append(datasets, loadOne(*eventsPath, *truthPath, *station))
	}

	gateOK := true
	results := make([]scenarioResult, 0, len(datasets))
	for _, d := range datasets {
		r, s := runReplay(d, params, *step, false)
		results = append(results, scenarioResult{dataset: d, summary: s, replay: r})
		if s.truthSamples > 0 && s.newMAE > s.legacyMAE {
			gateOK = false
		}
	}
	if err := writeReport(*reportPath, *csvPath, results); err != nil {
		fmt.Fprintln(os.Stderr, "report:", err)
		os.Exit(1)
	}
	fmt.Printf("wrote %s and %s\n", *reportPath, *csvPath)
	if !gateOK {
		fmt.Fprintln(os.Stderr, "gate FAILED: new estimator is worse than legacy on size MAE in at least one scenario")
		os.Exit(1)
	}
}

// loadOne reads events from stdin or a file and truth from a CSV when present.
func loadOne(eventsPath, truthPath, station string) *dataset {
	var events []queueest.Event
	if eventsPath == "" || eventsPath == "-" {
		events = readEvents(os.Stdin)
	} else {
		f, err := os.Open(eventsPath)
		if err != nil {
			fatal("events: %v", err)
		}
		events = readEvents(f)
		f.Close()
	}
	if truthPath == "" {
		if _, err := os.Stat("truth.csv"); err == nil {
			truthPath = "truth.csv"
		}
	}
	var truth []truthPoint
	if truthPath != "" {
		truth = readTruth(truthPath)
	}
	return buildDataset("run", events, truth, station)
}

func loadDir(dir string) []*dataset {
	if dir == "" {
		fatal("--dir is required")
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		fatal("dir: %v", err)
	}
	datasets := []*dataset{}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		eventsFile := filepath.Join(dir, entry.Name(), "events.jsonl")
		f, err := os.Open(eventsFile)
		if err != nil {
			continue
		}
		events := readEvents(f)
		f.Close()
		truthFile := filepath.Join(dir, entry.Name(), "truth.csv")
		var truth []truthPoint
		if _, err := os.Stat(truthFile); err == nil {
			truth = readTruth(truthFile)
		}
		datasets = append(datasets, buildDataset(entry.Name(), events, truth, ""))
	}
	if len(datasets) == 0 {
		fatal("no scenario subdirectories with events.jsonl under %s", dir)
	}
	sort.Slice(datasets, func(i, j int) bool { return datasets[i].name < datasets[j].name })
	return datasets
}

func buildDataset(name string, events []queueest.Event, truth []truthPoint, station string) *dataset {
	filtered := events[:0]
	for _, e := range events {
		if station == "" || e.StationID == "" || e.StationID == station {
			filtered = append(filtered, e)
		}
	}
	events = filtered
	sort.SliceStable(events, func(i, j int) bool { return events[i].At.Before(events[j].At) })
	if len(events) == 0 {
		fatal("dataset %q has no events", name)
	}
	sort.Slice(truth, func(i, j int) bool { return truth[i].at.Before(truth[j].at) })
	start := events[0].At
	end := events[len(events)-1].At.Add(time.Minute)
	if len(truth) > 0 {
		if truth[0].at.Before(start) {
			start = truth[0].at
		}
		if last := truth[len(truth)-1].at.Add(time.Minute); last.After(end) {
			end = last
		}
	}
	return &dataset{name: name, events: events, truth: truth, start: start, end: end}
}

func readEvents(r io.Reader) []queueest.Event {
	events := []queueest.Event{}
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 1<<20), 1<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var e queueest.Event
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			fatal("bad event line: %v", err)
		}
		events = append(events, e)
	}
	if err := scanner.Err(); err != nil {
		fatal("read events: %v", err)
	}
	return events
}

func readTruth(path string) []truthPoint {
	f, err := os.Open(path)
	if err != nil {
		fatal("truth: %v", err)
	}
	defer f.Close()
	reader := csv.NewReader(f)
	rows, err := reader.ReadAll()
	if err != nil {
		fatal("truth csv: %v", err)
	}
	points := []truthPoint{}
	for i, row := range rows {
		if i == 0 && len(row) > 0 && strings.EqualFold(strings.TrimSpace(row[0]), "t") {
			continue
		}
		if len(row) < 2 {
			continue
		}
		at, err := time.Parse(time.RFC3339, strings.TrimSpace(row[0]))
		if err != nil {
			fatal("truth time %q: %v", row[0], err)
		}
		n, err := strconv.Atoi(strings.TrimSpace(row[1]))
		if err != nil {
			fatal("truth value %q: %v", row[1], err)
		}
		points = append(points, truthPoint{at: at, n: n})
	}
	return points
}

// loadDB turns the queue_* tables into the same event stream and uses verified
// staff observations as sparse ground truth.
func loadDB(from, to, station string) *dataset {
	config.LoadDotEnv("../../.env", "../.env", ".env")
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		fatal("DATABASE_URL is required for --db")
	}
	start, err := time.Parse(time.RFC3339, from)
	if err != nil {
		fatal("--from must be RFC3339: %v", err)
	}
	end, err := time.Parse(time.RFC3339, to)
	if err != nil {
		fatal("--to must be RFC3339: %v", err)
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		fatal("db: %v", err)
	}
	defer pool.Close()

	rows, err := pool.Query(ctx,
		`SELECT created_at, event_type, station_id::text, COALESCE(user_id::text,''), COALESCE(check_in_id::text,''),
		        COALESCE(previous_position,0), COALESCE(new_position,0)
		   FROM queue_position_events
		  WHERE created_at >= $1 AND created_at <= $2
		  ORDER BY created_at`, start, end)
	if err != nil {
		fatal("db events: %v", err)
	}
	events := []queueest.Event{}
	for rows.Next() {
		var e queueest.Event
		if err := rows.Scan(&e.At, &e.Type, &e.StationID, &e.UserID, &e.CheckInID, &e.PrevPosition, &e.Position); err != nil {
			fatal("db scan: %v", err)
		}
		events = append(events, e)
	}
	rows.Close()

	obsRows, err := pool.Query(ctx,
		`SELECT observed_at, station_id::text, queue_size, source, verification_status
		   FROM queue_observations
		  WHERE observed_at >= $1 AND observed_at <= $2
		  ORDER BY observed_at`, start, end)
	if err != nil {
		fatal("db observations: %v", err)
	}
	truth := []truthPoint{}
	for obsRows.Next() {
		var at time.Time
		var stationID, source, verification string
		var size int
		if err := obsRows.Scan(&at, &stationID, &size, &source, &verification); err != nil {
			fatal("db obs scan: %v", err)
		}
		events = append(events, queueest.Event{
			At: at, Type: queueest.EventObserved, StationID: stationID,
			Source: source, QueueSize: size, Verified: verification == "VERIFIED",
		})
		if verification == "VERIFIED" {
			truth = append(truth, truthPoint{at: at, n: size})
		}
	}
	obsRows.Close()
	return buildDataset("db", events, truth, station)
}

func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}
