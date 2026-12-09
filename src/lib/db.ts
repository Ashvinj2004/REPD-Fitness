import Dexie, { type Table } from 'dexie'
import { uid } from './dates'

// ───────────────────────── Types ─────────────────────────

export type Sex = 'male' | 'female'
export type Goal = 'muscle' | 'fat_loss' | 'recomp' | 'strength' | 'general'
export type Experience = 'beginner' | 'intermediate' | 'advanced'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'very'
export type Split = 'bro' | 'ppl' | 'ul' | 'custom'

/** Every synced row carries these. `deleted` is a tombstone so deletes sync across devices. */
export interface Synced {
  id: string
  updatedAt: number
  deleted?: boolean
}

export interface MacroTargets {
  kcal: number
  protein: number
  fat: number
  carbs: number
}

export interface Profile extends Synced {
  id: 'me'
  onboarded: boolean
  name: string
  sex: Sex
  age: number
  heightCm: number
  weightKg: number
  activity: Activity
  goal: Goal
  experience: Experience
  creatine: boolean
  creatineG: number
  creatineStart?: string
  /** Manual calorie nudges from the weight coach, applied to carbs. */
  kcalAdjust: number
  /** If set, replaces computed targets entirely. */
  overrideTraining?: MacroTargets | null
  overrideRest?: MacroTargets | null
  waterOverrideMl?: number | null
  /** Optional weekly-average weight band (e.g. 79–81). */
  weightMin?: number | null
  weightMax?: number | null
  compoundIncrement: number
  smallIncrement: number
  deloadEveryWeeks: number
  rescanEveryWeeks: number
  cycleStart: string
  deloadUntil?: string | null
  lastDeloadAt?: string | null
  sound: boolean
  vibrate: boolean
  acceptedDisclaimer: boolean
  /** daily cardio target: minutes OR steps (either one counts) */
  cardioGoalMin?: number
  /** gym picked in Community → Gyms near me (shown to friends) */
  homeGym?: { name: string; lat: number; lon: number; id: string } | null
  /** REPD gym you joined or asked to join (status lives in gyms/{id}/members/{uid}) */
  membership?: { gymId: string; gymName: string } | null
  /** how they use REPD: lifter (default), trainer or gym owner — decides the home screen */
  role?: 'lifter' | 'trainer' | 'owner'
  /** false for trainers/owners who skipped the body/training setup */
  lifterSetup?: boolean
  /** last staff role, so a trainer/owner can back out of the lifter setup */
  staffRole?: 'trainer' | 'owner'
  /** gym you train clients at (status lives in gyms/{id}/trainers/{uid}) */
  trainerAt?: { gymId: string; gymName: string } | null
  stepsGoal?: number
  /** let my gym trainer update my plan and calorie targets directly (otherwise I review each update) */
  coachAuto?: boolean
  /** roles whose intro tour was shown */
  toursSeen?: string[]
}

export interface ExerciseDef {
  id: string
  name: string
  sets: number
  repMin: number
  /** null = "Max" (as many reps as possible) */
  repMax: number | null
  restSec: number
  notes: string
  /** Suggested starting load in kg, null = find a working weight. For bodyweight moves this is ADDED weight. */
  startWeight: number | null
  compound: boolean
  bodyweight?: boolean
  /** Per-exercise override of the progression jump (kg). */
  increment?: number | null
}

export interface DayDef {
  id: string
  name: string
  rest: boolean
  exercises: ExerciseDef[]
}

export interface Program extends Synced {
  id: 'me'
  split: Split
  name: string
  source: 'auto' | 'user' | 'import'
  days: DayDef[]
}

export interface SetLog {
  weight: number | null
  reps: number | null
  done: boolean
}

export interface ExLog {
  exId: string
  name: string
  compound: boolean
  bodyweight?: boolean
  repMin: number
  repMax: number | null
  targetSets: number
  restSec: number
  sets: SetLog[]
  note: string
}

export interface Workout extends Synced {
  kind: 'workout' | 'rest'
  dayId: string
  dayIndex: number
  dayName: string
  date: string
  startedAt: number
  finishedAt: number
  deload: boolean
  exercises: ExLog[]
  /** exIds where the working weight went up vs. the previous session */
  progressed: string[]
  note?: string
  /** finished early: some planned sets/exercises weren't done */
  partial?: boolean
}

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snacks'

export interface FoodEntry extends Synced {
  date: string
  meal: Meal
  label: string
  grams?: number | null
  kcal: number
  protein: number
  fat: number
  carbs: number
  at: number
}

export interface SavedFood extends Synced {
  label: string
  /** values are per serving of `servingG` grams (or per 1 serving if servingG is null) */
  servingG: number | null
  kcal: number
  protein: number
  fat: number
  carbs: number
  uses: number
  /** packaged foods you added yourself — scanning this barcode finds it again */
  barcode?: string | null
}

/** One row per calendar day: id = 'YYYY-MM-DD' */
export interface Daily extends Synced {
  weightKg?: number | null
  steps?: number | null
  waistCm?: number | null
  waterMl: number
  creatine: boolean
}

export interface Scan extends Synced {
  date: string
  weightKg: number
  bodyFatPct?: number | null
  fatMassKg?: number | null
  smmKg?: number | null
  visceral?: number | null
  bmr?: number | null
  note?: string
}

export interface Photo extends Synced {
  date: string
  pose: 'front' | 'side' | 'back' | 'other'
  dataUrl: string
  note?: string
}

export type CardioType = 'walk' | 'incline' | 'stairmaster' | 'cycle' | 'elliptical' | 'run' | 'stairs' | 'rower' | 'swim' | 'other'
export type Intensity = 'easy' | 'moderate' | 'hard'

export interface Cardio extends Synced {
  date: string
  type: CardioType
  intensity: Intensity
  minutes: number
  distanceKm?: number | null
  /** treadmill incline, % */
  inclinePct?: number | null
  /** average heart rate (bpm) from a watch / chest strap / machine */
  avgHr?: number | null
  /** average power (W) from a bike or rower display */
  avgWatts?: number | null
  /** calories shown by the machine / watch / health app — used instead of the estimate */
  kcal?: number | null
  /** steps during this session (from phone / watch / machine) */
  steps?: number | null
  /** where kcal/steps came from */
  source?: 'estimate' | 'machine' | 'health'
  note?: string
  /** set when logged with the stopwatch */
  startedAt?: number | null
}

export interface ManualPR extends Synced {
  date: string
  exercise: string
  weightKg: number
  reps: number
}

/** Device-local key/value (never synced): active workout draft, sync cursors. */
export interface KV {
  key: string
  value: unknown
}

export const SYNCED_TABLES = ['profile', 'program', 'workouts', 'foods', 'savedFoods', 'daily', 'scans', 'photos', 'prs', 'cardio'] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

class RepdDB extends Dexie {
  profile!: Table<Profile, string>
  program!: Table<Program, string>
  workouts!: Table<Workout, string>
  foods!: Table<FoodEntry, string>
  savedFoods!: Table<SavedFood, string>
  daily!: Table<Daily, string>
  scans!: Table<Scan, string>
  photos!: Table<Photo, string>
  prs!: Table<ManualPR, string>
  cardio!: Table<Cardio, string>
  kv!: Table<KV, string>

  constructor() {
    super('repd')
    this.version(1).stores({
      profile: 'id, updatedAt',
      program: 'id, updatedAt',
      workouts: 'id, date, finishedAt, updatedAt',
      foods: 'id, date, updatedAt',
      savedFoods: 'id, updatedAt',
      daily: 'id, updatedAt',
      scans: 'id, date, updatedAt',
      photos: 'id, date, updatedAt',
      prs: 'id, date, updatedAt',
      kv: 'key',
    })
    this.version(2).stores({ cardio: 'id, date, updatedAt' })
  }
}

export const db = new RepdDB()

/** Remove every row from this device (all tables, incl. sync cursors). Used on sign-out / account switch. */
export async function wipeLocalData(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
  })
}

// ───────────────────────── Writes (sync-aware) ─────────────────────────

type Pusher = (table: SyncedTable, row: Synced) => void
let pusher: Pusher | null = null
/** The sync module registers itself here so every local write is mirrored to the cloud when signed in. */
export function setPusher(p: Pusher | null) {
  pusher = p
}
export function pushRow(table: SyncedTable, row: Synced) {
  pusher?.(table, row)
}

export async function save<T extends Synced>(table: SyncedTable, row: Omit<T, 'updatedAt' | 'id'> & { id?: string }): Promise<T> {
  const full = { ...row, id: row.id ?? uid(), updatedAt: Date.now() } as unknown as T
  await (db[table] as unknown as Table<T, string>).put(full)
  pusher?.(table, full)
  return full
}

export async function patch<T extends Synced>(table: SyncedTable, id: string, changes: Partial<T>): Promise<void> {
  const t = db[table] as unknown as Table<T, string>
  const cur = await t.get(id)
  if (!cur) return
  const next = { ...cur, ...changes, updatedAt: Date.now() }
  await t.put(next)
  pusher?.(table, next)
}

export async function remove(table: SyncedTable, id: string): Promise<void> {
  await patch(table, id, { deleted: true } as Partial<Synced>)
}

export const alive = <T extends Synced>(rows: T[]) => rows.filter((r) => !r.deleted)

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await db.kv.get(key))?.value as T | undefined
}
export async function kvSet(key: string, value: unknown) {
  await db.kv.put({ key, value })
}
export async function kvDel(key: string) {
  await db.kv.delete(key)
}

export async function getDaily(date: string): Promise<Daily> {
  const d = await db.daily.get(date)
  return d && !d.deleted ? d : { id: date, updatedAt: 0, waterMl: 0, creatine: false }
}

export async function patchDaily(date: string, changes: Partial<Daily>) {
  const cur = await getDaily(date)
  await save<Daily>('daily', { ...cur, ...changes, id: date, deleted: false })
}
