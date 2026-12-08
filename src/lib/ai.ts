import type { Part } from 'firebase/ai'
import { cloudEnabled, firebaseApp } from './cloud'

/**
 * "Ask REPD": AI calorie estimates from a description and/or a meal photo.
 * Uses Gemini through Firebase AI Logic (Gemini Developer API backend), which works on Firebase's
 * free Spark plan: no server to run, and the Gemini API key stays inside Firebase, not in the app.
 * Free-tier note: Google may use free-tier requests to improve its products, so the UI says so.
 *
 * Estimates are checked before they're shown: numbers are clamped to sane ranges and calories are
 * reconciled with the macros (4/4/9 kcal per g), because models sometimes return inconsistent totals.
 */

export const aiAvailable = cloudEnabled
// Flash-Lite answered in ~6 s vs ~30 s for Flash on the free tier (measured), and is plenty for calorie estimates.
export const AI_MODEL = import.meta.env.VITE_GEMINI_MODEL || 'gemini-3.5-flash-lite'

export interface AiItem {
  name: string
  grams: number
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export interface AiEstimate {
  items: AiItem[]
  confidence: 'low' | 'medium' | 'high'
  note: string
}

const SYSTEM = `You are REPD's nutrition estimator for a gym app used mostly in India.
Estimate the foods in the user's meal (text and/or photo). Split into separate items.
Rules:
- Use typical Indian home/restaurant portions and recipes unless told otherwise (e.g. 1 roti ≈ 40 g, 1 katori dal ≈ 150 g, restaurant curries are oilier).
- If the user gives a weight in grams, use it exactly for that item.
- If it's a packaged/branded product you know, use its label values.
- grams = edible weight as eaten. kcal must roughly equal 4×protein + 4×carbs + 9×fat.
- confidence: "high" only if weights were given or the portion is unambiguous; "low" if the photo/description is vague.
- note: one short sentence on the biggest uncertainty (e.g. "Oil used in cooking can change this a lot."). No medical advice.
- If there is no food in the input, return an empty items list and say so in note.`

/** Turns the model's JSON into safe, internally consistent numbers. Exported for tests. */
export function sanitizeEstimate(raw: unknown): AiEstimate {
  const r = (raw ?? {}) as Record<string, unknown>
  const num = (v: unknown, max: number) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v))
    return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0
  }
  const r1 = (n: number) => Math.round(n * 10) / 10
  const items: AiItem[] = (Array.isArray(r.items) ? r.items : [])
    .slice(0, 20)
    .map((it: Record<string, unknown>) => {
      const protein = r1(num(it.protein, 300))
      const carbs = r1(num(it.carbs, 600))
      const fat = r1(num(it.fat, 300))
      const fromMacros = protein * 4 + carbs * 4 + fat * 9
      let kcal = num(it.kcal, 5000)
      // If the stated calories disagree with the macros by >25%, trust the macros.
      if (fromMacros > 0 && (kcal === 0 || Math.abs(kcal - fromMacros) / fromMacros > 0.25)) kcal = fromMacros
      return { name: String(it.name ?? 'Food').slice(0, 80).trim() || 'Food', grams: Math.round(num(it.grams, 3000)), kcal: Math.round(kcal), protein, carbs, fat }
    })
    .filter((it) => it.kcal > 0 || it.grams > 0)
  const c = String(r.confidence ?? '').toLowerCase()
  return { items, confidence: c === 'high' || c === 'medium' ? c : 'low', note: String(r.note ?? '').slice(0, 240) }
}

/** Scale an item to a new weight (for when you weigh it on your food scale). */
export function rescale(it: AiItem, grams: number): AiItem {
  if (!it.grams) return { ...it, grams }
  const k = grams / it.grams
  const r1 = (n: number) => Math.round(n * 10) / 10
  return { ...it, grams, kcal: Math.round(it.kcal * k), protein: r1(it.protein * k), carbs: r1(it.carbs * k), fat: r1(it.fat * k) }
}

export async function askRepd(input: { text?: string; imageDataUrl?: string | null }): Promise<AiEstimate> {
  const app = firebaseApp()
  if (!app) throw new Error('AI needs the Firebase setup (see README).')
  if (!navigator.onLine) throw new Error('You’re offline — AI estimates need a connection.')
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema, ThinkingLevel } = await import('firebase/ai')
  const ai = getAI(app, { backend: new GoogleAIBackend() })
  const itemSchema = Schema.object({
    properties: { name: Schema.string(), grams: Schema.number(), kcal: Schema.number(), protein: Schema.number(), carbs: Schema.number(), fat: Schema.number() },
  })
  const model = getGenerativeModel(ai, {
    model: AI_MODEL,
    systemInstruction: SYSTEM,
    generationConfig: {
      temperature: 0.2,
      // Calorie estimates don't need deep reasoning. Lite models are fast by default; others get a low thinking level.
      ...(AI_MODEL.includes('lite') ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
      responseMimeType: 'application/json',
      responseSchema: Schema.object({ properties: { items: Schema.array({ items: itemSchema }), confidence: Schema.enumString({ enum: ['low', 'medium', 'high'] }), note: Schema.string() } }),
    },
  })
  const parts: Part[] = []
  if (input.imageDataUrl) {
    const [meta, data] = input.imageDataUrl.split(',')
    parts.push({ type: 'inlineData', inlineData: { mimeType: meta.match(/data:(.*?);/)?.[1] ?? 'image/jpeg', data } })
  }
  parts.push({ type: 'text', text: input.text?.trim() ? `Meal: ${input.text.trim()}` : 'Estimate the meal in this photo.' })
  try {
    const res = await Promise.race([model.generateContent(parts), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 45_000))])
    return capConfidence(sanitizeEstimate(JSON.parse(res.response.text())), input.text ?? '')
  } catch (e) {
    const msg = String((e as Error).message ?? e)
    throw new Error(friendlyAiError(msg))
  }
}

/** Maps Firebase AI / Gemini errors to something a user can act on. Exported for tests. */
export function friendlyAiError(msg: string): string {
  if (msg === 'timeout') return 'The AI took too long to answer. Check your connection and try again.'
  if (/App Check|\[401/i.test(msg)) return 'This copy of REPD couldn’t prove it’s the real app (App Check). Update the app, or in development register your debug token in Firebase → App Check.'
  if (/genai config not found|api[^.]*not[^.]*enabled|SERVICE_DISABLED|PERMISSION_DENIED|\[403/i.test(msg)) return 'AI isn’t switched on in Firebase yet (Firebase console → AI Logic → finish “Set up the Gemini Developer API”).'
  if (/RESOURCE_EXHAUSTED|quota|\[429|rate limit/i.test(msg)) return 'The free AI limit is used up for now. Try again in a minute, or log it manually.'
  if (/not found for API version|model.*not found|\[404/i.test(msg)) return 'That AI model isn’t available on this project. Set VITE_GEMINI_MODEL to a model your project supports.'
  return 'Couldn’t get an estimate. Try describing it differently, or log it manually.'
}

/** "High confidence" only when the user actually gave weights/volumes; otherwise it's an assumed portion. */
export function capConfidence(e: AiEstimate, text: string): AiEstimate {
  const weighed = /\d+(\.\d+)?\s*(g|gm|gms|grams?|kg|ml|l)\b/i.test(text)
  return e.confidence === 'high' && !weighed ? { ...e, confidence: 'medium' } : e
}
