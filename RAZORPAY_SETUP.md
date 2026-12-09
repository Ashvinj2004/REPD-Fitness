# Turning on online payments (Razorpay)

The code is done. Until these steps are finished, REPD keeps using **UPI direct to the gym + owner confirms**.

## How it works
- A member pays inside REPD (UPI / card / netbanking) → Razorpay **splits** the money with **Route**:
  the gym's share goes to the gym's own linked account, REPD's cut (Admin → Billing → "Cut of each app sale") stays with REPD.
- The server (`functions/src/index.ts`) checks Razorpay's signature and activates the membership **instantly**.
  A webhook does the same if the member closed the app mid-payment. Prices always come from the gym's plan list on the server.
- Online sales show as "already collected" on the gym's monthly statement, so REPD's cut is never billed twice.
- Gym owners can pay their monthly REPD bill online too.

## 1. Razorpay account (you)
1. Sign up at razorpay.com and complete **business KYC** (PAN, bank account, business proof; GST if you have it).
2. Ask Razorpay to enable **Route** (Dashboard → Route). Payouts to gyms need it.
3. Dashboard → Account & Settings → **API Keys** → generate **Test** keys first (`rzp_test_…`).

## 2. Firebase Blaze plan (you)
Server functions need Firebase's pay-as-you-go **Blaze** plan. REPD's usage should stay inside the free allowance.
Still, set a **budget alert** (e.g. ₹500) in Google Cloud → Billing → Budgets.

## 3. Secrets (you type them; they never go in the app or git)
In a terminal in the project folder:
```
npx firebase-tools functions:secrets:set RAZORPAY_KEY_ID --project repd-11179
npx firebase-tools functions:secrets:set RAZORPAY_KEY_SECRET --project repd-11179
npx firebase-tools functions:secrets:set RAZORPAY_WEBHOOK_SECRET --project repd-11179
```
For the webhook secret, make up a long random string. You'll paste the same one into Razorpay in step 5.

## 4. Deploy the payment functions
```
npx firebase-tools deploy --only functions --project repd-11179
```

## 5. Webhook (Razorpay Dashboard → Webhooks → Add)
- URL: `https://asia-south1-repd-11179.cloudfunctions.net/razorpayWebhook`
- Secret: the RAZORPAY_WEBHOOK_SECRET from step 3
- Events: `payment.captured`, `order.paid`

## 6. Connect each gym
1. Razorpay Dashboard → Route → **Linked accounts** → add the gym (its bank account / KYC). Copy its id (`acc_…`).
2. REPD → Admin → **₹ Billing** → the gym → paste `acc_…` → **Connect**.

## 7. Switch it on
REPD → Admin → ₹ Billing → **Online payments (Razorpay)** → on → **Save fees**.
Members of connected gyms now see **“Pay ₹X · confirmed instantly”**. The UPI-direct option stays as a fallback.

## 8. Test, then go live
- With test keys, pay using Razorpay's test UPI ID / test cards (see Razorpay docs → Test card details). No real money moves.
- When it all works, generate **Live** keys, re-run step 3 with the live values, re-deploy (step 4), and add the webhook again in Live mode.

## Local testing without an account
```
cd functions && npm install && npm run build && cd ..
npm run emulators        # starts auth, Firestore and functions emulators
npm run dev:emu          # app on http://localhost:5174
```
`functions/.env.local` has `RAZORPAY_MOCK=1` and `functions/.secret.local` has dummy secrets. Both are git-ignored.
Mock mode only works inside the emulator, never in production.

## Notes
- Android app: Razorpay's web checkout runs inside the app. If UPI apps don't open from it on some phones,
  add the official Razorpay Capacitor/Android SDK later. Cards and netbanking work either way.
- Refunds: do them from the Razorpay dashboard. For a Route payment, reverse the transfer first.
