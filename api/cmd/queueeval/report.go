package main

import (
	"fmt"
	"math"
	"os"
	"sort"
	"strings"
	"time"
)

type scenarioResult struct {
	dataset *dataset
	summary summary
	replay  *replay
}

// writeReport renders the Markdown + CSV comparison.
func writeReport(mdPath, csvPath string, results []scenarioResult) error {
	var b strings.Builder
	b.WriteString("# Queue estimator evaluation\n\n")
	b.WriteString("Legacy = `max(observed, max sort key, active check-ins)`. New = Kalman estimator (`internal/queueest`).\n")
	b.WriteString("Truth comes from the simulator (or verified staff counts in DB mode).\n\n")

	type csvRow struct {
		scenario, metric string
		legacy, new      float64
	}
	csvRows := []csvRow{}

	for _, res := range results {
		s := res.summary
		d := res.dataset
		fmt.Fprintf(&b, "## %s\n\n", d.name)
		b.WriteString("| metric | legacy | new | better |\n|---|---|---|---|\n")
		row := func(name string, l, n float64, unit string, lowerIsBetter bool) {
			better := "-"
			if lowerIsBetter && s.truthSamples > 0 {
				if n < l {
					better = fmt.Sprintf("new (%.0f%%)", 100*(l-n)/math.Max(1e-9, l))
				} else if l < n {
					better = fmt.Sprintf("legacy (%.0f%%)", 100*(n-l)/math.Max(1e-9, n))
				} else {
					better = "tie"
				}
			}
			fmt.Fprintf(&b, "| %s | %s%s | %s%s | %s |\n", name, fmtNum(l), unit, fmtNum(n), unit, better)
		}
		row("Size MAE (riders)", s.legacyMAE, s.newMAE, "", true)
		row("Size MAPE (%)", s.legacyMAPE, s.newMAPE, "%", true)
		b.WriteString("| 80% interval coverage | - | " + fmtPct(s.coverage) + " | target 75-85% |\n")
		b.WriteString("| Mean interval width | - | " + fmtNum(s.width) + " | |\n")
		if s.waitN > 0 {
			row(fmt.Sprintf("Wait MAE (min, n=%d)", s.waitN), s.waitLegacyMAE, s.waitNewMAE, "", true)
			b.WriteString("| Wait 80% coverage | " + fmtPct(s.waitCovLegacy) + " | " + fmtPct(s.waitCovNew) + " | |\n")
			row(fmt.Sprintf("Position MAE (riders, n=%d)", s.posN), s.posLegacyMAE, s.posNewMAE, "", true)
		}

		if len(s.stale) > 0 {
			b.WriteString("\nStaleness (size MAE by observation age):\n\n| age | legacy | new | samples |\n|---|---|---|---|\n")
			keys := make([]string, 0, len(s.stale))
			for k := range s.stale {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				st := s.stale[k]
				fmt.Fprintf(&b, "| %s min | %s | %s | %d |\n", k, fmtNum(st.legacyMAE), fmtNum(st.newMAE), st.n)
			}
		}

		verdict := "new does not improve on legacy (size MAE)"
		if s.newMAE < s.legacyMAE {
			verdict = fmt.Sprintf("new beats legacy on size MAE (%.2f vs %.2f, %.0f%% lower)",
				s.newMAE, s.legacyMAE, 100*(s.legacyMAE-s.newMAE)/math.Max(1e-9, s.legacyMAE))
		}
		coverageNote := "coverage out of target"
		if s.coverage >= 0.75 && s.coverage <= 0.85 {
			coverageNote = "coverage in target"
		}
		waitNote := ""
		if s.waitN > 0 {
			if s.waitNewMAE < s.waitLegacyMAE {
				waitNote = fmt.Sprintf("; wait MAE %.2f vs %.2f", s.waitNewMAE, s.waitLegacyMAE)
			} else {
				waitNote = fmt.Sprintf("; wait MAE does not improve (%.2f vs %.2f)", s.waitNewMAE, s.waitLegacyMAE)
			}
		}
		fmt.Fprintf(&b, "\n**Verdict:** %s%s; %s (%s).\n\n", verdict, waitNote, coverageNote, fmtPct(s.coverage))

		csvRows = append(csvRows,
			csvRow{d.name, "size_mae", s.legacyMAE, s.newMAE},
			csvRow{d.name, "size_mape", s.legacyMAPE, s.newMAPE},
			csvRow{d.name, "coverage", math.NaN(), s.coverage},
			csvRow{d.name, "width", math.NaN(), s.width},
			csvRow{d.name, "wait_mae", s.waitLegacyMAE, s.waitNewMAE},
			csvRow{d.name, "wait_cov", s.waitCovLegacy, s.waitCovNew},
			csvRow{d.name, "position_mae", s.posLegacyMAE, s.posNewMAE},
		)
	}

	// Error-over-time plots for the two scenarios the demo highlights.
	for _, res := range results {
		if res.dataset.name != "bus_breakdown" && res.dataset.name != "stale_reports" {
			continue
		}
		b.WriteString("### " + res.dataset.name + ": absolute size error over time\n\n```\n")
		b.WriteString(asciiPlot(res.replay))
		b.WriteString("```\n\n")
	}

	b.WriteString("## Gate\n\n")
	failed := false
	for _, res := range results {
		if res.summary.truthSamples > 0 && res.summary.newMAE > res.summary.legacyMAE {
			failed = true
			fmt.Fprintf(&b, "- FAIL: %s (new MAE %.2f > legacy %.2f)\n", res.dataset.name, res.summary.newMAE, res.summary.legacyMAE)
		}
	}
	if !failed {
		b.WriteString("- PASS: new estimator is at least as good as legacy on size MAE in every scenario.\n")
	}

	if err := os.WriteFile(mdPath, []byte(b.String()), 0o644); err != nil {
		return err
	}

	f, err := os.Create(csvPath)
	if err != nil {
		return err
	}
	defer f.Close()
	if _, err := fmt.Fprintln(f, "scenario,metric,legacy,new"); err != nil {
		return err
	}
	for _, row := range csvRows {
		if _, err := fmt.Fprintf(f, "%s,%s,%s,%s\n", row.scenario, row.metric, fmtCSV(row.legacy), fmtCSV(row.new)); err != nil {
			return err
		}
	}
	return nil
}

func fmtNum(v float64) string {
	if math.IsNaN(v) {
		return "-"
	}
	return fmt.Sprintf("%.2f", v)
}

func fmtPct(v float64) string { return fmt.Sprintf("%.1f%%", v*100) }

func fmtCSV(v float64) string {
	if math.IsNaN(v) {
		return ""
	}
	return fmt.Sprintf("%.4f", v)
}

// asciiPlot draws 10-minute buckets of mean absolute size error.
func asciiPlot(r *replay) string {
	if len(r.sizeSamples) == 0 {
		return "no samples\n"
	}
	type bucket struct {
		at         int
		lSum, nSum float64
		count      int
	}
	buckets := map[int]*bucket{}
	start := r.sizeSamples[0].at
	for _, s := range r.sizeSamples {
		if !s.hasTruth {
			continue
		}
		idx := int(s.at.Sub(start).Minutes()) / 10
		b := buckets[idx]
		if b == nil {
			b = &bucket{at: idx * 10}
			buckets[idx] = b
		}
		b.lSum += math.Abs(s.legacy - float64(s.truth))
		b.nSum += math.Abs(s.mean - float64(s.truth))
		b.count++
	}
	keys := make([]int, 0, len(buckets))
	for k := range buckets {
		keys = append(keys, k)
	}
	sort.Ints(keys)
	maxErr := 0.0
	for _, k := range keys {
		b := buckets[k]
		maxErr = math.Max(maxErr, math.Max(b.lSum, b.nSum)/float64(b.count))
	}
	if maxErr <= 0 {
		maxErr = 1
	}
	var out strings.Builder
	for _, k := range keys {
		b := buckets[k]
		l := b.lSum / float64(b.count)
		n := b.nSum / float64(b.count)
		at := start.Add(timeMinutes(b.at)).Format("15:04")
		fmt.Fprintf(&out, "%s  L %-20s %5.1f   N %-20s %5.1f\n", at, bar(l, maxErr), l, bar(n, maxErr), n)
	}
	return out.String()
}

func bar(v, max float64) string {
	n := int(math.Round(v / max * 20))
	if n < 0 {
		n = 0
	}
	return strings.Repeat("#", n)
}

func timeMinutes(m int) time.Duration { return time.Duration(m) * time.Minute }
