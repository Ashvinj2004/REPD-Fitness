import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import type { ExerciseDef, Profile, Program, Workout } from '../lib/db'
import { computeTargets, mifflinRMR, waterTarget, coach } from '../lib/nutrition'
import { dayIndexForDate, e1rm, nextDayIndex, suggest, computeProgressed, weekdayIndex } from '../lib/training'
import { generateCustom, generateProgram, trainingDaysPerWeek, weeklySetsByMuscle } from '../lib/programs'
import { parseReps, parseRest, rowsToDays } from '../lib/planImport'
import { parseScanText } from '../lib/media'

const profile: Profile = {
  id: 'me', updatedAt: 0, onboarded: true, name: '', sex: 'male', age: 22, heightCm: 178, weightKg: 80, activity: 'light', goal: 'muscle', experience: 'intermediate',
  creatine: false, creatineG: 5, kcalAdjust: 0, compoundIncrement: 2.5, smallIncrement: 1.25, deloadEveryWeeks: 7, rescanEveryWeeks: 7, cycleStart: '2026-01-01', sound: true, vibrate: true, acceptedDisclaimer: true,
}

const bench: ExerciseDef = { id: 'b', name: 'Bench press', sets: 4, repMin: 5, repMax: 7, restSec: 150, notes: '', startWeight: 50, compound: true }
const lat: ExerciseDef = { id: 'l', name: 'Lateral raise', sets: 4, repMin: 12, repMax: 15, restSec: 75, notes: '', startWeight: 7.5, compound: false }
const pull: ExerciseDef = { id: 'p', name: 'Pull-ups', sets: 4, repMin: 1, repMax: null, restSec: 150, notes: '', startWeight: 0, compound: true, bodyweight: true }

const W = (date: string, dayId: string, ex: { e: ExerciseDef; sets: [number, number][] }[], kind: 'workout' | 'rest' = 'workout'): Workout => ({
  id: date + dayId, updatedAt: 0, kind, dayId, dayIndex: 0, dayName: dayId, date, startedAt: Date.parse(date), finishedAt: Date.parse(date) + 3600e3, deload: false, progressed: [],
  exercises: ex.map(({ e, sets }) => ({ exId: e.id, name: e.name, compound: e.compound, bodyweight: e.bodyweight, repMin: e.repMin, repMax: e.repMax, targetSets: e.sets, restSec: e.restSec, note: '', sets: sets.map(([w, r]) => ({ weight: w, reps: r, done: true })) })),
})

describe('double progression', () => {
  it('first session uses start weight and bottom of range', () => {
    const s = suggest(bench, [], profile, false)
    expect(s.weight).toBe(50)
    expect(s.reps).toEqual([5, 5, 5, 5])
    expect(s.addWeight).toBe(false)
  })
  it('suggests +2.5 kg on compounds when every set hits the top', () => {
    const s = suggest(bench, [W('2026-01-01', 'd', [{ e: bench, sets: [[50, 7], [50, 7], [50, 7], [50, 7]] }])], profile, false)
    expect(s.addWeight).toBe(true)
    expect(s.weight).toBe(52.5)
    expect(s.reps).toEqual([5, 5, 5, 5])
  })
  it('does not progress if one set falls short', () => {
    const s = suggest(bench, [W('2026-01-01', 'd', [{ e: bench, sets: [[50, 7], [50, 7], [50, 6], [50, 5]] }])], profile, false)
    expect(s.addWeight).toBe(false)
    expect(s.weight).toBe(50)
    expect(s.reps).toEqual([7, 7, 6, 5])
  })
  it('does not progress if weights differed between sets', () => {
    const s = suggest(bench, [W('2026-01-01', 'd', [{ e: bench, sets: [[50, 7], [52.5, 7], [50, 7], [50, 7]] }])], profile, false)
    expect(s.addWeight).toBe(false)
  })
  it('uses the small increment for isolation', () => {
    const s = suggest(lat, [W('2026-01-01', 'd', [{ e: lat, sets: [[7.5, 15], [7.5, 15], [7.5, 15], [7.5, 15]] }])], profile, false)
    expect(s.weight).toBe(8.75)
  })
  it('Max-rep moves add weight after >10 reps on all sets', () => {
    expect(suggest(pull, [W('2026-01-01', 'd', [{ e: pull, sets: [[0, 11], [0, 11], [0, 12], [0, 11]] }])], profile, false).addWeight).toBe(true)
    expect(suggest(pull, [W('2026-01-01', 'd', [{ e: pull, sets: [[0, 11], [0, 10], [0, 12], [0, 11]] }])], profile, false).addWeight).toBe(false)
  })
  it('deload halves sets and never adds weight', () => {
    const s = suggest(bench, [W('2026-01-01', 'd', [{ e: bench, sets: [[50, 7], [50, 7], [50, 7], [50, 7]] }])], profile, true)
    expect(s.reps.length).toBe(2)
    expect(s.addWeight).toBe(false)
  })
  it('flags sessions where weight went up', () => {
    const a = W('2026-01-01', 'd', [{ e: bench, sets: [[50, 7]] }])
    const b = W('2026-01-04', 'd', [{ e: bench, sets: [[52.5, 5]] }])
    expect(computeProgressed(b, [a])).toEqual(['b'])
  })
})

describe('first sessions', () => {
  const ex = (name: string, startWeight: number | null = null): ExerciseDef => ({ id: name, name, sets: 3, repMin: 8, repMax: 10, restSec: 120, notes: '', startWeight, compound: true })
  it('never invents a starting weight — the lifter enters their own', () => {
    const s = suggest(ex('Squat'), [], profile, false)
    expect(s.firstTime).toBe(true)
    expect(s.weight).toBeNull()
    expect(s.reps).toEqual([8, 8, 8])
  })
  it('uses a starting weight the user put in their own plan', () => {
    expect(suggest(ex('Squat', 60), [], profile, false).weight).toBe(60)
  })
  it('suggests ~10% lighter after missing the bottom of the range on every set', () => {
    const s = suggest(bench, [W('2026-01-01', 'd', [{ e: bench, sets: [[60, 4], [60, 3], [60, 3], [60, 3]] }])], profile, false)
    expect(s.lowerWeight).toBe(true)
    expect(s.weight).toBe(52.5)
  })
})

describe('calendar schedule (day 1 = Monday)', () => {
  const days = ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B', 'Rest'].map((n, i) => ({ id: n, name: n, rest: i === 6, exercises: [] }))
  const program: Program = { id: 'me', updatedAt: 0, split: 'ppl', name: '', source: 'auto', days }
  it('maps a 7-day plan straight onto weekdays', () => {
    // 2026-12-07 is a Monday; plan started mid-week on Tuesday 2026-12-08
    expect(dayIndexForDate(program, '2026-12-08', '2026-12-07')).toBe(0)
    expect(dayIndexForDate(program, '2026-12-08', '2026-12-09')).toBe(2) // Wednesday = Legs A
    expect(dayIndexForDate(program, '2026-12-08', '2026-12-13')).toBe(6) // Sunday = Rest
    expect(dayIndexForDate(program, '2026-12-08', '2027-01-04')).toBe(0) // a later Monday
    expect(weekdayIndex('2026-12-13')).toBe(6)
  })
  it('repeats shorter plans along the calendar', () => {
    const five = { ...program, days: days.slice(0, 5) }
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => dayIndexForDate(five, '2026-12-07', `2026-12-${String(7 + i).padStart(2, '0')}`))).toEqual([0, 1, 2, 3, 4, 0, 1])
  })
})

describe('rotation', () => {
  const days = ['A', 'B', 'C', 'D', 'E', 'F', 'R'].map((n, i) => ({ id: n, name: n, rest: i === 6, exercises: [] }))
  const program: Program = { id: 'me', updatedAt: 0, split: 'ppl', name: '', source: 'auto', days }
  it('starts at day 1', () => expect(nextDayIndex(program, [], '2026-01-01')).toBe(0))
  it('follows last completed, not the calendar (missed days do not skip)', () => {
    expect(nextDayIndex(program, [W('2026-01-01', 'B', [])], '2026-01-09')).toBe(2)
  })
  it('rest day is due the day after day 6, then passes automatically', () => {
    const h = [W('2026-01-06', 'F', [])]
    expect(nextDayIndex(program, h, '2026-01-06')).toBe(6)
    expect(nextDayIndex(program, h, '2026-01-07')).toBe(6)
    expect(nextDayIndex(program, h, '2026-01-08')).toBe(0)
  })
  it('logging the rest day moves on immediately', () => {
    expect(nextDayIndex(program, [W('2026-01-06', 'F', []), W('2026-01-07', 'R', [], 'rest')], '2026-01-07')).toBe(0)
  })
})

describe('nutrition', () => {
  it('Mifflin-St Jeor RMR matches the published formula', () => {
    expect(mifflinRMR('male', 22, 80, 178)).toBe(1807.5)
    expect(mifflinRMR('female', 22, 60, 165)).toBe(1360.25)
  })
  it('maintenance for an 80 kg lightly-active lifter lands near 2,700 kcal (the spreadsheet plan)', () => {
    const t = computeTargets({ ...profile, goal: 'general' }, null, 6)
    expect(t.tdee).toBeGreaterThan(2550)
    expect(t.tdee).toBeLessThan(2850)
  })
  it('macros add up to calories and carbs are shifted to training days', () => {
    const t = computeTargets(profile, null, 6)
    for (const m of [t.training, t.rest]) expect(Math.abs(m.protein * 4 + m.fat * 9 + m.carbs * 4 - m.kcal)).toBeLessThan(15)
    expect(t.training.carbs).toBeGreaterThan(t.rest.carbs)
    expect(t.training.protein).toBe(t.rest.protein)
    const weekly = (t.training.kcal * 6 + t.rest.kcal) / 7
    expect(Math.abs(weekly - t.dailyAvg)).toBeLessThan(25)
  })
  it('caps the fat-loss deficit at 500 kcal', () => {
    const t = computeTargets({ ...profile, goal: 'fat_loss', weightKg: 120, activity: 'very' }, null, 6)
    expect(t.goalDelta).toBeGreaterThanOrEqual(-500)
  })
  it('no deficit for under-18s', () => {
    const t = computeTargets({ ...profile, goal: 'fat_loss', age: 16 }, null, 6)
    expect(t.goalDelta).toBe(0)
    expect(t.minor).toBe(true)
  })
  it('uses lean reference weight for protein at high body fat', () => {
    const scan = { id: 's', updatedAt: 0, date: '2026-01-01', weightKg: 110, bodyFatPct: 35, fatMassKg: 38.5 }
    const t = computeTargets({ ...profile, weightKg: 110 }, scan, 6)
    expect(t.training.protein).toBeLessThan(1.8 * 110)
  })
  it('water: creatine only adds the mixing glass', () => {
    expect(waterTarget({ ...profile, creatine: true }, false).ml - waterTarget(profile, false).ml).toBe(250)
  })
  it('fixed-band coach matches the spreadsheet rules', () => {
    const p = { ...profile, weightMin: 79, weightMax: 81 }
    const days = (kg: number) => Array.from({ length: 7 }, (_, i) => ({ date: `2026-01-0${i + 1}`, kg }))
    expect(coach(p, days(82), [{ date: '2025-12-20', cm: 84 }, { date: '2026-01-03', cm: 85 }], '2026-01-07').kcalChange).toBe(-150)
    expect(coach(p, days(78), [], '2026-01-07').kcalChange).toBe(150)
    expect(coach(p, days(80), [], '2026-01-07').title).toBe('On track')
  })
})

describe('programs', () => {
  it('generates all three splits with the right training days', () => {
    expect(trainingDaysPerWeek(generateProgram('ppl', 'muscle', 'intermediate'))).toBe(6)
    expect(trainingDaysPerWeek(generateProgram('ul', 'muscle', 'intermediate'))).toBe(4)
    expect(trainingDaysPerWeek(generateProgram('bro', 'muscle', 'intermediate'))).toBe(5)
  })
  it('strength goal uses low reps on main lifts', () => {
    const d = generateProgram('ul', 'strength', 'intermediate')
    expect(d[0].exercises[0].repMax).toBeLessThanOrEqual(5)
  })
})

describe('build your own split', () => {
  it('names repeated focuses A/B with different exercises, keeps custom names and rest days', () => {
    const d = generateCustom([{ focus: 'push' }, { focus: 'pull' }, { focus: 'rest' }, { focus: 'push', name: 'Chest & Tri' }, { focus: 'full' }], 'muscle', 'intermediate', true)
    expect(d.map((x) => x.name)).toEqual(['Push A', 'Pull', 'Rest', 'Chest & Tri', 'Full body'])
    expect(d[2].rest).toBe(true)
    expect(d[2].exercises).toEqual([])
    expect(d[0].exercises[0].name).toBe('Bench press')
    expect(d[3].exercises[0].name).toBe('Incline bench') // the B variant
    expect(trainingDaysPerWeek(d)).toBe(6) // 4 of 5 days, scaled to a week
  })
  it('can leave days empty to fill yourself', () => {
    expect(generateCustom([{ focus: 'upper' }, { focus: 'lower' }], 'muscle', 'beginner', false).every((x) => x.exercises.length === 0)).toBe(true)
  })
  it('reports weekly sets per muscle for the balance hint', () => {
    const sets = weeklySetsByMuscle(generateCustom([{ focus: 'upper' }, { focus: 'lower' }, { focus: 'rest' }, { focus: 'upper' }, { focus: 'lower' }, { focus: 'rest' }, { focus: 'rest' }], 'muscle', 'intermediate', true))
    expect(sets.Chest).toBeGreaterThanOrEqual(8)
    expect(sets.Quads).toBeGreaterThanOrEqual(8)
  })
})

describe('import & parsing', () => {
  it('parses reps and rest strings', () => {
    expect(parseReps('5–7')).toEqual({ repMin: 5, repMax: 7 })
    expect(parseReps('Max')).toEqual({ repMin: 1, repMax: null })
    expect(parseRest('2–3 min')).toBe(150)
    expect(parseRest('60–90 s')).toBe(75)
  })
  it('imports the real PPL spreadsheet', () => {
    // Minimal node-side xlsx reader (the app uses DOMParser in the browser)
    const files = unzipSync(new Uint8Array(readFileSync(new URL('./ppl-plan.xlsx', import.meta.url))))
    const shared = [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join(''))
    const rows: string[][] = []
    for (const r of strFromU8(files['xl/worksheets/sheet1.xml']).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const vals: string[] = []
      for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const col = c[1].charCodeAt(0) - 65
        const v = c[3]?.match(/<v>([^<]*)<\/v>/)?.[1] ?? ''
        vals[col] = /t="s"/.test(c[2]) ? shared[Number(v)] : v
      }
      rows.push(Array.from(vals, (v) => v ?? ''))
    }
    const days = rowsToDays(rows)
    expect(days.map((d) => d.name)).toEqual(['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B', 'Rest'])
    expect(days[0].exercises[0]).toMatchObject({ name: 'Bench press', sets: 4, repMin: 5, repMax: 7, restSec: 150, startWeight: 50, compound: true })
    expect(days[1].exercises[0]).toMatchObject({ name: 'Pull-ups', repMax: null, startWeight: 0, bodyweight: true })
    expect(days[6].rest).toBe(true)
    expect(days[2].exercises.find((e) => e.name === 'Hip flexors')).toMatchObject({ startWeight: null, notes: 'Start: 5 plates' })
    expect(days.reduce((a, d) => a + d.exercises.length, 0)).toBe(37)
  })
  it('reads InBody-style OCR text', () => {
    const f = parseScanText('Weight 80.4 kg (64.1~86.7)\nSkeletal Muscle Mass 38.2 (30.0~36.7)\nBody Fat Mass 12.6\nPBF Percent Body Fat 15.7 %\nVisceral Fat Level 4\nBasal Metabolic Rate 1795 kcal')
    expect(f).toMatchObject({ weightKg: 80.4, smmKg: 38.2, fatMassKg: 12.6, bodyFatPct: 15.7, visceral: 4, bmr: 1795 })
  })
  it('reads a real ActiveX/BodyPro BCA report (OCR of an image-only PDF)', () => {
    const text = readFileSync(new URL('./activex-bca-ocr.txt', import.meta.url), 'utf8')
    // Real report layout, fictional numbers
    expect(parseScanText(text)).toEqual({ weightKg: 84.1, fatMassKg: 15.3, smmKg: 37.9, bodyFatPct: 18.2, visceral: 5, bmr: 1802, date: '2026-12-07' })
  })
  it('never takes "Recommended Target Weight" as body weight, even when it comes first', () => {
    const t = 'Recommended Target Weight 65.1kg\nWeight Control -7.7kg\nWeight 79.2 (55.3 - 74.9) 100.00\nFat Mass 18.45 (7.8 - 15.6)'
    expect(parseScanText(t).weightKg).toBe(79.2)
  })
  it('rejects a body-fat % label match that disagrees with fat mass ÷ weight', () => {
    expect(parseScanText('Weight 80.0 kg\nFat Mass 16.0 kg\nBody Fat Rate\n34.4').bodyFatPct).toBe(20)
  })
  it('reads dd/mm/yyyy and ISO report dates', () => {
    expect(parseScanText('Date: 07/12/2026').date).toBe('2026-12-07')
    expect(parseScanText('Test date 2026-12-07').date).toBe('2026-12-07')
  })
  it('Epley', () => expect(e1rm(100, 5)).toBeCloseTo(116.67, 1))
})
