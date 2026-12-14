// Streams kpi_5min.csv row by row (arrival order), shards rows by cell across worker threads,
// then hands the per-cell results to detect.js.
import { Worker } from 'node:worker_threads'
import { stat } from 'node:fs/promises'
import { cpus } from 'node:os'
import path from 'node:path'
import { readLines, readTable } from './csv.js'
import { buildModel, STEP } from './detect.js'

const BATCH = 2000
const LAG_SLOTS = 24 // R2: a row arrives at most 2h (24 slots) after its interval
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function shardOf(id, n) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return Math.abs(h) % n
}

export async function runIngest({ dataDir, slots = 576, workers, rate = 0, onProgress = () => {} }) {
  const W = workers || Math.min(4, Math.max(2, cpus().length - 1))
  const kpiFile = path.join(dataDir, 'kpi_5min.csv')
  const [cells, maint, { size }] = await Promise.all([
    readTable(path.join(dataDir, 'cells.csv')),
    readTable(path.join(dataDir, 'maintenance.csv')),
    stat(kpiFile),
  ])

  const pool = Array.from({ length: W }, () => new Worker(new URL('./worker.js', import.meta.url), { workerData: { slots, lagSlots: LAG_SLOTS } }))
  const done = pool.map((w) => new Promise((res, rej) => { w.once('message', res); w.once('error', rej) }))
  const bufs = pool.map(() => [])

  const q = { rows: 0, malformed: 0, late: 0, maxLateMin: 0 }
  let T0 = null, runMax = -1, bytes = 0, idx = null, firstLine = true

  const flush = async (all) => {
    for (let i = 0; i < W; i++) {
      if (!bufs[i].length && !all) continue
      pool[i].postMessage({ type: 'rows', rows: bufs[i], wm: runMax })
      bufs[i] = []
    }
    onProgress({ phase: 'ingest', rows: q.rows, pct: Math.min(99, Math.round((bytes / size) * 100)) })
    if (rate) await sleep((BATCH / rate) * 1000)
    else await new Promise((r) => setImmediate(r))
  }

  let inBatch = 0
  for await (const line of readLines(kpiFile)) {
    bytes += line.length + 1
    if (firstLine) { // header: map columns by name, so column order does not matter
      idx = Object.fromEntries(line.split(',').map((h, i) => [h, i]))
      firstLine = false
      continue
    }
    if (!line) continue
    const f = line.split(',')
    const t = Date.parse(f[idx.ts])
    if (f.length < 9 || Number.isNaN(t)) { q.malformed++; continue }
    if (T0 === null) T0 = Math.floor(t / 86400000) * 86400000 // midnight UTC of the first reading
    const slot = Math.round((t - T0) / STEP)
    q.rows++
    if (slot > runMax) runMax = slot
    else if (slot < runMax) { // arrived behind the newest interval seen so far
      q.late++
      q.maxLateMin = Math.max(q.maxLateMin, (runMax - slot) * 5)
    }
    const p = f[idx.prb_util]
    const row = [+f[idx.ingest_seq], slot, f[idx.cell_id], +f[idx.dl_bytes_total], p === '' ? NaN : +p, +f[idx.rrc_conn], +f[idx.drop_calls], +f[idx.call_attempts], +f[idx.avail_sec]]
    bufs[shardOf(row[2], W)].push(row)
    if (++inBatch >= BATCH) { inBatch = 0; await flush(false) }
  }
  await flush(false)
  onProgress({ phase: 'finalise', rows: q.rows, pct: 99 })
  for (const w of pool) w.postMessage({ type: 'end' })
  const results = await Promise.all(done)
  await Promise.all(pool.map((w) => w.terminate()))

  const wstats = { dupes: 0, tooLate: 0, outOfRange: 0, restarts: 0, prbNull: 0 }
  const perCell = []
  for (const r of results) {
    for (const k in wstats) wstats[k] += r.stats[k]
    perCell.push(...r.cells)
  }
  onProgress({ phase: 'detect', rows: q.rows, pct: 99 })
  return buildModel({ T0, slots, cells, maint, perCell, quality: { ...q, ...wstats, workers: W } })
}   