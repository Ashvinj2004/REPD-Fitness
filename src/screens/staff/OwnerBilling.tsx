import { useCallback, useEffect, useMemo, useState } from 'react'
import { billingMonths, billingPayments, claimBillingPayment, fmtMonth, getBillingConfig, getGymBilling, monthOver, redeemCoupon, statementFor, type BillingConfig, type BillingPayment, type GymBilling } from '../../lib/billing'
import { fmtDate, ymd } from '../../lib/dates'
import { gymSales, type GymListing, type Sale } from '../../lib/gymhub'
import { Badge, Button, Card, SectionTitle, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { PaySheet } from '../community/Pay'
import { payOnline } from '../../lib/razorpay'
import { EMULATORS } from '../../lib/cloud'

const tsMs = (t: unknown) => (t && typeof t === 'object' && 'toMillis' in t ? (t as { toMillis(): number }).toMillis() : Date.now())

/** "REPD plan" for a gym owner: trial/coupon, this month's statement, and paying REPD by UPI. */
export function OwnerBilling({ gym }: { gym: GymListing }) {
  const [cfg, setCfg] = useState<BillingConfig | null>(null)
  const [bill, setBill] = useState<GymBilling>({})
  const [sales, setSales] = useState<Sale[]>([])
  const [pays, setPays] = useState<BillingPayment[]>([])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [paying, setPaying] = useState<{ month: string; amount: number } | null>(null)

  const load = useCallback(() => {
    getBillingConfig().then(setCfg)
    getGymBilling(gym.id).then(setBill).catch(() => {})
    gymSales(gym.id).then(setSales).catch(() => {})
    billingPayments(gym.id).then(setPays).catch(() => {})
  }, [gym.id])
  useEffect(load, [load])

  const months = useMemo(() => billingMonths(tsMs(gym.createdAt)), [gym.createdAt])
  if (!cfg || gym.status !== 'verified') return null
  const thisMonth = ymd().slice(0, 7)
  const now = statementFor(thisMonth, sales, cfg, bill.trialUntil)
  const status = (month: string, total: number) => {
    const ps = pays.filter((p) => p.month === month)
    if (ps.some((p) => p.status === 'confirmed')) return 'paid'
    if (ps.some((p) => p.status === 'claimed')) return 'checking'
    if (total === 0) return 'free'
    return monthOver(month) ? 'due' : 'open'
  }
  const due = months.map((m) => statementFor(m, sales, cfg, bill.trialUntil)).filter((st) => status(st.month, st.total) === 'due')
  const inTrial = !!bill.trialUntil && bill.trialUntil > Date.now()

  return (
    <>
      <SectionTitle>REPD plan</SectionTitle>
      <Card className={cx(due.length > 0 && '!border-warn/50')}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-semibold">{inTrial ? `Free until ${fmtDate(bill.trialUntil!, { day: 'numeric', month: 'short', year: 'numeric' })}` : `₹${cfg.subscription}/month + ${cfg.commissionPct}% of app sales`}</div>
            <div className="text-[12px] text-dim mt-0.5">
              {inTrial ? `Then ₹${cfg.subscription}/month. ${cfg.commissionPct}% of memberships sold through REPD.` : 'Memberships and day passes members buy through REPD.'}
            </div>
          </div>
          {due.length > 0 ? <Badge tone="warn">{due.length} due</Badge> : inTrial ? <Badge>Trial</Badge> : <Badge tone="dim">Active</Badge>}
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <Mini label={`Sales · ${fmtMonth(thisMonth).split(' ')[0]}`} value={`${now.salesCount}`} />
          <Mini label="Sold via app" value={`₹${now.gross.toLocaleString()}`} />
          <Mini label="REPD bill so far" value={`₹${now.total.toLocaleString()}`} />
        </div>
        <div className="flex gap-2 mt-3">
          {due[0] && (
            <Button size="sm" variant="primary" className="flex-1" onClick={() => setPaying({ month: due[0].month, amount: due[0].total })}>
              Pay ₹{due[0].total} for {fmtMonth(due[0].month).split(' ')[0]}
            </Button>
          )}
          <Button size="sm" className="flex-1" onClick={() => setOpen(true)}>
            Statements
          </Button>
        </div>
        {!bill.coupon && (
          <div className="flex gap-2 mt-3">
            <input className={cx(inputCls, '!h-10 text-[14px] flex-1 uppercase tracking-wider')} value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="Coupon code" />
            <Button
              size="sm"
              className="!h-10"
              disabled={busy || code.length < 4}
              onClick={async () => {
                setBusy(true)
                try {
                  const until = await redeemCoupon(gym.id, code)
                  toast(`Coupon applied ✓ Free until ${fmtDate(until, { day: 'numeric', month: 'short', year: 'numeric' })}`)
                  setCode('')
                  load()
                } catch (e) {
                  toast((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              Apply
            </Button>
          </div>
        )}
        {bill.coupon && <div className="text-[12px] text-faint mt-2">Coupon {bill.coupon} applied.</div>}
      </Card>

      {open && (
        <Sheet open onClose={() => setOpen(false)} title="REPD statements">
          <div className="space-y-2">
            {months.map((m) => {
              const st = statementFor(m, sales, cfg, bill.trialUntil)
              const s = status(m, st.total)
              return (
                <Card key={m} className="!p-3">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">{fmtMonth(m)}</div>
                    <span className={cx('text-[12px] font-bold', s === 'paid' || s === 'free' ? 'text-acid' : s === 'due' ? 'text-warn' : 'text-dim')}>{{ paid: '✓ PAID', free: 'NOTHING DUE', checking: 'CHECKING PAYMENT', due: 'DUE', open: 'THIS MONTH' }[s]}</span>
                  </div>
                  <div className="text-[13px] text-dim mt-1 num">
                    {st.salesCount} sale{st.salesCount === 1 ? '' : 's'} · ₹{st.gross.toLocaleString()}
                    {st.commission > 0 && ` → ${cfg.commissionPct}% of UPI/cash sales = ₹${st.commission}`}
                    <br />
                    Subscription {st.inTrial ? '₹0 (coupon)' : `₹${st.subscription}`} · <b className="text-white">Total ₹{st.total}</b>
                    {st.settledOnline > 0 && (
                      <>
                        <br />
                        <span className="text-acid">₹{st.settledOnline} from online payments already collected automatically</span>
                      </>
                    )}
                  </div>
                  {(s === 'due' || s === 'open') && st.total > 0 && (
                    <Button size="sm" className="mt-2" onClick={() => setPaying({ month: m, amount: st.total })}>
                      Pay ₹{st.total}
                    </Button>
                  )}
                </Card>
              )
            })}
            <p className="text-[12px] text-faint">Bills are for each calendar month, payable once the month ends. Online payments count automatically; UPI/cash sales count when you tap “Payment received”.</p>
          </div>
        </Sheet>
      )}

      {paying &&
        (cfg.upiId ? (
          <PaySheet
            gym={{ ...gym, name: 'REPD', upiId: cfg.upiId, payeeName: cfg.payeeName, currency: '₹' }}
            plan={{ name: `${fmtMonth(paying.month)} bill`, months: 1, price: paying.amount }}
            memberName={gym.name}
            onClose={() => setPaying(null)}
            onClaim={async (ref) => {
              await claimBillingPayment(gym.id, paying.month, paying.amount, ref)
              load()
            }}
            online={
              cfg.razorpayEnabled || EMULATORS
                ? async () => {
                    await payOnline({ gymId: gym.id, purpose: 'billing', month: paying.month })
                    load()
                  }
                : undefined
            }
          />
        ) : (
          <Sheet open onClose={() => setPaying(null)} title="Pay REPD">
            <p className="text-[14px] text-dim">REPD’s UPI ID isn’t set up yet. We’ll contact you, so nothing to do for now.</p>
          </Sheet>
        ))}
    </>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface-2 py-2 px-1">
      <div className="num text-[16px] font-bold truncate">{value}</div>
      <div className="text-[10px] text-dim uppercase tracking-wider truncate">{label}</div>
    </div>
  )
}
