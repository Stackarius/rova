# Performance

Measured, not aspirational. Every number below comes from a command in this repo
on a 4-core Intel i5-7200U laptop (Windows, local Postgres 16).

Sanity check first: a 100x speedup everywhere with 99.9% reductions in CPU, RAM,
storage and bandwidth is not physically achievable for a running web app - a
frame still costs cycles and a request still has headers. The targets below are
the real wins that survived measurement.

---

## Before / after

| Area | Before | After | Change |
| --- | --- | --- | --- |
| Bus model payload (`electric-bus.glb`) | 5,217,688 B | 1,374,436 B | **-74%** |
| Model download on landing page | always, for both 3D scenes | only once a scene enters the viewport | up to **-100%** for visitors who don't scroll to it |
| WebGL rendering | two canvases at 60 fps forever | frames only while visible | **~0 CPU/GPU** offscreen |
| Queue expiry + recalc, 5 expiries / 10 rows | 36.9 s | 1.15 s | **32x** |
| Queue expiry + recalc, 80 expiries / 120 rows | did not finish (quadratic) | 1.92 s | >1000x extrapolated |
| Queue JSON over the wire | 5,763 B | 576 B | **-90%** |

### Frontend

- `apps/web/public/models/electric-bus.glb` was re-optimized with
  `gltf-transform optimize --compress meshopt --texture-compress webp`:
  joined primitives (fewer draw calls), quantized geometry, WebP textures and
  meshopt compression. drei's `useGLTF` ships the Meshopt decoder, so no loader
  changes were needed.
- Both 3D scenes (`LandingBusScene`, `TransportScene`) now mount their canvas
  only after first entering the viewport and switch to `frameloop="demand"`
  when scrolled away. Previously the landing page ran two WebGL contexts at
  60 fps even when both were offscreen, and fetched the 5 MB model immediately.

### Backend

- `recalculateQueuePositions` was three statements per moved row plus a full
  re-read per expiry, making queue expiry quadratic. It is now one SQL
  statement (data-modifying CTE) per session, and expiry is batched with
  `expireQueueCheckIns` recalculating each session once instead of once per
  expired check-in.
- Migration `0005_performance_indexes.sql` adds indexes for the queries that
  actually run: vehicles by station, `BOARDED` events per station/time (called
  on every live-queue poll), ticket/payment sweeps, deployment listings and
  validation history.
- `httpx.Gzip` compresses JSON and text responses for clients that accept it,
  with a pooled writer. Compression costs ~0.4 ms of CPU per queue response
  (`BenchmarkGzipQueuePayload`) and saves 90% of the bytes.
- Reference data (`/stations`, `/routes`, `/ticket-prices`) carries a 30-second
  private cache header, cutting repeat fetches between screens.

---

## Reproducing

```powershell
# Go unit tests, vet, benchmarks
cd api
go test ./...
go vet ./...
go test ./internal/domain ./internal/httpx -run '^$' -bench . -benchmem

# Frontend type-check + build (route sizes printed)
pnpm --filter @rova/web build
```

The queue before/after benchmark ran inside a rolled-back transaction against
the local dev database (expiry batch + recalculation, 5 expiries of 10 rows):
old per-row loop 36.9 s, new batched statement 1.15 s.

## Regression guards

- `BenchmarkGzipQueuePayload`, `BenchmarkEstimateWait`,
  `BenchmarkScoreQueueConfidence`, `BenchmarkCalibrateSpacing` and
  `BenchmarkGenerateRecommendations` track cost and allocations.
- `TestGzip` asserts the queue payload stays under 35% of its original size,
  and that clients without `Accept-Encoding: gzip` are unaffected.
- CI runs `gofmt`, `go vet`, `go test`, `go build` and `next build` on every push.

## Where the remaining cost is

- gzip trades ~0.4 ms CPU per response for 90% less bandwidth; for tiny
  responses that trade is neutral. It is applied uniformly because payload size
  varies at runtime.
- Browser rendering, GLB decoding and the database round trips dominate what is
  left. Further wins would need product changes (fewer animated elements,
  server-side pagination) rather than code tuning.
