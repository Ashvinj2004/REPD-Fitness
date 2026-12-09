import { useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { sendFeedback, useCloud } from '../../lib/cloud'
import { gymPhotos, mapsUrl, requestJoin, type GymListing } from '../../lib/gymhub'
import { Badge, Button, Card, Field, Sheet, Toggle, inputCls, toast } from '../../ui/kit'

export const money = (currency: string, n: number) => `${currency}${n.toLocaleString()}`
export const planLabel = (months: number) => (months === 1 ? '1 month' : months === 12 ? '1 year' : `${months} months`)

/** Public gym page: photos, facilities, plans, and "request to join". */
export function GymPage({ gym, profile, distanceKm, onClose, onJoined }: { gym: GymListing | null; profile: Profile; distanceKm?: number; onClose: () => void; onJoined: () => void }) {
  const cloud = useCloud()
  const [photos, setPhotos] = useState<string[] | null>(null)
  const [joining, setJoining] = useState(false)
  const [name, setName] = useState(profile.name || cloud.user?.name || '')
  const [note, setNote] = useState('')
  const [onBoard, setOnBoard] = useState(true)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<string | null>(null)

  useEffect(() => {
    setPhotos(null)
    setJoining(false)
    setReport(null)
    if (gym?.photoCount) gymPhotos(gym).then(setPhotos).catch(() => setPhotos([]))
  }, [gym])

  if (!gym) return null
  const here = profile.membership?.gymId === gym.id
  const elsewhere = profile.membership && !here ? profile.membership.gymName : null

  return (
    <Sheet open onClose={onClose} title={gym.name} full>
      <div className="space-y-4">
        {(photos?.length || gym.cover) && (
          <div className="flex gap-2 overflow-x-auto -mx-5 px-5 snap-x">
            {(photos?.length ? photos : [gym.cover!]).map((p, i) => (
              <img key={i} src={p} alt="" className="h-52 rounded-2xl object-cover snap-center shrink-0 max-w-[85%]" />
            ))}
          </div>
        )}

        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge>✓ Verified gym</Badge>
            {distanceKm !== undefined && <span className="text-[13px] text-dim num">{distanceKm} km away</span>}
          </div>
          {gym.address && <div className="text-[14px] text-dim mt-2">📍 {gym.address}</div>}
          {gym.hours && <div className="text-[14px] text-dim mt-1">🕒 {gym.hours}</div>}
          <div className="flex gap-2 mt-3">
            <a href={mapsUrl(gym)} target="_blank" rel="noreferrer" className="flex-1">
              <Button block size="sm">
                🧭 Directions
              </Button>
            </a>
            {gym.phone && (
              <a href={`tel:${gym.phone}`} className="flex-1">
                <Button block size="sm">
                  📞 Call gym
                </Button>
              </a>
            )}
          </div>
        </div>

        {gym.about && <p className="text-[15px] leading-relaxed whitespace-pre-line">{gym.about}</p>}

        {gym.facilities.length > 0 && (
          <div>
            <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim mb-2">Facilities</div>
            <div className="flex flex-wrap gap-1.5">
              {gym.facilities.map((f) => (
                <span key={f} className="text-[13px] px-3 py-1.5 rounded-full bg-surface-2 border border-line">
                  {f}
                </span>
              ))}
            </div>
          </div>
        )}

        {gym.plans.length > 0 && (
          <div>
            <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim mb-2">Membership</div>
            <Card className="!p-0 overflow-hidden">
              {gym.plans.map((p, i) => (
                <div key={i} className="flex items-center justify-between px-4 py-3 border-b border-line last:border-0">
                  <div>
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[12px] text-dim">{planLabel(p.months)}</div>
                  </div>
                  <div className="num text-[18px] font-bold">{money(gym.currency, p.price)}</div>
                </div>
              ))}
            </Card>
            <p className="text-[12px] text-faint mt-2">Pay at the gym. REPD doesn’t handle payments.</p>
          </div>
        )}

        {here ? (
          <Card glow>
            <div className="font-semibold">This is your gym</div>
            <div className="text-[13px] text-dim mt-1">Your membership status is at the top of the Gyms tab.</div>
          </Card>
        ) : !cloud.user ? (
          <Card>
            <div className="text-[14px] text-dim">Sign in with Google in the Me tab to join this gym on REPD.</div>
          </Card>
        ) : !joining ? (
          <Button variant="primary" size="lg" block onClick={() => setJoining(true)}>
            I’m a member — join on REPD
          </Button>
        ) : (
          <Card className="space-y-3">
            <div className="font-display text-[18px] font-bold">Ask to join {gym.name}</div>
            <p className="text-[13px] text-dim">The gym approves your request and sets your plan and dates. Already paid? Tell them at the desk.</p>
            {elsewhere && <p className="text-[13px] text-warn">This replaces your gym “{elsewhere}”.</p>}
            <Field label="Your name (as the gym knows you)">
              <input className={inputCls} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Note for the gym (optional)" hint="e.g. your member ID, or “paid for 3 months on 1 Dec”">
              <input className={inputCls} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Toggle on={onBoard} onChange={setOnBoard} label="Show me on the gym leaderboard" hint="Other members see your name, workouts this month and streak. Nothing else." />
            <Button
              variant="primary"
              block
              disabled={busy || !name.trim()}
              onClick={async () => {
                setBusy(true)
                try {
                  await requestJoin(gym, name, onBoard, note, profile)
                  toast('Request sent ✓ The gym will approve it')
                  onJoined()
                  onClose()
                } catch (e) {
                  toast((e as Error).message)
                } finally {
                  setBusy(false)
                }
              }}
            >
              Send request
            </Button>
          </Card>
        )}

        <div className="text-center pt-2">
          {report === null ? (
            <button className="text-[12px] text-faint" onClick={() => setReport('')}>
              Report this page
            </button>
          ) : (
            <Card className="space-y-2 text-left">
              <div className="text-[14px] font-semibold">What’s wrong with this page?</div>
              <input className={inputCls} value={report} maxLength={500} onChange={(e) => setReport(e.target.value)} placeholder="Fake gym, wrong info, offensive photos…" />
              <Button
                size="sm"
                disabled={!report.trim() || !cloud.user}
                onClick={async () => {
                  try {
                    await sendFeedback('other', `[Gym report] ${gym.id} “${gym.name}”: ${report.trim()}`, false)
                    toast('Thanks, we’ll review it')
                    setReport(null)
                  } catch (e) {
                    toast((e as Error).message)
                  }
                }}
              >
                Send report
              </Button>
            </Card>
          )}
        </div>
      </div>
    </Sheet>
  )
}
