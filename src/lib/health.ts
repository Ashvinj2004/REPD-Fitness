import { Capacitor } from '@capacitor/core'
import { kvGet, kvSet } from './db'

/**
 * Phone health data: Health Connect (Android) / Apple Health (iOS), via @capgo/capacitor-health.
 * Read-only: steps, active calories and distance — recorded by the phone itself or a paired watch.
 * Only available in the native app (not the browser/PWA).
 */

export const isNative = () => Capacitor.isNativePlatform()

// Return the *module*, never the plugin object itself, from an async function: Capacitor plugin objects are
// proxies, so `await`ing one makes JS call `Health.then()`, which Capacitor treats as a (missing) native method.
const healthModule = () => import('@capgo/capacitor-health')
const READ = ['steps', 'calories', 'distance'] as const

export async function healthAvailable(): Promise<{ available: boolean; reason?: string }> {
  if (!isNative()) return { available: false, reason: 'Only in the REPD phone app.' }
  try {
    const { Health } = await healthModule()
    return await Health.isAvailable()
  } catch (e) {
    return { available: false, reason: (e as Error).message }
  }
}

/** Opens the system permission screen. Returns true if steps access was granted. */
export async function connectHealth(): Promise<boolean> {
  const { Health: H } = await healthModule()
  const r = await H.requestAuthorization({ read: [...READ], write: [] })
  const ok = r.readAuthorized.includes('steps')
  await kvSet('healthConnected', ok)
  return ok
}

export async function isHealthConnected(): Promise<boolean> {
  return isNative() && ((await kvGet<boolean>('healthConnected')) ?? false)
}

async function sum(dataType: (typeof READ)[number], start: Date, end: Date): Promise<number | null> {
  try {
    const { Health: H } = await healthModule()
    const { samples } = await H.readSamples({ dataType, startDate: start.toISOString(), endDate: end.toISOString(), limit: 5000 })
    if (!samples.length) return null
    return samples.reduce((a: number, s: { value: number }) => a + (s.value ?? 0), 0)
  } catch {
    return null
  }
}

/** Steps / active kcal / km recorded during a cardio session. null = nothing recorded. */
export async function sessionTotals(start: number, end: number) {
  const [steps, kcal, meters] = await Promise.all([sum('steps', new Date(start), new Date(end)), sum('calories', new Date(start), new Date(end)), sum('distance', new Date(start), new Date(end))])
  return {
    steps: steps != null ? Math.round(steps) : null,
    kcal: kcal != null && kcal > 0 ? Math.round(kcal) : null,
    distanceKm: meters != null && meters > 0 ? Math.round(meters / 10) / 100 : null,
  }
}

/** Today's total steps (local midnight → now). */
export async function stepsToday(): Promise<number | null> {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  try {
    const { Health: H } = await healthModule()
    const { samples } = await H.queryAggregated({ dataType: 'steps', startDate: start.toISOString(), endDate: new Date().toISOString(), bucket: 'day', aggregation: 'sum' })
    if (!samples.length) return null
    return Math.round(samples.reduce((a: number, s: { value: number }) => a + (s.value ?? 0), 0))
  } catch {
    return null
  }
}
