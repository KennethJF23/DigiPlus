import { useEffect, useMemo, useState } from 'react'
import { Ctx } from './Ctx.js'
import { api } from './api.js'
import { navigate } from './Router.js'
import { buildCodes, fmtN, incIndex } from './Util.js'
import Overview from './Overview.jsx'
import Incidents from './Incidents.jsx'
import CellMap from './CellMap.jsx'
import Sleeping from './Sleeping.jsx'
import CellDrawer from './CellDrawer.jsx'
import './Console.css'




const TABS = [
  ['/console', 'Overview'],
  ['/console/incidents', 'Incidents'],
  ['/console/map', 'Cell map'],
  ['/console/sleeping', 'Sleeping cells'],
]

function useBackend() {
  const [state, setState] = useState({ phase: 'connecting' })
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let dead = false, timer
    const poll = async () => {
      try {
        const s = await api.status()
        if (dead) return
        if (s.state === 'done') {
          const [sum, inc, map, sleep, traffic, cells, maint] = await Promise.all([api.summary(), api.incidents(), api.map(), api.sleeping(), api.traffic(), api.cells(), api.maintenance()])
          if (dead) return
          setData({ summary: sum.summary, quality: sum.quality, comparison: sum.comparison, incidents: inc.incidents, map, suspects: sleep.suspects, method: sleep.method, traffic, cells: cells.cells, maintenance: maint, status: s })
          setState({ phase: 'ready' })
        } else if (s.state === 'error') {
          setState({ phase: 'error', msg: s.error })
        } else {
          setState({ phase: 'ingesting', status: s })
          timer = setTimeout(poll, 400)
        }
      } catch {
        if (dead) return
        setState({ phase: 'offline' })
        timer = setTimeout(poll, 2500)
      }
    }
    poll()
    return () => { dead = true; clearTimeout(timer) }
  }, [tick])

  const reingest = async () => {
    try { await api.ingest() } catch { /* ignore */ }
    setData(null)
    setState({ phase: 'connecting' })
    setTick((t) => t + 1)
  }
  return { state, data, reingest }
}

function Gate({ state }) {
  const st = state.status
  return (
    <div className="cx-gate">
      <div className="cx-card cx-gate__card">
        {state.phase === 'offline' && (
          <>
            <h2>Can’t reach the backend</h2>
            <p>Start it in another terminal, then this page connects on its own:</p>
            <pre>cd backend{'\n'}npm start</pre>
            <p className="cx-muted">Expecting the API on port 4000 (the Vite dev server proxies /api to it).</p>
          </>
        )}
        {state.phase === 'error' && (
          <>
            <h2>Ingest failed</h2>
            <pre>{state.msg}</pre>
          </>
        )}
        {(state.phase === 'connecting' || state.phase === 'ingesting') && (
          <>
            <h2>Reading the feed…</h2>
            <p className="cx-muted">
              {st ? `${st.phase ?? 'start'} · ${fmtN(st.rows ?? 0)} rows` : 'Connecting to the backend'}
            </p>
            <div className="cx-bar"><i style={{ width: `${st?.pct ?? 5}%` }} /></div>
          </>
        )}
      </div>
    </div>
  )
}

export default function Console({ path }) {
  const { state, data, reingest } = useBackend()
  const [tz, setTz] = useState('IST')
  const [drawer, setDrawer] = useState(null)
  const [mapQuery, setMapQuery] = useState('')

  useEffect(() => { document.title = 'DigiPlus Console' }, [])
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && setDrawer(null)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const codes = useMemo(() => {
    if (!data) return null
    const idx = incIndex(data.incidents)
    return new Map(data.map.cells.map((c) => [c.id, buildCodes(c.states, c.site, idx)]))
  }, [data])

  const ctx = {
    data, tz, codes,
    openCell: setDrawer,
    mapQuery, setMapQuery,
    goMap: (q) => { setMapQuery(q); navigate('/console/map') },
  }
  const view = path.startsWith('/console/incidents') ? <Incidents /> : path.startsWith('/console/map') ? <CellMap /> : path.startsWith('/console/sleeping') ? <Sleeping /> : <Overview />

  return (
    <Ctx.Provider value={ctx}>
      <div className="cx">
        <header className="cx-top">
          <div className="cx-top__in">
            <a href="/" className="brand" aria-label="DigiPlus home">
              <span className="brand__mark">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12h4l3-7 5 14 3-7h5" /></svg>
              </span>
              Digi<b>Plus</b>
            </a>
            <nav className="cx-tabs">
              {TABS.map(([to, label]) => (
                <a key={to} href={to} className={path === to || (to !== '/console' && path.startsWith(to)) ? 'on' : ''}>{label}</a>
              ))}
            </nav>
            <div className="cx-top__r">
              <div className="cx-seg" role="group" aria-label="Time zone">
                {['IST', 'UTC'].map((z) => (
                  <button key={z} className={tz === z ? 'on' : ''} onClick={() => setTz(z)}>{z}</button>
                ))}
              </div>
              <button className="cx-btn" onClick={reingest} title="Re-run the pipeline on the dataset">↻ Re-ingest</button>
            </div>
          </div>
        </header>
        <main className="cx-main">{state.phase === 'ready' && data ? view : <Gate state={state} />}</main>
        {drawer && data && <CellDrawer id={drawer} onClose={() => setDrawer(null)} />}
      </div>
    </Ctx.Provider>
  )
}