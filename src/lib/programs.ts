import type { DayDef, ExerciseDef, Experience, Goal, Split } from './db'
import { uid } from './dates'

/**
 * Program generator.
 * - Volume: ~10–20 hard sets per muscle per week (Schoenfeld 2016; Baz-Valle 2022; Pelland 2025 shows
 *   diminishing returns). Every template hits each major muscle twice a week except the bro split.
 * - Rep ranges and rest are set per role & goal (see SCHEMES). Compound lifts get 2–3 min rest.
 * - Fat loss keeps the same loads & volume — lifting heavy is what holds onto muscle in a deficit (Roth 2022).
 */

export type Role = 'main' | 'secondary' | 'accessory'

interface LibEx {
  name: string
  muscle: string
  compound: boolean
  bodyweight?: boolean
}

export const LIBRARY: LibEx[] = [
  // Chest
  { name: 'Bench press', muscle: 'Chest', compound: true },
  { name: 'Incline bench', muscle: 'Chest', compound: true },
  { name: 'Incline DB press', muscle: 'Chest', compound: true },
  { name: 'DB bench press', muscle: 'Chest', compound: true },
  { name: 'Machine chest press', muscle: 'Chest', compound: true },
  { name: 'Dips', muscle: 'Chest', compound: true, bodyweight: true },
  { name: 'Push-ups', muscle: 'Chest', compound: true, bodyweight: true },
  { name: 'Pec dec', muscle: 'Chest', compound: false },
  { name: 'Low-to-high cable fly', muscle: 'Chest', compound: false },
  { name: 'Cable crossover', muscle: 'Chest', compound: false },
  // Back
  { name: 'Pull-ups', muscle: 'Back', compound: true, bodyweight: true },
  { name: 'Chin-ups', muscle: 'Back', compound: true, bodyweight: true },
  { name: 'Barbell row', muscle: 'Back', compound: true },
  { name: 'T-bar row', muscle: 'Back', compound: true },
  { name: 'Chest-supported row', muscle: 'Back', compound: true },
  { name: 'One-arm DB row', muscle: 'Back', compound: true },
  { name: 'Lat pulldown', muscle: 'Back', compound: true },
  { name: 'Close-grip pulldown', muscle: 'Back', compound: true },
  { name: 'Seated cable row', muscle: 'Back', compound: true },
  { name: 'Straight-arm pulldown', muscle: 'Back', compound: false },
  { name: 'Shrug', muscle: 'Traps', compound: false },
  { name: 'Back extension', muscle: 'Lower back', compound: false, bodyweight: true },
  // Shoulders
  { name: 'Overhead press', muscle: 'Shoulders', compound: true },
  { name: 'Shoulder press', muscle: 'Shoulders', compound: true },
  { name: 'Machine shoulder press', muscle: 'Shoulders', compound: true },
  { name: 'Lateral raise', muscle: 'Shoulders', compound: false },
  { name: 'Cable lateral raise', muscle: 'Shoulders', compound: false },
  { name: 'Reverse pec dec', muscle: 'Rear delts', compound: false },
  { name: 'Face pull', muscle: 'Rear delts', compound: false },
  // Arms
  { name: 'Barbell curl', muscle: 'Biceps', compound: false },
  { name: 'Hammer curl', muscle: 'Biceps', compound: false },
  { name: 'Incline DB curl', muscle: 'Biceps', compound: false },
  { name: 'Preacher curl', muscle: 'Biceps', compound: false },
  { name: 'Cable curl', muscle: 'Biceps', compound: false },
  { name: 'Rope pushdown', muscle: 'Triceps', compound: false },
  { name: 'Skull crushers', muscle: 'Triceps', compound: false },
  { name: 'Overhead extension', muscle: 'Triceps', compound: false },
  { name: 'Close-grip bench', muscle: 'Triceps', compound: true },
  { name: 'Wrist curl', muscle: 'Forearms', compound: false },
  // Legs
  { name: 'Squat', muscle: 'Quads', compound: true },
  { name: 'Front squat', muscle: 'Quads', compound: true },
  { name: 'Hack squat', muscle: 'Quads', compound: true },
  { name: 'Leg press', muscle: 'Quads', compound: true },
  { name: 'Bulgarian split squat', muscle: 'Quads', compound: true },
  { name: 'Walking lunge', muscle: 'Quads', compound: true },
  { name: 'Leg extension', muscle: 'Quads', compound: false },
  { name: 'Deadlift', muscle: 'Posterior chain', compound: true },
  { name: 'Romanian deadlift', muscle: 'Hamstrings', compound: true },
  { name: 'Hip thrust', muscle: 'Glutes', compound: true },
  { name: 'Hamstring curl', muscle: 'Hamstrings', compound: false },
  { name: 'Calf raise', muscle: 'Calves', compound: false },
  { name: 'Hip adduction', muscle: 'Adductors', compound: false },
  // Core
  { name: 'Cable crunch', muscle: 'Abs', compound: false },
  { name: 'Hanging leg raise', muscle: 'Abs', compound: false, bodyweight: true },
  { name: 'Plank', muscle: 'Abs', compound: false, bodyweight: true },
]

const lib = (name: string) => LIBRARY.find((l) => l.name === name) ?? { name, muscle: 'Other', compound: false }

type T = [name: string, role: Role, setsOverride?: number]
interface Tpl {
  name: string
  rest?: boolean
  ex: T[]
}

// ───── Templates ─────
// PPL: a proven 6-day push/pull/legs layout (A/B variants, each muscle twice a week).
const PPL: Tpl[] = [
  { name: 'Push A', ex: [['Bench press', 'main', 4], ['Incline DB press', 'secondary'], ['Machine shoulder press', 'secondary'], ['Low-to-high cable fly', 'accessory'], ['Lateral raise', 'accessory', 4], ['Rope pushdown', 'accessory']] },
  { name: 'Pull A', ex: [['Pull-ups', 'main', 4], ['Barbell row', 'secondary'], ['Lat pulldown', 'secondary'], ['Face pull', 'accessory'], ['Hammer curl', 'accessory'], ['Preacher curl', 'accessory']] },
  { name: 'Legs A', ex: [['Squat', 'main', 4], ['Leg press', 'secondary'], ['Hamstring curl', 'accessory'], ['Leg extension', 'accessory'], ['Calf raise', 'accessory', 4]] },
  { name: 'Push B', ex: [['Incline bench', 'main', 4], ['Pec dec', 'accessory'], ['Shoulder press', 'secondary'], ['Lateral raise', 'accessory', 4], ['Skull crushers', 'accessory'], ['Overhead extension', 'accessory']] },
  { name: 'Pull B', ex: [['T-bar row', 'main', 4], ['Close-grip pulldown', 'secondary'], ['Seated cable row', 'secondary'], ['Reverse pec dec', 'accessory'], ['Incline DB curl', 'accessory'], ['Shrug', 'accessory']] },
  { name: 'Legs B', ex: [['Romanian deadlift', 'main', 4], ['Leg press', 'secondary'], ['Hamstring curl', 'accessory'], ['Leg extension', 'accessory'], ['Calf raise', 'accessory', 4], ['Back extension', 'accessory']] },
  { name: 'Rest', rest: true, ex: [] },
]

const UL: Tpl[] = [
  { name: 'Upper A', ex: [['Bench press', 'main', 4], ['Barbell row', 'main', 4], ['Overhead press', 'secondary'], ['Lat pulldown', 'secondary'], ['Lateral raise', 'accessory'], ['Barbell curl', 'accessory', 2], ['Rope pushdown', 'accessory', 2]] },
  { name: 'Lower A', ex: [['Squat', 'main', 4], ['Romanian deadlift', 'secondary'], ['Leg press', 'secondary'], ['Hamstring curl', 'accessory'], ['Calf raise', 'accessory', 4], ['Cable crunch', 'accessory']] },
  { name: 'Rest', rest: true, ex: [] },
  { name: 'Upper B', ex: [['Incline DB press', 'main', 4], ['Pull-ups', 'main', 4], ['Seated cable row', 'secondary'], ['Machine shoulder press', 'secondary'], ['Pec dec', 'accessory'], ['Hammer curl', 'accessory', 2], ['Overhead extension', 'accessory', 2]] },
  { name: 'Lower B', ex: [['Deadlift', 'main', 3], ['Bulgarian split squat', 'secondary'], ['Leg extension', 'accessory'], ['Hamstring curl', 'accessory'], ['Calf raise', 'accessory', 4], ['Hanging leg raise', 'accessory']] },
  { name: 'Rest', rest: true, ex: [] },
  { name: 'Rest', rest: true, ex: [] },
]

const BRO: Tpl[] = [
  { name: 'Chest', ex: [['Bench press', 'main', 4], ['Incline DB press', 'secondary', 4], ['Machine chest press', 'secondary'], ['Low-to-high cable fly', 'accessory'], ['Pec dec', 'accessory']] },
  { name: 'Back', ex: [['Pull-ups', 'main', 4], ['Barbell row', 'main', 4], ['Lat pulldown', 'secondary'], ['Seated cable row', 'secondary'], ['Straight-arm pulldown', 'accessory'], ['Back extension', 'accessory']] },
  { name: 'Shoulders', ex: [['Overhead press', 'main', 4], ['Machine shoulder press', 'secondary'], ['Lateral raise', 'accessory', 4], ['Cable lateral raise', 'accessory'], ['Reverse pec dec', 'accessory'], ['Shrug', 'accessory']] },
  { name: 'Legs', ex: [['Squat', 'main', 4], ['Romanian deadlift', 'secondary', 4], ['Leg press', 'secondary'], ['Leg extension', 'accessory'], ['Hamstring curl', 'accessory'], ['Calf raise', 'accessory', 4]] },
  { name: 'Arms', ex: [['Close-grip bench', 'secondary'], ['Barbell curl', 'accessory'], ['Skull crushers', 'accessory'], ['Incline DB curl', 'accessory'], ['Rope pushdown', 'accessory'], ['Hammer curl', 'accessory']] },
  { name: 'Rest', rest: true, ex: [] },
  { name: 'Rest', rest: true, ex: [] },
]

export const SPLITS: Record<Exclude<Split, 'custom'>, { label: string; days: string; blurb: string; tpl: Tpl[] }> = {
  ppl: { label: 'Push / Pull / Legs', days: '6 days', blurb: 'Each muscle twice a week. High volume, great for building muscle.', tpl: PPL },
  ul: { label: 'Upper / Lower', days: '4 days', blurb: 'Each muscle twice a week with more rest. Best balance of time and results.', tpl: UL },
  bro: { label: 'Bro split', days: '5 days', blurb: 'One muscle group per day, lots of sets each. Classic bodybuilding style.', tpl: BRO },
}

interface Scheme {
  sets: number
  repMin: number
  repMax: number
  rest: number
}

const SCHEMES: Record<Goal, Record<Role, Scheme>> = {
  muscle: { main: { sets: 4, repMin: 5, repMax: 7, rest: 150 }, secondary: { sets: 3, repMin: 8, repMax: 10, rest: 120 }, accessory: { sets: 3, repMin: 10, repMax: 15, rest: 75 } },
  recomp: { main: { sets: 4, repMin: 5, repMax: 7, rest: 150 }, secondary: { sets: 3, repMin: 8, repMax: 10, rest: 120 }, accessory: { sets: 3, repMin: 10, repMax: 15, rest: 75 } },
  fat_loss: { main: { sets: 4, repMin: 5, repMax: 7, rest: 150 }, secondary: { sets: 3, repMin: 8, repMax: 10, rest: 105 }, accessory: { sets: 3, repMin: 12, repMax: 15, rest: 60 } },
  strength: { main: { sets: 5, repMin: 3, repMax: 5, rest: 180 }, secondary: { sets: 3, repMin: 6, repMax: 8, rest: 150 }, accessory: { sets: 3, repMin: 8, repMax: 12, rest: 90 } },
  general: { main: { sets: 3, repMin: 6, repMax: 10, rest: 120 }, secondary: { sets: 3, repMin: 8, repMax: 12, rest: 90 }, accessory: { sets: 2, repMin: 12, repMax: 15, rest: 60 } },
}

const NOTES: Record<Role, string> = {
  main: 'Main lift — 2–3 warm-up sets first. Stop 1–2 reps short of failure.',
  secondary: '',
  accessory: 'Last set can go to failure.',
}

export function makeExercise(name: string, role: Role, goal: Goal, exp: Experience, setsOverride?: number): ExerciseDef {
  const l = lib(name)
  const s = SCHEMES[goal][role]
  let sets = setsOverride ?? s.sets
  if (goal === 'strength' && role === 'main') sets = Math.max(sets, s.sets)
  if (goal === 'general') sets = Math.min(sets, s.sets + (role === 'main' ? 0 : 1))
  if (exp === 'beginner' && role !== 'main') sets = Math.max(2, sets - 1)
  if (exp === 'advanced' && role === 'main' && goal !== 'general') sets += 1
  const isMax = l.bodyweight && (name === 'Pull-ups' || name === 'Chin-ups' || name === 'Dips') && goal !== 'strength'
  return {
    id: uid(),
    name,
    sets,
    repMin: isMax ? 1 : s.repMin,
    repMax: isMax ? null : s.repMax,
    restSec: s.rest,
    notes: isMax ? 'As many good reps as possible. Add weight once you pass 10 on every set.' : NOTES[role],
    startWeight: l.bodyweight ? 0 : null,
    compound: l.compound,
    bodyweight: l.bodyweight,
  }
}

export function generateProgram(split: Exclude<Split, 'custom'>, goal: Goal, exp: Experience): DayDef[] {
  return SPLITS[split].tpl.map((d) => ({
    id: uid(),
    name: d.name,
    rest: !!d.rest,
    exercises: d.ex.map(([n, r, s]) => makeExercise(n, r, goal, exp, s)),
  }))
}

/** Empty skeleton for "I'll build it myself". */
export function blankProgram(split: Exclude<Split, 'custom'>): DayDef[] {
  return SPLITS[split].tpl.map((d) => ({ id: uid(), name: d.name, rest: !!d.rest, exercises: [] }))
}

export function newExercise(name: string): ExerciseDef {
  const l = lib(name)
  return { id: uid(), name, sets: 3, repMin: 8, repMax: 12, restSec: l.compound ? 120 : 75, notes: '', startWeight: l.bodyweight ? 0 : null, compound: l.compound, bodyweight: l.bodyweight }
}

export function repLabel(e: { repMin: number; repMax: number | null }): string {
  if (e.repMax == null) return 'Max'
  return e.repMin === e.repMax ? `${e.repMax}` : `${e.repMin}–${e.repMax}`
}

export function restLabel(sec: number): string {
  if (sec < 120) return `${sec} s`
  return sec % 60 === 0 ? `${sec / 60} min` : `${(sec / 60).toFixed(1)} min`
}

export function trainingDaysPerWeek(days: DayDef[]): number {
  if (!days.length) return 0
  return Math.round((days.filter((d) => !d.rest).length / days.length) * 7)
}

// ───── Build your own split ─────
// Each focus has an A and B variant so repeating a focus in a week gives different exercises.

export type Focus = 'push' | 'pull' | 'legs' | 'upper' | 'lower' | 'full' | 'chest' | 'back' | 'shoulders' | 'arms' | 'glutes' | 'core' | 'rest'

const day = (n: string) => PPL.concat(UL, BRO).find((d) => d.name === n)!.ex

const FULL_A: T[] = [['Squat', 'main', 3], ['Bench press', 'main', 3], ['Barbell row', 'secondary'], ['Romanian deadlift', 'secondary'], ['Lateral raise', 'accessory'], ['Cable crunch', 'accessory']]
const FULL_B: T[] = [['Deadlift', 'main', 3], ['Overhead press', 'main', 3], ['Pull-ups', 'secondary'], ['Leg press', 'secondary'], ['Incline DB press', 'secondary'], ['Hammer curl', 'accessory']]
const GLUTES_A: T[] = [['Hip thrust', 'main', 4], ['Romanian deadlift', 'secondary', 4], ['Bulgarian split squat', 'secondary'], ['Hamstring curl', 'accessory'], ['Hip adduction', 'accessory']]
const GLUTES_B: T[] = [['Romanian deadlift', 'main', 4], ['Hip thrust', 'secondary'], ['Walking lunge', 'secondary'], ['Back extension', 'accessory'], ['Hamstring curl', 'accessory']]
const CORE: T[] = [['Hanging leg raise', 'accessory'], ['Cable crunch', 'accessory'], ['Plank', 'accessory']]

export const FOCUS: Record<Focus, { label: string; a: T[]; b: T[] }> = {
  push: { label: 'Push', a: day('Push A'), b: day('Push B') },
  pull: { label: 'Pull', a: day('Pull A'), b: day('Pull B') },
  legs: { label: 'Legs', a: day('Legs A'), b: day('Legs B') },
  upper: { label: 'Upper', a: day('Upper A'), b: day('Upper B') },
  lower: { label: 'Lower', a: day('Lower A'), b: day('Lower B') },
  full: { label: 'Full body', a: FULL_A, b: FULL_B },
  chest: { label: 'Chest', a: day('Chest'), b: day('Chest') },
  back: { label: 'Back', a: day('Back'), b: day('Back') },
  shoulders: { label: 'Shoulders', a: day('Shoulders'), b: day('Shoulders') },
  arms: { label: 'Arms', a: day('Arms'), b: day('Arms') },
  glutes: { label: 'Glutes & hams', a: GLUTES_A, b: GLUTES_B },
  core: { label: 'Core', a: CORE, b: CORE },
  rest: { label: 'Rest', a: [], b: [] },
}

export interface CustomDay {
  focus: Focus
  /** optional custom name, e.g. "Chest & Tri" */
  name?: string
}

/** Turn a user-designed rotation into a program. auto=false gives empty days to fill yourself. */
export function generateCustom(days: CustomDay[], goal: Goal, exp: Experience, auto: boolean): DayDef[] {
  const seen: Partial<Record<Focus, number>> = {}
  return days.map((d) => {
    const n = (seen[d.focus] = (seen[d.focus] ?? 0) + 1)
    const f = FOCUS[d.focus]
    const tpl = n % 2 === 1 ? f.a : f.b
    const repeats = days.filter((x) => x.focus === d.focus).length > 1 && f.a !== f.b
    const defaultName = d.focus === 'rest' ? 'Rest' : repeats ? `${f.label} ${n % 2 === 1 ? 'A' : 'B'}` : f.label
    return {
      id: uid(),
      name: d.name?.trim() || defaultName,
      rest: d.focus === 'rest',
      exercises: auto && d.focus !== 'rest' ? tpl.map(([name, role, sets]) => makeExercise(name, role, goal, exp, sets)) : [],
    }
  })
}

/** Weekly hard sets per muscle group for a program (for the builder's balance hint). */
export function weeklySetsByMuscle(days: DayDef[]): Record<string, number> {
  const out: Record<string, number> = {}
  const perWeek = days.length ? 7 / days.length : 1
  for (const d of days) for (const e of d.exercises) {
    const m = lib(e.name).muscle
    out[m] = (out[m] ?? 0) + e.sets * perWeek
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k])
  return out
}
