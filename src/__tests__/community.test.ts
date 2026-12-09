import { describe, expect, it } from 'vitest'
import type { Cardio, Workout } from '../lib/db'
import { computeShareStats, makeCode } from '../lib/social'
import { distanceKm, parseGyms } from '../lib/gyms'

const w = (date: string, name = 'Push A'): Workout => ({ id: date, updatedAt: 0, kind: 'workout', dayId: 'd', dayIndex: 0, dayName: name, date, startedAt: Date.parse(date), finishedAt: Date.parse(date) + 3600e3, deload: false, progressed: [], exercises: [{ exId: 'b', name: 'Bench press', compound: true, repMin: 5, repMax: 7, targetSets: 1, restSec: 120, note: '', sets: [{ weight: 60, reps: 5, done: true }] }] })

describe('friend stats', () => {
  // 2026-12-09 is a Wednesday; weeks start Monday
  it('counts week, month, weekly streak, cardio and top PRs', () => {
    const cardio: Cardio[] = [{ id: 'c', updatedAt: 0, date: '2026-12-08', type: 'walk', intensity: 'easy', minutes: 30 }]
    const s = computeShareStats([w('2026-12-08', 'Pull A'), w('2026-12-02'), w('2026-11-24'), w('2026-11-03')], cardio, [], '2026-12-09')
    expect(s.workoutsThisWeek).toBe(1)
    expect(s.workoutsThisMonth).toBe(2)
    expect(s.streakWeeks).toBe(3) // this week + the 2 before; the gap in mid-Nov breaks it
    expect(s.cardioMinThisWeek).toBe(30)
    expect(s.lastWorkout).toEqual({ name: 'Pull A', date: '2026-12-08' })
    expect(s.topPrs[0]).toMatchObject({ name: 'Bench press', weight: 60, reps: 5 })
  })
  it('a week without training yet does not break the streak', () => {
    expect(computeShareStats([w('2026-12-02'), w('2026-11-25')], [], [], '2026-12-09').streakWeeks).toBe(2)
  })
  it('makes unambiguous 6-character codes', () => {
    for (let i = 0; i < 50; i++) expect(makeCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/)
  })
})

describe('gyms near me', () => {
  const here = { lat: 16.5062, lon: 80.648 }
  it('parses OpenStreetMap results, sorts by distance and drops duplicates', () => {
    const gyms = parseGyms(
      [
        { type: 'node', id: 1, lat: 16.52, lon: 80.65, tags: { name: 'Far Gym' } },
        { type: 'way', id: 2, center: { lat: 16.507, lon: 80.649 }, tags: { name: 'Iron House', 'addr:street': 'MG Road', opening_hours: 'Mo-Sa 05:00-22:00' } },
        { type: 'node', id: 3, lat: 16.507, lon: 80.649, tags: { name: 'Iron House' } },
        { type: 'node', id: 4, tags: { name: 'No coords' } },
      ],
      here,
    )
    expect(gyms.map((g) => g.name)).toEqual(['Iron House', 'Far Gym'])
    expect(gyms[0]).toMatchObject({ address: 'MG Road', hours: 'Mo-Sa 05:00-22:00' })
    expect(gyms[0].distanceKm).toBeLessThan(0.2)
  })
  it('computes great-circle distance', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.2, 0)
  })
})
