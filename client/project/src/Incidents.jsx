import { Fragment, useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { useC } from './Ctx.js'
import { fmtDT, fmtDur, fmtHM, slotMs } from './Util.js'

function Detail({ id }) {
  const { data, tz, openCell, goMap } = useC()
  const [d, setD] = useState(null)
  useEffect(() => { api.incident(id).then(setD) }, [id])
  if (!d) return <div className="cx-muted" style={{ padding: 16 }}>Loading…</div>
  return (
    <div className="cx-detail">
      <div className="cx-detail__top">
        <p>
          {d.planned
            ? <>Planned: fully inside <b>{d.ticket}</b> ({d.activity}) for {d.site_id}.</>
            : <>Unplanned: not fully inside any maintenance window for {d.site_id}.</>}
          {' '}Ends {fmtDT(d.end, tz)} (exclusive).
        </p>
        <button className="btn btn--ghost cx-sm" onClick={() => goMap(d.site_id)}>Show on map</button>
      </div>
      <table className="cx-t cx-t--in">
        <thead><tr><th>Cell</th><th>Down from</th><th>to</th><th>Intervals</th></tr></thead>
        <tbody>
          {d.cells.map((c) => (
            <tr key={c.cell_id + c.start_slot}>
              <td><button className="cx-chip" onClick={() => openCell(c.cell_id)}>{c.cell_id}</button></td>
              <td>{fmtDT(c.start, tz)}</td>
              <td>{fmtHM(slotMs(data.map.start, c.end_slot + 1), tz)}</td>
              <td>{c.intervals} × 5 min</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function Incidents() {
  const { data, tz } = useC()
  const [type, setType] = useState('all')
  const [sort, setSort] = useState('start')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)

  const list = useMemo(() => {
    let l = data.incidents.filter((i) => (type === 'all' || i.type === type) && (!q || i.site_id.toLowerCase().includes(q.toLowerCase()) || i.id.toLowerCase().includes(q.toLowerCase())))
    const by = { start: (a, b) => a.start_slot - b.start_slot, duration: (a, b) => b.duration_min - a.duration_min, impact: (a, b) => b.down_cell_intervals - a.down_cell_intervals }
    return [...l].sort(by[sort])
  }, [data.incidents, type, sort, q])

  const count = (t) => (t === 'all' ? data.incidents.length : data.incidents.filter((i) => i.type === t).length)

  return (
    <>
      <div className="cx-head">
        <div>
          <p className="cx-eyebrow">Rules R5 and R6</p>
          <h1>Incidents</h1>
        </div>
      </div>
      <div className="cx-card">
        <div className="cx-bar-tools">
          <div className="cx-seg">
            {[['all', 'All'], ['unplanned', 'Unplanned'], ['planned', 'Planned']].map(([k, l]) => (
              <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{l} <em>{count(k)}</em></button>
            ))}
          </div>
          <input className="cx-input" placeholder="Search site or ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="cx-input" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="start">Sort: time</option>
            <option value="impact">Sort: impact</option>
            <option value="duration">Sort: duration</option>
          </select>
        </div>
        <div className="cx-tw">
          <table className="cx-t">
            <thead>
              <tr><th>ID</th><th>Site</th><th>Start ({tz})</th><th>Duration</th><th>Cells down</th><th>Vendor</th><th>Type</th></tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <Fragment key={i.id}>
                  <tr className={`cx-clk ${open === i.id ? 'is-open' : ''}`} onClick={() => setOpen(open === i.id ? null : i.id)}>
                    <td className="cx-mono">{i.id}</td>
                    <td><b>{i.site_id}</b></td>
                    <td>{fmtDT(i.start, tz)}</td>
                    <td>{fmtDur(i.duration_min)}</td>
                    <td>{i.cell_count}</td>
                    <td>{i.vendors.join(', ')}</td>
                    <td><span className={`cx-pill ${i.planned ? 'tone-sun' : 'tone-rose'}`}>{i.planned ? `Planned · ${i.ticket}` : 'Unplanned'}</span></td>
                  </tr>
                  {open === i.id && (
                    <tr className="cx-exp"><td colSpan={7}><Detail id={i.id} /></td></tr>
                  )}
                </Fragment>
              ))}
              {!list.length && <tr><td colSpan={7} className="cx-muted" style={{ padding: 24 }}>No incidents match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}