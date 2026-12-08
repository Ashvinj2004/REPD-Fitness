import { describe, expect, it } from 'vitest'
import type { Cardio, Profile } from '../lib/db'
import { cardioKcal, dayCardio, elapsedMs, fmtStopwatch } from '../lib/cardio'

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
})
