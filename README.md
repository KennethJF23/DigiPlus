# DigiPlus backend

Zero dependencies, Node 18+.

```bash
cd backend
npm start            # http://localhost:4000, ingest starts immediately (~1.5 s for 278k rows)
FEED_RATE=20000 npm start   # replay the feed at 20k rows/s to watch it arrive live
```

Env: `PORT` (4000), `DATA_DIR` (./dataset), `WORKERS` (2 to 4 by CPU), `FEED_RATE` (0 = full speed).

## How it works

- `src/pipeline.js` reads `kpi_5min.csv` line by line in arrival order (never loaded whole) and shards rows by `cell_id` across worker threads.
- `src/worker.js` (per shard): R1 dedupe by highest `ingest_seq`, R2 reorder buffer (a slot is finalised once the newest interval seen is 2 h past it), R3 counter to volume (restart = reading itself, first reading = 0).
- `src/detect.js` (whole picture): per-cell states, R4/R5 incidents (missing row breaks a run), same-site overlap merge, R6 planned check, R7 PRB average, sleeping cells, aggregates.

## Findings to note (data beats the dictionary)

1. **CHARLIE `prb_util` is a 0 to 1 fraction**, not 0 to 100 (max 0.995 vs 99.5 for ALPHA/BRAVO). Detected from the data and multiplied by 100. Without this the network PRB average is wrong (35.37 instead of 42.09). I could not see the data dictionary, so this is the line I believe is wrong.
2. `maintenance.csv` is **IST**; readings are UTC. Windows are converted (-5:30). Outages land inside the converted windows, so this is right.
3. Duplicates carry different values (same slot, wildly different counters), so "highest `ingest_seq` wins" matters.
4. Max lateness observed: 115 min, within R2. 76 counter restarts, 5,371 duplicates dropped, 2,056 missing cell-intervals.
5. Decommissioned cells stop reporting; that silence is state `X`, not missing and not down.
6. Sleeping method: available, 0 bytes and 0 RRC users for 30+ min, when the same cell carried 50+ MB per 5 min at that time yesterday. A cell silent at the same time on both days (e.g. `MH5916-3`, 04:30 to 07:25 UTC) is quiet by routine, not asleep, so it is excluded. Result: 5 suspects, all on day 2. Day 1 has no baseline, so nothing is flagged there.

Planned = incident start and end (end = last down interval + 5 min) fully inside a window for the same site. Result: 27 incidents, 5 planned, 22 unplanned.

## API (JSON, CORS open)

| Route | Returns |
|---|---|
| `GET /api/status`, `/api/events` (SSE) | ingest progress; other routes return 503 until done |
| `POST /api/ingest` | re-run the pipeline |
| `GET /api/summary` | headline numbers + data-quality counters |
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
