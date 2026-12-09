import { describe, expect, it } from 'vitest'
import { billingMonths, statementFor, trialEndFromCoupon } from '../lib/billing'
import { upiLink, validVpa, membershipState } from '../lib/gymhub'

describe('REPD billing', () => {
  const cfg = { subscription: 199, commissionPct: 2 }
  const sales = [
    { month: '2026-12', amount: 1500 },
    { month: '2026-12', amount: 150 },
    { month: '2027-01', amount: 4000 },
  ]
  it('statement = subscription + % of that month’s REPD sales', () => {
    expect(statementFor('2026-12', sales, cfg, null)).toMatchObject({ salesCount: 2, gross: 1650, commission: 33, subscription: 199, total: 232, inTrial: false })
    expect(statementFor('2027-02', sales, cfg, null)).toMatchObject({ salesCount: 0, commission: 0, total: 199 })
  })
  it('a coupon trial waives the subscription for months fully inside it (commission still applies)', () => {
    const until = new Date(2027, 2, 9).getTime() // 9 Mar 2027
    expect(statementFor('2026-12', sales, cfg, until)).toMatchObject({ subscription: 0, inTrial: true, total: 33 })
    expect(statementFor('2027-02', sales, cfg, until).inTrial).toBe(true)
    expect(statementFor('2027-03', sales, cfg, until)).toMatchObject({ inTrial: false, subscription: 199 })
  })
  it('lists billing months newest first', () => {
    expect(billingMonths(new Date(2026, 10, 20).getTime(), new Date(2027, 0, 5))).toEqual(['2027-01', '2026-12', '2026-11'])
  })
  it('coupon trial end is N calendar months, within the rules’ cap', () => {
    const now = new Date(2026, 11, 9).getTime()
    expect(new Date(trialEndFromCoupon(3, now)).toDateString()).toBe(new Date(2027, 2, 9).toDateString())
    expect(trialEndFromCoupon(3, now)).toBeLessThanOrEqual(now + 3 * 31 * 86400e3)
  })
})

describe('UPI + membership states', () => {
  it('builds a standard UPI pay link', () => {
    const u = upiLink({ vpa: 'ironhouse@okaxis', name: 'Iron House', amount: 1500, note: 'REPD Monthly' })
    expect(u).toBe('upi://pay?pa=ironhouse@okaxis&pn=Iron%20House&am=1500.00&cu=INR&tn=REPD%20Monthly')
  })
  it('validates UPI IDs', () => {
    expect(validVpa('ironhouse@okaxis')).toBe(true)
    expect(validVpa('98765.43210@ybl')).toBe(true)
    expect(validVpa('not a vpa')).toBe(false)
    expect(validVpa('@okaxis')).toBe(false)
  })
  it('approved-but-unpaid is its own state', () => {
    expect(membershipState({ status: 'requested', approved: true }, '2026-12-09').kind).toBe('approved')
    expect(membershipState({ status: 'requested' }, '2026-12-09').kind).toBe('requested')
  })
})

describe('personal training plans', async () => {
  const { sellsPT, ptActive } = await import('../lib/gymhub')
  it('knows when a gym sells PT and when a member has it', () => {
    expect(sellsPT([{ name: 'Monthly', months: 1, price: 1500 }])).toBe(false)
    expect(sellsPT([{ name: 'Monthly + PT', months: 1, price: 3500, includesPT: true }])).toBe(true)
    expect(sellsPT([{ name: 'PT', months: 1, price: 2000, addon: true }])).toBe(true)
    expect(ptActive({ ptUntil: '2026-12-31' }, '2026-12-09')).toBe(true)
    expect(ptActive({ ptUntil: '2026-12-08' }, '2026-12-09')).toBe(false)
    expect(ptActive({}, '2026-12-09')).toBe(false)
  })
})
