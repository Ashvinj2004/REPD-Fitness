import { useState } from 'react'
import { WEEKDAY_SHORT, fmtSlots, mapsUrl, openStatus, priceSummary, type GymListing } from '../../lib/gymhub'
import { Card, cx } from '../../ui/kit'

export const money = (currency: string, n: number) => `${currency}${n.toLocaleString()}`
export const planLabel = (months: number) => (months === 0 ? 'Day pass' : months === 1 ? '1 month' : months === 12 ? '1 year' : `${months} months`)

export const FACILITY_ICON: Record<string, string> = {
  'Free weights': '🏋️',
  Machines: '⚙️',
  'Squat racks': '🦵',
  'Cardio area': '🏃',
  AC: '❄️',
  Showers: '🚿',
  Lockers: '🔐',
  'Changing rooms': '🚪',
  Parking: '🅿️',
  'Personal training': '📋',
  'Group classes': '👯',
  'Steam / sauna': '♨️',
  'Women-only hours': '👩',
  Supplements: '🥤',
  'Wi-Fi': '📶',
}

function Cover({ gym, className }: { gym: Pick<GymListing, 'cover' | 'name'>; className?: string }) {
  return gym.cover ? (
    <img src={gym.cover} alt="" className={cx('w-full object-cover', className)} />
  ) : (
    <div className={cx('w-full flex items-center justify-center bg-[radial-gradient(circle_at_30%_20%,rgb(200_255_62/0.25),transparent_60%),linear-gradient(135deg,#1a1d22,#0d0e11)]', className)}>
      <span className="font-display text-[56px] font-bold text-white/15">{gym.name.slice(0, 1).toUpperCase()}</span>
    </div>
  )
}

/** List card: photo hero, name, open-now, price. */
export function GymCard({ gym, distanceKm, mine, onClick }: { gym: GymListing; distanceKm?: number; mine?: boolean; onClick?: () => void }) {
  const price = priceSummary(gym.plans)
  const status = openStatus(gym.schedule, new Date())
  return (
    <button onClick={onClick} className={cx('block w-full text-left rounded-[24px] overflow-hidden border bg-surface active:scale-[0.99] transition', mine ? 'border-acid/50' : 'border-line')}>
      <div className="relative">
        <Cover gym={gym} className="h-40" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
        {distanceKm !== undefined && <span className="absolute top-3 right-3 h-7 px-2.5 rounded-full bg-black/60 backdrop-blur text-[12px] font-semibold num flex items-center">{distanceKm} km</span>}
        {mine && <span className="absolute top-3 left-3 h-7 px-2.5 rounded-full bg-acid text-acid-ink text-[11px] font-bold flex items-center">MY GYM</span>}
        <div className="absolute bottom-3 left-4 right-4">
          <div className="font-display text-[21px] font-bold leading-tight flex items-center gap-1.5">
            <span className="truncate">{gym.name}</span>
            {gym.status === 'verified' && (
              <span className="text-acid text-[16px] shrink-0" title="Verified">
                ✓
              </span>
            )}
          </div>
          {gym.address && <div className="text-[12px] text-white/70 truncate">{gym.address}</div>}
        </div>
      </div>
      <div className="px-4 py-3 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          {status ? <div className={cx('text-[12px] font-semibold', status.open ? 'text-acid' : 'text-dim')}>● {status.label}</div> : gym.facilities.length > 0 && <div className="text-[12px] text-dim truncate">{gym.facilities.slice(0, 3).join(' · ')}</div>}
          <div className="text-[15px] mt-0.5 truncate">{gym.facilities.slice(0, 6).map((f) => FACILITY_ICON[f] ?? '').join(' ')}</div>
        </div>
        {(price.perMonth || price.dayPass) && (
          <div className="text-right shrink-0">
            {price.perMonth && (
              <div className="num">
                <span className="text-[11px] text-dim">from </span>
                <span className="text-[19px] font-bold">{money(gym.currency, price.perMonth)}</span>
                <span className="text-[11px] text-dim">/mo</span>
              </div>
            )}
            {price.dayPass && <div className="text-[11px] text-dim num">Day pass {money(gym.currency, price.dayPass)}</div>}
            {!!gym.trialDays && <div className="text-[11px] text-acid font-semibold">Free {gym.trialDays}-day trial</div>}
          </div>
        )}
      </div>
    </button>
  )
}

/** The public gym page (shared by the member view and the owner's preview). */
export function GymPageBody({ gym, photos, distanceKm }: { gym: GymListing; photos: string[] | null; distanceKm?: number }) {
  const pics = photos?.length ? photos : gym.cover ? [gym.cover] : []
  const [idx, setIdx] = useState(0)
  const status = openStatus(gym.schedule, new Date())
  const today = (new Date().getDay() + 6) % 7
  const monthly = gym.plans.filter((p) => p.months > 0 && !p.addon)
  const addons = gym.plans.filter((p) => p.addon)
  const base = monthly.find((p) => p.months === 1) ?? monthly[0]
  const basePerMonth = base ? base.price / base.months : 0
  const dayPass = gym.plans.filter((p) => p.months === 0)

  return (
    <div className="space-y-5">
      <div className="-mx-5 relative">
        {pics.length ? (
          <div
            className="flex overflow-x-auto snap-x snap-mandatory"
            onScroll={(e) => {
              const el = e.currentTarget
              setIdx(Math.round(el.scrollLeft / el.clientWidth))
            }}
          >
            {pics.map((p, i) => (
              <img key={i} src={p} alt="" className="w-full h-64 object-cover snap-center shrink-0" />
            ))}
          </div>
        ) : (
          <Cover gym={gym} className="h-48" />
        )}
        {pics.length > 1 && (
          <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5">
            {pics.map((_, i) => (
              <span key={i} className={cx('h-1.5 rounded-full transition-all', i === idx ? 'w-5 bg-white' : 'w-1.5 bg-white/40')} />
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center gap-2 flex-wrap text-[12px]">
          {gym.status === 'verified' ? <span className="h-6 px-2 rounded-full bg-acid/12 text-acid border border-acid/30 font-bold flex items-center">✓ VERIFIED</span> : <span className="h-6 px-2 rounded-full bg-warn/10 text-warn border border-warn/30 font-bold flex items-center">NOT VERIFIED YET</span>}
          {status && <span className={cx('font-semibold', status.open ? 'text-acid' : 'text-dim')}>● {status.label}</span>}
          {distanceKm !== undefined && <span className="text-dim num">· {distanceKm} km away</span>}
        </div>
        {gym.address && <div className="text-[14px] text-dim mt-2">📍 {gym.address}</div>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <QuickAction href={mapsUrl(gym)} icon="🧭" label="Directions" />
        {gym.phone ? <QuickAction href={`tel:${gym.phone}`} icon="📞" label="Call" /> : <div />}
        <QuickAction
          icon="↗"
          label="Share"
          onClick={() => {
            const text = `${gym.name} on REPD · ${mapsUrl(gym)}`
            if (navigator.share) navigator.share({ text }).catch(() => {})
            else navigator.clipboard?.writeText(text)
          }}
        />
      </div>

      {gym.about && <p className="text-[15px] leading-relaxed whitespace-pre-line text-white/90">{gym.about}</p>}

      {(monthly.length > 0 || dayPass.length > 0 || !!gym.trialDays) && (
        <div>
          <Label>Membership</Label>
          {!!gym.trialDays && (
            <div className="mb-2 rounded-2xl border border-acid/40 bg-acid/[0.06] px-4 py-3 flex items-center justify-between">
              <div>
                <div className="font-semibold">Free trial</div>
                <div className="text-[12px] text-dim">{gym.trialDays} day{gym.trialDays === 1 ? '' : 's'} · one per person</div>
              </div>
              <div className="font-display text-[20px] font-bold text-acid">FREE</div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[...dayPass, ...monthly].map((p, i) => {
              const perMo = p.months > 0 ? Math.round(p.price / p.months) : null
              const save = perMo && basePerMonth && p.months > 1 ? Math.round((1 - perMo / basePerMonth) * 100) : 0
              return (
                <div key={i} className={cx('rounded-2xl border p-3.5', save >= 10 ? 'border-acid/40 bg-acid/[0.05]' : 'border-line bg-surface')}>
                  <div className="text-[12px] text-dim">{planLabel(p.months)}</div>
                  <div className="font-display text-[22px] font-bold num leading-tight mt-0.5">{money(gym.currency, p.price)}</div>
                  {p.name.toLowerCase() !== planLabel(p.months).toLowerCase() && <div className="text-[12px] mt-1 truncate">{p.name}</div>}
                  {p.includesPT && <div className="text-[11px] text-cyan font-semibold mt-0.5">👤 With personal trainer</div>}
                  {perMo && p.months > 1 && <div className="text-[11px] text-dim num">{money(gym.currency, perMo)}/mo</div>}
                  {save >= 5 && <div className="text-[11px] text-acid font-semibold mt-0.5">Save {save}%</div>}
                </div>
              )
            })}
          </div>
          {addons.length > 0 && (
            <div className="mt-2 rounded-2xl border border-cyan/30 bg-cyan/[0.04] p-3">
              <div className="text-[13px] font-semibold">👤 Personal training add-on</div>
              <div className="text-[12px] text-dim mb-2">For members, on top of any membership. A trainer plans your workouts and diet and checks in with you.</div>
              {addons.map((p, i) => (
                <div key={i} className="flex justify-between text-[14px] py-1">
                  <span>
                    {p.name} <span className="text-dim text-[12px]">· {planLabel(p.months)}</span>
                  </span>
                  <span className="num font-bold">{money(gym.currency, p.price)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[12px] text-faint mt-2">{gym.upiId ? 'Request a plan below. Once the gym approves, pay them by UPI right in the app.' : 'Request a plan below, then pay at the gym.'}</p>
        </div>
      )}

      {gym.schedule && gym.schedule.length === 7 && (
        <div>
          <Label>Hours</Label>
          <Card className="!p-0 overflow-hidden">
            {gym.schedule.map((d, i) => (
              <div key={i} className={cx('flex justify-between px-4 py-2.5 border-b border-line last:border-0 text-[14px]', i === today && 'bg-white/[0.04] font-semibold')}>
                <span className={cx(i === today ? 'text-acid' : 'text-dim')}>{WEEKDAY_SHORT[i]}</span>
                <span className={cx('num', !d.slots.length && 'text-faint')}>{fmtSlots(d.slots)}</span>
              </div>
            ))}
          </Card>
          {gym.hoursNote && <p className="text-[13px] text-dim mt-2">ℹ️ {gym.hoursNote}</p>}
        </div>
      )}
      {!gym.schedule && gym.hours && (
        <div>
          <Label>Hours</Label>
          <div className="text-[14px]">🕒 {gym.hours}</div>
        </div>
      )}

      {gym.facilities.length > 0 && (
        <div>
          <Label>Facilities</Label>
          <div className="grid grid-cols-2 gap-2">
            {gym.facilities.map((f) => (
              <div key={f} className="flex items-center gap-2.5 h-11 px-3 rounded-xl bg-surface border border-line text-[13px]">
                <span className="text-[17px]">{FACILITY_ICON[f] ?? '✓'}</span>
                <span className="truncate">{f}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Label({ children }: { children: string }) {
  return <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim mb-2">{children}</div>
}

function QuickAction({ href, icon, label, onClick }: { href?: string; icon: string; label: string; onClick?: () => void }) {
  const cls = 'h-16 rounded-2xl bg-surface-2 border border-line flex flex-col items-center justify-center gap-0.5 active:scale-95 transition'
  const inner = (
    <>
      <span className="text-[18px] leading-none">{icon}</span>
      <span className="text-[12px] font-semibold">{label}</span>
    </>
  )
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <button onClick={onClick} className={cls}>
      {inner}
    </button>
  )
}
