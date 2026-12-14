export const SLOT_MS = 300000
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const p2 = (n) => String(n).padStart(2, '0')
const shifted = (ms, tz) => new Date(ms + (tz === 'IST' ? 19800000 : 0))

export const slotMs = (start, slot) => Date.parse(start) + slot * SLOT_MS
export const fmtHM = (ms, tz) => { const d = shifted(ms, tz); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` }
export const fmtDT = (iso, tz) => { const d = shifted(typeof iso === 'number' ? iso : Date.parse(iso), tz); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` }
export const fmtDur = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}` : `${min}m`)
export const fmtGB = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} TB` : `${n.toFixed(1)} GB`)
export const fmtN = (n) => Number(n).toLocaleString('en-US')

export const HEALTH = {
  incident: { label: 'Incident', rank: 0, color: '#ff6b3d' },
  suspect: { label: 'Sleeping suspect', rank: 1, color: '#b79cff' },
  maintenance: { label: 'Maintenance', rank: 2, color: '#ffd15c' },
  healthy: { label: 'Healthy', rank: 3, color: '#bdebd3' },
  decommissioned: { label: 'Decommissioned', rank: 4, color: '#8a879c' },
}

// codes: 0 up, 1 degraded, 2 down (unplanned incident), 3 down (planned), 4 lone down (not an incident), 5 missing row, 6 decommissioned
export const PALETTE = ['#bdebd3', '#e3f0a0', '#ff6b3d', '#ffc43d', '#ffb3a3', '#ddd8c8', '#8a879c']
export const CODE_LABEL = ['Up', 'Degraded', 'Down · unplanned', 'Down · planned', 'Down · single interval', 'Missing row', 'Decommissioned']

export function incIndex(incidents) {
  const m = new Map()
  for (const i of incidents) (m.get(i.site_id) ?? m.set(i.site_id, []).get(i.site_id)).push({ s: i.start_slot, e: i.end_slot, planned: i.planned })
  return m
}

export function buildCodes(states, site, idx) {
  const n = states.length
  const out = new Uint8Array(n)
  const list = idx.get(site) || []
  let i = 0
  while (i < n) {
    const ch = states[i]
    if (ch === 'D') {
      let j = i
      while (j < n && states[j] === 'D') j++
      for (let k = i; k < j; k++) {
        if (j - i < 2) out[k] = 4
        else { const inc = list.find((x) => k >= x.s && k <= x.e); out[k] = inc?.planned ? 3 : 2 }
      }
      i = j
      continue
    }
    out[i] = ch === 'U' ? 0 : ch === 'W' ? 1 : ch === '.' ? 5 : 6
    i++
  }
  return out
}