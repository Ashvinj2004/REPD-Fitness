import type { Activity, Goal, MacroTargets, Profile, Scan, Sex } from './db'

/**
 * Nutrition engine. Every number here is traceable to RESEARCH.md.
 *
 * 1. Resting metabolic rate (RMR): Mifflin-St Jeor — the most reliable equation for healthy
 *    non-obese and obese adults (Frankenfield 2005 systematic review; 2013 validation, unbiased).
 *    If a body-composition scan gives fat-free mass, we use the Ten-Haaf FFM equation, the most
 *    accurate/precise in a 2023 meta-analysis of athletes (O'Neill et al., Sports Med).
 * 2. TDEE = RMR × activity factor. Factors include the lifting sessions.
 * 3. Goal adjustment: deficits are capped at 500 kcal/day because larger deficits blunted
 *    lean-mass gains in resistance training (Murphy et al., 2021, meta-regression).
 * 4. Protein 1.6–2.2 g/kg (Morton 2018; Nunes 2022), higher end while dieting.
 * 5. Fat ~25% of energy, never below 0.6 g/kg. Carbs fill the rest.
 * 6. Training vs rest days: same weekly total, carbs shifted onto training days.
 */

export const ACTIVITY: Record<Activity, { label: string; hint: string; factor: number }> = {
  sedentary: { label: 'Desk life', hint: 'Under 5k steps/day, plus your lifting', factor: 1.35 },
  light: { label: 'Lightly active', hint: '5–8k steps/day, plus your lifting', factor: 1.5 },
  moderate: { label: 'Active', hint: '8–12k steps/day or on your feet a lot', factor: 1.65 },
  very: { label: 'Very active', hint: 'Physical job or 12k+ steps, plus training', factor: 1.8 },
}

export const GOALS: Record<Goal, { label: string; emoji: string; blurb: string }> = {
  muscle: { label: 'Build muscle', emoji: '💪', blurb: 'Lean bulk — small surplus, hypertrophy rep ranges' },
  fat_loss: { label: 'Lose fat', emoji: '🔥', blurb: 'Moderate deficit, keep lifting heavy to hold muscle' },
  recomp: { label: 'Recomp', emoji: '⚖️', blurb: 'Around maintenance — lose fat and build muscle slowly' },
  strength: { label: 'Get stronger', emoji: '🏋️', blurb: 'Lower reps, longer rest, heavy main lifts' },
  general: { label: 'Stay fit', emoji: '✨', blurb: 'Balanced training, maintenance calories' },
}

export function mifflinRMR(sex: Sex, age: number, weightKg: number, heightCm: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161)
}

export function tenHaafRMRFromFFM(ffmKg: number): number {
  return 22.771 * ffmKg + 484.264
}

export function ffmFromScan(scan: Scan | undefined | null): number | null {
  if (!scan) return null
  if (scan.fatMassKg != null) return scan.weightKg - scan.fatMassKg
  if (scan.bodyFatPct != null) return scan.weightKg * (1 - scan.bodyFatPct / 100)
  return null
}

export interface TargetsResult {
  rmr: number
  rmrMethod: string
  tdee: number
  dailyAvg: number
  goalDelta: number
  training: MacroTargets
  rest: MacroTargets
  proteinPerKg: number
  notes: string[]
  minor: boolean
}

const round5 = (n: number) => Math.round(n / 5) * 5
const round10 = (n: number) => Math.round(n / 10) * 10

export function computeTargets(p: Profile, latestScan: Scan | null | undefined, trainingDaysPerWeek: number): TargetsResult {
  const notes: string[] = []
  const minor = p.age < 18
  const ffm = ffmFromScan(latestScan)
  // Use the scan only if it is reasonably recent relative to body weight
  const useFfm = ffm != null && latestScan && Math.abs(latestScan.weightKg - p.weightKg) < 4
  const rmr = latestScan?.bmr && useFfm ? latestScan.bmr : useFfm ? tenHaafRMRFromFFM(ffm!) : mifflinRMR(p.sex, p.age, p.weightKg, p.heightCm)
  const rmrMethod = latestScan?.bmr && useFfm ? 'BMR from your scan' : useFfm ? 'Ten-Haaf (fat-free mass from your scan)' : 'Mifflin-St Jeor (age, height, weight)'
  const tdee = rmr * ACTIVITY[p.activity].factor

  let goalDelta = 0
  switch (p.goal) {
    case 'fat_loss':
      // ~20% deficit, capped at 500 kcal/day (Murphy 2021)
      goalDelta = -Math.min(500, tdee * 0.2)
      break
    case 'muscle':
      // lean bulk: ~+10%, 200–350 kcal
      goalDelta = Math.max(200, Math.min(350, tdee * 0.1))
      break
    case 'recomp':
      goalDelta = -Math.min(200, tdee * 0.07)
      break
    case 'strength':
      goalDelta = Math.min(200, tdee * 0.05)
      break
    default:
      goalDelta = 0
  }
  if (minor && goalDelta < 0) {
    goalDelta = 0
    notes.push('Under 18: we keep you at maintenance. Growing bodies need the energy — talk to a doctor or dietitian before dieting.')
  }

  let dailyAvg = tdee + goalDelta + (p.kcalAdjust || 0)
  // Safety floor: never below RMR, and never below 1500 (men) / 1200 (women)
  const floor = Math.max(rmr, p.sex === 'male' ? 1500 : 1200)
  if (dailyAvg < floor) {
    dailyAvg = floor
    notes.push('Calories are held at a safe minimum (your resting metabolic rate).')
  }

  // Protein: 2.0–2.2 g/kg dieting, 1.8 g/kg otherwise. For higher body fat, base it on a lean reference weight.
  const proteinPerKg = p.goal === 'fat_loss' ? 2.2 : p.goal === 'recomp' ? 2.0 : 1.8
  let refWeight = p.weightKg
  const bf = latestScan?.bodyFatPct ?? (ffm != null && latestScan ? (1 - ffm / latestScan.weightKg) * 100 : null)
  const highBf = bf != null ? bf > (p.sex === 'male' ? 25 : 32) : p.weightKg / (p.heightCm / 100) ** 2 > 30
  if (highBf) {
    refWeight = ffm != null ? ffm / (p.sex === 'male' ? 0.85 : 0.75) : 25 * (p.heightCm / 100) ** 2
    notes.push('Protein is based on a lean reference weight, since grams-per-kg overshoots at higher body fat.')
  }
  const protein = round5(proteinPerKg * refWeight)

  // Fat: 25% of energy, min 0.6 g/kg
  const fat = round5(Math.max(0.6 * p.weightKg, (dailyAvg * 0.25) / 9))

  // Shift ~12% of daily calories between rest and training days, as carbs.
  const t = Math.min(7, Math.max(0, trainingDaysPerWeek))
  const swing = t === 0 || t === 7 ? 0 : dailyAvg * 0.12
  const restKcal = dailyAvg - (swing * t) / 7
  const trainKcal = restKcal + swing

  const mk = (kcal: number): MacroTargets => {
    const carbs = Math.max(50, (kcal - protein * 4 - fat * 9) / 4)
    return { kcal: round10(protein * 4 + fat * 9 + carbs * 4), protein, fat, carbs: round5(carbs) }
  }

  return { rmr: Math.round(rmr), rmrMethod, tdee: Math.round(tdee), dailyAvg: Math.round(dailyAvg), goalDelta: Math.round(goalDelta), training: mk(trainKcal), rest: mk(restKcal), proteinPerKg, notes, minor }
}

export function targetsFor(p: Profile, r: TargetsResult, isTraining: boolean): MacroTargets {
  const o = isTraining ? p.overrideTraining : p.overrideRest
  return o ?? (isTraining ? r.training : r.rest)
}

// ───────────────────────── Hydration ─────────────────────────

export interface WaterTarget {
  ml: number
  parts: { label: string; ml: number }[]
}

/**
 * Drinks target (excludes water from food, which supplies ~20% of total intake per EFSA).
 * EFSA adequate total water intake: 2.5 L men / 2.0 L women → 2.0 / 1.6 L from drinks.
 * Larger bodies need more: we use 30 ml/kg of drinks if that is higher.
 * Training: sweat losses vary a lot (ACSM 2007). +500 ml covers a typical ~60–75 min lifting session;
 * weigh yourself before/after a session to personalise this.
 * Creatine: reviews (Antonio et al. 2021; Longobardi et al. 2025) find no dehydration or cramping effect,
 * so it doesn't raise your requirement — we add one 250 ml glass to take your dose with.
 */
export function waterTarget(p: Profile, isTraining: boolean): WaterTarget {
  if (p.waterOverrideMl) return { ml: p.waterOverrideMl, parts: [{ label: 'Your custom target', ml: p.waterOverrideMl }] }
  const efsa = p.sex === 'male' ? 2000 : 1600
  const base = Math.max(efsa, Math.round((p.weightKg * 30) / 50) * 50)
  const parts = [{ label: base === efsa ? 'Baseline (EFSA)' : `Baseline (30 ml × ${p.weightKg} kg)`, ml: base }]
  if (isTraining) parts.push({ label: 'Training day sweat', ml: 500 })
  if (p.activity === 'very') parts.push({ label: 'Very active lifestyle', ml: 250 })
  if (p.creatine) parts.push({ label: 'Glass for your creatine', ml: 250 })
  return { ml: parts.reduce((a, b) => a + b.ml, 0), parts }
}

export function creatineDose(weightKg: number): number {
  // 3–5 g/day maintenance (~0.1 g/kg), no loading required (ISSN).
  return Math.min(5, Math.max(3, Math.round(weightKg * 0.06)))
}

// ───────────────────────── Weight coach ─────────────────────────

export interface CoachResult {
  tone: 'good' | 'up' | 'down' | 'info'
  title: string
  detail: string
  kcalChange: number
}

export function rollingAvg(entries: { date: string; kg: number }[], endDate: string, days = 7): number | null {
  const end = new Date(endDate).getTime()
  const xs = entries.filter((e) => {
    const t = new Date(e.date).getTime()
    return t <= end && t > end - days * 86400000
  })
  if (!xs.length) return null
  return xs.reduce((a, b) => a + b.kg, 0) / xs.length
}

/**
 * Weekly-average based coaching. Two modes:
 *  - Fixed band (weightMin/Max set): above band & waist rising → −150 kcal carbs; below band → +150 kcal carbs.
 *  - Goal-rate: compare this week's avg vs last week's to the goal's expected rate.
 */
export function coach(p: Profile, weights: { date: string; kg: number }[], waists: { date: string; cm: number }[], today: string): CoachResult {
  const avg = rollingAvg(weights, today)
  const prev = rollingAvg(weights, new Date(new Date(today).getTime() - 7 * 86400000).toISOString().slice(0, 10))
  const w = [...waists].sort((a, b) => a.date.localeCompare(b.date))
  const waistUp = w.length >= 2 && w[w.length - 1].cm > w[w.length - 2].cm
  const recentCreatine = p.creatine && p.creatineStart && (Date.now() - new Date(p.creatineStart).getTime()) / 86400000 < 28
  const creatineNote = recentCreatine ? ' You started creatine recently — expect a 1–2 kg water bump on the scale, that’s not fat.' : ''

  if (avg == null) return { tone: 'info', title: 'Log your weight', detail: 'Weigh in each morning after the bathroom, before eating. The 7-day average smooths out water swings.', kcalChange: 0 }

  if (p.weightMin != null && p.weightMax != null) {
    if (avg > p.weightMax && waistUp) return { tone: 'down', title: 'Cut 150 kcal from carbs', detail: `7-day avg ${avg.toFixed(1)} kg is above ${p.weightMax} kg and your waist is going up.${creatineNote}`, kcalChange: -150 }
    if (avg < p.weightMin) return { tone: 'up', title: 'Add 150 kcal of carbs', detail: `7-day avg ${avg.toFixed(1)} kg is below ${p.weightMin} kg.`, kcalChange: 150 }
    return { tone: 'good', title: 'On track', detail: `7-day avg ${avg.toFixed(1)} kg${avg > p.weightMax ? ' — above range, but your waist isn’t rising' : ` · target ${p.weightMin}–${p.weightMax} kg`}.${creatineNote}`, kcalChange: 0 }
  }

  if (prev == null) return { tone: 'info', title: 'Building your trend', detail: `7-day avg ${avg.toFixed(1)} kg. Need two weeks of weigh-ins to judge the rate.`, kcalChange: 0 }
  const ratePct = ((avg - prev) / prev) * 100
  const rate = `${ratePct >= 0 ? '+' : ''}${ratePct.toFixed(2)}%/wk`
  const band: Record<Goal, [number, number]> = {
    fat_loss: [-1.0, -0.4],
    muscle: [0.1, 0.5],
    recomp: [-0.3, 0.15],
    strength: [-0.1, 0.4],
    general: [-0.25, 0.25],
  }
  const [lo, hi] = band[p.goal]
  const sg = (n: number) => `${n > 0 ? '+' : ''}${n}`
  const target = `${sg(lo)} to ${sg(hi)}%/wk`
  if (ratePct > hi) return { tone: 'down', title: 'Cut 150 kcal from carbs', detail: `You’re trending ${rate}. The target for your goal is ${target}.${creatineNote}`, kcalChange: -150 }
  if (ratePct < lo) return { tone: 'up', title: 'Add 150 kcal of carbs', detail: `You’re trending ${rate}. The target for your goal is ${target}.`, kcalChange: 150 }
  return { tone: 'good', title: 'On track', detail: `7-day avg ${avg.toFixed(1)} kg · ${rate}.${creatineNote}`, kcalChange: 0 }
}
