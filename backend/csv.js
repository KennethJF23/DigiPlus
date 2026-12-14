import { createReadStream } from 'node:fs'

/** Streams a file line by line without ever holding more than one chunk in memory. */
export async function* readLines(file) {
  let tail = ''
  for await (const chunk of createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 })) {
    const lines = (tail + chunk).split('\n')
    tail = lines.pop()
    for (const l of lines) yield l.endsWith('\r') ? l.slice(0, -1) : l
  }
  if (tail) yield tail
}

/** Small files only (cells, maintenance). */
export async function readTable(file) {
  const out = []
  let head = null
  for await (const line of readLines(file)) {
    if (!line) continue
    const f = line.split(',')
    if (!head) head = f
    else out.push(Object.fromEntries(head.map((h, i) => [h, f[i] ?? ''])))
  }
  return out
}