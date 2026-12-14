package queueest

import (
	"strconv"
)

// Params holds every tunable of the estimator. Use DefaultParams and override
// fields; zero values are replaced with defaults when read through getters.
type Params struct {
	// Observation noise variance r, in squared riders.
	ObsNoiseVerified float64 // staff/verified counts
	ObsNoiseStudent  float64 // student/unverified counts
	// VarFloor keeps the state from becoming overconfident.
	VarFloor float64
	// InitialVar is the prior variance for a new station state.
	InitialVar float64
	// ProcessNoiseScale multiplies the (lambda+mu)*dt variance growth.
	ProcessNoiseScale float64
	// BoardedVarPerRider is the variance added per confirmed boarding.
	BoardedVarPerRider float64
	// DefaultLambdaPerMin is the arrival rate used when the profile has no
	// learned rate for a (station, day, hour) bucket.
	DefaultLambdaPerMin float64
	// LambdaProfileEWMA is the smoothing factor for learned arrival rates.
	LambdaProfileEWMA float64
	// LambdaProfileMinSamples is how many samples a bucket needs before the
	// learned rate is trusted over the default.
	LambdaProfileMinSamples int
	// DriftGainEWMA smooths the observation-innovation drift estimate.
	DriftGainEWMA float64

	// Discrete bus model defaults.
	DefaultCapacity   int
	DefaultHeadwayMin float64
	LoadMin           float64
	LoadMax           float64
	WaitSamples       int
}

// DefaultParams returns the product defaults.
func DefaultParams() Params {
	return Params{
		ObsNoiseVerified:        1.5 * 1.5,
		ObsNoiseStudent:         5 * 5,
		VarFloor:                0.25,
		InitialVar:              4,
		ProcessNoiseScale:       1,
		BoardedVarPerRider:      0.5,
		DefaultLambdaPerMin:     0.5,
		LambdaProfileEWMA:       0.2,
		LambdaProfileMinSamples: 5,
		DriftGainEWMA:           0.25,
		DefaultCapacity:         40,
		DefaultHeadwayMin:       10,
		LoadMin:                 0.6,
		LoadMax:                 1.0,
		WaitSamples:             1000,
	}
}

// ApplyEnv overrides parameters from QUEUEEST_* environment variables. getenv
// is injected so the package stays free of globals and os imports.
func (p Params) ApplyEnv(getenv func(string) string) Params {
	if getenv == nil {
		return p
	}
	p.ObsNoiseVerified = envFloat(getenv, "QUEUEEST_OBS_NOISE_VERIFIED", p.ObsNoiseVerified)
	p.ObsNoiseStudent = envFloat(getenv, "QUEUEEST_OBS_NOISE_STUDENT", p.ObsNoiseStudent)
	p.VarFloor = envFloat(getenv, "QUEUEEST_VAR_FLOOR", p.VarFloor)
	p.ProcessNoiseScale = envFloat(getenv, "QUEUEEST_PROCESS_NOISE_SCALE", p.ProcessNoiseScale)
	p.DefaultLambdaPerMin = envFloat(getenv, "QUEUEEST_DEFAULT_LAMBDA_PER_MIN", p.DefaultLambdaPerMin)
	p.DefaultHeadwayMin = envFloat(getenv, "QUEUEEST_DEFAULT_HEADWAY_MIN", p.DefaultHeadwayMin)
	p.DefaultCapacity = envInt(getenv, "QUEUEEST_DEFAULT_CAPACITY", p.DefaultCapacity)
	p.WaitSamples = envInt(getenv, "QUEUEEST_WAIT_SAMPLES", p.WaitSamples)
	return p
}

func envFloat(getenv func(string) string, key string, def float64) float64 {
	raw := getenv(key)
	if raw == "" {
		return def
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil || v <= 0 {
		return def
	}
	return v
}

func envInt(getenv func(string) string, key string, def int) int {
	raw := getenv(key)
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v <= 0 {
		return def
	}
	return v
}
