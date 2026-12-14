DGP1.eyJ2IjoxLCJyIjoiMjMyMDQ1IiwibiI6Iktlbm5ldGggSmVyb21lIEZlcm5hbmRlcyIsInMiOjE3OTcyMjczNzAwMTUsImEiOnsiYTEiOiIyNzI0MTMiLCJhMiI6IjYwNjM4LjA2IiwiYTMiOiIyMiIsImE0IjoiNDIuMDkiLCJhNSI6Ik1IMjA5Ni0zLCBNSDM0MzgtMiwgTUg0MDA2LTIsIE1INjc4My0zLCBNSDcwNTktMSIsImE2IjoiNjA2NDQuMzgiLCJhNyI6IjIwIn0sInQiOnsiYTEiOlszMDQ3MDA0LDMwNDg4NTRdLCJhMiI6WzMwNzYxNzMsMzA3NjE3M10sImEzIjpbMzgwMzMwMywzODAzMzAzXSwiYTQiOlszOTIyMDc3LDM5MjIwNzddLCJhNSI6WzM5MzEwMTksMzkzNjU1OV0sImE2IjpbNzI1ODIwNyw3MjU4MjA3XSwiYTciOls3MjY0ODExLDcyNjQ5NTddfSwiY3IiOjM5NzEwODcsImciOjcyODQ4MTd9.1d1yt8l
# DigiPlus

## Requirements

- Node.js 22.12 or newer (the backend alone supports Node 18+, but the frontend build uses Vite 8).
- npm

## Run in development

Start the backend in one terminal:

```bash
cd backend
npm start
```

The API starts at `http://localhost:4000` and ingests the dataset on startup. If `backend/dataset/kpi_late.csv` exists, it is included in the updated results.

Start the frontend in a second terminal:

```bash
cd client/project
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). Vite proxies `/api` requests to the backend on port 4000. The console's **Re-ingest** button reruns the backend pipeline, including `kpi_late.csv` when present.

## Run the production build

Build the frontend, then start the backend to serve it:

```bash
cd client/project
npm install
npm run build
cd ../../backend
npm start
```

Open `http://localhost:4000`. The backend serves `client/project/dist` when that build exists.

## Deployment

The frontend's production build calls `https://digiplus-pp6x.onrender.com` by default. For Vercel, set the project root to `client/project`, use `npm run build`, and set the output directory to `dist`. No API environment variable is required for the deployed services listed here.

To point the frontend at a different backend, set `VITE_API_BASE_URL` to the backend origin (for example, `https://api.example.com`) in the Vercel project settings, then redeploy. Local development continues to use Vite's `/api` proxy to `http://localhost:4000`.

## Backend

The backend has no third-party runtime dependencies. It requires Node.js 18+ when run on its own.

Environment variables: `PORT` (default `4000`), `DATA_DIR` (default `backend/dataset`), `WORKERS` (defaults based on CPU count), and `FEED_RATE` (default `0`, full speed). To replay at 20,000 rows/s in PowerShell:

```powershell
$env:FEED_RATE = "20000"
npm start
```

## How it works

- `backend/pipeline.js` streams `kpi_5min.csv` and sends its rows to worker threads. If present, `kpi_late.csv` is loaded first so older records can be merged before workers finalize intervals.
- `backend/worker.js` applies R1 deduplication (highest `ingest_seq` wins), R2 ordering for the live feed, and R3 counter-to-volume conversion (a restart counts as the current reading; the first reading counts as zero).
- `backend/detect.js` builds per-cell states, merges same-site incidents, applies the planned-window check, calculates PRB averages, and finds sleeping cells. The before/after comparison uses a 2-interval incident threshold for the base feed and 3 intervals for the updated feed.
- The overview shows `kpi_5min.csv` as **Before** and `kpi_5min.csv + kpi_late.csv` as **After**. The late rows are deduplicated against the base feed under R1.

## Findings to note (data beats the dictionary)

1. **CHARLIE `prb_util` is a 0 to 1 fraction**, not 0 to 100 (max 0.995 vs 99.5 for ALPHA/BRAVO). Detected from the data and multiplied by 100. Without this the network PRB average is wrong (35.37 instead of 42.09). I could not see the data dictionary, so this is the line I believe is wrong.
2. `maintenance.csv` is **IST**; readings are UTC. Windows are converted (-5:30). Outages land inside the converted windows, so this is right.
3. Duplicates carry different values (same slot, wildly different counters), so "highest `ingest_seq` wins" matters.
4. On the base feed, max lateness is 115 min, within R2; it has 76 counter restarts, 5,371 duplicates dropped, and 2,056 missing cell-intervals.
5. Decommissioned cells stop reporting; that silence is state `X`, not missing and not down.
6. Sleeping method: available, 0 bytes and 0 RRC users for 30+ min, when the same cell carried 50+ MB per 5 min at that time yesterday. A cell silent at the same time on both days (e.g. `MH5916-3`, 04:30 to 07:25 UTC) is quiet by routine, not asleep, so it is excluded. Result: 5 suspects, all on day 2. Day 1 has no baseline, so nothing is flagged there.

Planned = incident start and end (end = last down interval + 5 min) fully inside a window for the same site.

## Before and after the late feed

With the supplied `kpi_late.csv`, the overview compares the original base feed with the merged update:

| Metric | Before: `kpi_5min.csv` | After: base + `kpi_late.csv` |
|---|---:|---:|
| Rows ingested | 277,784 | 277,874 |
| Duplicates dropped | 5,371 | 5,395 |
| Total traffic (GB) | 60,638.06 | 60,644.38 |
| Unplanned incidents | 22 | 20 |
| Total incidents | 27 | 25 |
| Down intervals required | 2 | 3 |

## API (JSON, CORS open)

| Route | Returns |
|---|---|
| `GET /api/status`, `/api/events` (SSE) | ingest progress; other routes return 503 until done |
| `POST /api/ingest` | re-run the pipeline |
| `GET /api/summary` | headline numbers, data-quality counters, and before/after comparison |
| `GET /api/incidents?type=planned\|unplanned&site=&cell=&sort=duration\|impact&limit=` | merged incidents |
| `GET /api/incidents/:id` | one incident with per-cell runs |
| `GET /api/map?vendor=&site=` | per-cell state string, 576 chars: `U` up, `W` degraded, `D` down, `.` missing, `X` decommissioned |
| `GET /api/sleeping?series=0` | suspects with evidence (+ volume vs expected series unless `series=0`) |
| `GET /api/cells?vendor=&health=&site_id=` | cell table with health, availability, traffic |
| `GET /api/cells/:id` | one cell: states, volume/PRB/RRC series, incidents, suspect |
| `GET /api/traffic` | total, per vendor, hourly and per-interval GB, PRB series |
| `GET /api/maintenance` | windows in UTC |

If `client/project/dist` exists, the server also serves the built frontend.

`atlas-credentials.env` is not used (no database needed). It holds secrets, so keep it out of git.
