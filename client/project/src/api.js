const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? '' : 'https://digiplus-pp6x.onrender.com')
).replace(/\/+$/, '')

async function j(url, opt) {
  const r = await fetch(`${API_BASE_URL}${url}`, opt)
  if (!r.ok) throw Object.assign(new Error(`${r.status} ${r.statusText}`), { status: r.status })
  return r.json()
}

export const api = {
  status: () => j('/api/status'),
  summary: () => j('/api/summary'),
  incidents: () => j('/api/incidents?limit=1000'),
  incident: (id) => j(`/api/incidents/${encodeURIComponent(id)}`),
  map: () => j('/api/map'),
  cells: () => j('/api/cells'),
  cell: (id) => j(`/api/cells/${encodeURIComponent(id)}`),
  sleeping: () => j('/api/sleeping'),
  traffic: () => j('/api/traffic'),
  maintenance: () => j('/api/maintenance'),
  ingest: () => j('/api/ingest', { method: 'POST' }),
}