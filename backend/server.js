// DigiPlus backend: zero-dependency Node server. Ingest runs at start-up (and on POST /api/ingest);
// the API answers from the computed model once ready.
import http from 'node:http'
import { existsSync, createReadStream } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runIngest } from './pipeline.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = +process.env.PORT || 4000
const DATA_DIR = process.env.DATA_DIR || path.join(here, 'dataset')
const FEED_RATE = +process.env.FEED_RATE || 0 // rows/sec; 0 = as fast as possible, e.g. 20000 to watch it arrive live
const WORKERS = +process.env.WORKERS || 0
const DIST = path.join(here, '..', 'client', 'project', 'dist')

let model = null
let status = { state: 'idle', phase: null, rows: 0, pct: 0, started_at: null, finished_at: null, error: null }
const clients = new Set()

const push = () => { for (const r of clients) r.write(`data: ${JSON.stringify(status)}\n\n`) }

async function ingest() {
  if (status.state === 'running') return
  status = { state: 'running', phase: 'start', rows: 0, pct: 0, started_at: new Date().toISOString(), finished_at: null, error: null }
  const t0 = Date.now()
  try {
    model = await runIngest({
      dataDir: DATA_DIR, workers: WORKERS, rate: FEED_RATE,
      onProgress: (p) => { status = { ...status, ...p }; push() },
    })
    status = { ...status, state: 'done', phase: 'ready', pct: 100, finished_at: new Date().toISOString(), took_ms: Date.now() - t0 }
    console.log(`ingest done in ${Date.now() - t0} ms: ${model.quality.rows} rows, ${model.incidents.length} incidents, ${model.suspects.length} sleeping suspects`)
  } catch (e) {
    status = { ...status, state: 'error', error: String(e?.stack || e) }
    console.error(e)
  }
  push()
}

const send = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}
const num = (v, d) => (v !== null && v !== '' && !Number.isNaN(+v) ? +v : d)

const routes = {
  'GET /api/health': () => ({ ok: true, ingest: status.state }),
  'GET /api/status': () => status,

  'GET /api/summary': () => ({ summary: model.summary, quality: model.quality, comparison: model.comparison ?? null }),

  'GET /api/incidents': (q) => {
    let list = model.incidents
    if (q.get('type')) list = list.filter((i) => i.type === q.get('type'))
    if (q.get('site')) list = list.filter((i) => i.site_id === q.get('site'))
    if (q.get('cell')) list = list.filter((i) => i.cells.some((c) => c.cell_id === q.get('cell')))
    if (q.get('from')) list = list.filter((i) => i.end > q.get('from'))
    if (q.get('to')) list = list.filter((i) => i.start < q.get('to'))
    const sort = q.get('sort')
    if (sort === 'duration') list = [...list].sort((a, b) => b.duration_min - a.duration_min)
    if (sort === 'impact') list = [...list].sort((a, b) => b.down_cell_intervals - a.down_cell_intervals)
    const total = list.length
    return { total, incidents: list.slice(0, num(q.get('limit'), 500)).map(({ cells, ...rest }) => ({ ...rest, cells: cells.map((c) => c.cell_id) })) }
  },
  'GET /api/incidents/:id': (_q, p) => model.incidents.find((i) => i.id === p.id) ?? null,

  // Cell map over time: one state string per cell. U up, W degraded, D down, . missing row, X decommissioned.
  'GET /api/map': (q) => {
    let cells = model.map
    for (const k of ['vendor', 'site']) if (q.get(k)) cells = cells.filter((c) => c[k] === q.get(k))
    return {
      start: model.start, step_min: model.step_min, slots: model.slots,
      legend: { U: 'up', W: 'degraded (partial availability)', D: 'down (avail_sec = 0)', '.': 'missing row (not an outage)', X: 'decommissioned' },
      cells,
    }
  },
  'GET /api/maintenance': () => model.windows.map((w) => ({ ...w, start: new Date(w.start).toISOString(), end: new Date(w.end).toISOString() })),

  'GET /api/cells': (q) => {
    let list = model.cells
    for (const k of ['vendor', 'health', 'site_id']) if (q.get(k)) list = list.filter((c) => c[k] === q.get(k))
    return { total: list.length, cells: list }
  },
  'GET /api/cells/:id': (_q, p) => {
    const c = model.cellData.get(p.id)
    if (!c) return null
    const row = model.cells.find((x) => x.cell_id === p.id)
    const arr = (a, f = (v) => v) => Array.from(a, (v) => (v === v && v >= 0 ? f(v) : null))
    return {
      ...row, start: model.start, step_min: model.step_min, states: c.chars.join(''),
      series: {
        volume_mb: Array.from(c.d.vol, (v) => +(v / 1e6).toFixed(1)),
        prb_pct: Array.from(c.d.prb, (v) => (v === v ? +v.toFixed(2) : null)),
        rrc_conn: arr(c.d.rrc),
        avail_sec: arr(c.d.avail),
      },
      incident_details: model.incidents.filter((i) => i.cells.some((x) => x.cell_id === p.id)),
      suspect: model.suspects.find((s) => s.cell_id === p.id) ?? null,
    }
  },

  'GET /api/sleeping': (q) => ({
    total: model.suspects.length,
    method: 'Available (avail_sec > 0) but zero bytes and zero RRC users for 30+ min, at a time the same cell carried 50+ MB per 5 min on the previous day.',
    suspects: model.suspects.map((s) => (q.get('series') === '0' ? { ...s, series: undefined } : s)),
  }),

  'GET /api/traffic': () => ({ start: model.start, step_min: 5, ...model.traffic, prb: model.prb }),
}

function match(method, pathname) {
  const key = `${method} ${pathname}`
  if (routes[key]) return [routes[key], {}]
  for (const k of Object.keys(routes)) {
    const [m, pat] = k.split(' ')
    if (m !== method || !pat.includes(':')) continue
    const a = pat.split('/'), b = pathname.split('/')
    if (a.length !== b.length) continue
    const p = {}
    if (a.every((s, i) => (s.startsWith(':') ? ((p[s.slice(1)] = decodeURIComponent(b[i])), true) : s === b[i]))) return [routes[k], p]
  }
  return [null, null]
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' }

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' })
    return res.end()
  }
  if (req.method === 'GET' && url.pathname === '/api/events') { // Server-Sent Events: ingest progress
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' })
    res.write(`data: ${JSON.stringify(status)}\n\n`)
    clients.add(res)
    return req.on('close', () => clients.delete(res))
  }
  if (req.method === 'POST' && url.pathname === '/api/ingest') {
    ingest()
    return send(res, 202, { accepted: true })
  }
  if (url.pathname.startsWith('/api/')) {
    const [fn, params] = match(req.method, url.pathname)
    if (!fn) return send(res, 404, { error: 'not found' })
    if (!model && !['/api/health', '/api/status'].includes(url.pathname)) return send(res, 503, { error: 'ingest not finished', status })
    try {
      const out = fn(url.searchParams, params)
      return out === null ? send(res, 404, { error: 'not found' }) : send(res, 200, out)
    } catch (e) {
      return send(res, 500, { error: String(e) })
    }
  }
  // optional: serve the built frontend (npm run build in client/project)
  if (existsSync(DIST)) {
    let f = path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname)
    if (!f.startsWith(DIST) || !existsSync(f)) f = path.join(DIST, 'index.html')
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' })
    return createReadStream(f).pipe(res)
  }
  send(res, 404, { error: 'not found' })
}).listen(PORT, () => {
  console.log(`DigiPlus API on http://localhost:${PORT}`)
  ingest()
})