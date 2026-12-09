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

describe('free gym sources', () => {
  it('keeps real gyms (incl. ones mapped as plain buildings) and drops look-alikes', async () => {
    const { looksLikeGym, photonToElements, mergeGyms } = await import('../lib/gyms')
    expect(looksLikeGym('Life Long Fitness', 'building', 'yes')).toBe(true)
    expect(looksLikeGym('Anytime Fitness', 'leisure', 'fitness_centre')).toBe(true)
    expect(looksLikeGym('Naresh Gym', 'building', 'house')).toBe(true)
    expect(looksLikeGym('Gymkhana Club', 'highway', 'bus_stop')).toBe(false)
    expect(looksLikeGym('Gymkhana Grounds', 'leisure', 'playground')).toBe(false)
    expect(looksLikeGym('Sri Durga Super Market', 'shop', 'mall')).toBe(false)
    expect(looksLikeGym(undefined, 'leisure', 'fitness_centre')).toBe(false)

    const els = photonToElements([
      { geometry: { coordinates: [80.65, 16.51] }, properties: { name: 'D fitness Club', osm_type: 'N', osm_id: 7, osm_key: 'leisure', osm_value: 'fitness_centre', street: 'MG Road' } },
      { geometry: { coordinates: [80.6, 16.5] }, properties: { name: 'Gymkhana Club', osm_type: 'N', osm_id: 8, osm_key: 'highway', osm_value: 'bus_stop' } },
    ])
    expect(els).toHaveLength(1)
    expect(els[0]).toMatchObject({ type: 'node', id: 7, lat: 16.51, lon: 80.65 })

    const merged = mergeGyms([
      { id: 'node/1', name: 'Life Long Fitness', lat: 16.5, lon: 80.6, distanceKm: 1 },
      { id: 'way/2', name: 'Life long  fitness', lat: 16.5005, lon: 80.6005, distanceKm: 1, address: 'Benz Circle' },
      { id: 'node/3', name: 'Life Long Fitness', lat: 16.55, lon: 80.6, distanceKm: 5 }, // another branch
    ])
    expect(merged).toHaveLength(2)
    expect(merged[0].address).toBe('Benz Circle')
  })
})
