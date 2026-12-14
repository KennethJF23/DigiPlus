import { useEffect, useMemo, useState } from 'react'
import { api } from './api.js'
import { LineChart, StateStrip } from './Charts.jsx'
import { useC } from './Ctx.js'
import { HEALTH, buildCodes, fmtDT, fmtDur, fmtHM, incIndex, slotMs } from './Util.js'

export default function CellDrawer({ id, onClose }) {
  const { data, tz } = useC()
  const [d, setD] = useState(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    setD(null); setErr(false)
    api.cell(id).then(setD).catch(() => setErr(true))
  }, [id])

  const codes = useMemo(() => (d ? buildCodes(d.states, d.site_id, incIndex(data.incidents)) : null), [d, data.incidents])
  const start = data.map.start
  const xLabel = (i) => (i % 288 === 0 ? fmtDT(slotMs(start, i), tz) : fmtHM(slotMs(start, i), tz))
  const shade = d ? d.incident_details.flatMap((inc) => inc.cells.filter((c) => c.cell_id === id).map((c) => ({ from: c.start_slot, to: c.end_slot, color: inc.planned ? '#ffd15c' : '#ff6b3d', opacity: 0.35 }))) : []
  const h = d && HEALTH[d.health]
  const tip = (arr, unit, label) => (i) => [fmtDT(slotMs(start, i), tz), `${label} ${arr[i] ?? '–'}${unit}`]

  return (
    <div className="cx-drawer-wrap" onClick={onClose}>
      <aside className="cx-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Cell ${id}`}>
        <div className="cx-drawer__h">
          <div>
            <p className="cx-eyebrow">Cell</p>
            <h2>{id}</h2>
          </div>
          <button className="cx-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        {err && <p className="cx-muted">Could not load this cell.</p>}
        {!d && !err && <p className="cx-muted">Loading…</p>}
        {d && (
          <>
            <div className="cx-drawer__meta">
              <span className="cx-pill" style={{ background: h.color }}>{h.label}</span>
              <span>{d.vendor} · {d.band_mhz} MHz</span>
              <span>Site {d.site_id} · {d.cluster}</span>
            </div>
            <dl className="cx-ev">
              <div><dt>Availability</dt><dd>{d.availability_pct ?? '–'}%</dd></div>
              <div><dt>Traffic</dt><dd>{d.traffic_gb} GB</dd></div>
              <div><dt>Avg PRB</dt><dd>{d.avg_prb_pct ?? '–'}%</dd></div>
              <div><dt>Restarts</dt><dd>{d.restarts}</dd></div>
              <div><dt>Missing rows</dt><dd>{d.missing_intervals}</dd></div>
            </dl>
            {d.decommissioned_at && <p className="cx-note">Decommissioned {fmtDT(d.decommissioned_at, tz)}. Silence after that is expected.</p>}

            <h4>State over time</h4>
            <StateStrip codes={codes} />

            <h4>Traffic (MB per 5 min){d.suspect ? ' vs normal' : ''}</h4>
            <LineChart
              height={150}
              xLabel={xLabel}
              shade={shade}
              series={[...(d.suspect ? [{ data: d.suspect.series.expected_mb, color: '#ff6b3d', dashed: true, width: 1.6 }] : []), { data: d.series.volume_mb, color: '#1b1b2f' }]}
              tip={tip(d.series.volume_mb, ' MB', 'Traffic')}
            />
            <h4>PRB utilisation</h4>
            <LineChart height={120} yMax={100} xLabel={xLabel} yFmt={(v) => `${Math.round(v)}%`} shade={shade} series={[{ data: d.series.prb_pct, color: '#ff6b3d' }]} tip={tip(d.series.prb_pct, '%', 'PRB')} />
            <h4>RRC connected users</h4>
            <LineChart height={120} xLabel={xLabel} shade={shade} series={[{ data: d.series.rrc_conn, color: '#5b8def' }]} tip={tip(d.series.rrc_conn, '', 'Users')} />

            {d.incident_details.length > 0 && (
              <>
                <h4>Incidents on this site</h4>
                <ul className="cx-list">
                  {d.incident_details.map((i) => (
                    <li key={i.id} className="cx-row">
                      <span className={`cx-pill ${i.planned ? 'tone-sun' : 'tone-rose'}`}>{i.id}</span>
                      <b>{i.planned ? 'Planned' : 'Unplanned'}</b>
                      <span className="cx-muted">{fmtDT(i.start, tz)} · {fmtDur(i.duration_min)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {d.suspect && <p className="cx-note"><b>Why flagged.</b> {d.suspect.reason}</p>}
          </>
        )}
      </aside>
    </div>
  )
}