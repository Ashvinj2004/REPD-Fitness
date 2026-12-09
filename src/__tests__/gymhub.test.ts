import { describe, expect, it } from 'vitest'
import { accessUntil, membershipState, planEndDate } from '../lib/gymhub'
import { parseYmd } from '../lib/dates'

describe('gym memberships', () => {
  it('plan end dates: N months minus a day, clamped to month length', () => {
    expect(planEndDate('2026-12-09', 1)).toBe('2027-01-08')
    expect(planEndDate('2026-12-09', 3)).toBe('2027-03-08')
    expect(planEndDate('2026-12-09', 12)).toBe('2027-12-08')
    expect(planEndDate('2027-01-31', 1)).toBe('2027-02-27') // Feb has 28 days
    expect(planEndDate('2026-12-01', 1)).toBe('2026-12-31')
    expect(planEndDate('2026-12-09', 0)).toBe('2026-12-09') // day pass
  })
  it('active → grace for 5 days → expired', () => {
    const m = { status: 'active' as const, endDate: '2026-12-31' }
    expect(membershipState(m, '2026-12-09')).toEqual({ kind: 'active', daysLeft: 22 })
    expect(membershipState(m, '2026-12-31')).toEqual({ kind: 'active', daysLeft: 0 })
    expect(membershipState(m, '2027-01-01')).toEqual({ kind: 'grace', daysLeftToRenew: 4 })
    expect(membershipState(m, '2027-01-05')).toEqual({ kind: 'grace', daysLeftToRenew: 0 })
    expect(membershipState(m, '2027-01-06')).toEqual({ kind: 'expired' })
  })
  it('requested, ended and no membership', () => {
    expect(membershipState({ status: 'requested' }, '2026-12-09').kind).toBe('requested')
    expect(membershipState({ status: 'ended', endDate: '2027-06-01' }, '2026-12-09').kind).toBe('expired')
    expect(membershipState(null, '2026-12-09').kind).toBe('none')
  })
  it('server-side access ends at the same moment the app shows "expired"', () => {
    expect(accessUntil('2026-12-31')).toBe(parseYmd('2027-01-06').getTime())
  })
})

describe('gym hours + prices', async () => {
  const { DEFAULT_SCHEDULE, openStatus, priceSummary, fmtSlots } = await import('../lib/gymhub')
  // DEFAULT: Mon–Sat 5–11 & 16–22, Sun 6–11. 2026-12-09 is a Wednesday.
  const at = (h: number, m = 0, day = 9) => new Date(2026, 11, day, h, m)
  it('handles split morning/evening sessions', () => {
    expect(openStatus(DEFAULT_SCHEDULE, at(6))).toEqual({ open: true, label: 'Open now · closes 11 am' })
    expect(openStatus(DEFAULT_SCHEDULE, at(13))).toEqual({ open: false, label: 'Closed · opens 4 pm' })
    expect(openStatus(DEFAULT_SCHEDULE, at(23))).toEqual({ open: false, label: 'Closed · opens tomorrow 5 am' })
    expect(openStatus(DEFAULT_SCHEDULE, at(23, 0, 12))).toEqual({ open: false, label: 'Closed · opens tomorrow 6 am' }) // Sat night → Sun
    expect(openStatus(null, at(6))).toBeNull()
    expect(fmtSlots(DEFAULT_SCHEDULE[0].slots)).toBe('5 am–11 am, 4 pm–10 pm')
    expect(fmtSlots([])).toBe('Closed')
  })
  it('per-month price ignores the day pass', () => {
    expect(priceSummary([{ name: 'Day', months: 0, price: 150 }, { name: 'Monthly', months: 1, price: 1500 }, { name: 'Yearly', months: 12, price: 12000 }])).toEqual({ perMonth: 1000, dayPass: 150 })
    expect(priceSummary([])).toEqual({ perMonth: null, dayPass: null })
  })
})
