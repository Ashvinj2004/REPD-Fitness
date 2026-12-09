/**
 * REPD payments via Razorpay (online UPI / card / netbanking, confirmed instantly).
 *
 *   createOrder    callable  member pays an approved membership / day pass / PT (split to the gym via Route)
 *                            or a gym owner pays their monthly REPD bill
 *   verifyPayment  callable  checks Razorpay's signature, then activates the membership / marks the bill paid
 *   razorpayWebhook  https   same, if the app closed before verifyPayment ran (payment.captured / order.paid)
 *
 * Secrets (never in the app): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET.
 * Prices always come from the gym's own plan list on the server, never from the phone.
 * Set RAZORPAY_MOCK=1 (functions/.env.local) to test the whole flow on the emulators without an account.
 */
import { initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, type Transaction } from 'firebase-admin/firestore'
import { defineSecret } from 'firebase-functions/params'
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https'
import { setGlobalOptions } from 'firebase-functions/v2'
import { accessUntil, addDaysYmd, findPlan, planEndDate, splitPayment, todayIST, verifyCheckoutSignature, verifyWebhookSignature, statementTotal, type Plan } from './razorpay.js'

initializeApp()
const db = getFirestore()
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 })

const KEY_ID = defineSecret('RAZORPAY_KEY_ID')
const KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET')
const WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET')
// Mock Razorpay only ever works inside the local emulator, never in production.
const MOCK = () => process.env.RAZORPAY_MOCK === '1' && process.env.FUNCTIONS_EMULATOR === 'true'

interface BillingConfig {
  subscription?: number
  commissionPct?: number
  razorpayEnabled?: boolean
}

type PaymentDoc =
  | { kind: 'membership'; gymId: string; uid: string; plan: Plan; amount: number; repdPaise: number; status: 'created' | 'paid'; createdAt: number; paymentId?: string }
  | { kind: 'billing'; gymId: string; uid: string; month: string; amount: number; status: 'created' | 'paid'; createdAt: number; paymentId?: string }

async function razorpayOrder(body: Record<string, unknown>): Promise<{ id: string }> {
  if (MOCK()) return { id: `order_mock_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` }
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${KEY_ID.value()}:${KEY_SECRET.value()}`).toString('base64') },
    body: JSON.stringify(body),
  })
  const json = (await res.json()) as { id?: string; error?: { description?: string } }
  if (!res.ok || !json.id) throw new HttpsError('unavailable', json.error?.description ?? 'Couldn’t start the payment. Try again.')
  return { id: json.id }
}

export const createOrder = onCall({ secrets: [KEY_ID, KEY_SECRET] }, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  const { gymId, purpose, month } = (req.data ?? {}) as { gymId?: string; purpose?: 'membership' | 'billing'; month?: string }
  if (!gymId) throw new HttpsError('invalid-argument', 'gymId missing')

  const cfg = ((await db.doc('config/billing').get()).data() ?? {}) as BillingConfig
  if (!cfg.razorpayEnabled && !MOCK()) throw new HttpsError('failed-precondition', 'Online payments aren’t switched on yet.')
  const gymSnap = await db.doc(`gyms/${gymId}`).get()
  const gym = gymSnap.data() as { name: string; ownerUid: string; plans: Plan[]; status: string } | undefined
  if (!gym || gym.status !== 'verified') throw new HttpsError('not-found', 'Gym not found.')

  if (purpose === 'billing') {
    if (gym.ownerUid !== uid) throw new HttpsError('permission-denied', 'Only the gym owner can pay its REPD bill.')
    if (!month || !/^\d{4}-\d{2}$/.test(month)) throw new HttpsError('invalid-argument', 'month missing')
    const [sales, bill] = await Promise.all([db.collection(`gyms/${gymId}/sales`).where('month', '==', month).get(), db.doc(`billing/${gymId}`).get()])
    const total = statementTotal(
      month,
      sales.docs.map((d) => d.data() as { amount: number; method?: string }),
      { subscription: cfg.subscription ?? 199, commissionPct: cfg.commissionPct ?? 2 },
      (bill.data()?.trialUntil as number | undefined) ?? null,
    )
    if (total <= 0) throw new HttpsError('failed-precondition', 'Nothing to pay for that month.')
    const amount = Math.round(total * 100)
    const order = await razorpayOrder({ amount, currency: 'INR', receipt: `bill_${gymId.slice(0, 10)}_${month}`, notes: { kind: 'billing', gymId, month } })
    await db.doc(`payments/${order.id}`).set({ kind: 'billing', gymId, uid, month, amount, status: 'created', createdAt: Date.now() } satisfies PaymentDoc)
    return { orderId: order.id, amount, currency: 'INR', keyId: MOCK() ? 'rzp_test_mock' : KEY_ID.value(), name: 'REPD', description: `REPD bill · ${month}`, mock: MOCK() }
  }

  // Member paying the gym (membership / day pass / PT), only after the gym approved the request.
  const memberSnap = await db.doc(`gyms/${gymId}/members/${uid}`).get()
  const member = memberSnap.data() as { approved?: boolean; name: string; request?: { kind: string; plan: Plan | null } } | undefined
  if (!member?.approved || member.request?.kind !== 'plan') throw new HttpsError('failed-precondition', 'The gym needs to approve your request first.')
  const plan = findPlan(gym.plans, member.request.plan)
  if (!plan) throw new HttpsError('failed-precondition', 'That plan isn’t offered any more. Ask the gym.')
  const account = (await db.doc(`billing/${gymId}`).get()).data()?.razorpayAccountId as string | undefined
  if (!account && !MOCK()) throw new HttpsError('failed-precondition', 'This gym can’t take online payments yet. Pay by UPI instead.')

  const amount = Math.round(plan.price * 100)
  const { gymPaise, repdPaise } = splitPayment(amount, cfg.commissionPct ?? 2)
  const order = await razorpayOrder({
    amount,
    currency: 'INR',
    receipt: `m_${gymId.slice(0, 8)}_${uid.slice(0, 8)}_${Date.now().toString(36)}`,
    notes: { kind: 'membership', gymId, uid, plan: plan.name },
    // Razorpay Route: the gym's share goes straight to the gym's linked account; REPD keeps the rest.
    transfers: account ? [{ account, amount: gymPaise, currency: 'INR', notes: { gymId, uid, plan: plan.name } }] : undefined,
  })
  await db.doc(`payments/${order.id}`).set({ kind: 'membership', gymId, uid, plan, amount, repdPaise, status: 'created', createdAt: Date.now() } satisfies PaymentDoc)
  return { orderId: order.id, amount, currency: 'INR', keyId: MOCK() ? 'rzp_test_mock' : KEY_ID.value(), name: gym.name, description: plan.name, prefillName: member.name, mock: MOCK() }
})

/** Activate / mark paid exactly once (both verifyPayment and the webhook can get here). */
async function fulfil(orderId: string, paymentId: string): Promise<PaymentDoc> {
  return db.runTransaction(async (tx: Transaction) => {
    const pRef = db.doc(`payments/${orderId}`)
    const p = (await tx.get(pRef)).data() as PaymentDoc | undefined
    if (!p) throw new HttpsError('not-found', 'Unknown order.')
    if (p.status === 'paid') return p

    if (p.kind === 'billing') {
      tx.set(db.collection(`billing/${p.gymId}/payments`).doc(), { month: p.month, amount: p.amount / 100, ref: paymentId, status: 'confirmed', method: 'razorpay', createdAt: Date.now() })
    } else {
      const mRef = db.doc(`gyms/${p.gymId}/members/${p.uid}`)
      const m = (await tx.get(mRef)).data() as { status?: string; endDate?: string; ptUntil?: string; name?: string } | undefined
      const today = todayIST()
      const plan = p.plan
      if (plan.addon) {
        const start = m?.ptUntil && m.ptUntil >= today ? addDaysYmd(m.ptUntil, 1) : today
        const end = planEndDate(start, plan.months)
        tx.update(mRef, { ptUntil: end, ptAccessUntil: accessUntil(end), request: null, approved: false, paidClaimAt: null, payRef: paymentId, renewRequested: FieldValue.delete() })
      } else {
        // Renewals continue from the current end date; new / lapsed memberships start today.
        const start = m?.status === 'active' && m.endDate && m.endDate >= today ? addDaysYmd(m.endDate, 1) : today
        const end = planEndDate(start, plan.months)
        tx.update(mRef, {
          status: 'active',
          trial: false,
          plan: plan.name,
          startDate: start,
          endDate: end,
          accessUntil: accessUntil(end),
          ...(plan.includesPT ? { ptUntil: end, ptAccessUntil: accessUntil(end) } : {}),
          request: null,
          approved: false,
          paidClaimAt: null,
          payRef: paymentId,
          renewRequested: FieldValue.delete(),
          approvedAt: FieldValue.serverTimestamp(),
        })
      }
      tx.set(db.collection(`gyms/${p.gymId}/sales`).doc(), {
        memberUid: p.uid,
        memberName: m?.name ?? 'Member',
        plan: plan.addon ? `${plan.name} (PT add-on)` : plan.name,
        months: plan.months,
        amount: plan.price,
        currency: '₹',
        method: 'razorpay',
        // REPD's cut was already taken by the Razorpay split, so it isn't billed again.
        repdCut: p.repdPaise / 100,
        paymentId,
        month: today.slice(0, 7),
        createdAt: Date.now(),
      })
    }
    tx.update(pRef, { status: 'paid', paymentId, paidAt: Date.now() })
    return { ...p, status: 'paid', paymentId }
  })
}

export const verifyPayment = onCall({ secrets: [KEY_SECRET] }, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  const { orderId, paymentId, signature } = (req.data ?? {}) as { orderId?: string; paymentId?: string; signature?: string }
  if (!orderId || !paymentId || !signature) throw new HttpsError('invalid-argument', 'Missing payment details.')
  const mockOk = MOCK() && signature === 'mock_signature'
  if (!mockOk && !verifyCheckoutSignature(orderId, paymentId, signature, KEY_SECRET.value())) throw new HttpsError('permission-denied', 'Payment couldn’t be verified.')
  const p = (await db.doc(`payments/${orderId}`).get()).data() as PaymentDoc | undefined
  if (!p || p.uid !== uid) throw new HttpsError('permission-denied', 'Not your payment.')
  const done = await fulfil(orderId, paymentId)
  return { ok: true, kind: done.kind }
})

export const razorpayWebhook = onRequest({ secrets: [WEBHOOK_SECRET] }, async (req, res) => {
  const sig = req.header('x-razorpay-signature') ?? ''
  if (!verifyWebhookSignature(req.rawBody, sig, WEBHOOK_SECRET.value())) {
    res.status(400).send('bad signature')
    return
  }
  const event = req.body as { event?: string; payload?: { payment?: { entity?: { id: string; order_id: string } } } }
  const pay = event.payload?.payment?.entity
  if ((event.event === 'payment.captured' || event.event === 'order.paid') && pay?.order_id) {
    try {
      await fulfil(pay.order_id, pay.id)
    } catch (e) {
      // Orders we didn't create (e.g. made in the dashboard): acknowledge so Razorpay doesn't retry forever.
      if (!(e instanceof HttpsError && e.code === 'not-found')) throw e
    }
  }
  res.status(200).send('ok')
})
