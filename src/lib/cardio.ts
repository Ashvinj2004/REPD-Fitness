import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { Cardio, CardioType, Intensity, Profile } from './db'
import { kvDel, kvGet, kvSet } from './db'

/**
 * Daily cardio, kept separate from lifting.
 * Default target from the training plan: 20–30 min easy every day OR 8–10k steps —
 * after lifting or at a separate time, never right before a heavy session.
 *
 * Calorie estimates use MET values from the Adult Compendium of Physical Activities (2011, 2024 update):
 * kcal ≈ MET × body weight (kg) × hours. They're rough (±20–30%) and shown for interest only —
 * daily movement is already counted in your calorie targets through the activity level, so don't eat them back.
 */

export const CARDIO_TYPES: Record<CardioType, { label: string; icon: string; met: Record<Intensity, number> }> = {
  walk: { label: 'Walk', icon: '🚶', met: { easy: 3.0, moderate: 3.5, hard: 4.3 } },
  incline: { label: 'Incline walk', icon: '⛰️', met: { easy: 5.3, moderate: 6.0, hard: 8.0 } },
  // 2024 Compendium 02065 'stair treadmill ergometer, general' = 9.3; easy = general stair climbing 6.8
  stairmaster: { label: 'StairMaster', icon: '🔺', met: { easy: 6.8, moderate: 9.3, hard: 9.3 } },
  cycle: { label: 'Bike', icon: '🚴', met: { easy: 3.5, moderate: 6.8, hard: 8.8 } },
  elliptical: { label: 'Elliptical', icon: '〰️', met: { easy: 4.0, moderate: 5.0, hard: 6.5 } },
  run: { label: 'Run', icon: '🏃', met: { easy: 7.0, moderate: 8.3, hard: 9.8 } },
  // 2024 Compendium stair climbing: slow 4.5, general 6.8, fast 9.3
  stairs: { label: 'Stairs', icon: '🪜', met: { easy: 4.5, moderate: 6.8, hard: 9.3 } },
  rower: { label: 'Rower', icon: '🚣', met: { easy: 4.8, moderate: 7.0, hard: 8.5 } },
  swim: { label: 'Swim', icon: '🏊', met: { easy: 5.8, moderate: 7.0, hard: 9.8 } },
  other: { label: 'Other', icon: '✨', met: { easy: 3.5, moderate: 5.0, hard: 7.0 } },
}

export const INTENSITY: Record<Intensity, string> = { easy: 'Easy — can chat', moderate: 'Moderate — short sentences', hard: 'Hard — few words' }

export function cardioKcal(type: CardioType, intensity: Intensity, minutes: number, weightKg: number): number {
  return Math.round(CARDIO_TYPES[type].met[intensity] * weightKg * (minutes / 60))
}

export interface KcalEstimate {
  kcal: number
  /** how it was worked out, shown to the user */
  method: string
}

/**
 * Best available calorie estimate (gross kcal, includes resting burn during the session), most accurate first:
 *  1. Average heart rate (any activity) — Keytel et al. 2005, J Sports Sci (age, sex, weight, HR):
 *       men   kcal/min = (−55.0969 + 0.6309·HR + 0.1988·kg + 0.2017·age) / 4.184
 *       women kcal/min = (−20.4022 + 0.4472·HR − 0.1263·kg + 0.074·age) / 4.184
 *  2. Average watts — bike: ACSM leg-cycling equation VO2 = 1.8·(W·6.12)/kg + 7;  rower: Concept2 kcal/h = 4·W + 300
 *  3. StairMaster / stairs with total steps — ACSM vertical work VO2 = 1.8·H·f + 3.5 (H ≈ 0.20 m per step, f steps/min)
 *  4. Walk / incline / run with distance — ACSM walking (0.1·S + 1.8·S·G + 3.5) / running (0.2·S + 0.9·S·G + 3.5)
 *     Bike with distance — speed METs; swim with distance — pace METs (Compendium of Physical Activities)
 *  5. Otherwise — activity MET × effort level
 *  VO2 in ml/kg/min → kcal ≈ VO2 × kg / 1000 × 5 × minutes
 */
export interface CardioInput {
  type: CardioType
  intensity: Intensity
  minutes: number
  distanceKm?: number | null
  inclinePct?: number | null
  avgHr?: number | null
  avgWatts?: number | null
  steps?: number | null
}
export interface Body {
  weightKg: number
  sex?: 'male' | 'female'
  age?: number
}

export function estimateCardioKcal(c: CardioInput, bodyOrKg: Body | number): KcalEstimate {
  const body: Body = typeof bodyOrKg === 'number' ? { weightKg: bodyOrKg } : bodyOrKg
  const kg = body.weightKg
  const min = c.minutes
  if (!min || min <= 0 || !kg) return { kcal: 0, method: '' }
  const fromVo2 = (vo2: number, method: string) => ({ kcal: Math.round(((vo2 * kg) / 1000) * 5 * min), method })
  const fromMet = (met: number, method: string) => ({ kcal: Math.round(met * kg * (min / 60)), method })

  // 1. Heart rate
  const hr = c.avgHr ?? null
  if (hr && hr >= 90 && hr <= 200 && body.sex && body.age) {
    const perMin = body.sex === 'male' ? (-55.0969 + 0.6309 * hr + 0.1988 * kg + 0.2017 * body.age) / 4.184 : (-20.4022 + 0.4472 * hr - 0.1263 * kg + 0.074 * body.age) / 4.184
    if (perMin > 0) return { kcal: Math.round(perMin * min), method: `heart-rate equation (Keytel 2005) · avg ${Math.round(hr)} bpm` }
  }
  // 2. Power
  const w = c.avgWatts ?? null
  if (w && w >= 20 && w <= 600) {
    if (c.type === 'cycle') return fromVo2((1.8 * (w * 6.12)) / kg + 7, `ACSM cycling equation · ${Math.round(w)} W`)
    if (c.type === 'rower') return { kcal: Math.round(((4 * w + 300) * min) / 60), method: `Concept2 rowing formula · ${Math.round(w)} W` }
  }
  // 3. Stepping
  if ((c.type === 'stairmaster' || c.type === 'stairs') && c.steps && c.steps > 0) {
    const f = c.steps / min
    // Stair machines only climb (no step-down), so use ACSM's vertical-work term: 1.8 ml O2 per kg per metre climbed.
    if (f >= 20 && f <= 160) return fromVo2(1.8 * 0.2 * f + 3.5, `ACSM vertical-work equation · ${Math.round(f)} steps/min`)
  }
  // 4. Distance
  const km = c.distanceKm && c.distanceKm > 0 ? c.distanceKm : null
  if (km) {
    const mPerMin = (km * 1000) / min
    const kmh = (km / min) * 60
    const grade = Math.max(0, Math.min(40, c.inclinePct ?? 0)) / 100
    if (c.type === 'walk' || c.type === 'incline' || c.type === 'run') {
      // Plausibility: walking 2–9 km/h, running 5–25 km/h; outside that the distance is probably mistyped.
      const ok = c.type === 'run' ? kmh >= 5 && kmh <= 25 : kmh >= 2 && kmh <= 9
      if (ok) {
        const vo2 = c.type === 'run' ? 0.2 * mPerMin + 0.9 * mPerMin * grade + 3.5 : 0.1 * mPerMin + 1.8 * mPerMin * grade + 3.5
        return fromVo2(vo2, `ACSM ${c.type === 'run' ? 'running' : 'walking'} equation · ${kmh.toFixed(1)} km/h${grade ? ` · ${Math.round(grade * 100)}% incline` : ''}`)
      }
    }
    if (c.type === 'cycle' && kmh >= 5 && kmh <= 50) {
      const met = kmh < 16 ? 4.0 : kmh < 19.3 ? 6.8 : kmh < 22.5 ? 8.0 : kmh < 25.7 ? 10.0 : kmh < 30.6 ? 12.0 : 15.8
      return fromMet(met, `cycling at ${kmh.toFixed(1)} km/h (${met} MET)`)
    }
    if (c.type === 'swim') {
      const per100 = min / (km * 10) // minutes per 100 m
      if (per100 >= 1 && per100 <= 6) {
        const met = per100 < 1.75 ? 10.0 : per100 < 2.5 ? 8.3 : 5.8
        const mm = Math.floor(per100)
        return fromMet(met, `swimming at ${mm}:${String(Math.round((per100 - mm) * 60)).padStart(2, '0')}/100 m (${met} MET)`)
      }
    }
  }
  // 5. Effort level
  const met = CARDIO_TYPES[c.type].met[c.intensity]
  return fromMet(met, `${CARDIO_TYPES[c.type].label.toLowerCase()}, ${c.intensity} effort (${met} MET) — rough`)
}

/** Which extra inputs make this activity's estimate accurate (shown as fields in the log form). */
export function accuracyInputs(type: CardioType): { distance: boolean; incline: boolean; watts: boolean; steps: boolean } {
  return {
    distance: type === 'walk' || type === 'incline' || type === 'run' || type === 'cycle' || type === 'swim',
    incline: type === 'walk' || type === 'incline' || type === 'run',
    watts: type === 'cycle' || type === 'rower',
    steps: type === 'stairmaster' || type === 'stairs',
  }
}

/** Prefer the machine / watch / health-app number; otherwise the best estimate above. */
export const entryKcal = (c: Cardio, body: Body | number) => c.kcal ?? estimateCardioKcal(c, body).kcal

export const cardioGoal = (p: Profile) => ({ minutes: p.cardioGoalMin ?? 25, steps: p.stepsGoal ?? 8000 })

export interface DayCardio {
  minutes: number
  steps: number
  kcal: number
  /** 0–1 progress toward the better of the two targets */
  progress: number
  met: boolean
}

export function dayCardio(entries: Cardio[], steps: number | null | undefined, p: Profile): DayCardio {
  const g = cardioGoal(p)
  const minutes = entries.reduce((a, c) => a + c.minutes, 0)
  const kcal = entries.reduce((a, c) => a + entryKcal(c, { weightKg: p.weightKg, sex: p.sex, age: p.age }), 0)
  // daily steps entry is a whole-day total; session steps only count if no daily total was entered
  const s = steps ?? entries.reduce((a, c) => a + (c.steps ?? 0), 0)
  const progress = Math.min(1, Math.max(g.minutes ? minutes / g.minutes : 0, g.steps ? s / g.steps : 0))
  return { minutes, steps: s, kcal, progress, met: progress >= 1 }
}

// ───────── Stopwatch (timestamp-based, survives lock screen / app switch / reload) ─────────

export interface CardioSession {
  type: CardioType
  intensity: Intensity
  startedAt: number
  /** time banked from earlier running stretches (pauses) */
  bankedMs: number
  /** null while paused */
  runningSince: number | null
}

const KEY = 'activeCardio'

export const elapsedMs = (s: CardioSession, now = Date.now()) => s.bankedMs + (s.runningSince ? now - s.runningSince : 0)

export const stopwatch = {
  start: (type: CardioType, intensity: Intensity) => kvSet(KEY, { type, intensity, startedAt: Date.now(), bankedMs: 0, runningSince: Date.now() } satisfies CardioSession),
  pause: async (s: CardioSession) => kvSet(KEY, { ...s, bankedMs: elapsedMs(s), runningSince: null }),
  resume: async (s: CardioSession) => kvSet(KEY, { ...s, runningSince: Date.now() }),
  update: async (s: CardioSession, c: Partial<CardioSession>) => kvSet(KEY, { ...s, ...c }),
  clear: () => kvDel(KEY),
}

export function useCardioSession(): CardioSession | null | undefined {
  return useLiveQuery(async () => (await kvGet<CardioSession>(KEY)) ?? null, [], undefined)
}

/** Re-render every second while a stopwatch is running (display only). */
export function useTick(active: boolean) {
  const [, set] = useState(0)
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => set((x) => x + 1), 1000)
    const vis = () => set((x) => x + 1)
    document.addEventListener('visibilitychange', vis)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [active])
}

export function fmtStopwatch(ms: number): string {
  const t = Math.floor(ms / 1000)
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
