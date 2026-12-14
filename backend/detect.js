// Builds the API model from the per-cell results produced by the worker pool.
export const STEP = 300000

const isoAt = (start, slot) => new Date(start + slot * STEP).toISOString()
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
const parseIst = (value) => {
  if (!value) return null
  const iso = value.includes('T') ? value : value.replace(' ', 'T')
  return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}+05:30`)
}

function findDownRuns(cell, slots, minimumDownIntervals) {
  const runs = []
  for (let slot = 0; slot < slots;) {
    if (cell.chars[slot] !== 'D') { slot++; continue }
    const start = slot
    while (slot + 1 < slots && cell.chars[slot + 1] === 'D') slot++
    if (slot - start + 1 >= minimumDownIntervals) {
      runs.push({
        cell_id: cell.cell_id,
        start_slot: start,
        end_slot: slot,
        intervals: slot - start + 1,
        start: isoAt(cell.start, start),
        end: isoAt(cell.start, slot + 1),
      })
    }
    slot++
  }
  return runs
}

function buildIncidents(cells, maintenance, start, slots, minimumDownIntervals) {
  const runsBySite = new Map()
  for (const cell of cells) {
    for (const run of findDownRuns(cell, slots, minimumDownIntervals)) {
      const runs = runsBySite.get(cell.site_id) ?? []
      runs.push({ ...run, vendor: cell.vendor })
      runsBySite.set(cell.site_id, runs)
    }
  }

  const incidents = []
  for (const [site_id, runs] of runsBySite) {
    runs.sort((a, b) => a.start_slot - b.start_slot || a.end_slot - b.end_slot)
    const groups = []
    for (const run of runs) {
      const group = groups[groups.length - 1]
      if (group && run.start_slot <= group.end_slot + 1) {
        group.end_slot = Math.max(group.end_slot, run.end_slot)
        group.cells.push(run)
      } else {
        groups.push({ start_slot: run.start_slot, end_slot: run.end_slot, cells: [run] })
      }
    }
    for (const [index, group] of groups.entries()) {
      const eventStart = start + group.start_slot * STEP
      const eventEnd = start + (group.end_slot + 1) * STEP
      const window = maintenance.find((w) =>
        w.site_id === site_id && eventStart >= w.start_ms && eventEnd <= w.end_ms)
      const cellsInEvent = group.cells.map(({ vendor, ...cell }) => cell)
      const startIso = new Date(eventStart).toISOString()
      const endIso = new Date(eventEnd).toISOString()
      incidents.push({
        id: `INC-${site_id}-${String(index + 1).padStart(2, '0')}`,
        site_id,
        start: startIso,
        end: endIso,
        start_slot: group.start_slot,
        end_slot: group.end_slot,
        duration_min: (group.end_slot - group.start_slot + 1) * 5,
        type: window ? 'planned' : 'unplanned',
        planned: Boolean(window),
        ticket: window?.ticket ?? null,
        activity: window?.activity ?? null,
        cells: cellsInEvent,
        cell_count: new Set(cellsInEvent.map((c) => c.cell_id)).size,
        down_cell_intervals: cellsInEvent.reduce((n, c) => n + c.intervals, 0),
        vendors: [...new Set(group.cells.map((c) => c.vendor))].sort(),
      })
    }
  }
  return incidents.sort((a, b) => a.start_slot - b.start_slot || a.site_id.localeCompare(b.site_id))
}

function findSuspects(cells, start, slots) {
  const suspects = []
  const daySlots = 288
  for (const cell of cells) {
    const windows = []
    for (let slot = daySlots; slot < slots;) {
      const silent = (i) => cell.d.avail[i] > 0 && cell.d.vol[i] === 0 &&
        cell.d.rrc[i] === 0 && cell.d.vol[i - daySlots] >= 50e6
      if (!silent(slot)) { slot++; continue }
      const begin = slot
      while (slot + 1 < slots && silent(slot + 1)) slot++
      const end = slot
      if (end - begin + 1 >= 6) {
        windows.push({
          start_slot: begin,
          end_slot: end,
          intervals: end - begin + 1,
          start: isoAt(start, begin),
          end: isoAt(start, end + 1),
        })
      }
      slot++
    }
    if (!windows.length) continue

    const silentSlots = windows.flatMap((w) => Array.from(
      { length: w.intervals }, (_, i) => w.start_slot + i,
    ))
    const expectedBytes = silentSlots.reduce((n, i) => n + cell.d.vol[i - daySlots], 0)
    const avgAvail = mean(silentSlots.map((i) => cell.d.avail[i] / 300 * 100))
    const avgPrb = mean(silentSlots.map((i) => cell.d.prb[i]).filter(Number.isFinite))
    const maxWindow = Math.max(...windows.map((w) => w.intervals))
    const expected_mb = Array.from({ length: slots }, (_, i) =>
      i >= daySlots ? cell.d.vol[i - daySlots] / 1e6 : null)
    const volume_mb = Array.from(cell.d.vol, (v) => +(v / 1e6).toFixed(1))

    suspects.push({
      cell_id: cell.cell_id,
      site_id: cell.site_id,
      vendor: cell.vendor,
      band_mhz: cell.band_mhz,
      confidence: maxWindow >= 12 ? 'high' : 'medium',
      reason: 'Available with zero traffic and zero connected users while carrying at least 50 MB per 5 minutes at the same time the previous day.',
      silent_minutes: silentSlots.length * 5,
      expected_gb: +(expectedBytes / 1e9).toFixed(1),
      avg_avail_pct: avgAvail === null ? null : +avgAvail.toFixed(1),
      avg_prb_pct: avgPrb === null ? null : +avgPrb.toFixed(1),
      windows,
      series: { expected_mb, volume_mb },
    })
  }
  return suspects.sort((a, b) => b.silent_minutes - a.silent_minutes)
}

export function buildModel({ T0, slots, cells, maint, perCell, quality, minimumDownIntervals = 3 }) {
  if (T0 === null) throw new Error('The KPI feed contains no valid rows.')
  const start = Number(T0)
  const meta = new Map(cells.map((cell) => [cell.cell_id, cell]))
  const processed = new Map(perCell.map((cell) => [cell.id, cell]))
  const maintenance = maint.map((w) => ({
    ...w,
    start_ms: parseIst(w.start_ist),
    end_ms: parseIst(w.end_ist),
  }))
  const vendorMaxPrb = new Map()
  for (const cell of cells) {
    const result = processed.get(cell.cell_id)
    if (!result) continue
    let max = vendorMaxPrb.get(cell.vendor) ?? 0
    for (const value of result.prb) if (Number.isFinite(value)) max = Math.max(max, value)
    vendorMaxPrb.set(cell.vendor, max)
  }
  const prbScale = Object.fromEntries([...vendorMaxPrb]
    .filter(([, max]) => max > 0 && max <= 1)
    .map(([vendor]) => [vendor, 100]))

  const modelCells = cells.map((row) => {
    const result = processed.get(row.cell_id)
    const decommissionedAt = parseIst(row.decommissioned_at)
    const decommissionedSlot = decommissionedAt === null
      ? (row.status === 'decommissioned' ? 0 : slots)
      : Math.max(0, Math.ceil((decommissionedAt - start) / STEP))
    const avail = result ? Array.from(result.avail) : new Array(slots).fill(-1)
    const vol = result ? Array.from(result.vol) : new Array(slots).fill(0)
    const rawPrb = result ? Array.from(result.prb) : new Array(slots).fill(NaN)
    const prb = rawPrb.map((value) => Number.isFinite(value) && prbScale[row.vendor]
      ? value * prbScale[row.vendor] : value)
    const rrc = result ? Array.from(result.rrc) : new Array(slots).fill(-1)
    const chars = Array.from({ length: slots }, (_, i) => {
      if (i >= decommissionedSlot) return 'X'
      if (avail[i] < 0) return '.'
      if (avail[i] === 0) return 'D'
      if (avail[i] < 300) return 'W'
      return 'U'
    })
    const activeSlots = Math.min(slots, decommissionedSlot)
    const missing = chars.slice(0, activeSlots).filter((v) => v === '.').length
    const avgAvail = mean(avail.slice(0, activeSlots).filter((v) => v >= 0).map((v) => v / 300 * 100))
    const avgPrb = mean(prb.slice(0, activeSlots).filter(Number.isFinite))
    return {
      ...row,
      start,
      chars,
      d: { avail, vol, prb, rrc },
      decommissioned_at: row.decommissioned_at || null,
      availability_pct: avgAvail === null ? null : +avgAvail.toFixed(1),
      traffic_gb: +(vol.reduce((a, b) => a + b, 0) / 1e9).toFixed(1),
      avg_prb_pct: avgPrb === null ? null : +avgPrb.toFixed(1),
      restarts: result?.restarts ?? 0,
      missing_intervals: missing,
      health: row.status === 'decommissioned' ? 'decommissioned' : 'healthy',
    }
  })

  const incidents = buildIncidents(modelCells, maintenance, start, slots, minimumDownIntervals)
  for (const incident of incidents) {
    for (const run of incident.cells) {
      const cell = modelCells.find((c) => c.cell_id === run.cell_id)
      if (cell && (incident.planned ? cell.health === 'healthy' : cell.health !== 'incident')) {
        cell.health = incident.planned ? 'maintenance' : 'incident'
      }
    }
  }
  const suspects = findSuspects(modelCells, start, slots)
  for (const suspect of suspects) {
    const cell = modelCells.find((c) => c.cell_id === suspect.cell_id)
    if (cell?.health === 'healthy') cell.health = 'suspect'
    suspect.series.expected_mb = suspect.series.expected_mb.map((v) => v === null ? null : +v.toFixed(1))
  }

  const health = { incident: 0, suspect: 0, maintenance: 0, healthy: 0, decommissioned: 0 }
  for (const cell of modelCells) health[cell.health]++
  const perIntervalBytes = new Array(slots).fill(0)
  const perIntervalPrbSum = new Array(slots).fill(0)
  const perIntervalPrbCount = new Array(slots).fill(0)
  const byVendorBytes = {}
  let allPrbSum = 0, allPrbCount = 0
  for (const cell of modelCells) {
    byVendorBytes[cell.vendor] = (byVendorBytes[cell.vendor] ?? 0) + cell.d.vol.reduce((a, b) => a + b, 0)
    for (let i = 0; i < slots; i++) {
      perIntervalBytes[i] += cell.d.vol[i]
      if (Number.isFinite(cell.d.prb[i])) {
        perIntervalPrbSum[i] += cell.d.prb[i]
        perIntervalPrbCount[i]++
        allPrbSum += cell.d.prb[i]
        allPrbCount++
      }
    }
  }
  const traffic = {
    per_interval_gb: perIntervalBytes.map((v) => +(v / 1e9).toFixed(3)),
    by_vendor_gb: Object.fromEntries(Object.entries(byVendorBytes).map(([v, n]) => [v, +(n / 1e9).toFixed(1)])),
    prb: {
      per_interval_pct: perIntervalPrbSum.map((n, i) =>
        perIntervalPrbCount[i] ? +(n / perIntervalPrbCount[i]).toFixed(2) : null),
    },
  }
  const missing = modelCells.reduce((n, c) => n + c.missing_intervals, 0)
  const summary = {
    window: { start: new Date(start).toISOString(), end: isoAt(start, slots) },
    traffic_gb: +(Object.values(byVendorBytes).reduce((a, b) => a + b, 0) / 1e9).toFixed(2),
    incidents: {
      unplanned: incidents.filter((i) => !i.planned).length,
      planned: incidents.filter((i) => i.planned).length,
      total: incidents.length,
    },
    minimum_down_intervals: minimumDownIntervals,
    sleeping_suspects: suspects.length,
    avg_prb_pct: allPrbCount ? +(allPrbSum / allPrbCount).toFixed(1) : null,
    cells: modelCells.length,
    sites: new Set(modelCells.map((c) => c.site_id)).size,
    health,
    cell_intervals: { missing },
  }
  const qualityOut = {
    ...quality,
    duplicates_dropped: quality.dupes,
    counter_restarts: quality.restarts,
    prb_empty: quality.prbNull,
    prb_scale_applied: prbScale,
  }
  const cellData = new Map(modelCells.map((cell) => [cell.cell_id, cell]))
  return {
    start: new Date(start).toISOString(),
    step_min: 5,
    slots,
    cells: modelCells,
    cellData,
    incidents,
    suspects,
    windows: maintenance.map(({ start_ms, end_ms, ...w }) => ({
      ...w,
      start: new Date(start_ms).toISOString(),
      end: new Date(end_ms).toISOString(),
    })),
    map: modelCells.map((cell) => ({
      id: cell.cell_id,
      site: cell.site_id,
      vendor: cell.vendor,
      states: cell.chars.join(''),
    })),
    summary,
    quality: qualityOut,
    traffic,
    prb: traffic.prb,
  }
}
