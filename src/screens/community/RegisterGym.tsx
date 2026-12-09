import { useEffect, useRef, useState } from 'react'
import { compressImage } from '../../lib/media'
import { getPosition, type Gym } from '../../lib/gyms'
import { FACILITIES, MAX_PHOTOS, getContact, gymPhotos, mapsUrl, saveGym, type GymListing, type GymPlan } from '../../lib/gymhub'
import { Button, Card, Field, NumInput, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { planLabel } from './GymPage'

const MONTHS = [1, 3, 6, 12]

async function thumb(dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob()
  return compressImage(new File([blob], 'cover.jpg', { type: blob.type }), 480, 45_000)
}

/** Register (or edit) your gym. New pages stay hidden until we verify ownership with a phone call. */
export function RegisterGym({ edit, claim, onClose, onSaved }: { edit?: GymListing | null; claim?: Gym | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(edit?.name ?? claim?.name ?? '')
  const [about, setAbout] = useState(edit?.about ?? '')
  const [address, setAddress] = useState(edit?.address ?? claim?.address ?? '')
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(edit ? { lat: edit.lat, lon: edit.lon } : claim ? { lat: claim.lat, lon: claim.lon } : null)
  const [phone, setPhone] = useState(edit?.phone ?? claim?.phone ?? '')
  const [hours, setHours] = useState(edit?.hours ?? claim?.hours ?? '')
  const [facilities, setFacilities] = useState<string[]>(edit?.facilities ?? [])
  const [plans, setPlans] = useState<GymPlan[]>(edit?.plans ?? [{ name: 'Monthly', months: 1, price: 0 }])
  const [currency, setCurrency] = useState(edit?.currency ?? '₹')
  const [photos, setPhotos] = useState<string[]>([])
  const [ownerName, setOwnerName] = useState('')
  const [ownerPhone, setOwnerPhone] = useState('')
  const [confirm, setConfirm] = useState(!!edit)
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
  const problems = [!name.trim() && 'gym name', !loc && 'location', digits < 8 && 'your phone number', !ownerName.trim() && 'your name', !confirm && 'the ownership confirmation', plans.some((p) => !p.name.trim() || !(p.price > 0)) && 'plan names and prices'].filter(Boolean) as string[]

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
        { name, about, address: address.trim().slice(0, 200), lat: loc!.lat, lon: loc!.lon, phone: phone.trim().slice(0, 20), hours: hours.trim().slice(0, 120), facilities, plans: plans.map((p) => ({ ...p, name: p.name.trim().slice(0, 40) })), currency, osmId: edit?.osmId ?? claim?.id ?? null },
        photos,
        photos[0] ? await thumb(photos[0]) : null,
        { ownerName, ownerPhone },
      )
      toast(edit ? 'Saved ✓' : 'Submitted ✓ We’ll call you to verify')
      onSaved()
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet open onClose={onClose} title={edit ? 'Edit your gym' : claim ? 'Claim this gym' : 'Register your gym'} full>
      <div className="space-y-4">
        {!edit && (
          <Card className="!bg-acid/[0.06] !border-acid/25">
            <div className="text-[14px]">
              <b>How it works:</b> fill this in → we call you on your number to confirm you own or manage the gym → your page goes live for people nearby. Members can then join and you approve them.
            </div>
          </Card>
        )}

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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Gym phone (public)">
            <input className={inputCls} value={phone} inputMode="tel" maxLength={20} onChange={(e) => setPhone(e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Opening hours">
            <input className={inputCls} value={hours} maxLength={120} onChange={(e) => setHours(e.target.value)} placeholder="5am–10pm, Sun closed" />
          </Field>
        </div>
        <Field label="About">
          <textarea className={cx(inputCls, 'h-28 py-3 text-[15px]')} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} placeholder="Equipment, trainers, what makes your gym great…" />
        </Field>

        <div>
          <div className="text-[12px] font-medium text-dim mb-1.5 px-1">Facilities</div>
          <div className="flex flex-wrap gap-1.5">
            {FACILITIES.map((f) => {
              const on = facilities.includes(f)
              return (
                <button key={f} onClick={() => setFacilities(on ? facilities.filter((x) => x !== f) : [...facilities, f])} className={cx('text-[13px] px-3 py-1.5 rounded-full border', on ? 'bg-acid text-acid-ink border-acid font-semibold' : 'bg-surface-2 border-line text-dim')}>
                  {on ? '✓ ' : ''}
                  {f}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5 px-1">
            <div className="text-[12px] font-medium text-dim">Membership plans</div>
            <select className="bg-surface-2 border border-line rounded-lg text-[13px] px-2 py-1" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {['₹', '$', '€', '£', 'AED '].map((c) => (
                <option key={c} value={c}>
                  {c.trim()}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            {plans.map((p, i) => (
              <Card key={i} className="!p-3 space-y-2">
                <div className="flex gap-2">
                  <input className={cx(inputCls, '!h-11 text-[15px] flex-1')} value={p.name} maxLength={40} placeholder="Plan name" onChange={(e) => setPlans(plans.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <button className="w-11 text-dim" onClick={() => setPlans(plans.filter((_, j) => j !== i))} aria-label="Remove plan">
                    ✕
                  </button>
                </div>
                <div className="flex gap-2 items-center">
                  <div className="flex gap-1">
                    {MONTHS.map((m) => (
                      <button key={m} onClick={() => setPlans(plans.map((x, j) => (j === i ? { ...x, months: m } : x)))} className={cx('h-9 px-2.5 rounded-lg text-[12px] border', p.months === m ? 'bg-white text-black border-white' : 'border-line text-dim')}>
                        {planLabel(m).replace(' months', ' mo').replace(' month', ' mo')}
                      </button>
                    ))}
                  </div>
                  <NumInput className="flex-1 !h-11" value={p.price || null} onChange={(v) => setPlans(plans.map((x, j) => (j === i ? { ...x, price: v ?? 0 } : x)))} placeholder="Price" suffix={currency.trim()} />
                </div>
              </Card>
            ))}
            {plans.length < 12 && (
              <Button size="sm" onClick={() => setPlans([...plans, { name: '', months: 3, price: 0 }])}>
                + Add plan
              </Button>
            )}
          </div>
        </div>

        <div>
          <div className="text-[12px] font-medium text-dim mb-1.5 px-1">Photos ({photos.length}/{MAX_PHOTOS}) · the first one is the cover</div>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((p, i) => (
              <div key={i} className="relative aspect-square">
                <img src={p} alt="" className="w-full h-full object-cover rounded-xl" />
                <button className="absolute top-1 right-1 w-7 h-7 rounded-full bg-black/70 text-[13px]" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove photo">
                  ✕
                </button>
                {i > 0 && (
                  <button className="absolute bottom-1 left-1 px-2 h-6 rounded-full bg-black/70 text-[11px]" onClick={() => setPhotos([p, ...photos.filter((_, j) => j !== i)])}>
                    Make cover
                  </button>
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
        </div>

        <Card className="space-y-3">
          <div className="font-semibold">Verification (private)</div>
          <p className="text-[13px] text-dim">We’ll call this number to confirm you own or manage the gym. It’s never shown on your page.</p>
          <Field label="Your name">
            <input className={inputCls} value={ownerName} maxLength={60} onChange={(e) => setOwnerName(e.target.value)} />
          </Field>
          <Field label="Your phone number">
            <input className={inputCls} value={ownerPhone} inputMode="tel" maxLength={20} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="+91 98765 43210" />
          </Field>
          <label className="flex gap-3 items-start text-[13px]">
            <input type="checkbox" className="mt-1 w-5 h-5 accent-[var(--color-acid)]" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
            <span>I own or manage this gym, and I have the right to use these photos.</span>
          </label>
        </Card>

        {problems.length > 0 && <p className="text-[12px] text-faint">Still needed: {problems.join(', ')}.</p>}
        <Button variant="primary" size="lg" block disabled={!!busy || problems.length > 0} onClick={submit}>
          {busy ?? (edit ? 'Save changes' : 'Submit for verification')}
        </Button>
      </div>
    </Sheet>
  )
}
