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

/** Prefer the machine / watch / health-app number; otherwise estimate with METs. */
export const entryKcal = (c: Cardio, weightKg: number) => c.kcal ?? cardioKcal(c.type, c.intensity, c.minutes, weightKg)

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
  const kcal = entries.reduce((a, c) => a + entryKcal(c, p.weightKg), 0)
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
