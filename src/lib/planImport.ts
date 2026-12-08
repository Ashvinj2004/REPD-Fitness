import { unzipSync, strFromU8 } from 'fflate'
import type { DayDef, ExerciseDef } from './db'
import { uid } from './dates'
import { LIBRARY } from './programs'

/**
 * Import a program from .xlsx or .csv.
 * Expected columns (header names are matched loosely):
 *   Day | Exercise | Sets | Reps | Start (kg) | Rest | Notes
 * e.g. "1 · Push A | Bench press | 4 | 5–7 | 50 | 2–3 min | Main lift"
 */

export async function importPlanFile(file: File): Promise<DayDef[]> {
  const buf = new Uint8Array(await file.arrayBuffer())
  const rows = file.name.toLowerCase().endsWith('.csv') ? parseCsv(strFromU8(buf)) : readXlsxFirstSheet(buf)
  return rowsToDays(rows)
}

function readXlsxFirstSheet(buf: Uint8Array): string[][] {
  const files = unzipSync(buf)
  const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml')
  const shared: string[] = []
  if (files['xl/sharedStrings.xml']) {
    const doc = parse(strFromU8(files['xl/sharedStrings.xml']))
    for (const si of Array.from(doc.getElementsByTagName('si'))) {
      shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent ?? '').join(''))
    }
  }
  const sheetName = Object.keys(files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0]
  if (!sheetName) throw new Error('No worksheet found in that file.')
  const doc = parse(strFromU8(files[sheetName]))
  const out: string[][] = []
  for (const row of Array.from(doc.getElementsByTagName('row'))) {
    const vals: string[] = []
    for (const c of Array.from(row.getElementsByTagName('c'))) {
      const ref = c.getAttribute('r') ?? ''
      const col = colIndex(ref.replace(/\d+/g, ''))
      const t = c.getAttribute('t')
      const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
      let val = v
      if (t === 's') val = shared[Number(v)] ?? ''
      else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent ?? '').join('')
      vals[col] = val
    }
    out.push(Array.from(vals, (v) => v ?? ''))
  }
  return out
}

function colIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

const nums = (s: string) => (s.replace(',', '.').match(/\d+(\.\d+)?/g) ?? []).map(Number)

export function parseRest(s: string): number {
  const n = nums(s)
  if (!n.length) return 90
  const avg = n.length > 1 ? (n[0] + n[1]) / 2 : n[0]
  return /min/i.test(s) ? Math.round(avg * 60) : Math.round(avg)
}

export function parseReps(s: string): { repMin: number; repMax: number | null } {
  if (/max|amrap/i.test(s)) return { repMin: 1, repMax: null }
  const n = nums(s)
  if (!n.length) return { repMin: 8, repMax: 12 }
  return { repMin: n[0], repMax: n[1] ?? n[0] }
}

export function rowsToDays(rows: string[][]): DayDef[] {
  const header = rows.findIndex((r) => r.some((c) => /exercise/i.test(c)))
  if (header < 0) throw new Error('Couldn’t find a header row with an “Exercise” column.')
  const h = rows[header].map((c) => c.toLowerCase())
  const col = (re: RegExp) => h.findIndex((c) => re.test(c))
  const cDay = col(/day/)
  const cEx = col(/exercise/)
  const cSets = col(/sets?/)
  const cReps = col(/reps?/)
  const cStart = col(/start|weight|kg/)
  const cRest = col(/rest/)
  const cNotes = col(/note/)
  const days: DayDef[] = []
  for (const r of rows.slice(header + 1)) {
    const dayRaw = (r[cDay] ?? '').trim()
    const name = (r[cEx] ?? '').trim()
    if (!dayRaw && !name) continue
    const dayName = dayRaw.replace(/^\s*\d+\s*[·.\-:)]\s*/, '').trim() || dayRaw
    let day = days.find((d) => d.name === dayName)
    if (!day) {
      day = { id: uid(), name: dayName, rest: /rest/i.test(dayName), exercises: [] }
      days.push(day)
    }
    if (day.rest || !name) continue
    const sets = nums(r[cSets] ?? '')[0]
    if (!sets) continue
    const startRaw = r[cStart] ?? ''
    const bw = /bw|body/i.test(startRaw)
    const startNums = nums(startRaw)
    const lib = LIBRARY.find((l) => l.name.toLowerCase() === name.toLowerCase() || name.toLowerCase().includes(l.name.toLowerCase()))
    const ex: ExerciseDef = {
      id: uid(),
      name,
      sets,
      ...parseReps(r[cReps] ?? ''),
      restSec: parseRest(r[cRest] ?? ''),
      notes: [r[cNotes] ?? '', /plate/i.test(startRaw) ? `Start: ${startRaw}` : ''].filter(Boolean).join(' · '),
      startWeight: bw ? 0 : /plate/i.test(startRaw) ? null : startNums.length ? startNums[0] : null,
      compound: lib?.compound ?? /press|squat|dead|row|pull-?up|chin|dip|lunge|thrust/i.test(name),
      bodyweight: bw || lib?.bodyweight,
    }
    day.exercises.push(ex)
  }
  if (!days.length) throw new Error('No exercises found.')
  return days
}
