import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { accessUntil, findPlan, planEndDate, splitPayment, statementTotal, todayIST, verifyCheckoutSignature, verifyWebhookSignature } from '../../functions/src/razorpay'
import { planEndDate as appPlanEndDate } from '../lib/gymhub'

describe('Razorpay (server)', () => {
  it('verifies checkout signatures and rejects tampered ones', () => {
    const secret = 'test_secret'
    const sig = createHmac('sha256', secret).update('order_1|pay_1').digest('hex')
    expect(verifyCheckoutSignature('order_1', 'pay_1', sig, secret)).toBe(true)
    expect(verifyCheckoutSignature('order_1', 'pay_2', sig, secret)).toBe(false) // different payment
    expect(verifyCheckoutSignature('order_1', 'pay_1', sig, 'other')).toBe(false) // wrong key
    expect(verifyCheckoutSignature('order_1', 'pay_1', 'garbage', secret)).toBe(false)
  })
  it('verifies webhook signatures over the raw body', () => {
    const body = '{"event":"payment.captured"}'
    const sig = createHmac('sha256', 'whsec').update(body).digest('hex')
    expect(verifyWebhookSignature(body, sig, 'whsec')).toBe(true)
    expect(verifyWebhookSignature(body + ' ', sig, 'whsec')).toBe(false)
  })
  it('splits a payment between the gym and REPD (paise)', () => {
    expect(splitPayment(150000, 2)).toEqual({ gymPaise: 147000, repdPaise: 3000 }) // ₹1,500 → ₹1,470 + ₹30
    expect(splitPayment(15000, 2)).toEqual({ gymPaise: 14700, repdPaise: 300 })
    expect(splitPayment(99, 2)).toEqual({ gymPaise: 97, repdPaise: 2 })
    expect(splitPayment(100000, 0)).toEqual({ gymPaise: 100000, repdPaise: 0 })
  })
  it('takes the price from the gym’s plan list, never from the phone', () => {
    const plans = [{ name: 'Monthly', months: 1, price: 1500 }, { name: 'PT', months: 1, price: 2000, addon: true }]
    expect(findPlan(plans, { name: 'Monthly', months: 1 })?.price).toBe(1500)
    expect(findPlan(plans, { name: 'Monthly', months: 3 })).toBeNull()
    expect(findPlan(plans, null)).toBeNull()
  })
  it('server dates match the app', () => {
    for (const [s, m] of [['2026-12-09', 1], ['2027-01-31', 1], ['2026-12-09', 12], ['2026-12-09', 0]] as const) expect(planEndDate(s, m)).toBe(appPlanEndDate(s, m))
    expect(new Date(accessUntil('2026-12-31')).toISOString()).toBe('2027-01-05T18:30:00.000Z') // 6 Jan 00:00 IST
    expect(todayIST(Date.parse('2026-12-09T20:00:00Z'))).toBe('2026-12-10') // 1:30 am IST next day
  })
  it('REPD bill excludes online sales (cut already split off)', () => {
    const sales = [{ amount: 1500, method: 'upi', month: '2026-12' }, { amount: 4000, method: 'razorpay', month: '2026-12' }]
    expect(statementTotal('2026-12', sales, { subscription: 199, commissionPct: 2 }, null)).toBe(30 + 199)
    expect(statementTotal('2026-12', sales, { subscription: 199, commissionPct: 2 }, Date.parse('2027-03-09'))).toBe(30)
  })
})
