import { LineChart } from './Charts.jsx'
import { useC } from './Ctx.js'
import { fmtDT, fmtDur, fmtHM, slotMs } from './Util.js'

export default function Sleeping() {
  const { data, tz, openCell } = useC()
  const start = data.map.start
  const xLabel = (i) => (i % 288 === 0 ? fmtDT(slotMs(start, i), tz) : fmtHM(slotMs(start, i), tz))

  return (
    <>
      <div className="cx-head">
        <div>
          <p className="cx-eyebrow">{data.suspects.length} suspects</p>
          <h1>Sleeping cells</h1>
        </div>
      </div>
      <p className="cx-method">
        <b>Method.</b> {data.method} A cell that is quiet at the same time every day is treated as routine, not asleep.
      </p>
      {!data.suspects.length && <div className="cx-card cx-muted">No sleeping cells found.</div>}
      <div className="cx-sus">
        {data.suspects.map((s) => (
          <article key={s.cell_id} className="cx-card cx-sus__c">
            <div className="cx-sus__h">
              <div>
                <h3>{s.cell_id}</h3>
                <span className="cx-muted">{s.vendor} · {s.band_mhz} MHz · site {s.site_id}</span>
              </div>
              <span className={`cx-pill ${s.confidence === 'high' ? 'tone-lilac' : 'tone-sun'}`}>{s.confidence} confidence</span>
            </div>
            <p className="cx-sus__why">{s.reason}</p>
            <dl className="cx-ev">
              <div><dt>Silent for</dt><dd>{fmtDur(s.silent_minutes)}</dd></div>
              <div><dt>Traffic missing</dt><dd>~{s.expected_gb} GB</dd></div>
              <div><dt>Availability</dt><dd>{s.avg_avail_pct}%</dd></div>
              <div><dt>PRB while silent</dt><dd>{s.avg_prb_pct ?? '–'}%</dd></div>
              <div><dt>RRC users</dt><dd>0</dd></div>
            </dl>
            <LineChart
              height={170}
              xLabel={xLabel}
              yFmt={(v) => `${Math.round(v)}`}
              shade={s.windows.map((w) => ({ from: w.start_slot, to: w.end_slot, color: '#b79cff', opacity: 0.3 }))}
              series={[
                { data: s.series.expected_mb, color: '#ff6b3d', dashed: true, width: 1.8 },
                { data: s.series.volume_mb, color: '#1b1b2f' },
              ]}
              tip={(i) => [fmtDT(slotMs(start, i), tz), `Actual ${s.series.volume_mb[i]} MB`, `Normal ${s.series.expected_mb[i] ?? '–'} MB`]}
            />
            <div className="cx-sus__f">
              <span className="cx-legend"><i style={{ background: '#1b1b2f' }} />Actual MB / 5 min<i style={{ background: '#ff6b3d' }} />Same time yesterday</span>
              <button className="btn btn--ghost cx-sm" onClick={() => openCell(s.cell_id)}>Cell detail</button>
            </div>
            <ul className="cx-wins">
              {s.windows.map((w) => <li key={w.start}>{fmtDT(w.start, tz)} to {fmtHM(Date.parse(w.end), tz)} · {fmtDur(w.intervals * 5)}</li>)}
            </ul>
          </article>
        ))}
      </div>
    </>
  )
}