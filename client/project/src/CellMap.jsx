import { useEffect, useMemo, useRef, useState } from 'react'
import { useC } from './Ctx.js'
import { CODE_LABEL, HEALTH, PALETTE, fmtDT, fmtHM, slotMs } from './Util.js'

const CW = 3 // internal pixels per interval
const AXIS = 24

export default function CellMap() {
  const { data, tz, codes, openCell, mapQuery, setMapQuery } = useC()
  const [vendor, setVendor] = useState('')
  const [health, setHealth] = useState('')
  const [q, setQ] = useState(mapQuery)
  const [hv, setHv] = useState(null)
  const cv = useRef(null)
  const slots = data.map.slots

  useEffect(() => setMapQuery(''), []) // eslint-disable-line react-hooks/exhaustive-deps

  const healthOf = useMemo(() => new Map(data.cells.map((c) => [c.cell_id, c.health])), [data.cells])
  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return data.map.cells
      .filter((c) => (!vendor || c.vendor === vendor) && (!health || healthOf.get(c.id) === health) && (!qq || c.id.toLowerCase().includes(qq) || c.site.toLowerCase().includes(qq)))
      .sort((a, b) => HEALTH[healthOf.get(a.id)].rank - HEALTH[healthOf.get(b.id)].rank || a.id.localeCompare(b.id))
  }, [data.map.cells, vendor, health, q, healthOf])

  const rh = rows.length <= 60 ? 14 : rows.length <= 160 ? 6 : 4
  const labels = rh >= 12

  useEffect(() => {
    const c = cv.current
    if (!c) return
    c.width = slots * CW
    c.height = Math.max(1, rows.length * rh)
    const g = c.getContext('2d')
    rows.forEach((r, y) => {
      const code = codes.get(r.id)
      let i = 0
      while (i < slots) {
        let j = i + 1
        while (j < slots && code[j] === code[i]) j++
        g.fillStyle = PALETTE[code[i]]
        g.fillRect(i * CW, y * rh, (j - i) * CW, rh - (rh > 5 ? 1 : 0))
        i = j
      }
    })
    g.fillStyle = 'rgba(27,27,47,.18)'
    for (let i = 0; i < slots; i += 72) g.fillRect(i * CW, 0, 1, c.height)
  }, [rows, rh, codes, slots])

  const move = (e) => {
    const r = cv.current.getBoundingClientRect()
    const col = Math.floor(((e.clientX - r.left) / r.width) * slots)
    const row = Math.floor((e.clientY - r.top) / (r.height / rows.length))
    setHv(col >= 0 && col < slots && row >= 0 && row < rows.length ? { col, row, x: e.clientX, y: e.clientY } : null)
  }
  const click = () => hv && openCell(rows[hv.row].id)
  const hvCell = hv && rows[hv.row]
  const hvCode = hv && codes.get(hvCell.id)[hv.col]

  return (
    <>
      <div className="cx-head">
        <div>
          <p className="cx-eyebrow">{rows.length} of {data.map.cells.length} cells × {slots} intervals</p>
          <h1>Cell map</h1>
        </div>
      </div>
      <div className="cx-card">
        <div className="cx-bar-tools">
          <input className="cx-input" placeholder="Search cell or site, e.g. MH9183" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="cx-input" value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">All vendors</option>
            {['ALPHA', 'BRAVO', 'CHARLIE'].map((v) => <option key={v}>{v}</option>)}
          </select>
          <select className="cx-input" value={health} onChange={(e) => setHealth(e.target.value)}>
            <option value="">All health</option>
            {Object.entries(HEALTH).map(([k, h]) => <option key={k} value={k}>{h.label}</option>)}
          </select>
        </div>
        <ul className="cx-maplegend">
          {PALETTE.map((c, i) => <li key={i}><i style={{ background: c }} />{CODE_LABEL[i]}</li>)}
        </ul>
        <div className="cx-map">
          {labels && (
            <div className="cx-map__labels" style={{ paddingTop: AXIS }}>
              {rows.map((r) => <button key={r.id} style={{ height: rh, lineHeight: `${rh}px` }} onClick={() => openCell(r.id)}>{r.id}</button>)}
            </div>
          )}
          <div className="cx-map__plot">
            <div className="cx-axis" style={{ height: AXIS }}>
              {Array.from({ length: Math.ceil(slots / 72) }, (_, k) => (
                <span key={k} style={{ left: `${((k * 72) / slots) * 100}%` }}>{k % 4 === 0 ? fmtDT(slotMs(data.map.start, k * 72), tz) : fmtHM(slotMs(data.map.start, k * 72), tz)}</span>
              ))}
            </div>
            <canvas ref={cv} style={{ width: '100%', height: rows.length * rh, cursor: 'pointer' }} onMouseMove={move} onMouseLeave={() => setHv(null)} onClick={click} />
            {!rows.length && <p className="cx-muted" style={{ padding: 24 }}>No cells match.</p>}
          </div>
        </div>
      </div>
      {hv && (
        <div className="cx-tip cx-tip--fixed" style={{ left: hv.x + 14, top: hv.y + 14 }}>
          <b>{hvCell.id}</b> · {hvCell.vendor}
          <div>{fmtDT(slotMs(data.map.start, hv.col), tz)}</div>
          <div><i className="cx-dot" style={{ background: PALETTE[hvCode] }} />{CODE_LABEL[hvCode]}</div>
        </div>
      )}
    </>
  )
}