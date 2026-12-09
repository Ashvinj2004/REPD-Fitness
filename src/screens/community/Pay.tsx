import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { upiLink, type GymListing, type GymPlan, type MemberRequest } from '../../lib/gymhub'
import { Button, Card, Field, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { money, planLabel } from './GymView'

/** Choose what to ask the gym for: free trial (if offered and unused), a day pass, or a membership. */
export function PlanPicker({ gym, trialAvailable, value, onChange, mode = 'membership' }: { gym: GymListing; trialAvailable: boolean; value: MemberRequest | null; onChange: (r: MemberRequest) => void; mode?: 'membership' | 'pt' }) {
  // Memberships (incl. ones with a trainer) for joining/renewing; PT add-ons only for members adding a trainer.
  const plans = [...gym.plans].filter((p) => (mode === 'pt' ? p.addon || p.includesPT : !p.addon)).sort((a, b) => Number(!!a.addon) - Number(!!b.addon) || a.months - b.months)
  const trialDays = gym.trialDays ?? 0
  const isSel = (r: MemberRequest) => value?.kind === r.kind && (r.kind === 'trial' || (value?.plan?.name === r.plan?.name && value?.plan?.months === r.plan?.months))
  const Opt = ({ r, title, sub, price, accent }: { r: MemberRequest; title: string; sub: string; price: string; accent?: boolean }) => (
    <button onClick={() => onChange(r)} className={cx('w-full flex items-center gap-3 px-4 py-3 rounded-2xl border text-left transition', isSel(r) ? 'border-acid bg-acid/10' : 'border-line bg-surface-2')}>
      <span className={cx('w-5 h-5 rounded-full border-2 shrink-0', isSel(r) ? 'border-acid bg-acid shadow-[inset_0_0_0_3px_#0f0f12]' : 'border-line')} />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[12px] text-dim">{sub}</span>
      </span>
      <span className={cx('num font-bold', accent && 'text-acid')}>{price}</span>
    </button>
  )
  return (
    <div className="space-y-2">
      {mode === 'membership' && trialDays > 0 &&
        (trialAvailable ? (
          <Opt r={{ kind: 'trial', plan: null, days: trialDays }} title={`Free trial · ${trialDays} day${trialDays === 1 ? '' : 's'}`} sub="One per person. No payment." price="FREE" accent />
        ) : (
          <div className="text-[12px] text-faint px-1">You’ve already used your free trial here.</div>
        ))}
      {plans.map((p, i) => (
        <Opt key={i} r={{ kind: 'plan', plan: p }} title={`${p.name}${p.includesPT ? ' 👤' : ''}`} sub={p.months === 0 ? 'One visit, today' : `${planLabel(p.months)}${p.months > 1 ? ` · ${money(gym.currency, Math.round(p.price / p.months))}/mo` : ''}${p.includesPT ? ' · with personal trainer' : ''}${p.addon ? ' · personal trainer add-on' : ''}`} price={money(gym.currency, p.price)} />
      ))}
      {!plans.length && !trialDays && <p className="text-[13px] text-dim">This gym hasn’t added prices yet. Ask at the desk; they’ll set your plan when approving.</p>}
    </div>
  )
}

export const requestLabel = (r: MemberRequest | null | undefined, currency = '₹') => (!r ? 'Membership' : r.kind === 'trial' ? `Free trial (${r.days ?? 1} days)` : r.plan ? `${r.plan.name} · ${money(currency, r.plan.price)}` : 'Membership')

/** Pay the gym by UPI: opens the UPI app with the amount filled in, or scan the QR. The owner confirms receipt. */
export function PaySheet({ gym, plan, memberName, onClose, onClaim, online }: { gym: GymListing; plan: GymPlan; memberName: string; onClose: () => void; onClaim: (ref: string) => Promise<void>; online?: () => Promise<void> }) {
  const [direct, setDirect] = useState(!online)
  const [paying, setPaying] = useState(false)
  const [qr, setQr] = useState<string | null>(null)
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const vpa = gym.upiId?.trim()
  const link = vpa ? upiLink({ vpa, name: gym.payeeName || gym.name, amount: plan.price, note: `REPD ${plan.name} ${memberName}`.slice(0, 50) }) : null
  useEffect(() => {
    if (link) QRCode.toDataURL(link, { margin: 1, width: 260, color: { dark: '#000000', light: '#ffffff' } }).then(setQr).catch(() => setQr(null))
  }, [link])

  return (
    <Sheet open onClose={onClose} title="Pay the gym">
      <div className="space-y-4">
        <Card className="text-center">
          <div className="text-[13px] text-dim">{plan.name} at {gym.name}</div>
          <div className="font-display text-[38px] font-bold num">{money(gym.currency, plan.price)}</div>
          <div className="text-[12px] text-faint">{online ? 'Secure payment by Razorpay. UPI, cards and netbanking.' : 'Goes straight to the gym. REPD never holds your money.'}</div>
        </Card>
        {online && (
          <>
            <Button
              variant="primary"
              size="lg"
              block
              disabled={paying}
              onClick={async () => {
                setPaying(true)
                try {
                  await online()
                  toast('Payment successful ✓ You’re all set')
                  onClose()
                } catch (e) {
                  if (!(e as { cancelled?: boolean }).cancelled) toast((e as Error).message)
                } finally {
                  setPaying(false)
                }
              }}
            >
              {paying ? 'Opening payment…' : `Pay ${money(gym.currency, plan.price)} · confirmed instantly`}
            </Button>
            {!direct && (
              <button className="w-full text-[13px] text-dim" onClick={() => setDirect(true)}>
                Or pay {gym.name} directly by UPI (they confirm it)
              </button>
            )}
          </>
        )}
        {!direct ? null : link ? (
          <>
            <a href={link} className="block">
              <Button variant="primary" size="lg" block>
                Pay with UPI app
              </Button>
            </a>
            {qr && (
              <div className="flex flex-col items-center gap-2">
                <img src={qr} alt="UPI QR code" className="w-48 h-48 rounded-2xl bg-white p-2" />
                <div className="text-[12px] text-dim">Or scan with any UPI app</div>
              </div>
            )}
            <button
              className="w-full text-[13px] text-cyan"
              onClick={() => {
                navigator.clipboard?.writeText(vpa!)
                toast('UPI ID copied')
              }}
            >
              UPI ID: <b className="num">{vpa}</b> · copy
            </button>
          </>
        ) : (
          <Card className="text-[14px] text-dim">This gym hasn’t added a UPI ID yet. Pay at the desk (cash or their QR), then tap the button below.</Card>
        )}
        {direct && (
          <>
        <Field label="UPI reference (optional)" hint="The 12-digit UTR from your UPI app helps the gym find your payment.">
          <input className={inputCls} value={ref} maxLength={40} inputMode="numeric" onChange={(e) => setRef(e.target.value)} placeholder="e.g. 412345678901" />
        </Field>
        <Button
          block
          size="lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onClaim(ref)
              toast('Thanks! The gym will confirm and activate your membership')
              onClose()
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          I’ve paid
        </Button>
          </>
        )}
      </div>
    </Sheet>
  )
}
