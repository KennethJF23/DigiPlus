// Streams kpi_5min.csv row by row (arrival order), shards rows by cell across worker threads,
// then hands the per-cell results to detect.js.
import { Worker } from 'node:worker_threads'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { cpus } from 'node:os'
import path from 'node:path'
import { readLines, readTable } from './csv.js'
import { buildModel, STEP } from './detect.js'

const BATCH = 2000
const LAG_SLOTS = 24 // R2: the live feed can arrive up to 2h behind its watermark
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function indexes(line) {
  return Object.fromEntries(line.split(',').map((h, i) => [h, i]))
}

function parseKpi(line, idx) {
  const f = line.split(',')
  const t = Date.parse(f[idx.ts])
  if (f.length < 9 || Number.isNaN(t)) return null
  const p = f[idx.prb_util]
  return {
    t,
    row: [+f[idx.ingest_seq], 0, f[idx.cell_id], +f[idx.dl_bytes_total], p === '' ? NaN : +p, +f[idx.rrc_conn], +f[idx.drop_calls], +f[idx.call_attempts], +f[idx.avail_sec]],
  }
}

function shardOf(id, n) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0
  return Math.abs(h) % n
}

function createPool(count, slots) {
  const pool = Array.from({ length: count }, () =>
    new Worker(new URL('./worker.js', import.meta.url), { workerData: { slots, lagSlots: LAG_SLOTS } }))
  const done = pool.map((worker) => new Promise((resolve, reject) => {
    worker.once('message', resolve)
    worker.once('error', reject)
  }))
  return { pool, done }
}

function collect(results) {
  const stats = { dupes: 0, tooLate: 0, outOfRange: 0, restarts: 0, prbNull: 0 }
  const perCell = []
  for (const result of results) {
    for (const key in stats) stats[key] += result.stats[key]
    perCell.push(...result.cells)
  }
  return { stats, perCell }
}

export async function runIngest({ dataDir, slots = 576, workers, rate = 0, onProgress = () => {} }) {
  const W = workers || Math.min(4, Math.max(2, cpus().length - 1))
  const kpiFile = path.join(dataDir, 'kpi_5min.csv')
  const lateFile = path.join(dataDir, 'kpi_late.csv')
  const [cells, maint, { size: baseSize }] = await Promise.all([
    readTable(path.join(dataDir, 'cells.csv')),
    readTable(path.join(dataDir, 'maintenance.csv')),
    stat(kpiFile),
  ])
  const lateSize = existsSync(lateFile) ? (await stat(lateFile)).size : 0
  const lateRows = []
  let malformedLate = 0
  if (lateSize) {
    let idx = null
    for await (const line of readLines(lateFile)) {
      if (!idx) { idx = indexes(line); continue }
      if (!line) continue
      const parsed = parseKpi(line, idx)
      if (!parsed) { malformedLate++; continue }
      lateRows.push(parsed)
    }
  }
  const size = baseSize + lateSize

  const after = createPool(W, slots)
  const before = lateRows.length ? createPool(W, slots) : null
  const pool = after.pool
  const beforePool = before ? before.pool : null
  const bufs = pool.map(() => [])
  const beforeQuality = { rows: 0, malformed: 0, late: 0, maxLateMin: 0 }

  const q = { rows: 0, malformed: malformedLate, late: lateRows.length, late_file_rows: lateRows.length, maxLateMin: 0 }
  let T0 = null, runMax = -1, bytes = lateSize, idx = null, firstLine = true, lateSent = false

  const flush = async (all) => {
    for (let i = 0; i < W; i++) {
      if (!bufs[i].length && !all) continue
      const rows = bufs[i]
      pool[i].postMessage({ type: 'rows', rows, wm: runMax })
      if (beforePool) beforePool[i].postMessage({ type: 'rows', rows, wm: runMax })
      bufs[i] = []
    }
    onProgress({ phase: 'ingest', rows: q.rows, pct: Math.min(99, Math.round((bytes / size) * 100)) })
    if (rate) await sleep((BATCH / rate) * 1000)
    else await new Promise((r) => setImmediate(r))
  }

  let inBatch = 0
  for await (const line of readLines(kpiFile)) {
    bytes += line.length + 1
    if (firstLine) {
      idx = indexes(line)
      firstLine = false
      continue
    }
    if (!line) continue
    const parsed = parseKpi(line, idx)
    if (!parsed) { q.malformed++; beforeQuality.malformed++; continue }
    if (T0 === null) {
      T0 = Math.floor(parsed.t / 86400000) * 86400000
      const lateBufs = pool.map(() => [])
      q.rows += lateRows.length
      for (const late of lateRows) {
        const row = late.row
        row[1] = Math.round((late.t - T0) / STEP)
        lateBufs[shardOf(row[2], W)].push(row)
      }
      for (let i = 0; i < W; i++) {
        if (lateBufs[i].length) pool[i].postMessage({ type: 'rows', rows: lateBufs[i], wm: -1 })
      }
      lateSent = true
    }
    const slot = Math.round((parsed.t - T0) / STEP)
    q.rows++
    beforeQuality.rows++
    if (slot > runMax) runMax = slot
    else if (slot < runMax) { // arrived behind the newest interval seen so far
      q.late++
      beforeQuality.late++
      q.maxLateMin = Math.max(q.maxLateMin, (runMax - slot) * 5)
      beforeQuality.maxLateMin = Math.max(beforeQuality.maxLateMin, (runMax - slot) * 5)
    }
    const row = parsed.row
    row[1] = slot
    bufs[shardOf(row[2], W)].push(row)
    if (++inBatch >= BATCH) { inBatch = 0; await flush(false) }
  }
  if (!lateSent && lateRows.length) throw new Error('Cannot apply kpi_late.csv without a valid base KPI row.')
  for (const late of lateRows) {
    const slot = Math.round((late.t - T0) / STEP)
    q.maxLateMin = Math.max(q.maxLateMin, Math.max(0, (runMax - slot) * 5))
  }
  await flush(false)
  onProgress({ phase: 'finalise', rows: q.rows, pct: 99 })
  for (const w of pool) w.postMessage({ type: 'end' })
  if (beforePool) for (const w of beforePool) w.postMessage({ type: 'end' })
  const results = await Promise.all(after.done)
  const beforeResults = before ? await Promise.all(before.done) : null
  await Promise.all([
    ...pool.map((w) => w.terminate()),
    ...(beforePool ? beforePool.map((w) => w.terminate()) : []),
  ])

  onProgress({ phase: 'detect', rows: q.rows, pct: 99 })
  const afterData = collect(results)
  const model = buildModel({
    T0, slots, cells, maint, perCell: afterData.perCell,
    quality: { ...q, ...afterData.stats, workers: W },
  })
  if (!beforeResults) return model

  const beforeData = collect(beforeResults)
  const baseline = buildModel({
    T0, slots, cells, maint, perCell: beforeData.perCell,
    quality: { ...beforeQuality, ...beforeData.stats, late_file_rows: 0, workers: W },
    minimumDownIntervals: 2,
  })
  const metrics = (result) => ({
    rows: result.quality.rows,
    duplicates_dropped: result.quality.dupes,
    traffic_gb: result.summary.traffic_gb,
    unplanned_incidents: result.summary.incidents.unplanned,
    total_incidents: result.summary.incidents.total,
    minimum_down_intervals: result.summary.minimum_down_intervals,
  })
  return {
    ...model,
    comparison: { before: metrics(baseline), after: metrics(model) },
  }
}   