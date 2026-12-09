import { useEffect, useState } from 'react'
import { fmtDate } from '../../lib/dates'
import { getContact, gymsByStatus, mapsUrl, reviewGym, type GymContact, type GymListing, type GymStatus } from '../../lib/gymhub'
import { Badge, Button, Card, Empty, Field, NumInput, SectionTitle, Segmented, Sheet, Toggle, cx, inputCls, toast } from '../../ui/kit'
import { setGymOnlinePay, getBillingConfig, getGymBilling, listCoupons, pendingBillingClaims, saveBillingConfig, saveCoupon, setBillingPaymentStatus, statementFor, billingPayments, fmtMonth, monthOver, billingMonths, type BillingConfig, type BillingPayment, type Coupon } from '../../lib/billing'
import { gymSales, validVpa } from '../../lib/gymhub'

/** Admin: call the owner, then verify or reject the gym page. Only accounts listed in admins/{uid} can open this. */
export function AdminSheet({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<GymStatus | 'billing'>('pending')
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const load = () => {
    if (tab === 'billing') return
    setGyms(null)
    gymsByStatus(tab)
      .then((g) => setGyms(g.sort((a, b) => ts(b.createdAt) - ts(a.createdAt))))
      .catch((e) => {
        toast((e as Error).message)
        setGyms([])
      })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [tab])

  return (
    <Sheet open onClose={onClose} title="REPD admin" full>
      <div className="space-y-3">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'pending', label: 'To call' }, { value: 'verified', label: 'Live' }, { value: 'rejected', label: 'Rejected' }, { value: 'billing', label: '₹ Billing' }]} />
        {tab === 'billing' && <AdminBilling />}
        {tab !== 'billing' && gyms === null && <div className="text-center text-dim py-8">Loading…</div>}
        {tab !== 'billing' && gyms?.length === 0 && (
          <Card>
            <Empty icon="✅" title={tab === 'pending' ? 'Nothing to verify' : 'None'} />
          </Card>
        )}
        {tab !== 'billing' && gyms?.map((g) => <AdminGym key={g.id} g={g} onDone={load} />)}
      </div>
    </Sheet>
  )
}

const ts = (t: unknown) => (t && typeof t === 'object' && 'toMillis' in t ? (t as { toMillis(): number }).toMillis() : 0)

function AdminGym({ g, onDone }: { g: GymListing; onDone: () => void }) {
  const [c, setC] = useState<GymContact | null>(null)
  const [note, setNote] = useState(g.reviewNote ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    getContact(g.id).then(setC).catch(() => {})
  }, [g.id])
  const act = async (status: GymStatus, msg: string) => {
    setBusy(true)
    try {
      await reviewGym(g.id, status, note)
      toast(msg)
      onDone()
    } catch (e) {
      toast((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Card className="space-y-3">
      <div className="flex gap-3">
        {g.cover && <img src={g.cover} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0" />}
        <div className="min-w-0">
          <div className="font-semibold">{g.name}</div>
          <div className="text-[12px] text-dim">{g.address || 'No address'}</div>
          <div className="text-[12px] text-faint">
            Submitted {ts(g.createdAt) ? fmtDate(ts(g.createdAt)) : '—'} · {g.photoCount} photos · {g.plans.length} plans
            {g.osmId && ' · claimed from map'}
          </div>
        </div>
      </div>
      <div className="rounded-xl bg-surface-2 px-3 py-2 text-[13px] space-y-1">
        <div>
          Owner: <b>{c?.ownerName ?? '…'}</b>
        </div>
        <div>
          Owner phone: <b className="num">{c?.ownerPhone ?? '…'}</b>
        </div>
        {g.phone && (
          <div>
            Gym phone (public): <span className="num">{g.phone}</span>
          </div>
        )}
        <a className="text-cyan" href={mapsUrl(g)} target="_blank" rel="noreferrer">
          Check location on the map ›
        </a>
      </div>
      <p className="text-[12px] text-faint">Tip: also call the gym’s own number from Google Maps or a signboard, not only the number they typed, so you know you’re talking to the real gym.</p>
      <div className="flex gap-2">
        {c && (
          <a href={`tel:${c.ownerPhone}`} className="flex-1">
            <Button block size="sm">
              📞 Call owner
            </Button>
          </a>
        )}
        {g.phone && (
          <a href={`tel:${g.phone}`} className="flex-1">
            <Button block size="sm">
              📞 Call gym
            </Button>
          </a>
        )}
      </div>
      <input className={inputCls} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={g.status === 'pending' ? 'Note (shown to owner if rejected)' : 'Note'} />
      <div className="flex gap-2">
        {g.status !== 'verified' && (
          <Button variant="primary" className="flex-1" size="sm" disabled={busy} onClick={() => act('verified', `${g.name} is live ✓`)}>
            ✓ Verify
          </Button>
        )}
        {g.status !== 'rejected' && (
          <Button variant="danger" className="flex-1" size="sm" disabled={busy} onClick={() => act('rejected', 'Rejected')}>
            Reject
          </Button>
        )}
        {g.status !== 'pending' && (
          <Button className="flex-1" size="sm" disabled={busy} onClick={() => act('pending', 'Moved back to “To call”')}>
            Back to pending
          </Button>
        )}
      </div>
      {g.status === 'verified' && <Badge>Live</Badge>}
    </Card>
  )
}

/** Admin billing: fees + REPD's UPI ID, coupon codes, payments to confirm, and what each gym owes. */
function AdminBilling() {
  const [cfg, setCfg] = useState<BillingConfig | null>(null)
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [claims, setClaims] = useState<(BillingPayment & { gymId: string })[]>([])
  const [rows, setRows] = useState<{ g: GymListing; owed: number; dueMonths: number; thisMonth: number; sales: number; trialUntil?: number }[] | null>(null)
  const [newCode, setNewCode] = useState({ code: '', months: 3 })
  const names = new Map(rows?.map((r) => [r.g.id, r.g.name]))

  const load = async () => {
    const c = await getBillingConfig()
    setCfg(c)
    listCoupons().then(setCoupons).catch(() => {})
    const gyms = await gymsByStatus('verified').catch(() => [] as GymListing[])
    pendingBillingClaims(gyms.map((g) => g.id)).then(setClaims).catch(() => {})
    const out = await Promise.all(
      gyms.map(async (g) => {
        const [sales, bill, pays] = await Promise.all([gymSales(g.id).catch(() => []), getGymBilling(g.id).catch(() => ({}) as { trialUntil?: number }), billingPayments(g.id).catch(() => [])])
        const paid = new Set(pays.filter((p) => p.status === 'confirmed').map((p) => p.month))
        const sts = billingMonths(ts(g.createdAt) || Date.now()).map((m) => statementFor(m, sales, c, bill.trialUntil))
        const due = sts.filter((st) => monthOver(st.month) && st.total > 0 && !paid.has(st.month))
        const cur = sts[0]
        return { g, owed: due.reduce((a, st) => a + st.total, 0), dueMonths: due.length, thisMonth: cur?.total ?? 0, sales: cur?.salesCount ?? 0, trialUntil: bill.trialUntil }
      }),
    )
    setRows(out.sort((a, b) => b.owed - a.owed))
  }
  useEffect(() => {
    load()
  }, [])

  if (!cfg) return <div className="text-center text-dim py-8">Loading…</div>
  const total = rows?.reduce((a, r) => a + r.thisMonth, 0) ?? 0

  return (
    <div className="space-y-3">
      <SectionTitle>Fees</SectionTitle>
      <Card className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Subscription / gym / month">
            <NumInput value={cfg.subscription} onChange={(v) => setCfg({ ...cfg, subscription: v ?? 0 })} suffix="₹" />
          </Field>
          <Field label="Cut of each app sale">
            <NumInput value={cfg.commissionPct} onChange={(v) => setCfg({ ...cfg, commissionPct: v ?? 0 })} suffix="%" />
          </Field>
        </div>
        <Field label="REPD’s UPI ID (gyms pay this)" hint={cfg.upiId && !validVpa(cfg.upiId) ? 'That doesn’t look like a UPI ID (name@bank).' : 'Use a business UPI ID if you can.'}>
          <input className={inputCls} value={cfg.upiId} onChange={(e) => setCfg({ ...cfg, upiId: e.target.value.trim() })} placeholder="repd@okaxis" autoCapitalize="none" />
        </Field>
        <Field label="Name shown when gyms pay">
          <input className={inputCls} value={cfg.payeeName} maxLength={60} onChange={(e) => setCfg({ ...cfg, payeeName: e.target.value })} />
        </Field>
        <Toggle
          on={!!cfg.razorpayEnabled}
          onChange={(on) => setCfg({ ...cfg, razorpayEnabled: on })}
          label="Online payments (Razorpay)"
          hint="Turn on only after the Razorpay keys are set and the payment functions are deployed (see RAZORPAY_SETUP.md). Gyms also need a linked account below."
        />
        <Button
          variant="primary"
          block
          disabled={!!cfg.upiId && !validVpa(cfg.upiId)}
          onClick={() =>
            saveBillingConfig(cfg)
              .then(() => toast('Saved ✓'))
              .catch((e) => toast((e as Error).message))
          }
        >
          Save fees
        </Button>
      </Card>

      {claims.length > 0 && (
        <>
          <SectionTitle>Payments to confirm</SectionTitle>
          {claims.map((c) => (
            <Card key={c.id} className="!p-3">
              <div className="font-semibold">
                {names.get(c.gymId) ?? c.gymId} · ₹{c.amount}
              </div>
              <div className="text-[12px] text-dim">
                {fmtMonth(c.month)} bill{c.ref ? ` · UPI ref ${c.ref}` : ''} · {fmtDate(c.createdAt)}
              </div>
              <div className="flex gap-2 mt-2">
                <Button size="sm" variant="primary" className="flex-1" onClick={() => setBillingPaymentStatus(c.gymId, c.id!, 'confirmed').then(load)}>
                  ✓ Received
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setBillingPaymentStatus(c.gymId, c.id!, 'rejected').then(load)}>
                  Not received
                </Button>
              </div>
            </Card>
          ))}
        </>
      )}

      <SectionTitle right={<span className="text-[12px] text-dim num">₹{total.toLocaleString()} this month</span>}>Gyms</SectionTitle>
      {rows === null && <div className="text-center text-dim py-4">Loading…</div>}
      {rows?.map((r) => (
        <Card key={r.g.id} className="!p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-semibold truncate">{r.g.name}</div>
            {r.owed > 0 ? <span className="text-warn text-[13px] font-bold num">₹{r.owed} due</span> : <span className="text-acid text-[12px] font-bold">UP TO DATE</span>}
          </div>
          <div className="text-[12px] text-dim num">
            This month: {r.sales} app sale{r.sales === 1 ? '' : 's'} · ₹{r.thisMonth}
            {r.trialUntil && r.trialUntil > Date.now() ? ` · coupon until ${fmtDate(r.trialUntil)}` : ''}
            {r.dueMonths > 1 ? ` · ${r.dueMonths} months unpaid` : ''}
          </div>
          <LinkedAccount gym={r.g} onSaved={load} />
        </Card>
      ))}

      <SectionTitle>Coupon codes</SectionTitle>
      <Card className="space-y-2">
        {coupons.length === 0 && <div className="text-[13px] text-dim">No codes yet. Create one, e.g. LAUNCH3 = 3 months free subscription.</div>}
        {coupons.map((c) => (
          <div key={c.code} className="flex items-center gap-3 py-1">
            <div className="flex-1">
              <div className={cx('font-bold num tracking-wider', !c.active && 'line-through text-faint')}>{c.code}</div>
              <div className="text-[12px] text-dim">{c.months} month{c.months === 1 ? '' : 's'} free subscription</div>
            </div>
            <Toggle on={c.active} onChange={(on) => saveCoupon({ ...c, active: on }).then(load)} label="" />
          </div>
        ))}
        <div className="flex gap-2 pt-2 border-t border-line">
          <input className={cx(inputCls, '!h-11 flex-1 uppercase tracking-wider text-[15px]')} value={newCode.code} onChange={(e) => setNewCode({ ...newCode, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="NEWCODE" />
          <NumInput className="w-24 !h-11" value={newCode.months} onChange={(v) => setNewCode({ ...newCode, months: Math.max(1, Math.min(12, v ?? 1)) })} suffix="mo" />
          <Button
            className="!h-11"
            disabled={newCode.code.length < 4}
            onClick={() =>
              saveCoupon({ code: newCode.code, months: newCode.months, active: true })
                .then(() => {
                  toast(`${newCode.code} created`)
                  setNewCode({ code: '', months: 3 })
                  load()
                })
                .catch((e) => toast((e as Error).message))
            }
          >
            Add
          </Button>
        </div>
        <p className="text-[12px] text-faint">Each gym can use one code once. Codes waive the monthly subscription only; your cut of app sales still applies.</p>
      </Card>
    </div>
  )
}

/** Razorpay Route linked account for a gym (created in the Razorpay dashboard after the gym's KYC). */
function LinkedAccount({ gym, onSaved }: { gym: GymListing; onSaved: () => void }) {
  const [acc, setAcc] = useState<string | null>(null)
  useEffect(() => {
    getGymBilling(gym.id).then((b) => setAcc(b.razorpayAccountId ?? '')).catch(() => setAcc(''))
  }, [gym.id])
  if (acc === null) return null
  return (
    <div className="flex gap-2 items-center">
      <input className={cx(inputCls, '!h-9 text-[13px] flex-1 num')} value={acc} onChange={(e) => setAcc(e.target.value.trim())} placeholder="Razorpay linked account (acc_…)" />
      <Button
        size="sm"
        disabled={!!acc && !/^acc_[A-Za-z0-9]{6,}$/.test(acc)}
        onClick={() =>
          setGymOnlinePay(gym.id, acc)
            .then(() => {
              toast(acc ? `Online payments on for ${gym.name}` : 'Online payments off')
              onSaved()
            })
            .catch((e) => toast((e as Error).message))
        }
      >
        {gym.onlinePay ? 'Update' : 'Connect'}
      </Button>
      {gym.onlinePay && <span className="text-[11px] text-acid font-bold">ONLINE ✓</span>}
    </div>
  )
}
