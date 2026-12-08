import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { db, alive, type Profile, type Program, type Workout, type Scan, type Daily } from './db'
import { ymd } from './dates'
import { computeTargets, targetsFor, waterTarget } from './nutrition'
import { nextDayIndex } from './training'
import { trainingDaysPerWeek } from './programs'

export function useProfile(): Profile | undefined | null {
  return useLiveQuery(async () => (await db.profile.get('me')) ?? null, [], undefined)
}

export function useProgram(): Program | undefined | null {
  return useLiveQuery(async () => (await db.program.get('me')) ?? null, [], undefined)
}

export function useWorkouts(): Workout[] {
  return useLiveQuery(async () => alive(await db.workouts.orderBy('finishedAt').reverse().toArray()), [], []) ?? []
}

export function useScans(): Scan[] {
  return useLiveQuery(async () => alive(await db.scans.orderBy('date').toArray()), [], []) ?? []
}

export function useDailies(): Daily[] {
  return useLiveQuery(async () => alive(await db.daily.toArray()).sort((a, b) => a.id.localeCompare(b.id)), [], []) ?? []
}

/** Re-renders at local midnight so "today" stays correct if the app is left open. */
export function useToday(): string {
  const [d, setD] = useState(ymd())
  useEffect(() => {
    const t = setInterval(() => {
      const n = ymd()
      if (n !== d) setD(n)
    }, 30000)
    return () => clearInterval(t)
  }, [d])
  return d
}

/** Is today a training day? True if you trained today or the next day due in the rotation is a training day. */
export function useDayType(program: Program | null | undefined, workouts: Workout[], today: string) {
  if (!program) return { isTraining: false, trainedToday: false, nextIdx: 0 }
  const trainedToday = workouts.some((w) => w.kind === 'workout' && w.date === today)
  const nextIdx = nextDayIndex(program, workouts, today)
  const isTraining = trainedToday || !program.days[nextIdx]?.rest
  return { isTraining, trainedToday, nextIdx }
}

export function useTargets(profile: Profile | null | undefined, program: Program | null | undefined, scans: Scan[], isTraining: boolean) {
  if (!profile || !program) return null
  const latest = scans.length ? scans[scans.length - 1] : null
  const r = computeTargets(profile, latest, trainingDaysPerWeek(program.days))
  return { result: r, today: targetsFor(profile, r, isTraining), water: waterTarget(profile, isTraining) }
}
