import type { Cardio, DayDef, ExerciseDef, ExLog, Profile, Program, SetLog, Workout } from './db'
import { addDays, daysBetween, weekStart } from './dates'

/** Epley estimated 1-rep max. */
export function e1rm(weight: number, reps: number): number {
  if (reps <= 0) return 0
  if (reps === 1) return weight
  return weight * (1 + reps / 30)
}

export const doneSets = (ex: ExLog) => ex.sets.filter((s) => s.done && s.reps != null && s.reps > 0)

/**
 * Next day due, based on the last *completed* entry (not the weekday) so missed days don't break the order.
 * Rest days pass automatically once their calendar day has gone by.
 */
export function nextDayIndex(program: Program, history: Workout[], today: string): number {
  const days = program.days
  if (!days.length) return 0
  const last = [...history].sort((a, b) => b.finishedAt - a.finishedAt)[0]
  if (!last) return days.findIndex((d) => !d.rest) >= 0 ? days.findIndex((d) => !d.rest) : 0
  let idx = days.findIndex((d) => d.id === last.dayId)
  if (idx < 0) idx = Math.min(last.dayIndex, days.length - 1)
  let next = (idx + 1) % days.length
  const elapsed = daysBetween(last.date, today)
  let restSeen = 0
  for (let guard = 0; guard < days.length && days[next].rest; guard++) {
    restSeen++
    if (elapsed > restSeen) next = (next + 1) % days.length
    else break
  }
  return next
}

/** Most recent non-deload session that contains this exercise. Matches on id, then on name. */
export function lastLogFor(ex: ExerciseDef, history: Workout[]): ExLog | null {
  const sorted = [...history].filter((w) => w.kind === 'workout' && !w.deload).sort((a, b) => b.finishedAt - a.finishedAt)
  for (const w of sorted) {
    const hit = w.exercises.find((e) => e.exId === ex.id) ?? w.exercises.find((e) => e.name.toLowerCase() === ex.name.toLowerCase())
    if (hit && doneSets(hit).length) return hit
  }
  return null
}

export function incrementFor(ex: ExerciseDef, p: Profile): number {
  return ex.increment ?? (ex.compound && !ex.bodyweight ? p.compoundIncrement : p.smallIncrement)
}

export interface Suggestion {
  weight: number | null
  reps: (number | null)[]
  addWeight: boolean
  /** missed the bottom of the rep range on every set → go lighter */
  lowerWeight: boolean
  /** no history for this exercise yet */
  firstTime: boolean
  estimated: boolean
  lastSummary: string | null
}

/**
 * Double progression:
 *  - hit the TOP of the rep range on ALL sets at the same weight → add weight next time
 *  - missed the BOTTOM of the range on ALL sets → about 10% lighter next time
 *  - "Max" rep exercises: add weight once every set passes 10 reps
 */
export function suggest(ex: ExerciseDef, history: Workout[], p: Profile, deload: boolean): Suggestion {
  const last = lastLogFor(ex, history)
  const nSets = deload ? Math.max(1, Math.ceil(ex.sets / 2)) : ex.sets
  if (!last) {
    // No suggested starting weight: the lifter picks their own (only a weight they set in their plan is used).
    return { weight: ex.startWeight, reps: Array(nSets).fill(ex.repMax == null ? null : ex.repMin), addWeight: false, lowerWeight: false, firstTime: true, estimated: false, lastSummary: null }
  }
  const sets = doneSets(last)
  const weights = sets.map((s) => s.weight ?? 0)
  const sameWeight = weights.every((w) => w === weights[0])
  const topWeight = Math.max(...weights)
  const enoughSets = sets.length >= Math.min(ex.sets, last.targetSets)
  let addWeight = false
  let lowerWeight = false
  if (sameWeight && enoughSets) {
    if (ex.repMax == null) addWeight = sets.every((s) => (s.reps ?? 0) > 10)
    else addWeight = sets.every((s) => (s.reps ?? 0) >= ex.repMax!)
  }
  if (sameWeight && ex.repMax != null && topWeight > 0 && sets.every((s) => (s.reps ?? 0) < ex.repMin)) lowerWeight = true
  if (deload) addWeight = false
  const inc = incrementFor(ex, p)
  const lighter = Math.max(0, Math.floor((topWeight * 0.9) / inc) * inc)
  const weight = addWeight ? round(topWeight + inc) : lowerWeight ? round(Math.min(lighter, topWeight - inc)) : topWeight
  const reps = Array.from({ length: nSets }, (_, i) => (addWeight || lowerWeight ? (ex.repMax == null ? null : ex.repMin) : (sets[i]?.reps ?? sets[sets.length - 1]?.reps ?? ex.repMin)))
  return { weight, reps, addWeight, lowerWeight, firstTime: false, estimated: false, lastSummary: summarize(sets, !!ex.bodyweight) }
}

export function summarize(sets: SetLog[], bodyweight: boolean): string {
  if (!sets.length) return ''
  const ws = sets.map((s) => s.weight ?? 0)
  const fmtW = (w: number) => (bodyweight ? (w > 0 ? `BW+${w}` : 'BW') : `${w}`)
  if (ws.every((w) => w === ws[0])) return `${fmtW(ws[0])}${bodyweight && ws[0] === 0 ? '' : ' kg'} × ${sets.map((s) => s.reps).join(', ')}`
  return sets.map((s) => `${fmtW(s.weight ?? 0)}×${s.reps}`).join(' · ')
}

const round = (n: number) => Math.round(n * 100) / 100

/** exIds whose working weight went up vs. their previous session. */
export function computeProgressed(w: Workout, history: Workout[]): string[] {
  const prior = history.filter((h) => h.id !== w.id && h.finishedAt < w.finishedAt)
  const out: string[] = []
  for (const ex of w.exercises) {
    const sets = doneSets(ex)
    if (!sets.length) continue
    const top = Math.max(...sets.map((s) => s.weight ?? 0))
    const prev = lastLogFor({ id: ex.exId, name: ex.name } as ExerciseDef, prior)
    if (!prev) continue
    const prevTop = Math.max(...doneSets(prev).map((s) => s.weight ?? 0))
    if (top > prevTop) out.push(ex.exId)
  }
  return out
}

export interface LiftPoint {
  date: string
  best: number
  e1rm: number
  reps: number
}

/** Per-exercise time series (by name, so it survives program edits). */
export function liftSeries(name: string, history: Workout[]): LiftPoint[] {
  const pts: LiftPoint[] = []
  for (const w of [...history].sort((a, b) => a.finishedAt - b.finishedAt)) {
    if (w.kind !== 'workout') continue
    const ex = w.exercises.find((e) => e.name.toLowerCase() === name.toLowerCase())
    if (!ex) continue
    const sets = doneSets(ex)
    if (!sets.length) continue
    const best = sets.reduce((a, s) => ((s.weight ?? 0) > (a.weight ?? 0) || ((s.weight ?? 0) === (a.weight ?? 0) && (s.reps ?? 0) > (a.reps ?? 0)) ? s : a))
    const bestE = Math.max(...sets.map((s) => e1rm(s.weight ?? 0, s.reps ?? 0)))
    pts.push({ date: w.date, best: best.weight ?? 0, reps: best.reps ?? 0, e1rm: Math.round(bestE * 10) / 10 })
  }
  return pts
}

export interface PR {
  name: string
  weight: number
  reps: number
  e1rm: number
  date: string
  source: 'auto' | 'manual'
}

export function personalRecords(history: Workout[], manual: { exercise: string; weightKg: number; reps: number; date: string }[]): PR[] {
  const map = new Map<string, PR>()
  const consider = (pr: PR) => {
    const k = pr.name.toLowerCase()
    const cur = map.get(k)
    if (!cur || pr.e1rm > cur.e1rm) map.set(k, pr)
  }
  for (const w of history) {
    if (w.kind !== 'workout') continue
    for (const ex of w.exercises) {
      if (ex.bodyweight) continue
      for (const s of doneSets(ex)) {
        if (!s.weight) continue
        consider({ name: ex.name, weight: s.weight, reps: s.reps!, e1rm: Math.round(e1rm(s.weight, s.reps!) * 10) / 10, date: w.date, source: 'auto' })
      }
    }
  }
  for (const m of manual) consider({ name: m.exercise, weight: m.weightKg, reps: m.reps, e1rm: Math.round(e1rm(m.weightKg, m.reps) * 10) / 10, date: m.date, source: 'manual' })
  return [...map.values()].sort((a, b) => b.e1rm - a.e1rm)
}

export interface WeekSummary {
  start: string
  workouts: number
  planned: number
  sets: number
  progressed: number
  volumeKg: number
  cardioMin: number
}

export function weekSummaries(history: Workout[], program: Program, weeks = 8, today: string, cardio: Cardio[] = []): WeekSummary[] {
  const planned = program.days.filter((d) => !d.rest).length
  const out: WeekSummary[] = []
  let start = weekStart(today)
  for (let i = 0; i < weeks; i++) {
    const end = addDays(start, 7)
    const ws = history.filter((w) => w.kind === 'workout' && w.date >= start && w.date < end)
    let sets = 0
    let vol = 0
    for (const w of ws) for (const e of w.exercises) for (const s of doneSets(e)) {
      sets++
      vol += (s.weight ?? 0) * (s.reps ?? 0)
    }
    out.push({ start, workouts: ws.length, planned: Math.round((planned / Math.max(1, program.days.length)) * 7), sets, progressed: ws.filter((w) => w.progressed.length > 0).length, volumeKg: Math.round(vol), cardioMin: cardio.filter((c) => !c.deleted && c.date >= start && c.date < end).reduce((a, c) => a + c.minutes, 0) })
    start = addDays(start, -7)
  }
  return out
}

export function deloadDue(p: Profile, today: string): { due: boolean; active: boolean; weeksIn: number } {
  const active = !!p.deloadUntil && today <= p.deloadUntil
  const since = p.lastDeloadAt && p.lastDeloadAt > p.cycleStart ? p.lastDeloadAt : p.cycleStart
  const weeksIn = Math.floor(daysBetween(since, today) / 7)
  return { due: !active && weeksIn >= p.deloadEveryWeeks, active, weeksIn }
}

export function mainLiftNames(days: DayDef[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const d of days) for (const e of d.exercises) {
    if (e.compound && !seen.has(e.name.toLowerCase())) {
      seen.add(e.name.toLowerCase())
      out.push(e.name)
    }
  }
  return out
}

// ───── Calendar schedule ─────
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * Which plan day falls on a calendar date. Day 1 of the plan = Monday of the week the plan started,
 * then it repeats every N days. For a 7-day plan, that's simply Mon = day 1 … Sun = day 7.
 */
export function dayIndexForDate(program: Program, anchor: string, date: string): number {
  const n = program.days.length
  if (!n) return 0
  const d = daysBetween(weekStart(anchor), date)
  return ((d % n) + n) % n
}

/** Monday-first weekday index (0 = Monday) of a 'YYYY-MM-DD' date. */
export function weekdayIndex(date: string): number {
  return daysBetween(weekStart(date), date)
}
