import { describe, expect, it } from 'vitest'
import { capConfidence, friendlyAiError, rescale, sanitizeEstimate } from '../lib/ai'

describe('AI estimate sanitising', () => {
  it('keeps consistent items as-is', () => {
    const r = sanitizeEstimate({ items: [{ name: 'Roti', grams: 80, kcal: 238, protein: 7.8, carbs: 37, fat: 6 }], confidence: 'medium', note: 'ok' })
    expect(r.items[0]).toEqual({ name: 'Roti', grams: 80, kcal: 238, protein: 7.8, carbs: 37, fat: 6 })
    expect(r.confidence).toBe('medium')
  })
  it('trusts macros when stated calories are way off', () => {
    const r = sanitizeEstimate({ items: [{ name: 'Paneer', grams: 100, kcal: 900, protein: 18, carbs: 1, fat: 21 }] })
    expect(r.items[0].kcal).toBe(265) // 18*4 + 1*4 + 21*9
  })
  it('clamps junk and defaults confidence to low', () => {
    const r = sanitizeEstimate({ items: [{ name: '', grams: '-50', kcal: 'abc', protein: 1e9, carbs: null, fat: 2 }], confidence: 'certain' })
    expect(r.items[0].name).toBe('Food')
    expect(r.items[0].grams).toBe(0)
    expect(r.items[0].protein).toBe(300)
    expect(r.confidence).toBe('low')
  })
  it('handles garbage input', () => {
    expect(sanitizeEstimate(null)).toEqual({ items: [], confidence: 'low', note: '' })
    expect(sanitizeEstimate({ items: 'nope' }).items).toEqual([])
  })
  it('rescales to the weight from your food scale', () => {
    expect(rescale({ name: 'Rice', grams: 150, kcal: 195, protein: 4, carbs: 42, fat: 0.5 }, 200)).toEqual({ name: 'Rice', grams: 200, kcal: 260, protein: 5.3, carbs: 56, fat: 0.7 })
  })
  it('maps real Firebase AI errors to the right message', () => {
    const notSetUp = 'AI: Error fetching from https://firebasevertexai.googleapis.com/v1beta/projects/x/models/gemini-3.5-flash:generateContent: [400 ] Firebase AI Logic genai config not found.'
    expect(friendlyAiError(notSetUp)).toMatch(/isn’t switched on/)
    expect(friendlyAiError('…:generateContent: [429 ] RESOURCE_EXHAUSTED')).toMatch(/limit is used up/)
    expect(friendlyAiError('…:generateContent: [401 ] Firebase App Check token is invalid.')).toMatch(/App Check/)
    // "generateContent" contains "rate" — must not be mistaken for a rate limit
    expect(friendlyAiError('…:generateContent: [500 ] internal')).toMatch(/Couldn’t get an estimate/)
  })
  it('only allows "high" confidence when weights or volumes were given', () => {
    const e = { items: [], confidence: 'high' as const, note: '' }
    expect(capConfidence(e, '2 boiled eggs and toast').confidence).toBe('medium')
    expect(capConfidence(e, 'oats 50 g with 200 ml milk').confidence).toBe('high')
    expect(capConfidence(e, '150g chicken').confidence).toBe('high')
  })
})
