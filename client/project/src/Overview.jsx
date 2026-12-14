import { LineChart } from './Charts.jsx'
import { useC } from './Ctx.js'
import { HEALTH, fmtDT, fmtDur, fmtGB, fmtHM, fmtN, slotMs } from './Util.js'

const Kpi = ({ tone, label, value, sub }) => (
  <div className={`cx-card cx-kpi tone-${tone}`}>
    <small>{label}</small>
    <b>{value}</b>
    <span>{sub}</span>
  </div>
)

export default function Overview() {
  const { data, tz, openCell, goMap } = useC()
  const { summary: s, traffic, quality: q, incidents } = data
  const start = data.map.start
  const xLabel = (i) => {
    const ms = slotMs(start, i)
    return i % 288 === 0 ? fmtDT(ms, tz) : fmtHM(ms, tz)
  }
  const shade = incidents.map((i) => ({ from: i.start_slot, to: i.end_slot, color: i.planned ? '#ffd15c' : '#ff6b3d', opacity: i.planned ? 0.35 : 0.3 }))
  const top = incidents.filter((i) => !i.planned).sort((a, b) => b.down_cell_intervals - a.down_cell_intervals).slice(0, 5)
  const hTotal = Object.values(s.health).reduce((a, b) => a + b, 0)
  const byV = Object.entries(traffic.by_vendor_gb).map(([k, v]) => `${k} ${fmtGB(v)}`).join(' · ')

  return (
    <>
      <div className="cx-head">
        <div>
          <p className="cx-eyebrow">{fmtDT(s.window.start, tz)} to {fmtDT(Date.parse(s.window.end) - 300000, tz)} · {tz}</p>
          <h1>What happened on the network</h1>
        </div>
        <a className="btn btn--primary" href="/console/incidents">All incidents</a>
      </div>

      <section className="cx-grid4">
        <Kpi tone="sky" label="Traffic carried" value={fmtGB(s.traffic_gb)} sub={byV} />
        <Kpi tone="rose" label="Unplanned incidents" value={s.incidents.unplanned} sub={`${s.incidents.planned} planned · ${s.incidents.total} total`} />
        <Kpi tone="lilac" label="Sleeping suspects" value={s.sleeping_suspects} sub="Up, but carrying nothing" />
        <Kpi tone="mint" label="Average PRB" value={`${s.avg_prb_pct}%`} sub={`${s.cells} cells · ${s.sites} sites`} />
      </section>

      {data.comparison && (
        <section className="cx-card">
          <div className="cx-card__h">
            <h3>Before and after the late-data update</h3>
            <small className="cx-muted">Base feed compared with the late addendum</small>
          </div>
          <div className="cx-compare">
            {[
              { label: 'Before', file: 'kpi_5min.csv', stats: data.comparison.before },
              { label: 'After', file: 'kpi_5min.csv + kpi_late.csv', stats: data.comparison.after },
            ].map(({ label, file, stats }) => (
              <article className="cx-compare__panel" key={label}>
                <h4>{label}</h4>
                <p className="cx-muted">{file}</p>
                <dl className="cx-dl">
                  <dt>Rows ingested</dt><dd>{fmtN(stats.rows)}</dd>
                  <dt>Duplicates dropped</dt><dd>{fmtN(stats.duplicates_dropped)}</dd>
                  <dt>Total traffic (GB)</dt><dd>{stats.traffic_gb.toFixed(2)}</dd>
                  <dt>Unplanned incidents</dt><dd>{stats.unplanned_incidents}</dd>
                  <dt>Total incidents</dt><dd>{stats.total_incidents}</dd>
                  <dt>Down intervals required</dt><dd>{stats.minimum_down_intervals}</dd>
                </dl>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="cx-card">
        <div className="cx-card__h">
          <h3>Network traffic per 5 minutes</h3>
          <span className="cx-legend"><i style={{ background: '#ff6b3d' }} />Unplanned<i style={{ background: '#ffd15c' }} />Planned</span>
        </div>
        <LineChart
          series={[{ data: traffic.per_interval_gb, color: '#1b1b2f' }]}
          xLabel={xLabel}
          yFmt={(v) => `${Math.round(v)}`}
          shade={shade}
          tip={(i) => [fmtDT(slotMs(start, i), tz), `${traffic.per_interval_gb[i].toFixed(1)} GB`]}
        />
      </section>

      <section className="cx-cols">
        <div className="cx-card">
          <div className="cx-card__h"><h3>Needs attention</h3><small className="cx-muted">Unplanned, by impact</small></div>
          <ul className="cx-list">
            {top.map((i) => (
              <li key={i.id}>
                <a href="/console/incidents" className="cx-row">
                  <span className="cx-pill tone-rose">{i.id}</span>
                  <b>{i.site_id}</b>
                  <span className="cx-muted">{fmtDT(i.start, tz)} · {fmtDur(i.duration_min)} · {i.cell_count} cell{i.cell_count > 1 ? 's' : ''}</span>
                </a>
              </li>
            ))}
            {!top.length && <li className="cx-muted">No unplanned incidents.</li>}
          </ul>
          <div className="cx-card__h" style={{ marginTop: 18 }}><h3>Sleeping suspects</h3></div>
          <ul className="cx-list">
            {data.suspects.map((c) => (
              <li key={c.cell_id}>
                <button className="cx-row" onClick={() => openCell(c.cell_id)}>
                  <span className="cx-pill tone-lilac">{c.confidence}</span>
                  <b>{c.cell_id}</b>
                  <span className="cx-muted">{c.silent_minutes} min silent · ~{c.expected_gb} GB missing</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="cx-stack">
          <div className="cx-card">
            <div className="cx-card__h"><h3>Cell health</h3><button className="cx-link" onClick={() => goMap('')}>Open map →</button></div>
            <div className="cx-hbar">
              {Object.entries(HEALTH).map(([k, h]) => s.health[k] ? <i key={k} style={{ width: `${(s.health[k] / hTotal) * 100}%`, background: h.color }} title={`${h.label}: ${s.health[k]}`} /> : null)}
            </div>
            <ul className="cx-hleg">
              {Object.entries(HEALTH).map(([k, h]) => (
                <li key={k}><i style={{ background: h.color }} />{h.label}<b>{s.health[k] ?? 0}</b></li>
              ))}
            </ul>
          </div>

          <div className="cx-card">
            <div className="cx-card__h"><h3>Data quality</h3><small className="cx-muted">what the pipeline fixed</small></div>
            <dl className="cx-dl">
              <dt>Rows read</dt><dd>{fmtN(q.rows)}</dd>
              <dt>Duplicates dropped</dt><dd>{fmtN(q.duplicates_dropped)}</dd>
              <dt>Late rows (max {q.maxLateMin} min)</dt><dd>{fmtN(q.late)}</dd>
              {q.late_file_rows > 0 && <><dt>Late-feed rows applied</dt><dd>{fmtN(q.late_file_rows)}</dd></>}
              {q.late_file_rows > 0 && <>
                <dt>Updated total traffic (GB)</dt><dd>{s.traffic_gb.toFixed(2)}</dd>
                <dt>Unplanned incidents (new rule)</dt><dd>{s.incidents.unplanned}</dd>
              </>}
              <dt>Counter restarts</dt><dd>{fmtN(q.counter_restarts)}</dd>
              <dt>Missing cell-intervals</dt><dd>{fmtN(s.cell_intervals.missing)}</dd>
              <dt>Empty PRB values</dt><dd>{fmtN(q.prb_empty)}</dd>
              <dt>Workers</dt><dd>{q.workers}</dd>
            </dl>
            {q.late_file_rows > 0 && (
              <p className="cx-note">
                <b>Change request applied.</b> {fmtN(q.late_file_rows)} late-feed rows were merged using the highest ingest_seq. Incidents now require 3 consecutive down intervals.
              </p>
            )}
            {Object.keys(q.prb_scale_applied).length > 0 && (
              <p className="cx-note">
                <b>{Object.keys(q.prb_scale_applied).join(', ')}</b> reports PRB as a 0 to 1 fraction, so values are multiplied by 100 to match the 0 to 100% rule.
              </p>
            )}
          </div>
        </div>
      </section>

      <section className="cx-card">
        <div className="cx-card__h"><h3>Average PRB utilisation</h3><small className="cx-muted">empty values excluded</small></div>
        <LineChart
          height={150}
          yMax={100}
          series={[{ data: traffic.prb.per_interval_pct, color: '#ff6b3d' }]}
          xLabel={xLabel}
          yFmt={(v) => `${Math.round(v)}%`}
          tip={(i) => [fmtDT(slotMs(start, i), tz), `${traffic.prb.per_interval_pct[i] ?? '–'}%`]}
        />
      </section>
    </>
  )
}