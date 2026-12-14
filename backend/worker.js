// One shard of the pipeline. Owns a fixed set of cells (hash of cell_id), so no cross-worker state.
// Rule R1 (dedupe), R2 (late rows) and R3 (counter -> volume) live here.
import { parentPort, workerData } from 'node:worker_threads'

const { slots: N, lagSlots: LAG } = workerData
const cells = new Map()
const stats = { dupes: 0, tooLate: 0, outOfRange: 0, restarts: 0, prbNull: 0 }

function cell(id) {
  let c = cells.get(id)
  if (!c) {
    c = {
      id,
      pending: new Map(), // slot -> row, highest ingest_seq wins
      lastFinal: -1,
      prev: null, // previous finalised dl_bytes_total
      restarts: 0,
      drops: 0,
      calls: 0,
      avail: new Int16Array(N).fill(-1), // -1 = no row (missing, not down)
      vol: new Float64Array(N),
      prb: new Float32Array(N).fill(NaN),
      rrc: new Int16Array(N).fill(-1),
    }
    cells.set(id, c)
  }
  return c
}

// row = [seq, slot, cell, bytes, prb, rrc, drops, calls, avail]
function finalise(c, slot, r) {
  const bytes = r[3]
  let vol = 0
  if (c.prev !== null) {
    if (bytes < c.prev) { vol = bytes; c.restarts++; stats.restarts++ } // R3 restart
    else vol = bytes - c.prev
  } // first reading counts as zero
  c.prev = bytes
  c.vol[slot] = vol
  c.avail[slot] = r[8]
  c.rrc[slot] = r[5]
  if (Number.isNaN(r[4])) stats.prbNull++
  else c.prb[slot] = r[4]
  c.drops += r[6]
  c.calls += r[7]
  c.lastFinal = slot
}

function flush(c, limit) {
  if (!c.pending.size) return
  const due = []
  for (const s of c.pending.keys()) if (s <= limit) due.push(s)
  due.sort((a, b) => a - b)
  for (const s of due) {
    finalise(c, s, c.pending.get(s))
    c.pending.delete(s)
  }
}

parentPort.on('message', (m) => {
  if (m.type === 'rows') {
    for (const r of m.rows) {
      const slot = r[1]
      if (slot < 0 || slot >= N) { stats.outOfRange++; continue }
      const c = cell(r[2])
      if (slot <= c.lastFinal) { stats.tooLate++; continue } // arrived after R2's 2h bound
      const old = c.pending.get(slot)
      if (old) {
        stats.dupes++
        if (r[0] > old[0]) c.pending.set(slot, r) // R1
      } else c.pending.set(slot, r)
    }
    // Anything older than watermark - 2h can no longer change (R2), so it is safe to finalise in time order.
    const limit = m.wm - LAG
    for (const c of cells.values()) flush(c, limit)
  } else if (m.type === 'end') {
    for (const c of cells.values()) flush(c, Infinity)
    const out = []
    const transfer = []
    for (const c of cells.values()) {
      out.push({ id: c.id, restarts: c.restarts, drops: c.drops, calls: c.calls, avail: c.avail, vol: c.vol, prb: c.prb, rrc: c.rrc })
      transfer.push(c.avail.buffer, c.vol.buffer, c.prb.buffer, c.rrc.buffer)
    }
    parentPort.postMessage({ type: 'result', cells: out, stats }, transfer)
  }
})