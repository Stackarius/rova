package main

import (
	"fmt"
	"sort"
	"time"

	"rova/api/internal/queueest"
)

// sweepParams grid-searches the estimator parameters over the loaded datasets
// and prints the best combination by mean size MAE subject to 75-85% coverage.
func sweepParams(datasets []*dataset, step time.Duration) {
	base := queueest.DefaultParams()
	verified := []float64{1.5, 2.25, 3}
	student := []float64{16, 25, 36}
	process := []float64{1, 2, 4, 6, 8, 12, 16}
	lambda := []float64{0.25, 0.5, 1}
	gainAlpha := []float64{0.2, 0.35, 0.5}

	type combo struct {
		p        queueest.Params
		mae      float64
		coverage float64
	}
	results := make([]combo, 0, len(verified)*len(student)*len(process)*len(lambda)*len(gainAlpha))
	for _, v := range verified {
		for _, st := range student {
			for _, pr := range process {
				for _, lm := range lambda {
					for _, ga := range gainAlpha {
						p := base
						p.ObsNoiseVerified = v
						p.ObsNoiseStudent = st
						p.ProcessNoiseScale = pr
						p.DefaultLambdaPerMin = lm
						p.DriftGainEWMA = ga
						mae, cov := evaluateSize(datasets, p, step)
						results = append(results, combo{p: p, mae: mae, coverage: cov})
					}
				}
			}
		}
	}

	eligible := make([]combo, 0, len(results))
	for _, c := range results {
		if c.coverage >= 0.75 && c.coverage <= 0.85 {
			eligible = append(eligible, c)
		}
	}
	sort.Slice(results, func(i, j int) bool { return results[i].mae < results[j].mae })
	sort.Slice(eligible, func(i, j int) bool { return eligible[i].mae < eligible[j].mae })

	fmt.Printf("Sweep: %d combinations over %d scenario(s)\n", len(results), len(datasets))
	fmt.Println("Criterion: lowest mean size MAE with mean 80% coverage in [75%, 85%]")
	fmt.Println()
	fmt.Println("rank  obsVerified  obsStudent  processScale  defaultLambda  gainAlpha  meanMAE  meanCoverage  eligible")
	shown := 0
	for i, c := range results {
		if i >= 10 {
			break
		}
		ok := c.coverage >= 0.75 && c.coverage <= 0.85
		fmt.Printf("%4d  %11.2f  %10.2f  %12.2f  %13.2f  %7.3f  %12.3f  %v\n",
			i+1, c.p.ObsNoiseVerified, c.p.ObsNoiseStudent, c.p.ProcessNoiseScale,
			c.p.DefaultLambdaPerMin, c.mae, c.coverage, ok)
		shown++
	}
	_ = shown
	fmt.Println()
	if len(eligible) == 0 {
		fmt.Println("No combination lands in the coverage target; widen the grid.")
		return
	}
	best := eligible[0]
	fmt.Println("Best eligible combination:")
	fmt.Printf("  QUEUEEST_OBS_NOISE_VERIFIED=%.2f QUEUEEST_OBS_NOISE_STUDENT=%.2f QUEUEEST_PROCESS_NOISE_SCALE=%.2f QUEUEEST_DEFAULT_LAMBDA_PER_MIN=%.2f\n",
		best.p.ObsNoiseVerified, best.p.ObsNoiseStudent, best.p.ProcessNoiseScale, best.p.DefaultLambdaPerMin)
	fmt.Printf("  mean size MAE %.3f, mean coverage %.3f\n", best.mae, best.coverage)
}

// evaluateSize replays every dataset in lite mode (no wait simulation) and
// returns the mean size MAE and mean 80% coverage.
func evaluateSize(datasets []*dataset, p queueest.Params, step time.Duration) (mae, coverage float64) {
	if len(datasets) == 0 {
		return 0, 0
	}
	for _, d := range datasets {
		_, s := runReplay(d, p, step, true)
		mae += s.newMAE
		coverage += s.coverage
	}
	return mae / float64(len(datasets)), coverage / float64(len(datasets))
}
