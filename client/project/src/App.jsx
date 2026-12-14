import { useEffect, useRef, useState } from 'react'
import Console from './Console.jsx'
import { useLinkInterceptor, usePath } from './Router.js'
import './App.css'

/* ---------- tiny helpers ---------- */

function useReveal() {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          el.classList.add('in')
          io.disconnect()
        }
      },
      { threshold: 0.15 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return ref
}

function Reveal({ as: Tag = 'div', className = '', delay = 0, children, ...rest }) {
  const ref = useReveal()
  return (
    <Tag ref={ref} className={`rv ${className}`} style={{ transitionDelay: `${delay}ms` }} {...rest}>
      {children}
    </Tag>
  )
}

const Squiggle = () => (
  <svg className="squiggle" viewBox="0 0 219 46" fill="none" aria-hidden="true">
    <path d="M4 30c24-18 46 14 70-2s44-16 66-2 48 8 74-10" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
  </svg>
)

const Sparkle = ({ className = '' }) => (
  <svg className={`sparkle ${className}`} viewBox="0 0 34 34" aria-hidden="true">
    <path d="M17 0c1.2 9.6 7.4 15.8 17 17-9.6 1.2-15.8 7.4-17 17-1.2-9.6-7.4-15.8-17-17C9.6 15.8 15.8 9.6 17 0z" fill="currentColor" />
  </svg>
)

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d="M3 9h12M10 4l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

const Icon = ({ name }) => {
  const p = {
    pulse: <path d="M2 12h4l3-8 5 16 3-8h5" />,
    map: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
    moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
    bars: <path d="M5 20V10M12 20V4M19 20v-7" />,
    check: <path d="M4 12l5 5L20 6" />,
  }[name]
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p}
    </svg>
  )
}

/* Stacked, one-word-per-line heading like the reference */
function StackHead({ words, hl = [], as: Tag = 'h2', className = '' }) {
  return (
    <Tag className={`stack ${className}`}>
      {words.map((w, i) => (
        <span key={i} className={hl.includes(i) ? 'hl' : ''}>
          {w}
        </span>
      ))}
    </Tag>
  )
}

/* ---------- data ---------- */

const NAV = [
  ['Home', '#top'],
  ['Views', '#views'],
  ['How it works', '#how'],
  ['Rules', '#rules'],
  ['FAQ', '#faq'],
]

const MARQUEE = [
  'Duplicates dropped',
  'Late rows handled',
  'Counter restarts fixed',
  'Planned vs unplanned',
  'Sleeping-cell suspects',
  'Streamed, never loaded whole',
  'Missing row ≠ down',
]

const VIEWS = [
  { icon: 'pulse', tone: 'mint', title: 'Incidents', text: 'Every outage on one timeline: 3+ down intervals in a row, merged per site, split into planned and unplanned.' },
  { icon: 'map', tone: 'sky', title: 'Cell map', text: 'All 480 cells across all 576 intervals. Spot the red, grey and quiet patches at a glance.' },
  { icon: 'moon', tone: 'lilac', title: 'Sleeping cells', text: 'Available all day, silent when busy. Suspects come with the evidence that flagged them.' },
  { icon: 'bars', tone: 'sun', title: 'Traffic', text: 'Volume from a running counter, restarts handled, summed in GB for the whole network.' },
]

const STATS = [
  ['480', 'Cells reporting'],
  ['576', 'Five-minute intervals'],
  ['278k', 'Rows streamed in'],
]

const STEPS = [
  { n: '01', title: 'Stream in', when: '— row by row', text: 'kpi_5min.csv is read as a live feed across several workers. The file is never loaded whole.' },
  { n: '02', title: 'Clean up', when: '— rules R1 to R4', text: 'Duplicates resolved by ingest_seq, late rows accepted, counters turned into real volume.' },
  { n: '03', title: 'Detect', when: '— rules R5 to R7', text: 'Incidents with 3+ consecutive down intervals are merged per site and tagged planned or unplanned. Sleeping cells scored on evidence.' },
]

const PERKS = [
  ['Trust the data', 'The data wins over the dictionary. Findings are noted, not hidden.'],
  ['Late-row safe', 'Rows can land up to 2 hours after their interval.'],
  ['Evidence first', 'Every suspect shows the numbers behind the flag.'],
  ['No login', 'Open the page, see last night.'],
]

const RULES = [
  { code: 'R1', tone: 'rose', title: 'Duplicates', text: 'One reading per cell per interval. Highest ingest_seq wins.' },
  { code: 'R3', tone: 'sky', title: 'Traffic', text: 'Volume is this reading minus the previous. Lower means restart, so volume is the reading itself.' },
  { code: 'R4', tone: 'mint', title: 'Down', text: 'Only when avail_sec is 0. A missing row is not an outage.' },
  { code: 'R6', tone: 'sun', title: 'Planned', text: 'Fully inside a maintenance window for its site. Everything else is unplanned.' },
]

const TRIAGE = [
  { tone: 'rose', title: 'Unplanned', text: 'Down 3+ intervals, no approved window.' },
  { tone: 'sun', title: 'Planned', text: 'Fully inside a maintenance window.' },
  { tone: 'lilac', title: 'Missing row', text: 'Grey on the map. Not an outage.' },
  { tone: 'mint', title: 'Decommissioned', text: 'Switched off for good. Silence expected.' },
]

const BANDS = [
  'UUUUUUUUUUDDDDDDUUUUUUUUUUUUUUUUUUUU',
  'UUUUUUUUUUDDDDDDUUUUUUUUUUUUUUUUUUUU',
  'UUUUUUUUUUUDDDDUUUUUUUUUU..UUUUUUUUU',
  'UUUUUUUUUUUUUUUUUUPPPPPPPPPUUUUUUUUU',
  'UUUUUUUUUUUUUUUUUUPPPPPPPPPUUUUUUUUU',
  'UUUUUDUUUUUUUUUUUUUUUUUUUUUUUUUUUUUU',
]
const BAND_LABELS = ['MH4471-1', 'MH4471-2', 'MH4471-3', 'MH4132-1', 'MH4132-2', 'MH2447-2']

const OUTCOMES = [
  { tone: 'mint', quote: 'One screen told us what broke, whether it was planned, and which site to call first.', who: 'Night shift', role: 'What the console answers' },
  { tone: 'sky', quote: 'Traffic totals finally match the counters, restarts and all.', who: 'Capacity team', role: 'What the pipeline fixes' },
  { tone: 'lilac', quote: 'A cell that is up but silent at peak hour now shows up with proof.', who: 'Field ops', role: 'What the suspects list finds' },
]

const STACK = [
  { name: 'Pipeline', price: 'Ingest', sub: 'Live feed, many workers.', list: ['Row-by-row streaming', 'More than one worker', 'Dedup and late-row logic', 'Counter to volume'] },
  { name: 'Detection', price: 'Detect', sub: 'Incidents plus your own sleeper method.', list: ['Rules R1 to R7', 'Merged site incidents', 'Planned vs unplanned', 'Sleeping-cell scoring'], popular: true },
  { name: 'Console', price: 'See', sub: 'One page for the next shift.', list: ['Incident list', 'Cell map over time', 'Suspects with evidence', 'No login screen'] },
]

const FAQ = [
  ['How is an incident counted?', 'Three or more down intervals in a row for a cell. Incidents on the same site that overlap in time are merged and count as one.'],
  ['What is the difference between down and missing?', 'A cell is down only when avail_sec is 0. If the row never arrived, the interval is grey on the map and is not an outage.'],
  ['How is traffic worked out?', 'dl_bytes_total is a running counter. Volume is this reading minus the cell’s previous reading. A lower reading means a restart, so the volume is the reading itself. A first reading counts as zero.'],
  ['What is a sleeping cell?', 'A cell that reports as available but carries no traffic at a time when it is normally busy. A few are planted on day 2, and each suspect is shown with its evidence.'],
  ['Why stream the file?', 'The feed is built to arrive in order, late or twice. Reading it row by row with several workers keeps memory flat and mirrors how a real collector behaves.'],
]

/* ---------- sections ---------- */

function Nav() {
  const [open, setOpen] = useState(false)
  return (
    <header className="nav">
      <div className="nav__bar">
        <a href="#top" className="brand" aria-label="DigiPlus home">
          <span className="brand__mark">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12h4l3-7 5 14 3-7h5" />
            </svg>
          </span>
          Digi<b>Plus</b>
        </a>
        <nav className={`nav__links ${open ? 'open' : ''}`}>
          {NAV.map(([l, h]) => (
            <a key={l} href={h} onClick={() => setOpen(false)}>
              {l}
            </a>
          ))}
          <a className="btn btn--primary nav__cta-m" href="/console" onClick={() => setOpen(false)}>
            Open console
          </a>
        </nav>
        <a className="btn btn--primary nav__cta" href="/console">
          Open console <Arrow />
        </a>
        <button className="burger" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span /><span />
        </button>
      </div>
    </header>
  )
}

function HeroVisual() {
  return (
    <div className="hv">
      <Sparkle className="hv__s1" />
      <Sparkle className="hv__s2" />
      <div className="hv__main">
        <div className="hv__top">
          <span>Last night · 00:00 to 06:00</span>
          <span className="pill pill--live">● Replay</span>
        </div>
        <div className="hv__grid">
          {BANDS.slice(0, 5).map((row, r) => (
            <div key={r} className="hv__row">
              {row.slice(0, 28).split('').map((c, i) => (
                <i key={i} className={`c c--${c}`} />
              ))}
            </div>
          ))}
        </div>
        <div className="hv__legend">
          <span><i className="c c--U" /> Up</span>
          <span><i className="c c--D" /> Down</span>
          <span><i className="c c--P" /> Planned</span>
          <span><i className="c c--." /> Missing</span>
        </div>
      </div>
      <div className="hv__card hv__card--inc">
        <small>Unplanned incident</small>
        <b>MH4471</b>
        <span>3 cells · 6 intervals · 30 min</span>
      </div>
      <div className="hv__card hv__card--sleep">
        <small>Sleeping suspect</small>
        <b>MH2447-2</b>
        <span>Up all day · 0 bytes at peak</span>
      </div>
      <div className="hv__card hv__card--gb">
        <small>Network traffic</small>
        <b>— GB</b>
        <span>Counters fixed</span>
      </div>
    </div>
  )
}

function Hero() {
  return (
    <section className="hero" id="top">
      <div className="wrap hero__in">
        <div className="hero__copy">
          <Reveal className="eyebrow">480 cells · 48 hours · one console</Reveal>
          <StackHead as="h1" className="hero__h" words={['See', 'what', 'broke', 'last', 'night']} hl={[2]} />
          <Reveal as="p" className="lead" delay={120}>
            DigiPlus streams a noisy network feed, cleans it, and tells the next shift what broke, how much traffic moved, and which cells look healthy but carry nothing.
          </Reveal>
          <Reveal className="hero__cta" delay={200}>
            <a className="btn btn--primary" href="/console">Open console <Arrow /></a>
            <a className="btn btn--ghost" href="#how">See how it works</a>
          </Reveal>
        </div>
        <Reveal className="hero__art" delay={150}>
          <HeroVisual />
        </Reveal>
      </div>
      <div className="marquee" aria-hidden="true">
        <div className="marquee__track">
          {[...MARQUEE, ...MARQUEE, ...MARQUEE, ...MARQUEE].map((t, i) => (
            <span key={i}>{t} <em>·</em></span>
          ))}
        </div>
      </div>
    </section>
  )
}

function SectionHead({ words, hl, aside, link }) {
  return (
    <div className="shead">
      <div className="shead__t">
        <StackHead words={words} hl={hl} className="stack--row" />
        <Squiggle />
      </div>
      {aside && <p className="shead__a">{aside}</p>}
      {link && <a className="btn btn--ghost" href={link[1]}>{link[0]}</a>}
    </div>
  )
}

function Views() {
  return (
    <section className="sec" id="views">
      <div className="wrap">
        <SectionHead words={['Pick', 'a', 'view']} hl={[2]} link={['Open console', '/console']} />
        <div className="grid4">
          {VIEWS.map((v, i) => (
            <Reveal key={v.title} className={`vcard tone-${v.tone}`} delay={i * 70}>
              <span className="vcard__i"><Icon name={v.icon} /></span>
              <h3>{v.title}</h3>
              <p>{v.text}</p>
              <span className="vcard__go"><Arrow /></span>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Proof() {
  return (
    <section className="sec sec--tight">
      <div className="wrap proof">
        <Reveal className="proof__l">
          <h3>Built to find the truth in messy data. Verified against the rules, not the dictionary.</h3>
          <a className="btn btn--primary" href="#rules">The rules <Arrow /></a>
        </Reveal>
        <div className="proof__stats">
          {STATS.map(([n, l], i) => (
            <Reveal key={l} className="stat" delay={i * 80}>
              <b>{n}</b>
              <span>{l}</span>
            </Reveal>
          ))}
          <p className="proof__note">Trusted by shifts. Proven on 48 hours of real counters.</p>
        </div>
      </div>
    </section>
  )
}

function How() {
  return (
    <section className="sec" id="how">
      <div className="wrap">
        <SectionHead words={['How', 'it', 'works']} hl={[2]} aside="Three steps from a raw feed to a screen the next shift can act on." />
        <div className="how">
          <div className="how__steps">
            {STEPS.map((s, i) => (
              <Reveal key={s.n} className="step" delay={i * 90}>
                <span className="step__n">{s.n}</span>
                <div>
                  <h3>{s.title}</h3>
                  <small>{s.when}</small>
                  <p>{s.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
          <div className="how__perks">
            {PERKS.map(([t, d], i) => (
              <Reveal key={t} className="perk" delay={i * 60}>
                <span className="perk__i"><Icon name="check" /></span>
                <div>
                  <h4>{t}</h4>
                  <p>{d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function Rules() {
  return (
    <section className="sec sec--tint" id="rules">
      <div className="wrap">
        <SectionHead words={['Meet', 'the', 'rules']} hl={[2]} aside="Seven rules turn rows into numbers you can defend. These four do the heavy lifting." />
        <div className="grid4">
          {RULES.map((r, i) => (
            <Reveal key={r.code} className={`rcard tone-${r.tone}`} delay={i * 70}>
              <span className="rcard__code">{r.code}</span>
              <h3>{r.title}</h3>
              <p>{r.text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Triage() {
  return (
    <section className="sec">
      <div className="wrap triage">
        <div>
          <p className="eyebrow">Triage</p>
          <StackHead words={['Know', 'what', 'you’re', 'looking', 'at']} hl={[4]} className="stack--row" />
          <Squiggle />
          <p className="lead">Not every red square is an incident, and not every silence is an outage. DigiPlus labels each state so nobody pages the wrong person.</p>
        </div>
        <div className="triage__list">
          {TRIAGE.map((t, i) => (
            <Reveal key={t.title} className={`trow tone-${t.tone}`} delay={i * 70}>
              <span className="trow__dot" />
              <div>
                <h4>{t.title}</h4>
                <p>{t.text}</p>
              </div>
              <Arrow />
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Replay() {
  const [mode, setMode] = useState('all')
  const tabs = [['all', 'All'], ['D', 'Unplanned'], ['P', 'Planned']]
  return (
    <section className="sec sec--tint">
      <div className="wrap replay">
        <Reveal className="replay__card">
          <div className="replay__tabs" role="tablist">
            {tabs.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>
                {l}
              </button>
            ))}
          </div>
          <div className="replay__grid">
            {BANDS.map((row, r) => (
              <div className="replay__row" key={r}>
                <span>{BAND_LABELS[r]}</span>
                <div>
                  {row.split('').map((c, i) => (
                    <i key={i} className={`c c--${c} ${mode !== 'all' && c !== mode && (c === 'D' || c === 'P') ? 'dim' : ''}`} />
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="replay__cap">One lone red square (last row) is not an incident. Two in a row is.</p>
        </Reveal>
        <div className="replay__copy">
          <p className="eyebrow">Cell map</p>
          <StackHead words={['Watch', 'the', 'night', 'unfold']} hl={[3]} className="stack--row" />
          <Squiggle />
          <p className="lead">Scrub through every five-minute slot. Filter by planned or unplanned and see exactly where the pain was concentrated.</p>
          <ul className="chips">
            <li>Per-site incidents</li>
            <li>Maintenance overlays</li>
            <li>Vendor filter</li>
            <li>PRB utilisation</li>
          </ul>
          <a className="btn btn--primary" href="#start">Open the map <Arrow /></a>
        </div>
      </div>
    </section>
  )
}

function Outcomes() {
  return (
    <section className="sec">
      <div className="wrap">
        <SectionHead words={['What', 'shifts', 'get']} hl={[2]} />
        <div className="grid3">
          {OUTCOMES.map((o, i) => (
            <Reveal key={o.who} className={`qcard tone-${o.tone}`} delay={i * 80}>
              <Sparkle className="qcard__s" />
              <p>“{o.quote}”</p>
              <div className="qcard__by">
                <span className="avatar">{o.who[0]}</span>
                <div>
                  <b>{o.who}</b>
                  <small>{o.role}</small>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Stack() {
  return (
    <section className="sec sec--tint">
      <div className="wrap">
        <SectionHead words={['Three', 'things', 'built']} hl={[2]} aside="Pipeline, detection and console. Any language, any stack." />
        <div className="grid3">
          {STACK.map((p, i) => (
            <Reveal key={p.name} className={`pcard ${p.popular ? 'pcard--pop' : ''}`} delay={i * 80}>
              {p.popular && <span className="pcard__badge">Core</span>}
              <small>{p.name}</small>
              <div className="pcard__price">{p.price}</div>
              <p>{p.sub}</p>
              <ul>
                {p.list.map((l) => (
                  <li key={l}><Icon name="check" /> {l}</li>
                ))}
              </ul>
              <a className="btn btn--ghost" href="#start">Details</a>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}

function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <section className="sec" id="faq">
      <div className="wrap faq">
        <div>
          <StackHead words={['No', 'guessing,', 'no', 'surprises']} hl={[1]} className="stack--row" />
          <Squiggle />
        </div>
        <div className="faq__list">
          {FAQ.map(([q, a], i) => (
            <div key={q} className={`qa ${open === i ? 'open' : ''}`}>
              <button aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                <span>{q}</span>
                <i aria-hidden="true">+</i>
              </button>
              <div className="qa__a"><p>{a}</p></div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Cta() {
  return (
    <section className="sec" id="start">
      <div className="wrap">
        <Reveal className="cta">
          <Sparkle className="cta__s1" />
          <Sparkle className="cta__s2" />
          <p className="eyebrow eyebrow--dark">Next shift</p>
          <StackHead words={['Start', 'with', 'last', 'night']} hl={[3]} className="stack--cta" />
          <p className="lead">Open the console and see incidents, the cell map and sleeping-cell suspects. No login, no setup.</p>
          <div className="hero__cta hero__cta--c">
            <a className="btn btn--dark" href="/console">Open console <Arrow /></a>
            <a className="btn btn--ghost-d" href="#how">Read the method</a>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot__in">
        <div className="foot__brand">
          <a href="#top" className="brand"><span className="brand__mark"><Icon name="pulse" /></span>Digi<b>Plus</b></a>
          <p>Network health, read from the data.</p>
          <form className="sub" onSubmit={(e) => e.preventDefault()}>
            <input type="email" placeholder="Email for release notes" aria-label="Email" />
            <button className="btn btn--primary" type="submit" aria-label="Subscribe"><Arrow /></button>
          </form>
        </div>
        <div>
          <h4>Pages</h4>
          <ul>
            {NAV.map(([l, h]) => <li key={l}><a href={h}>{l}</a></li>)}
          </ul>
        </div>
        <div>
          <h4>Console</h4>
          <ul>
            <li><a href="/console/incidents">Incidents</a></li>
            <li><a href="/console/map">Cell map</a></li>
            <li><a href="/console/sleeping">Sleeping cells</a></li>
          </ul>
        </div>
      </div>
      <div className="wrap foot__bar">
        <span>© 2026 DigiPlus</span>
        <span>Built from kpi_5min.csv, cells.csv and maintenance.csv</span>
      </div>
    </footer>
  )
}

export default function App() {
  const path = usePath()
  const isConsole = path === '/console' || path.startsWith('/console/')
  useLinkInterceptor()

  useEffect(() => {
    document.title = isConsole ? 'DigiPlus Console' : 'DigiPlus — Know what broke last night'
  }, [isConsole])

  if (isConsole) return <Console path={path} />

  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Views />
        <Proof />
        <How />
        <Rules />
        <Triage />
        <Replay />
        <Outcomes />
        <Stack />
        <Faq />
        <Cta />
      </main>
      <Footer />
    </>
  )
}