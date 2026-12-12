# Deployment

How to host ROVA for free: the Next.js PWA, the Go API and PostgreSQL.

```
Vercel (apps/web)  ──HTTPS──>  Render (api)  ──>  Neon (PostgreSQL)
      |                             |
      └── NEXT_PUBLIC_API_BASE_URL ─┘
```

The API applies its embedded migrations on startup, so the database schema builds
itself the first time the API boots against an empty database.

---

## 1. Database - Neon (free tier)

1. Create a project at [neon.tech](https://neon.tech) and copy the connection string.
2. Keep `sslmode=require` in the URL, e.g.

   ```env
   DATABASE_URL=postgres://user:password@ep-xxx.aws.neon.tech/neondb?sslmode=require
   ```

---

## 2. API - Render (free web service)

1. New **Web Service** -> connect the GitHub repo.
2. Settings:
   - **Root Directory**: `api`
   - **Build Command**: `go build -o server ./cmd/server`
   - **Start Command**: `./server`
   - **Environment**: Go (read from `go.mod`, 1.23+)
3. Environment variables:

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon connection string |
   | `JWT_SECRET` | `openssl rand -hex 32` |
   | `CORS_ORIGINS` | your Vercel URL, e.g. `https://rova.vercel.app` |
   | `PAYMENT_PROVIDER` | `mock` (or `novac` + `NOVAC_*` keys) |
   | `API_ADDR` | `:10000` (Render routes traffic to `$PORT`, default 10000) |

   Optional queue tuning: `QUEUE_CHECKIN_TTL_MINUTES`, `QUEUE_SPACING_METRES`,
   `QUEUE_BASELINE_BOARDINGS_PER_HOUR`, `TICKET_VALIDITY_HOURS`, `JWT_TTL_HOURS`.

4. Deploy, then check `https://<service>.onrender.com/health`.

---

## 3. Web - Vercel (Hobby)

1. Import the repo at [vercel.com](https://vercel.com).
2. Settings:
   - **Root Directory**: `apps/web`
   - Framework preset: Next.js (auto-detected)
3. Environment variable:

   ```env
   NEXT_PUBLIC_API_BASE_URL=https://<service>.onrender.com
   ```

4. Deploy. Add the resulting domain to the API's `CORS_ORIGINS` and redeploy the API.

---

## 4. Seed demo data (optional)

Migrations run automatically, but the demo stations, buses, prices and accounts need
the seed once. Run it locally against the hosted database:

```powershell
cd api
$env:DATABASE_URL="postgres://...neon.tech/neondb?sslmode=require"
go run ./cmd/seed
```

```bash
# macOS / Linux
cd api
DATABASE_URL="postgres://...neon.tech/neondb?sslmode=require" go run ./cmd/seed
```

It is idempotent and safe to re-run. Demo accounts: `student@rova.demo` / `Student123!`,
`operator@rova.demo` / `Operator123!`, `coordinator@rova.demo` / `Coordinator123!`,
`admin@rova.demo` / `Admin123!`.

---

## 5. Verify

```bash
curl https://<service>.onrender.com/health
node scripts/e2e.mjs            # requires the seeded database + running API
```

Set `BASE_URL` if `scripts/e2e.mjs` needs a non-default API address:
`BASE_URL=https://<service>.onrender.com node scripts/e2e.mjs`.

---

## Free-tier caveats

- Render free services sleep after inactivity; the first request after a nap is slow.
  The in-process maintenance worker (expired tickets, abandoned checkouts) only runs
  while the API is awake, and lazy cleanup also happens on read.
- Neon free databases scale to zero; the first query can take a moment.
- Vercel Hobby is for non-commercial demos; check the current terms.
- Free tiers change often - re-check limits before relying on them.

---

## CI

`.github/workflows/ci.yml` runs on pushes to `main` / `feat/**` / `fix/**` and PRs to `main`:

- **Backend (Go)**: gofmt check, `go vet`, `go test`, `go build`.
- **E2E**: Postgres 16 service, seed, start the API, `node scripts/e2e.mjs`.
- **Frontend**: pnpm (version pinned by `packageManager` in `package.json`), `next build`.

---

## Alternative: one always-on machine

For a demo box (Oracle Cloud always-free VM, Raspberry Pi, etc.) you can run everything
with Docker or directly: Postgres, `go run ./cmd/server` (or a built binary) behind Caddy/Nginx,
and `pnpm build && pnpm start` for the web app. This avoids cold starts but is more setup.
