import { describe, expect, it } from 'vitest'
import type { Cardio, Profile } from '../lib/db'
import { cardioKcal, dayCardio, elapsedMs, estimateCardioKcal, fmtStopwatch } from '../lib/cardio'

const p = { weightKg: 80, cardioGoalMin: 25, stepsGoal: 8000 } as Profile
const c = (minutes: number, type: Cardio['type'] = 'incline'): Cardio => ({ id: String(minutes), updatedAt: 0, date: '2026-12-08', type, intensity: 'easy', minutes })

describe('cardio', () => {
  it('estimates kcal from MET × kg × hours', () => {
    expect(cardioKcal('walk', 'hard', 60, 80)).toBe(344) // 4.3 MET
    expect(cardioKcal('incline', 'moderate', 30, 80)).toBe(240) // 6.0 MET
  })
  it('daily goal is met by minutes OR steps', () => {
    expect(dayCardio([c(10), c(15)], 0, p)).toMatchObject({ minutes: 25, met: true })
    expect(dayCardio([], 8200, p)).toMatchObject({ steps: 8200, met: true })
    expect(dayCardio([c(10)], 4000, p).progress).toBeCloseTo(0.5)
    expect(dayCardio([c(10)], 4000, p).met).toBe(false)
  })
  it('falls back to 25 min / 8000 steps for older profiles', () => {
    expect(dayCardio([c(25)], 0, { weightKg: 70 } as Profile).met).toBe(true)
  })
  it('stopwatch uses timestamps and banks paused time', () => {
    const s = { type: 'walk' as const, intensity: 'easy' as const, startedAt: 0, bankedMs: 5 * 60e3, runningSince: 1_000_000 }
    expect(elapsedMs(s, 1_000_000 + 2 * 60e3)).toBe(7 * 60e3)
    expect(elapsedMs({ ...s, runningSince: null }, 9e9)).toBe(5 * 60e3)
    expect(fmtStopwatch(7 * 60e3 + 5000)).toBe('7:05')
    expect(fmtStopwatch(3600e3 + 61e3)).toBe('1:01:01')
  })
  it('uses the ACSM walking/running equations when distance is given', () => {
    // 80 kg, 5 km in 60 min flat: S = 83.3 m/min → VO2 = 11.83 ml/kg/min → 11.83×80/1000×5×60 ≈ 284 kcal
    expect(estimateCardioKcal({ type: 'walk', intensity: 'easy', minutes: 60, distanceKm: 5 }, 80).kcal).toBe(284)
    // same walk at 10% incline: VO2 = 8.33 + 15.0 + 3.5 = 26.83 → ≈ 644 kcal
    expect(estimateCardioKcal({ type: 'incline', intensity: 'easy', minutes: 60, distanceKm: 5, inclinePct: 10 }, 80).kcal).toBe(644)
    // 10 km run in 60 min: S = 166.7 → VO2 = 36.83 → ≈ 884 kcal
    expect(estimateCardioKcal({ type: 'run', intensity: 'easy', minutes: 60, distanceKm: 10 }, 80).kcal).toBe(884)
  })
  it('falls back to METs when distance is missing or implausible', () => {
    const noDist = estimateCardioKcal({ type: 'walk', intensity: 'hard', minutes: 60 }, 80)
    expect(noDist.kcal).toBe(344)
    expect(noDist.method).toMatch(/MET/)
    expect(estimateCardioKcal({ type: 'walk', intensity: 'hard', minutes: 60, distanceKm: 50 }, 80).method).toMatch(/MET/) // 50 km/h walking = typo
  })
  it('uses speed for cycling and pace for swimming', () => {
    expect(estimateCardioKcal({ type: 'cycle', intensity: 'easy', minutes: 60, distanceKm: 20 }, 80)).toMatchObject({ kcal: 640 }) // 20 km/h → 8.0 MET
    expect(estimateCardioKcal({ type: 'swim', intensity: 'easy', minutes: 30, distanceKm: 1.2 }, 80).method).toMatch(/2:30\/100 m|8.3|5.8/)
  })
  it('prefers heart rate (Keytel 2005) when given', () => {
    // man, 79.2 kg, 25 y, avg 140 bpm, 40 min → (−55.0969 + 88.326 + 15.745 + 5.0425)/4.184 = 12.91 kcal/min → 516
    const e = estimateCardioKcal({ type: 'elliptical', intensity: 'moderate', minutes: 40, avgHr: 140 }, { weightKg: 79.2, sex: 'male', age: 25 })
    expect(e.kcal).toBe(516)
    expect(e.method).toMatch(/Keytel/)
    // the old flat result for elliptical, moderate, 40 min, without HR
    expect(estimateCardioKcal({ type: 'elliptical', intensity: 'moderate', minutes: 40 }, { weightKg: 79.2 }).kcal).toBe(264)
    // more effort → more calories
    expect(estimateCardioKcal({ type: 'elliptical', intensity: 'moderate', minutes: 40, avgHr: 160 }, { weightKg: 79.2, sex: 'male', age: 25 }).kcal).toBeGreaterThan(516)
  })
  it('uses watts for bike and rower', () => {
    // 150 W, 80 kg, 30 min: VO2 = 1.8×918/80 + 7 = 27.66 → 332 kcal
    expect(estimateCardioKcal({ type: 'cycle', intensity: 'easy', minutes: 30, avgWatts: 150 }, 80).kcal).toBe(332)
    // Concept2: (4×150 + 300) × 0.5 h = 450
    expect(estimateCardioKcal({ type: 'rower', intensity: 'easy', minutes: 30, avgWatts: 150 }, 80).kcal).toBe(450)
  })
  it('uses machine steps for the StairMaster', () => {
    // 1200 steps in 20 min = 60 spm: VO2 = 1.8×0.2×60 + 3.5 = 25.1 → 25.1×80/1000×5×20 ≈ 201
    const e = estimateCardioKcal({ type: 'stairmaster', intensity: 'easy', minutes: 20, steps: 1200 }, 80)
    expect(e.kcal).toBe(201)
    expect(estimateCardioKcal({ type: 'stairmaster', intensity: 'easy', minutes: 20, steps: 2000 }, 80).kcal).toBeGreaterThan(e.kcal)
  })
})
