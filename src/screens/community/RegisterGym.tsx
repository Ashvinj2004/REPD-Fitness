import { useEffect, useRef, useState, type ReactNode } from 'react'
import { compressImage } from '../../lib/media'
import { getPosition, type Gym } from '../../lib/gyms'
import { validVpa, DEFAULT_SCHEDULE, FACILITIES, MAX_PHOTOS, WEEKDAY_SHORT, getContact, gymPhotos, mapsUrl, saveGym, type GymListing, type GymPlan, type WeekSchedule } from '../../lib/gymhub'
import { Button, Card, Field, NumInput, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { FACILITY_ICON, planLabel } from './GymView'

const DURATIONS = [0, 1, 3, 6, 12]

async function thumb(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob()
  return compressImage(new File([blob], 'cover.jpg', { type: blob.type }), 480, 45_000)
}

/**
 * Registering asks only what we need to verify the gym. Everything else (hours, prices, day pass,
 * facilities, photos, about) is edited afterwards from the owner's "Gym page" tab.
 */
export function RegisterGym({ edit, claim, onClose, onSaved }: { edit?: GymListing | null; claim?: Gym | null; onClose: () => void; onSaved: () => void }) {
  const editing = !!edit
  const [name, setName] = useState(edit?.name ?? claim?.name ?? '')
  const [about, setAbout] = useState(edit?.about ?? '')
  const [address, setAddress] = useState(edit?.address ?? claim?.address ?? '')
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(edit ? { lat: edit.lat, lon: edit.lon } : claim ? { lat: claim.lat, lon: claim.lon } : null)
  const [phone, setPhone] = useState(edit?.phone ?? claim?.phone ?? '')
  const [schedule, setSchedule] = useState<WeekSchedule | null>(edit?.schedule ?? null)
  const [hoursNote, setHoursNote] = useState(edit?.hoursNote ?? edit?.hours ?? claim?.hours ?? '')
  const [facilities, setFacilities] = useState<string[]>(edit?.facilities ?? [])
  const [plans, setPlans] = useState<GymPlan[]>(edit?.plans ?? [])
  const [currency, setCurrency] = useState(edit?.currency ?? '₹')
  const [upiId, setUpiId] = useState(edit?.upiId ?? '')
  const [payeeName, setPayeeName] = useState(edit?.payeeName ?? '')
  const [trialDays, setTrialDays] = useState(edit?.trialDays ?? 0)
  const [photos, setPhotos] = useState<string[]>([])
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [confirm, setConfirm] = useState(editing)
  const [busy, setBusy] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!edit) return
    gymPhotos(edit).then(setPhotos).catch(() => {})
    getContact(edit.id).then((c) => {
      if (c) {
        setOwnerName(c.ownerName)
        setOwnerPhone(c.ownerPhone)
      }
    })
  }, [edit])

  const digits = ownerPhone.replace(/\D/g, '').length
  const problems = [!name.trim() && 'gym name', !loc && 'location', digits < 8 && 'your phone number', !ownerName.trim() && 'your name', !confirm && 'the ownership confirmation', upiId.trim() !== '' && !validVpa(upiId) && 'a valid UPI ID (like name@okaxis)', plans.some((p) => !p.name.trim() || !(p.price > 0)) && 'plan names and prices'].filter(Boolean) as string[]

  async function addPhotos(files: FileList | null) {
    if (!files) return
    setBusy('Compressing photos…')
    try {
      const room = MAX_PHOTOS - photos.length
      const out = await Promise.all(Array.from(files).slice(0, room).map((f) => compressImage(f, 1080, 170_000)))
      setPhotos((p) => [...p, ...out])
    } catch {
      toast('Couldn’t read that image')
    } finally {
      setBusy(null)
    }
  }

  async function submit() {
    setBusy('Saving…')
    try {
      await saveGym(
        edit?.id ?? null,
        {
          name,
          about,
          address: address.trim().slice(0, 200),
          lat: loc!.lat,
          lon: loc!.lon,
          phone: phone.trim().slice(0, 20),
          hours: '',
          hoursNote: hoursNote.trim().slice(0, 160),
          schedule,
          facilities,
          plans: plans.map((p) => ({ ...p, name: p.name.trim().slice(0, 40) })),
          currency,
          upiId: upiId.trim(),
          payeeName: payeeName.trim().slice(0, 60),
          trialDays,
          osmId: edit?.osmId ?? claim?.id ?? null,
        },
        photos,
        photos[0] ? await thumb(photos[0]) : null,
        { ownerName, ownerPhone },
      )
      toast(editing ? 'Saved ✓' : 'Submitted ✓ We’ll call you to verify')
      onSaved()
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const addPlan = (months: number) => setPlans([...plans, { name: months === 0 ? 'Day pass' : months === 1 ? 'Monthly' : months === 12 ? 'Yearly' : `${months} months`, months, price: 0 }])

  return (
    <Sheet open onClose={onClose} title={editing ? 'Edit gym page' : claim ? 'Claim this gym' : 'Register your gym'} full>
      <div className="space-y-5">
        {!editing && (
          <Card className="!bg-acid/[0.06] !border-acid/25">
            <div className="text-[14px]">
              <b>Step 1 of 2:</b> just the basics. We call you to confirm you own or manage the gym. Right after, add photos, hours, prices, day pass and facilities from your <b>Gym page</b> tab.
            </div>
          </Card>
        )}

        <Section title="Basics">
          <Field label="Gym name">
            <input className={inputCls} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Iron House Fitness" />
          </Field>
          <Field label="Location" hint={loc ? <a className="text-cyan" href={mapsUrl(loc)} target="_blank" rel="noreferrer">Pinned at {loc.lat.toFixed(5)}, {loc.lon.toFixed(5)}. Check it on the map ›</a> : 'Stand inside the gym and tap the button.'}>
            <Button
              block
              disabled={!!busy}
              onClick={async () => {
                setBusy('Getting location…')
                try {
                  setLoc(await getPosition())
                } catch (e) {
                  toast((e as Error).message)
                } finally {
                  setBusy(null)
                }
              }}
            >
              📍 {loc ? 'Re-pin to my current location' : 'Use my current location'}
            </Button>
          </Field>
          <Field label="Address">
            <input className={inputCls} value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} placeholder="2nd floor, 12 MG Road, Vijayawada" />
          </Field>
          <Field label="Gym phone (shown on your page)">
            <input className={inputCls} value={phone} inputMode="tel" maxLength={20} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" />
          </Field>
        </Section>

        {editing && (
          <>
            <Section title="Opening hours" hint="Most gyms have a morning and an evening session. Add as many as you need per day.">
              {schedule ? <ScheduleEditor value={schedule} onChange={setSchedule} /> : <Button block onClick={() => setSchedule(DEFAULT_SCHEDULE.map((d) => ({ slots: d.slots.map((s) => ({ ...s })) })))}>🕒 Add opening hours</Button>}
              <Field label="Note (optional)">
                <input className={inputCls} value={hoursNote} maxLength={160} onChange={(e) => setHoursNote(e.target.value)} placeholder="Ladies batch 11 am–1 pm · closed on public holidays" />
              </Field>
            </Section>

            <Section
              title="Membership & day pass"
              right={
                <select className="bg-surface-2 border border-line rounded-lg text-[13px] px-2 py-1" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {['₹', '$', '€', '£', 'AED '].map((c) => (
                    <option key={c} value={c}>
                      {c.trim()}
                    </option>
                  ))}
                </select>
              }
            >
              {plans.map((p, i) => (
                <Card key={i} className="!p-3 space-y-2">
                  <div className="flex gap-1 flex-wrap">
                    {DURATIONS.map((m) => (
                      <button key={m} onClick={() => setPlans(plans.map((x, j) => (j === i ? { ...x, months: m } : x)))} className={cx('h-8 px-2.5 rounded-lg text-[12px] border', p.months === m ? 'bg-white text-black border-white font-semibold' : 'border-line text-dim')}>
                        {m === 0 ? 'Day pass' : planLabel(m).replace(' months', ' mo').replace(' month', ' mo')}
                      </button>
                    ))}
                    <button className="ml-auto w-8 text-dim" onClick={() => setPlans(plans.filter((_, j) => j !== i))} aria-label="Remove plan">
                      ✕
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input className={cx(inputCls, '!h-11 text-[15px] flex-1')} value={p.name} maxLength={40} placeholder="Plan name" onChange={(e) => setPlans(plans.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <NumInput className="w-32 !h-11" value={p.price || null} onChange={(v) => setPlans(plans.map((x, j) => (j === i ? { ...x, price: v ?? 0 } : x)))} placeholder="Price" suffix={currency.trim()} />
                  </div>
                  {p.months > 0 && (
                    <div className="flex gap-1.5 flex-wrap">
                      {(
                        [
                          ['plain', 'Gym only'],
                          ['pt', '+ Personal trainer'],
                          ['addon', 'PT add-on only'],
                        ] as const
                      ).map(([k, label]) => {
                        const cur = p.addon ? 'addon' : p.includesPT ? 'pt' : 'plain'
                        return (
                          <button key={k} onClick={() => setPlans(plans.map((x, j) => (j === i ? { ...x, includesPT: k === 'pt', addon: k === 'addon' } : x)))} className={cx('h-8 px-2.5 rounded-lg text-[12px] border', cur === k ? 'bg-acid text-acid-ink border-acid font-semibold' : 'border-line text-dim')}>
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {p.addon && <p className="text-[11px] text-faint">Bought on top of a membership. Gives a personal trainer for this period without changing membership dates.</p>}
                </Card>
              ))}
              {plans.length < 12 && (
                <div className="flex gap-2 flex-wrap">
                  <Button size="sm" onClick={() => addPlan(1)}>
                    + Monthly
                  </Button>
                  <Button size="sm" onClick={() => addPlan(3)}>
                    + 3 months
                  </Button>
                  <Button size="sm" onClick={() => addPlan(12)}>
                    + Yearly
                  </Button>
                  <Button size="sm" onClick={() => setPlans([...plans, { name: 'Personal training', months: 1, price: 0, addon: true }])}>
                    + PT add-on
                  </Button>
                  {!plans.some((p) => p.months === 0) && (
                    <Button size="sm" onClick={() => addPlan(0)}>
                      + Day pass
                    </Button>
                  )}
                </div>
              )}
            </Section>

            <Section title="Payments & free trial" hint="Members pay you directly by UPI in the app after you approve them. REPD never holds the money.">
              <Field label="Your UPI ID" hint="Use a business / merchant UPI ID if you have one. Some UPI apps block payment links to personal IDs.">
                <input className={inputCls} value={upiId} onChange={(e) => setUpiId(e.target.value.replace(/\s/g, ''))} placeholder="ironhouse@okaxis" autoCapitalize="none" />
              </Field>
              <Field label="Name shown when paying">
                <input className={inputCls} value={payeeName} maxLength={60} onChange={(e) => setPayeeName(e.target.value)} placeholder={name || 'Iron House Fitness'} />
              </Field>
              <div>
                <div className="text-[12px] font-medium text-dim mb-1.5 px-1">Free trial for new members</div>
                <div className="flex gap-2">
                  {[0, 1, 3, 7].map((d) => (
                    <button key={d} onClick={() => setTrialDays(d)} className={cx('flex-1 h-10 rounded-xl text-[13px] border', trialDays === d ? 'bg-white text-black border-white font-semibold' : 'border-line text-dim')}>
                      {d === 0 ? 'Off' : `${d} day${d === 1 ? '' : 's'}`}
                    </button>
                  ))}
                </div>
                <p className="text-[12px] text-faint mt-1.5 px-1">One free trial per person at your gym. You still approve each one.</p>
              </div>
            </Section>

            <Section title="Facilities">
              <div className="flex flex-wrap gap-1.5">
                {FACILITIES.map((f) => {
                  const on = facilities.includes(f)
                  return (
                    <button key={f} onClick={() => setFacilities(on ? facilities.filter((x) => x !== f) : [...facilities, f])} className={cx('text-[13px] px-3 py-1.5 rounded-full border', on ? 'bg-acid text-acid-ink border-acid font-semibold' : 'bg-surface-2 border-line text-dim')}>
                      {FACILITY_ICON[f]} {f}
                    </button>
                  )
                })}
              </div>
            </Section>

            <Section title={`Photos (${photos.length}/${MAX_PHOTOS})`} hint="The first photo is the cover on your card.">
              <div className="grid grid-cols-3 gap-2">
                {photos.map((p, i) => (
                  <div key={i} className="relative aspect-square">
                    <img src={p} alt="" className={cx('w-full h-full object-cover rounded-xl', i === 0 && 'ring-2 ring-acid')} />
                    <button className="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/70 text-[13px]" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove photo">
                      ✕
                    </button>
                    {i > 0 ? (
                      <button className="absolute bottom-1 left-1 px-2 h-6 rounded-full bg-black/70 text-[11px]" onClick={() => setPhotos([p, ...photos.filter((_, j) => j !== i)])}>
                        Make cover
                      </button>
                    ) : (
                      <span className="absolute bottom-1 left-1 px-2 h-6 rounded-full bg-acid text-acid-ink text-[11px] font-bold flex items-center">COVER</span>
                    )}
                  </div>
                ))}
                {photos.length < MAX_PHOTOS && (
                  <button onClick={() => fileRef.current?.click()} className="aspect-square rounded-xl border border-dashed border-line text-dim text-[13px]">
                    + Add photos
                  </button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files).then(() => (e.target.value = ''))} />
            </Section>

            <Section title="About">
              <textarea className={cx(inputCls, 'h-28 py-3 text-[15px]')} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} placeholder="Equipment, trainers, what makes your gym great…" />
            </Section>
          </>
        )}

        <Section title={editing ? 'Owner contact (private)' : 'Verification (private)'}>
          <p className="text-[13px] text-dim">We’ll call this number to confirm you own or manage the gym. It’s never shown on your page.</p>
          <Field label="Your name">
            <input className={inputCls} value={ownerName} maxLength={60} onChange={(e) => setOwnerName(e.target.value)} />
          </Field>
          <Field label="Your phone number">
            <input className={inputCls} value={ownerPhone} inputMode="tel" maxLength={20} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+91 98765 43210" />
          </Field>
          {!editing && (
            <label className="flex gap-3 items-start text-[13px]">
              <input type="checkbox" className="mt-1 w-5 h-5 accent-[var(--color-acid)]" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span>I own or manage this gym.</span>
            </label>
          )}
        </Section>

        {problems.length > 0 && <p className="text-[12px] text-faint">Still needed: {problems.join(', ')}.</p>}
        <div className="sticky bottom-0 pt-2 pb-1 bg-[#0f0f12]">
          <Button variant="primary" size="lg" block disabled={!!busy || problems.length > 0} onClick={submit}>
            {busy ?? (editing ? 'Save changes' : 'Submit for verification')}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

function Section({ title, hint, right, children }: { title: string; hint?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim">{title}</div>
        {right}
      </div>
      {hint && <p className="text-[12px] text-faint -mt-1.5">{hint}</p>}
      {children}
    </div>
  )
}

const timeCls = 'h-10 px-2 rounded-xl bg-surface-2 border border-line text-[14px] num w-[104px] [color-scheme:dark]'

export function ScheduleEditor({ value, onChange }: { value: WeekSchedule; onChange: (v: WeekSchedule) => void }) {
  const setDay = (i: number, slots: WeekSchedule[number]['slots']) => onChange(value.map((d, j) => (j === i ? { slots } : d)))
  return (
    <Card className="!p-0 overflow-hidden">
      {value.map((d, i) => (
        <div key={i} className="px-3 py-2.5 border-b border-line last:border-0">
          <div className="flex items-start gap-2">
            <div className="w-10 pt-2.5 text-[13px] font-semibold text-dim">{WEEKDAY_SHORT[i]}</div>
            <div className="flex-1 space-y-1.5">
              {d.slots.length === 0 && <div className="pt-2.5 text-[13px] text-faint">Closed</div>}
              {d.slots.map((s, k) => (
                <div key={k} className="flex items-center gap-1.5">
                  <input type="time" className={timeCls} value={s.open} onChange={(e) => setDay(i, d.slots.map((x, n) => (n === k ? { ...x, open: e.target.value } : x)))} />
                  <span className="text-dim">–</span>
                  <input type="time" className={timeCls} value={s.close} onChange={(e) => setDay(i, d.slots.map((x, n) => (n === k ? { ...x, close: e.target.value } : x)))} />
                  <button className="w-7 text-dim" onClick={() => setDay(i, d.slots.filter((_, n) => n !== k))} aria-label="Remove session">
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="flex gap-3 ml-12 mt-1.5 text-[12px]">
            {d.slots.length < 3 && (
              <button className="text-cyan" onClick={() => setDay(i, [...d.slots, d.slots.length ? { open: '16:00', close: '22:00' } : { open: '05:00', close: '11:00' }])}>
                + session
              </button>
            )}
            {d.slots.length > 0 && (
              <button className="text-faint" onClick={() => setDay(i, [])}>
                Closed
              </button>
            )}
            {i === 0 && (
              <button className="text-faint ml-auto" onClick={() => onChange(value.map((x, j) => (j > 0 && j < 6 ? { slots: d.slots.map((s) => ({ ...s })) } : x)))}>
                Copy to Tue–Sat
              </button>
            )}
          </div>
        </div>
      ))}
    </Card>
  )
}
