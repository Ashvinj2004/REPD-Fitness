/**
 * Pure Razorpay helpers (no Firebase imports, so they're unit-testable from the app's test suite).
 * Amounts are in paise (₹1 = 100 paise), as Razorpay expects.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export interface Plan {
  name: string
  months: number
  price: number
  includesPT?: boolean
  addon?: boolean
}

/** Checkout success: signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  const expected = createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex')
  return safeEqual(expected, signature)
}

/** Webhooks: X-Razorpay-Signature = HMAC_SHA256(raw request body, webhook_secret). */
export function verifyWebhookSignature(rawBody: string | Buffer, signature: string, webhookSecret: string): boolean {
  const expected = createHmac('sha256', webhookSecret).update(rawBody).digest('hex')
  return safeEqual(expected, signature)
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b ?? '')
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Split a member's payment: the gym gets the price minus REPD's cut (Razorpay Route transfer);
 * REPD keeps the cut. Razorpay's own fee is charged to REPD's account, not the gym.
 */
export function splitPayment(pricePaise: number, commissionPct: number): { gymPaise: number; repdPaise: number } {
  const repdPaise = Math.round((pricePaise * Math.max(0, Math.min(100, commissionPct))) / 100)
  return { gymPaise: pricePaise - repdPaise, repdPaise }
}

/** Never trust a price from the phone: look the plan up in the gym's own list. */
export function findPlan(plans: Plan[], requested: Pick<Plan, 'name' | 'months'> | null | undefined): Plan | null {
  if (!requested) return null
  return plans.find((p) => p.name === requested.name && p.months === requested.months && p.price > 0) ?? null
}

/** Membership end date: start + N months − 1 day; a day pass (0 months) is just that day. Mirrors the app. */
export function planEndDate(start: string, months: number): string {
  if (months <= 0) return start
  const [y, m, d] = start.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, 1))
  date.setUTCMonth(date.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(d, lastDay))
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}

export const addDaysYmd = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

export const GRACE_DAYS = 5
/** End of the cool-off as ms — same rule the app and security rules use (India time). */
export const accessUntil = (endDate: string) => Date.parse(`${addDaysYmd(endDate, GRACE_DAYS + 1)}T00:00:00+05:30`)

/** Today's date in India (the server runs in UTC). */
export const todayIST = (now = Date.now()) => new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10)

/**
 * A gym's REPD bill for a month (mirrors the app's statement): subscription (waived for months fully inside a
 * coupon trial) + REPD's % of sales recorded in REPD — except online (Razorpay) sales, whose cut was already split off.
 */
export function statementTotal(month: string, sales: { amount: number; method?: string; month?: string }[], cfg: { subscription: number; commissionPct: number }, trialUntil: number | null): number {
  const billable = sales.filter((s) => (s.month ?? month) === month && s.method !== 'razorpay')
  const commission = Math.round((billable.reduce((a, s) => a + s.amount, 0) * cfg.commissionPct) / 100)
  const [y, m] = month.split('-').map(Number)
  const monthEnd = Date.UTC(y, m, 0, 18, 29, 59) // last day 23:59:59 IST
  const inTrial = !!trialUntil && monthEnd <= trialUntil
  return commission + (inTrial ? 0 : cfg.subscription)
}
