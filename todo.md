# Queue intelligence - how it works today

## Backlog (from earlier notes)
- Optimize the queue intelligence.
- Clarify how queue counting works once you are no longer in the queue.
- Calculate the approximate time until the queue ends.

---

## 1. Data model

Four tables back the feature (migrations `0001`, `0004`, `0007`):

- `queue_observations` - manually reported crowd size per station (`queue_size`,
  `source`, `verification_status`, `observed_at`). Staff reports are `VERIFIED`,
  student reports `UNVERIFIED`.
- `queue_sessions` - one operating queue per station. A partial unique index
  allows exactly one `ACTIVE` session per station. Sessions are created lazily
  and are never closed by code (`CLOSED` exists in the schema but is unused).
- `queue_check_ins` - a student's membership in a session: `sort_key`
  (estimated place in line), `status` (`ACTIVE`, `LEFT`, `BOARDED`, `EXPIRED`),
  `joined_at`, `renewed_at`, `expires_at`.
- `queue_position_events` - append-only log (`JOINED`, `RENEWED`, `LEFT`,
  `BOARDED`, `EXPIRED`, `POSITION_CORRECTED`). Used for calibration, history and
  audit.

Key invariant: **positions are never renumbered** when someone leaves, boards
or expires. `sort_key` is absolute and only rewritten when a student explicitly
corrects their position.

## 2. Student lifecycle

| Action | Endpoint | Effect |
|---|---|---|
| Join | `POST /stations/{id}/queue/join` | Requires `confirmed=true`. Takes a per-station advisory lock, expires overdue check-ins, rejects duplicates, appends at `sort_key = line.size() + 1`, sets `expires_at = now + TTL` (default 30 min), logs `JOINED`, broadcasts to subscribers. |
| Renew | `POST /stations/{id}/queue/renew` | Extends `expires_at` by a fresh TTL, logs `RENEWED`. |
| Correct | `PATCH /queue/check-ins/{id}/position` | Shifts neighbouring active rows by one so the chosen slot is unique, logs `POSITION_CORRECTED`. Bounded by the current estimated line size. |
| Leave | `POST /stations/{id}/queue/leave` | Marks `LEFT`, logs `LEFT`, broadcasts, and notifies riders behind. |
| Board | operator boarding validation | Marks `BOARDED` and logs it, so a boarded rider leaves the line. |
| Expire | any queue endpoint | Overdue active rows become `EXPIRED` with an event; this happens opportunistically whenever a queue endpoint runs for that station. |

One active check-in per student per session is enforced by a partial unique
index.

## 3. How the line size is computed

`loadQueueLine` reads three numbers for a station:

1. `ActiveCount` - number of `ACTIVE` check-ins.
2. `Observed` - the latest reported queue size (0 if none).
3. `MaxSortKey` - the furthest `sort_key` among active check-ins.

The estimated size is the maximum of the three:

```
size = max(Observed, MaxSortKey, ActiveCount)
```

This is why counting behaves oddly after leaving: your check-in stops being
`ACTIVE`, so it no longer contributes to `MaxSortKey` or `ActiveCount`, but the
line size does not shrink below the last reported observation, and the
remaining riders keep their original sort keys. Nobody is renumbered; the line
is only "recalculated" implicitly by these aggregates.

`line.size()` still governs where a join or correction is placed, so stored
positions stay consistent with the furthest claimed place. The live queue
payload's displayed size comes from the estimator (section 6), floored by
`MaxSortKey` and `ActiveCount` for the same reason.

Your estimated position is your `sort_key`; people ahead is `position - 1`.

## 4. Distance and queue length

`EstimateQueueDistance(position, spacing)`:

```
point = (position - 1) * spacing
range = point * 0.75  ..  point * 1.25
```

For a student's own distance the same spread applies. The live payload's
queue length is the estimator's 80% size interval multiplied by spacing,
rounded to 0.1 m. Spacing defaults to 0.8 m (configurable), about one
footstep between riders.

## 5. Spacing calibration

`CalibrateSpacing` adjusts spacing from boarding throughput over the last 60
minutes (count of `BOARDED` events):

- Requires at least 3 boardings, otherwise base spacing is returned unchanged.
- `observedPerHour = boardings / 60 * 60`
- `trust = min(1, boardings / 12)`
- `multiplier = 1 - 0.3 * (observedPerHour / baseline - 1) * trust`
  where baseline defaults to 40 boardings/hour.
- Multiplier is clamped to `0.7 .. 1.3`, result rounded to 1 cm.

Interpretation: riders stand about one footstep (0.8 m) apart; a faster-moving
line closes ranks (smaller spacing), a slow line spreads out. The `trust`
factor keeps a handful of boardings from swinging the spacing - a few
boardings cannot tell a fast line from a lucky minute.

## 6. Wait estimate

`EstimateWait(queueSize, availableBuses, avgCapacity, observedBoardingsPerHour)`:

- Capacity prior: `rate = buses * avgCapacity * 0.85 / 20` riders per minute
  (85% load factor, a bus turns around every 20 minutes).
- Observed rate: `boardingsPerHour / 60`, only used when at least 3 boardings
  were seen.
- If both exist: `rate = 0.65 * observed + 0.35 * capacity`. If only observed:
  use it. If neither: wait is unavailable (`insufficientData`).
- Point wait: `queueSize / rate`.
- Range: an approximate 80% interval from Poisson variance,
  `spread = max(2, 1.28 * sqrt(queueSize) / rate)` minutes.
- Confidence: HIGH when observed throughput and 2+ buses exist; MEDIUM when
  either does; otherwise LOW.

The station list (`/station-demand`) uses the same function but passes 0
observed boardings, so it is purely the bus-capacity prior there.

The live queue endpoint (`/stations/{id}/queue/live`) now uses the
`internal/queueest` estimator instead:

- **Line size** - a scalar Kalman state. The latest human count is fused in
  (verified counts with small noise, student counts with large noise), tracked
  check-ins are a floor (`ClampTracked`), boardings recorded after the count
  are subtracted exactly (`Boarded`), untracked arrivals are added at the
  observed join rate, and the drift between the last two counts is folded back
  into the arrival rate (`DriftGain`). The 80% interval feeds the queue length
  range.
- **Wait** - `SimulateWait` runs a discrete bus simulation: each bus carries
  `capacity * load` riders and a rider boards the first bus whose cumulative
  load covers the riders ahead. The service rate comes from
  `ServiceFromBoardings` over 1 hour and 20 minutes (60/40 blend when both are
  calibrated); available bus capacity is blended in when vehicles are present.
  P10/P50/P90 map to min/point/max minutes. The sampling is deterministic
  (fixed seed), so identical inputs give identical output and ETags stay
  stable.

Note: this estimates time **to board**, not time until the queue empties.

## 7. Confidence score

`ScoreQueueConfidence` sums explainable points, clamped to 0-100:

| Signal | Points |
|---|---|
| Observation freshness RECENT / AGING / STALE | +45 / +25 / +10 |
| Any observation | +10 |
| Verified observation | +10 |
| Active check-ins >= 8 / >= 3 / >= 1 | +30 / +20 / +10 |
| >= 3 boardings in the window | +10 |
| Reported vs checked-in size agree (tolerance `max(3, 25%)`) | +10 |
| Reported vs checked-in size differ | -10 |

Levels: HIGH at >= 70, MEDIUM at >= 40, otherwise LOW. Reasons are returned
with the score and shown in the UI tooltip.

## 8. Activity and freshness

- Activity compares the two latest observations: difference >= +3 is
  `GROWING`, <= -3 is `SHRINKING`, otherwise `STABLE`.
- Freshness: age <= 5 min `RECENT`, <= 15 min `AGING`, older `STALE`, no
  observation at all `NO_DATA`.

## 9. Real-time updates

- `GET /stations/{id}/queue/stream` is SSE. The hub publishes only a "changed"
  signal (no payload); clients refetch the live endpoint.
- The live endpoint is ETag-cached and singleflighted per station, so many
  clients polling together collapse into one database read.
- Max 3 concurrent streams per user; a 20 s keep-alive ping; the web client
  also polls every 30 s as a fallback.

## 10. Expiry alerts and notifications

- A maintenance sweep every 5 minutes raises HIGH-priority notifications:
  `QUEUE_EXPIRING` when a spot expires within 5 minutes, `QUEUE_NEAR_FRONT`
  when position <= 3. Each is deduplicated per check-in for 25 minutes.
- When someone leaves, up to 20 riders behind get `QUEUE_MOVED`.

## 11. Queue history (added)

`GET /api/v1/queue/history` returns the student's ended check-ins
(`LEFT`, `BOARDED`, `EXPIRED`) with station, position, approximate line size,
joined time and ended time. Ended time comes from the terminal event (falling
back to `updated_at`); line size is `max(final sort_key, position at join)`.
This is what lets the queue card and queue link still be shared after the
queue is over.

## 12. Configuration

| Env var | Default | Meaning |
|---|---|---|
| `QUEUE_CHECKIN_TTL_MINUTES` | 30 | Check-in lifetime before renewal |
| `QUEUE_SPACING_METRES` | 0.8 | Base person spacing |
| `QUEUE_BASELINE_BOARDINGS_PER_HOUR` | 40 | Calibration baseline |

## 13. Where the error comes from (accuracy limits)

- The estimator is rebuilt on every request from current rows and recent
  events; nothing is persisted between polls, so the learned arrival profile
  and drift do not carry over (the drift is inferred from the last two counts
  only). A persisted per-station state would make it converge further.
- The count is a human estimate and check-in adoption is partial; the tracked
  count is a floor, not the true size, and absolute sort keys still bound the
  displayed size from below.
- Spacing is a single global assumption, calibrated only from boarding counts;
  no per-station or per-time-of-day learning, and the source of the boarding
  rate (fast vs slow stretches) is averaged out.
- Wait uses a simplified bus model (exponential headways, uniform load) with
  no per-bus ETAs, loading time per rider or walking time to the stop.
- Expiry is only enforced when a queue endpoint is hit for that station, so
  stale `ACTIVE` rows can linger between visits.
- Sessions never close, so session-scoped aggregates can drift over long
  periods.
- Activity needs two observations; positions are estimates, not tracking.
