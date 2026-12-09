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
