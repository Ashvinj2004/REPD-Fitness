import { useCallback, useEffect, useState } from 'react'
import { patch, type Profile } from '../../lib/db'
import { findTrainerGym } from '../../lib/roles'
import { useCloud } from '../../lib/cloud'
import { fmtDate } from '../../lib/dates'
import { getPosition } from '../../lib/gyms'
import { SHARE_AREAS, memberNotes, clientShare, getMyTrainerRecord, leaveAsTrainer, myClients, requestTrainer, type Share, type Trainer } from '../../lib/coach'
import { nearbyGyms, type GymListing, type GymMember } from '../../lib/gymhub'
import { Badge, Button, Card, Empty, Field, Screen, SectionTitle, inputCls, toast } from '../../ui/kit'
import { Avatar } from '../community/OwnerDashboard'
import { ClientView } from './ClientView'

/** Home screen for trainers: the clients their gym assigned them. */
export function TrainerHome({ profile }: { profile: Profile }) {
  const cloud = useCloud()
  const at = profile.trainerAt
  const [rec, setRec] = useState<Trainer | null | undefined>(undefined)
  const [clients, setClients] = useState<{ m: GymMember; share: Share | null; unread: number }[] | null>(null)
  const [open, setOpen] = useState<{ m: GymMember; share: Share | null } | null>(null)

  const load = useCallback(async () => {
    if (!cloud.user) return
    if (!at) {
      // Already on a gym's staff (e.g. signed in on a new phone)? Find it on the server.
      const found = await findTrainerGym().catch(() => null)
      if (found) await patch<Profile>('profile', 'me', { trainerAt: found })
      else setRec(null)
      return
    }
    try {
      const r = await getMyTrainerRecord(at.gymId)
      setRec(r)
      if (r?.status === 'active') {
        const ms = await myClients(at.gymId)
        setClients(
          await Promise.all(
            ms.map(async (m) => ({
              m,
              share: await clientShare(m.uid),
              unread: (await memberNotes(at.gymId, m.uid).catch(() => [])).filter((n) => n.fromUid === m.uid && !n.read).length,
            })),
          ),
        )
      }
    } catch {
      setRec(null)
    }
  }, [cloud.user, at])
  useEffect(() => {
    load()
  }, [load])

  return (
    <Screen kicker={profile.name ? `Trainer · ${profile.name}` : 'Trainer'} title={at ? 'My clients' : 'Trainer'}>
      {!cloud.user ? (
        <Card className="text-[14px] text-dim">Sign in with Google in the Me tab to see your clients.</Card>
      ) : !at ? (
        <FindGym name={profile.name} onDone={load} />
      ) : rec === undefined ? (
        <div className="text-center text-dim py-10">Loading…</div>
      ) : rec === null ? (
        <Card className="space-y-3">
          <div className="font-semibold">{at.gymName}</div>
          <p className="text-[14px] text-dim">Your trainer request was declined, or the owner removed you.</p>
          <Button size="sm" onClick={() => leaveAsTrainer(at.gymId).then(load)}>
            Choose a gym again
          </Button>
        </Card>
      ) : rec.status === 'requested' ? (
        <Card className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="font-display text-[20px] font-bold">{at.gymName}</div>
            <Badge tone="warn">Pending</Badge>
          </div>
          <p className="text-[14px] text-dim">The gym owner needs to approve you as a trainer. Ask them to open REPD → their gym → Trainers.</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={load}>
              ↻ Check again
            </Button>
            <Button size="sm" variant="ghost" onClick={() => leaveAsTrainer(at.gymId).then(load)}>
              Cancel request
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card glow className="!p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">Trainer at</div>
                <div className="font-display text-[20px] font-bold">{at.gymName}</div>
              </div>
              <Button size="sm" onClick={load}>
                ↻
              </Button>
            </div>
          </Card>
          <SectionTitle right={clients && <span className="text-[12px] text-dim">{clients.length}</span>}>Clients</SectionTitle>
          {clients === null && <div className="text-center text-dim py-6">Loading…</div>}
          {clients?.length === 0 && (
            <Card>
              <Empty icon="📋" title="No clients yet">
                The gym owner assigns members to you. Once they agree to share, their data shows up here.
              </Empty>
            </Card>
          )}
          {clients?.map(({ m, share, unread }) => (
            <Card key={m.uid} onClick={() => setOpen({ m, share })} className="cursor-pointer">
              <div className="flex items-center gap-3">
                <Avatar name={m.name} photo={m.photo} />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{m.name}</div>
                  <div className="text-[12px] text-dim">
                    {m.stats ? `${m.stats.workoutsThisMonth} workout${m.stats.workoutsThisMonth === 1 ? '' : 's'} this month` : m.plan}
                    {m.endDate && ` · until ${fmtDate(m.endDate)}`}
                  </div>
                </div>
                {unread > 0 && <Badge tone="cyan">{unread} new message{unread === 1 ? '' : 's'}</Badge>}
                {!share && <Badge tone="dim">Waiting</Badge>}
                <span className="text-dim">›</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {share ? (
                  share.areas.map((a) => (
                    <span key={a} className="text-[11px] px-2 py-1 rounded-full bg-surface-2 border border-line">
                      {SHARE_AREAS[a].icon} {SHARE_AREAS[a].label}
                    </span>
                  ))
                ) : (
                  <span className="text-[12px] text-faint">Waiting for {m.name} to choose what to share with you.</span>
                )}
              </div>
            </Card>
          ))}
        </>
      )}
      {open && at && <ClientView gymId={at.gymId} myName={profile.name} member={open.m} share={open.share} onClose={() => setOpen(null)} />}
    </Screen>
  )
}

function FindGym({ name: initialName, onDone }: { name: string; onDone: () => void }) {
  const [gyms, setGyms] = useState<(GymListing & { distanceKm: number })[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState<GymListing | null>(null)
  const [name, setName] = useState(initialName)
  const [bio, setBio] = useState('')

  if (pick)
    return (
      <Card className="space-y-3">
        <div className="font-display text-[20px] font-bold">Join {pick.name} as a trainer</div>
        <Field label="Your name">
          <input className={inputCls} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="About you (optional)" hint="Shown to the gym owner, e.g. certifications, specialties">
          <input className={inputCls} value={bio} maxLength={300} onChange={(e) => setBio(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          block
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              await requestTrainer(pick, name, bio)
              toast('Request sent ✓ The owner will approve you')
              onDone()
            } catch (e) {
              toast((e as Error).message)
              setBusy(false)
            }
          }}
        >
          Send request
        </Button>
        <Button block variant="ghost" onClick={() => setPick(null)}>
          Back
        </Button>
      </Card>
    )

  return (
    <>
      <Card className="space-y-3">
        <div className="text-[40px]">📋</div>
        <div className="font-display text-[22px] font-bold">Find your gym</div>
        <p className="text-[14px] text-dim">Ask to join your gym as a trainer. The owner approves you and assigns your clients.</p>
        <Button
          variant="primary"
          block
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              setGyms(await nearbyGyms(await getPosition(), 15))
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Searching…' : '📍 Find gyms near me'}
        </Button>
      </Card>
      {gyms?.length === 0 && (
        <Card>
          <Empty icon="🏢" title="No REPD gyms nearby yet">
            Your gym needs to be on REPD first. Ask the owner to install REPD, choose “I own a gym” and register it.
          </Empty>
        </Card>
      )}
      {gyms?.map((g) => (
        <Card key={g.id}>
          <div className="flex items-center gap-3">
            {g.cover ? <img src={g.cover} alt="" className="w-12 h-12 rounded-xl object-cover" /> : <div className="w-12 h-12 rounded-xl bg-surface-2" />}
            <div className="flex-1 min-w-0">
              <div className="font-semibold truncate">{g.name}</div>
              <div className="text-[12px] text-dim truncate">
                {g.distanceKm} km · {g.address}
              </div>
            </div>
            <Button size="sm" onClick={() => setPick(g)}>
              I train here
            </Button>
          </div>
        </Card>
      ))}
    </>
  )
}
