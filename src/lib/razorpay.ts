import { connectFunctionsEmulator, getFunctions, httpsCallable, type Functions } from 'firebase/functions'
import { EMULATORS, firebaseApp } from './cloud'

/**
 * Online payments (Razorpay Checkout: UPI, cards, netbanking) — confirmed instantly by the server.
 * Order creation and signature checks happen in Cloud Functions (functions/src/index.ts); the app never sees a secret.
 */

let fns: Functions | null = null
function functions(): Functions {
  if (fns) return fns
  const app = firebaseApp()
  if (!app) throw new Error('Sign in first.')
  fns = getFunctions(app, 'asia-south1')
  if (EMULATORS) connectFunctionsEmulator(fns, '127.0.0.1', 5001)
  return fns
}

interface OrderInfo {
  orderId: string
  amount: number
  currency: string
  keyId: string
  name: string
  description: string
  prefillName?: string
  mock?: boolean
}

type RazorpayCtor = new (opts: Record<string, unknown>) => { open(): void; on(ev: string, f: (r: unknown) => void): void }
let checkout: Promise<RazorpayCtor> | null = null
function loadCheckout(): Promise<RazorpayCtor> {
  checkout ??= new Promise((resolve, reject) => {
    const w = window as unknown as { Razorpay?: RazorpayCtor }
    if (w.Razorpay) return resolve(w.Razorpay)
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Payment page didn’t load.')))
    s.onerror = () => {
      checkout = null
      reject(new Error('Couldn’t load the payment page. Check your connection.'))
    }
    document.head.appendChild(s)
  })
  return checkout
}

const friendly = (e: unknown) => {
  const m = (e as { message?: string })?.message ?? String(e)
  return new Error(
    m
      .replace(/^FirebaseError:\s*/, '')
      .replace(/\s*\[\d{3}\]$/, '')
      .replace(/^(internal|unavailable)$/i, 'Payment service unavailable. Try again, or pay by UPI.'),
  )
}

/**
 * Pay online. Resolves once the server has verified the payment and activated the membership (or marked the bill paid).
 * Rejects with { cancelled: true } if the person closes the payment window.
 */
export async function payOnline(req: { gymId: string; purpose: 'membership' | 'billing'; month?: string; email?: string | null }): Promise<void> {
  let order: OrderInfo
  try {
    order = (await httpsCallable<typeof req, OrderInfo>(functions(), 'createOrder')(req)).data
  } catch (e) {
    throw friendly(e)
  }
  const verify = async (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
    try {
      await httpsCallable(functions(), 'verifyPayment')({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature })
    } catch (e) {
      throw friendly(e)
    }
  }
  // Local emulator test mode: no real checkout page.
  if (import.meta.env.DEV && order.mock) return verify({ razorpay_order_id: order.orderId, razorpay_payment_id: `pay_mock_${Date.now()}`, razorpay_signature: 'mock_signature' })

  const Razorpay = await loadCheckout()
  await new Promise<void>((resolve, reject) => {
    const rz = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: { name: order.prefillName ?? '', email: req.email ?? '' },
      theme: { color: '#c8ff3e' },
      handler: (r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => verify(r).then(resolve, reject),
      modal: { ondismiss: () => reject(Object.assign(new Error('Payment cancelled'), { cancelled: true })) },
    })
    rz.on('payment.failed', (r) => reject(new Error((r as { error?: { description?: string } }).error?.description ?? 'Payment failed. No money was taken, or it will be refunded automatically.')))
    rz.open()
  })
}
