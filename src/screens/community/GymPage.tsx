import { useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { sendFeedback, useCloud } from '../../lib/cloud'
import { gymPhotos, requestJoin, type GymListing } from '../../lib/gymhub'
import { GymPageBody } from './GymView'
import { Button, Card, Field, Sheet, Toggle, inputCls, toast } from '../../ui/kit'

export { money, planLabel } from './GymView'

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
        <GymPageBody gym={gym} photos={photos} distanceKm={distanceKm} />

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
