// Command queuesim generates a synthetic queue world and emits a replayable
// event stream. It is seeded and deterministic: the same flags always produce
// the same events and truth.
//
// Output:
//   - events.jsonl (stdout or --events-out): the same event schema the harness
//     replays (JOINED, RENEWED, LEFT, BOARDED, EXPIRED, POSITION_CORRECTED,
//     OBSERVATION). JOINED events also carry harness-only ground truth.
//   - truth.csv (--out dir): per-minute ground-truth line size N(t).
package main

import (
	"bufio"
	"encoding/csv"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"math/rand"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"time"

	"rova/api/internal/queueest"
)

type rider struct {
	id         string
	checkInID  string
	userID     string
	adopted    bool
	ghost      bool
	joinedAt   time.Time
	ghostAt    time.Time
	claimedPos int
}

type world struct {
	rng        *rand.Rand
	start      time.Time
	stationID  string
	capacity   int
	headwayMin float64
	adoption   float64
	validate   bool
	ghostProb  float64
	scenario   string
	duration   int // minutes

	line       []*rider
	events     []queueest.Event
	truth      []int
	nextCheck  int
	nextBusAt  time.Time
	nextStaff  time.Time
	nextStud   time.Time
	studentBia map[string]float64
}

func main() {
	seed := flag.Int64("seed", 1, "RNG seed")
	scenario := flag.String("scenario", "steady", "steady|rush_surge|bus_breakdown|stale_reports|ghost_checkins|all")
	adoption := flag.Float64("adoption", 0.3, "fraction of riders that check in on the app")
	validateAll := flag.Bool("validate-all", false, "operator validates every rider (true) or only app riders")
	duration := flag.Int("duration", 120, "simulated minutes")
	capacity := flag.Int("capacity", 40, "bus capacity")
	headway := flag.Float64("headway", 10, "mean bus headway in minutes")
	outDir := flag.String("out", ".", "directory for truth.csv")
	eventsOut := flag.String("events-out", "", "events file (default stdout)")
	station := flag.String("station", "sim-station", "station id used in events")
	flag.Parse()

	scenarios := []string{*scenario}
	if *scenario == "all" {
		scenarios = []string{"steady", "rush_surge", "bus_breakdown", "stale_reports", "ghost_checkins"}
	}
	for _, sc := range scenarios {
		w := &world{
			rng:        rand.New(rand.NewSource(*seed)),
			start:      time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC), // Monday 08:00
			stationID:  *station,
			capacity:   *capacity,
			headwayMin: *headway,
			adoption:   *adoption,
			validate:   *validateAll,
			scenario:   sc,
			duration:   *duration,
			nextBusAt:  time.Date(2026, 1, 5, 8, 0, 0, 0, time.UTC).Add(2 * time.Minute),
			nextStaff:  time.Date(2026, 1, 5, 8, 10, 0, 0, time.UTC),
			nextStud:   time.Date(2026, 1, 5, 8, 6, 0, 0, time.UTC),
			studentBia: map[string]float64{"stu-1": 2, "stu-2": -2, "stu-3": 0.5, "stu-4": -0.5, "stu-5": 1},
		}
		if sc == "ghost_checkins" {
			w.ghostProb = 0.2
		}
		w.run()

		dir := *outDir
		if len(scenarios) > 1 {
			dir = filepath.Join(*outDir, sc)
		}
		if err := os.MkdirAll(dir, 0o755); err != nil {
			fmt.Fprintln(os.Stderr, "mkdir:", err)
			os.Exit(1)
		}
		if err := w.writeTruth(filepath.Join(dir, "truth.csv")); err != nil {
			fmt.Fprintln(os.Stderr, "truth:", err)
			os.Exit(1)
		}
		eventsPath := *eventsOut
		if eventsPath == "" && len(scenarios) > 1 {
			eventsPath = filepath.Join(dir, "events.jsonl")
		}
		if err := w.writeEvents(eventsPath); err != nil {
			fmt.Fprintln(os.Stderr, "events:", err)
			os.Exit(1)
		}
		fmt.Fprintf(os.Stderr, "scenario %s: %d events, truth %d rows\n", sc, len(w.events), len(w.truth))
	}
}

func (w *world) run() {
	for minute := 0; minute < w.duration; minute++ {
		now := w.start.Add(time.Duration(minute) * time.Minute)

		w.arrivals(now, minute)
		w.silentGhosts(now)
		w.abandon(now)
		w.buses(now, minute)
		w.observations(now, minute)
		w.truth = append(w.truth, len(w.line))
	}
	sort.SliceStable(w.events, func(i, j int) bool { return w.events[i].At.Before(w.events[j].At) })
}

// lambdaPerMin is the true arrival rate: base * hour-of-day profile * scenario.
func (w *world) lambdaPerMin(minute int) float64 {
	h := w.start.Add(time.Duration(minute) * time.Minute).Hour()
	base := 2.2 * hourFactor(h)
	switch w.scenario {
	case "rush_surge":
		if minute >= 40 && minute < 60 {
			base *= 3
		}
	}
	return base
}

func hourFactor(h int) float64 {
	switch {
	case h >= 7 && h < 10:
		return 1.6
	case h >= 10 && h < 16:
		return 1.0
	case h >= 16 && h < 19:
		return 1.5
	case h >= 19 && h < 22:
		return 0.8
	default:
		return 0.4
	}
}

func (w *world) arrivals(now time.Time, minute int) {
	n := poisson(w.rng, w.lambdaPerMin(minute))
	for i := 0; i < n; i++ {
		w.nextCheck++
		r := &rider{id: fmt.Sprintf("r-%05d", w.nextCheck)}
		r.adopted = w.rng.Float64() < w.adoption
		r.joinedAt = now
		if r.adopted {
			r.checkInID = fmt.Sprintf("ci-%05d", w.nextCheck)
			r.userID = fmt.Sprintf("u-%05d", w.nextCheck)
			r.claimedPos = int(math.Max(1, math.Round(float64(len(w.line)+1)+w.rng.NormFloat64()*2)))
			if w.rng.Float64() < w.ghostProb {
				r.ghost = true
				r.ghostAt = now.Add(time.Duration(5+w.rng.Intn(10)) * time.Minute)
			}
			w.events = append(w.events, queueest.Event{
				At: now, Type: queueest.EventJoined, StationID: w.stationID,
				CheckInID: r.checkInID, UserID: r.userID,
				Position: r.claimedPos, TruthAhead: len(w.line),
			})
		}
		w.line = append(w.line, r)
	}
}

// silentGhosts removes ghost riders from the physical line without any event:
// their check-in stays ACTIVE forever, which is exactly the failure mode the
// estimator must survive.
func (w *world) silentGhosts(now time.Time) {
	kept := w.line[:0]
	for _, r := range w.line {
		if r.ghost && !now.Before(r.ghostAt) {
			continue
		}
		kept = append(kept, r)
	}
	w.line = kept
}

func (w *world) abandon(now time.Time) {
	kept := w.line[:0]
	for _, r := range w.line {
		if r.ghost || w.rng.Float64() >= 0.005 {
			kept = append(kept, r)
			continue
		}
		if r.adopted {
			w.events = append(w.events, queueest.Event{
				At: now, Type: queueest.EventLeft, StationID: w.stationID,
				CheckInID: r.checkInID, UserID: r.userID,
			})
		}
	}
	w.line = kept
}

func (w *world) buses(now time.Time, minute int) {
	breakdown := w.scenario == "bus_breakdown" && minute >= 40 && minute < 70
	if breakdown {
		if !now.Before(w.nextBusAt) {
			w.nextBusAt = now.Add(time.Minute)
		}
		return
	}
	if now.Before(w.nextBusAt) {
		return
	}
	load := int(math.Round(float64(w.capacity) * (0.6 + w.rng.Float64()*0.4)))
	boarded := 0
	for len(w.line) > 0 && boarded < load {
		r := w.line[0]
		w.line = w.line[1:]
		boarded++
		if r.adopted {
			w.events = append(w.events, queueest.Event{
				At: now, Type: queueest.EventBoarded, StationID: w.stationID,
				CheckInID: r.checkInID, UserID: r.userID,
			})
		} else if w.validate {
			w.events = append(w.events, queueest.Event{
				At: now, Type: queueest.EventBoarded, StationID: w.stationID,
				CheckInID: fmt.Sprintf("op-%05d", w.nextCheck), UserID: "operator",
			})
		}
	}
	w.nextBusAt = now.Add(time.Duration(math.Max(2, w.rng.ExpFloat64()*w.headwayMin) * float64(time.Minute)))
}

func (w *world) observations(now time.Time, minute int) {
	suppressed := w.scenario == "stale_reports" && minute >= 40 && minute < 65

	if !suppressed && !now.Before(w.nextStaff) {
		z := math.Max(0, math.Round(float64(len(w.line))+w.rng.NormFloat64()*1.5))
		w.events = append(w.events, queueest.Event{
			At: now, Type: queueest.EventObserved, StationID: w.stationID,
			Source: "STAFF", QueueSize: int(z), Verified: true,
		})
		w.nextStaff = now.Add(time.Duration(10+w.rng.Intn(6)) * time.Minute)
	}
	if !suppressed && !now.Before(w.nextStud) {
		ids := []string{"stu-1", "stu-2", "stu-3", "stu-4", "stu-5"}
		id := ids[w.rng.Intn(len(ids))]
		z := math.Max(0, math.Round(float64(len(w.line))+w.rng.NormFloat64()*5+w.studentBia[id]))
		w.events = append(w.events, queueest.Event{
			At: now, Type: queueest.EventObserved, StationID: w.stationID,
			Source: "STUDENT", UserID: id, QueueSize: int(z), Verified: false,
		})
		w.nextStud = now.Add(time.Duration(5+w.rng.Intn(5)) * time.Minute)
	}
}

func (w *world) writeTruth(path string) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	cw := csv.NewWriter(f)
	defer cw.Flush()
	if err := cw.Write([]string{"t", "N"}); err != nil {
		return err
	}
	for i, n := range w.truth {
		at := w.start.Add(time.Duration(i) * time.Minute).Format(time.RFC3339)
		if err := cw.Write([]string{at, strconv.Itoa(n)}); err != nil {
			return err
		}
	}
	return cw.Error()
}

func (w *world) writeEvents(path string) error {
	var out *os.File
	if path == "" {
		out = os.Stdout
	} else {
		f, err := os.Create(path)
		if err != nil {
			return err
		}
		defer f.Close()
		out = f
	}
	bw := bufio.NewWriter(out)
	defer bw.Flush()
	enc := json.NewEncoder(bw)
	for _, e := range w.events {
		if err := enc.Encode(e); err != nil {
			return err
		}
	}
	return bw.Flush()
}

func poisson(rng *rand.Rand, lambda float64) int {
	if lambda <= 0 {
		return 0
	}
	l := math.Exp(-lambda)
	k := 0
	p := 1.0
	for {
		k++
		p *= rng.Float64()
		if p <= l || k > 200 {
			return k - 1
		}
	}
}
