import { useEffect, useRef, useState } from 'react'
import { PALETTE } from './Util.js'

export function useWidth() {
  const ref = useRef(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))))
    ro.observe(el)
    setW(Math.max(200, el.clientWidth))
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

const niceMax = (m) => {
  if (!(m > 0)) return 1
  const p = 10 ** Math.floor(Math.log10(m))
  return (Math.ceil((m / p) * 2) / 2) * p
}

/** series: [{data, color, dashed, label}]. shade: [{from, to, color}] in slot indexes. tip(i) -> string[] */
export function LineChart({ series, height = 190, shade = [], xLabel, yFmt = (v) => Math.round(v), tip, yMax, tickEvery = 72 }) {
  const [ref, w] = useWidth()
  const [hv, setHv] = useState(null)
  const pad = { l: 46, r: 10, t: 10, b: 22 }
  const n = series[0].data.length
  const max = yMax ?? niceMax(Math.max(1e-9, ...series.flatMap((s) => s.data.filter((v) => v != null))))
  const iw = w - pad.l - pad.r
  const ih = height - pad.t - pad.b
  const x = (i) => pad.l + (i / (n - 1)) * iw
  const y = (v) => pad.t + ih - (Math.min(v, max) / max) * ih
  const path = (data) => {
    let d = '', pen = false
    data.forEach((v, i) => {
      if (v == null) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const ticks = [0, 1, 2, 3, 4].map((k) => (max * k) / 4)
  const xt = []
  for (let i = 0; i < n; i += tickEvery) xt.push(i)
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (n - 1))
    setHv(i < 0 || i >= n ? null : i)
  }
  return (
    <div className="cx-chart" ref={ref}>
      <svg width={w} height={height} onMouseMove={move} onMouseLeave={() => setHv(null)}>
        {ticks.map((t, k) => (
          <g key={k}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="cx-grid" />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="cx-tick">{yFmt(t)}</text>
          </g>
        ))}
        {shade.map((s, k) => (
          <rect key={k} x={x(s.from)} width={Math.max(2, x(s.to + 1) - x(s.from))} y={pad.t} height={ih} fill={s.color} opacity={s.opacity ?? 0.28} />
        ))}
        {xt.map((i) => (
          <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="cx-tick">{xLabel?.(i)}</text>
        ))}
        {series.map((s, k) => (
          <path key={k} d={path(s.data)} fill="none" stroke={s.color} strokeWidth={s.width ?? 2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {hv != null && <line x1={x(hv)} x2={x(hv)} y1={pad.t} y2={pad.t + ih} className="cx-cursor" />}
        {hv != null && series.map((s, k) => s.data[hv] != null && <circle key={k} cx={x(hv)} cy={y(s.data[hv])} r="4" fill="#fff" stroke={s.color} strokeWidth="2" />)}
      </svg>
      {hv != null && tip && (
        <div className="cx-tip" style={{ left: Math.min(Math.max(x(hv), 90), w - 90) }}>
          {tip(hv).map((t, k) => <div key={k}>{t}</div>)}
        </div>
      )}
    </div>
  )
}

/** One-row state strip for a cell. codes: Uint8Array from buildCodes. */
export function StateStrip({ codes, height = 26 }) {
  const [ref, w] = useWidth()
  const cv = useRef(null)
  useEffect(() => {
    const c = cv.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr
    c.height = height * dpr
    const g = c.getContext('2d')
    g.scale(dpr, dpr)
    const cw = w / codes.length
    for (let i = 0; i < codes.length; i++) {
      g.fillStyle = PALETTE[codes[i]]
      g.fillRect(i * cw, 0, Math.ceil(cw), height)
    }
  }, [codes, w, height])
  return (
    <div ref={ref} className="cx-strip">
      <canvas ref={cv} style={{ width: w, height }} />
    </div>
  )
}