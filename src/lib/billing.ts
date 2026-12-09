import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore'
import { cloudHandles } from './cloud'
import { parseYmd, ymd } from './dates'
import type { Sale } from './gymhub'

/**
 * How REPD earns (UPI only, no payment gateway — members pay gyms directly):
 *   - a small monthly subscription per gym (waived during a coupon trial)
 *   - a small % of every membership / day pass sold through REPD (recorded when the owner confirms payment)
 * Each month the gym gets a statement and pays REPD by UPI; an admin confirms the payment.
 *   config/billing                   fees + REPD's UPI ID (admin writes)
 *   coupons/{CODE}                   e.g. LAUNCH3 = 3 free months (admin writes; owners redeem once)
 *   billing/{gymId}                  coupon + trialUntil (owner redeems), notes (admin)
 *   billing/{gymId}/payments/{id}    owner's "I paid REPD" claims; admin confirms
 */

export interface BillingConfig {
  subscription: number
  commissionPct: number
  upiId: string
  payeeName: string
  /** Razorpay is live (keys set + Blaze plan + functions deployed) */
  razorpayEnabled?: boolean
}
export const DEFAULT_BILLING: BillingConfig = { subscription: 199, commissionPct: 2, upiId: '', payeeName: 'REPD', razorpayEnabled: false }

export interface Coupon {
  code: string
  months: number
  active: boolean
  note?: string
}

export interface GymBilling {
  coupon?: string
  couponAt?: number
  trialUntil?: number
  /** Razorpay Route linked account (acc_…) the gym's share is transferred to (admin sets it) */
  razorpayAccountId?: string
}

export type PaymentStatus = 'claimed' | 'confirmed' | 'rejected'
export interface BillingPayment {
  id?: string
  month: string
  amount: number
  ref: string | null
  status: PaymentStatus
  createdAt: number
}

export interface Statement {
  month: string
  salesCount: number
  gross: number
  commission: number
  subscription: number
  /** subscription waived by a coupon trial */
  inTrial: boolean
  /** REPD's cut already taken automatically from online (Razorpay) sales */
  settledOnline: number
  total: number
}

const MONTH_MS = 31 * 86400_000

/** Pure + testable. Subscription is waived for any month that ends on or before the trial end. */
export function statementFor(month: string, sales: (Pick<Sale, 'month' | 'amount'> & { method?: string })[], cfg: Pick<BillingConfig, 'subscription' | 'commissionPct'>, trialUntil: number | null | undefined): Statement {
  const ms = sales.filter((s) => s.month === month)
  const gross = ms.reduce((a, s) => a + s.amount, 0)
  // Online (Razorpay) sales: REPD's cut was split off at payment time, so it isn't billed again.
  const online = ms.filter((s) => s.method === 'razorpay').reduce((a, s) => a + s.amount, 0)
  const commission = Math.round(((gross - online) * cfg.commissionPct) / 100)
  const settledOnline = Math.round((online * cfg.commissionPct) / 100)
  const [y, m] = month.split('-').map(Number)
  const monthEnd = new Date(y, m, 0, 23, 59, 59).getTime()
  const inTrial = !!trialUntil && monthEnd <= trialUntil
  const subscription = inTrial ? 0 : cfg.subscription
  return { month, salesCount: ms.length, gross, commission, settledOnline, subscription, inTrial, total: commission + subscription }
}

/** Months from the gym's first month on REPD up to this month, newest first. */
export function billingMonths(fromMs: number, now = new Date()): string[] {
  const out: string[] = []
  const d = new Date(fromMs)
  d.setDate(1)
  const end = ymd(now).slice(0, 7)
  for (let i = 0; i < 60; i++) {
    const k = ymd(d).slice(0, 7)
    out.push(k)
    if (k >= end) break
    d.setMonth(d.getMonth() + 1)
  }
  return out.reverse()
}

/** A month's bill is due once the month is over (paid early is fine). */
export const monthOver = (month: string, today = ymd()) => today.slice(0, 7) > month
export const fmtMonth = (month: string) => parseYmd(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
export function trialEndFromCoupon(months: number, now = Date.now()): number {
  const d = new Date(now)
  d.setMonth(d.getMonth() + months)
  return Math.min(d.getTime(), now + months * MONTH_MS) // the rules cap it at months × 31 days
}

function need() {
  const h = cloudHandles()
  if (!h) throw new Error('Sign in with Google (Me tab) first.')
  return h
}

export async function getBillingConfig(): Promise<BillingConfig> {
  const h = cloudHandles()
  if (!h) return DEFAULT_BILLING
  const s = await getDoc(doc(h.fs, 'config', 'billing')).catch(() => null)
  return { ...DEFAULT_BILLING, ...((s?.data() as Partial<BillingConfig>) ?? {}) }
}
export async function saveBillingConfig(c: BillingConfig): Promise<void> {
  const { fs } = need()
  await setDoc(doc(fs, 'config', 'billing'), c)
}

export async function getGymBilling(gymId: string): Promise<GymBilling> {
  const { fs } = need()
  const s = await getDoc(doc(fs, 'billing', gymId)).catch(() => null)
  return (s?.data() as GymBilling) ?? {}
}

/** Owner: redeem a coupon (once per gym). The rules check the code exists, is active, and cap the trial length. */
export async function redeemCoupon(gymId: string, codeRaw: string): Promise<number> {
  const { fs } = need()
  const code = codeRaw.trim().toUpperCase()
  const c = await getDoc(doc(fs, 'coupons', code)).catch(() => null)
  const data = c?.data() as Coupon | undefined
  if (!data || !data.active) throw new Error('That code isn’t valid.')
  const trialUntil = trialEndFromCoupon(data.months)
  try {
    await setDoc(doc(fs, 'billing', gymId), { coupon: code, couponAt: Date.now(), trialUntil }, { merge: true })
  } catch {
    throw new Error('A code has already been used for this gym.')
  }
  return trialUntil
}

export async function billingPayments(gymId: string): Promise<BillingPayment[]> {
  const { fs } = need()
  const snap = await getDocs(collection(fs, 'billing', gymId, 'payments'))
  return snap.docs.map((d) => ({ ...(d.data() as BillingPayment), id: d.id })).sort((a, b) => b.createdAt - a.createdAt)
}

export async function claimBillingPayment(gymId: string, month: string, amount: number, ref: string): Promise<void> {
  const { fs } = need()
  await setDoc(doc(collection(fs, 'billing', gymId, 'payments')), { month, amount, ref: ref.trim().slice(0, 40) || null, status: 'claimed', createdAt: Date.now() } satisfies BillingPayment)
}

// ───── admin ─────
export async function listCoupons(): Promise<Coupon[]> {
  const { fs } = need()
  const snap = await getDocs(collection(fs, 'coupons'))
  return snap.docs.map((d) => ({ ...(d.data() as Coupon), code: d.id }))
}
export async function saveCoupon(c: Coupon): Promise<void> {
  const { fs } = need()
  const code = c.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length < 4) throw new Error('Codes need at least 4 letters/numbers.')
  await setDoc(doc(fs, 'coupons', code), { code, months: c.months, active: c.active, note: c.note ?? '' })
}
export async function pendingBillingClaims(gymIds: string[]): Promise<(BillingPayment & { gymId: string })[]> {
  const { fs } = need()
  const all = await Promise.all(gymIds.map(async (g) => (await getDocs(query(collection(fs, 'billing', g, 'payments'), where('status', '==', 'claimed')))).docs.map((d) => ({ ...(d.data() as BillingPayment), id: d.id, gymId: g }))))
  return all.flat().sort((a, b) => a.createdAt - b.createdAt)
}
/** Admin: connect a gym's Razorpay Route linked account and switch online payments on/off for it. */
export async function setGymOnlinePay(gymId: string, accountId: string): Promise<void> {
  const { fs } = need()
  const acc = accountId.trim()
  await setDoc(doc(fs, 'billing', gymId), { razorpayAccountId: acc || null }, { merge: true })
  await updateDoc(doc(fs, 'gyms', gymId), { onlinePay: !!acc })
}

export async function setBillingPaymentStatus(gymId: string, id: string, status: PaymentStatus): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'billing', gymId, 'payments', id), { status })
}
