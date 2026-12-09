import { useEffect, useState } from 'react'
import { fmtDate } from '../../lib/dates'
import { GRACE_DAYS, gymBoard, leaveGym, requestRenewal, type GymListing, type GymMember, type MembershipState } from '../../lib/gymhub'
import { NOTE_AREAS, SHARE_AREAS, deleteNote, markNotesRead, memberNotes, myShare, saveShare, stopSharing, type Share, type ShareArea, type TrainerNote } from '../../lib/coach'
import { useCloud } from '../../lib/cloud'
import { Badge, Bar, Button, Card, Toggle, cx, toast } from '../../ui/kit'

interface Props {
  gymId: string
  gymName: string
  gym: GymListing | null
  member: GymMember | null
  state: MembershipState
  myUid: string
  onChanged: () => void
  onOpenGym: () => void
}

/** Your gym at the top of the Gyms tab: request pending, active (with the gym board), or in the cool-off. */
export function MyMembership({ gymId, gymName, gym, member, state, myUid, onChanged, onOpenGym }: Props) {
  const [board, setBoard] = useState<GymMember[] | null>(null)
  const [busy, setBusy] = useState(false)
  const access = state.kind === 'active' || state.kind === 'grace'

  useEffect(() => {
    if (access && gym) gymBoard(gym.id).then(setBoard).catch(() => setBoard([]))
  }, [access, gym])

  const leave = async (msg: string) => {
    setBusy(true)
    try {
      await leaveGym(gymId)
      toast(msg)
      onChanged()
    } finally {
      setBusy(false)
    }
  }
  const renew = async () => {
    if (!gym) return
    setBusy(true)
    try {
      await requestRenewal(gym.id)
      toast('Renewal requested ✓ Pay at the desk and the gym will extend it')
      onChanged()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!member || !gym)
    return (
      <Card>
        <div className="font-semibold">{gymName}</div>
        <p className="text-[13px] text-dim mt-1">Your request was declined or the gym removed you. You can ask to join again from the gym page.</p>
        <Button size="sm" className="mt-3" disabled={busy} onClick={() => leave('Cleared')}>
          OK, back to gyms
        </Button>
      </Card>
    )

  if (state.kind === 'requested')
    return (
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="font-display text-[18px] font-bold truncate">{gym.name}</div>
          <Badge tone="warn">Pending</Badge>
        </div>
        <p className="text-[13px] text-dim mt-1">Request sent. The gym will approve it and set your plan. Mention it at the desk to speed things up.</p>
        <div className="flex gap-2 mt-3">
          <Button size="sm" onClick={onOpenGym}>
            View gym
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => leave('Request cancelled')}>
            Cancel request
          </Button>
        </div>
      </Card>
    )

  const end = member.endDate!
  return (
    <>
      <Card glow={state.kind === 'active'} className={cx(state.kind === 'grace' && 'border-warn/40')}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">My gym</div>
            <button className="font-display text-[20px] font-bold truncate text-left" onClick={onOpenGym}>
              {gym.name} ›
            </button>
          </div>
          {state.kind === 'active' ? <Badge>Active</Badge> : <Badge tone="warn">Expired</Badge>}
        </div>
        <div className="text-[13px] text-dim mt-1">
          {member.plan} · {fmtDate(member.startDate!)} – {fmtDate(end, { day: 'numeric', month: 'short', year: 'numeric' })}
        </div>
        {state.kind === 'active' ? (
          <>
            <div className="flex items-baseline justify-between mt-3 mb-1.5">
              <span className="text-[13px] text-dim">Days left</span>
              <span className={cx('num font-bold', state.daysLeft <= 7 ? 'text-warn' : 'text-white')}>{state.daysLeft}</span>
            </div>
            <Bar value={state.daysLeft} max={Math.max(30, state.daysLeft)} color={state.daysLeft <= 7 ? 'var(--color-warn)' : undefined} thin />
          </>
        ) : (
          <p className="text-[13px] text-warn mt-2">
            Ended {fmtDate(end)}. Member features stay on for {state.kind === 'grace' ? state.daysLeftToRenew : 0} more day{state.kind === 'grace' && state.daysLeftToRenew === 1 ? '' : 's'}. Renew at the desk to keep them.
          </p>
        )}
        {(state.kind === 'grace' || (state.kind === 'active' && state.daysLeft <= 7)) &&
          (member.renewRequested ? (
            <div className="text-[13px] text-acid mt-3">✓ Renewal requested, waiting for the gym</div>
          ) : (
            <Button size="sm" variant="primary" className="mt-3" disabled={busy} onClick={renew}>
              Request renewal
            </Button>
          ))}
      </Card>

      {member.trainerUid && <TrainerConsent gymId={gym.id} member={member} />}
      {member.trainerUid && <TrainerNotes gymId={gym.id} />}

      {board && board.length > 0 && (
        <Card className="!p-0 overflow-hidden">
          <div className="px-4 pt-3 pb-2 flex items-center justify-between">
            <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim">Gym leaderboard · {new Date().toLocaleDateString(undefined, { month: 'long' })}</div>
            <div className="text-[11px] text-faint">workouts</div>
          </div>
          {board.slice(0, 15).map((m, i) => (
            <div key={m.uid} className={cx('flex items-center gap-3 px-4 py-2.5 border-t border-line', m.uid === myUid && 'bg-acid/[0.05]')}>
              <div className={cx('num w-6 text-center font-bold', i === 0 ? 'text-acid' : 'text-dim')}>{i + 1}</div>
              <div className="flex-1 min-w-0 truncate">{m.uid === myUid ? 'You' : m.name}</div>
              {(m.stats?.streakWeeks ?? 0) > 1 && <span className="text-[12px] text-warn num">🔥{m.stats!.streakWeeks}</span>}
              <div className="num font-bold w-8 text-right">{m.stats?.workoutsThisMonth ?? 0}</div>
            </div>
          ))}
        </Card>
      )}
    </>
  )
}

/** After the 5-day cool-off: member features are locked (also by the security rules). */
export function ExpiredScreen({ gym, member, onChanged }: { gym: GymListing; member: GymMember; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const ended = member.status === 'ended'
  return (
    <Card className="text-center py-8 space-y-3">
      <div className="text-[44px]">⌛</div>
      <div className="font-display text-[24px] font-bold">Membership expired</div>
      <p className="text-[14px] text-dim">
        {ended ? `${gym.name} ended your membership.` : `Your ${member.plan ?? ''} membership at ${gym.name} ended on ${fmtDate(member.endDate!, { day: 'numeric', month: 'long' })}.`} Gym features are paused. Your workouts, food and progress are all still here.
      </p>
      {member.renewRequested ? (
        <p className="text-acid text-[14px]">✓ Renewal requested. The gym will reactivate you once you’ve paid.</p>
      ) : (
        <Button
          variant="primary"
          block
          size="lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await requestRenewal(gym.id)
              toast('Renewal requested ✓')
              onChanged()
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          Request renewal
        </Button>
      )}
      <Button
        block
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await leaveGym(gym.id)
          toast(`Left ${gym.name}`)
          onChanged()
        }}
      >
        Leave gym & browse gyms
      </Button>
      {!ended && <p className="text-[12px] text-faint">Member features end {GRACE_DAYS} days after your plan’s last day.</p>}
    </Card>
  )
}

/** Shown to a member whose gym assigned them a trainer: choose exactly what the trainer can see. */
export function TrainerConsent({ gymId, member }: { gymId: string; member: GymMember }) {
  const [share, setShare] = useState<Share | null | undefined>(undefined)
  const [editing, setEditing] = useState(false)
  const [areas, setAreas] = useState<ShareArea[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    myShare()
      .then((s) => {
        setShare(s)
        setAreas(s && s.trainerUid === member.trainerUid ? s.areas : [])
      })
      .catch(() => setShare(null))
  }, [member.trainerUid])

  if (!member.trainerUid || share === undefined) return null
  const current = share && share.trainerUid === member.trainerUid ? share : null
  const name = member.trainerName ?? 'Your trainer'

  if (!editing && current)
    return (
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Your trainer</div>
            <div className="font-semibold">📋 {name}</div>
          </div>
          <Button size="sm" onClick={() => setEditing(true)}>
            Change
          </Button>
        </div>
        <div className="text-[13px] text-dim mt-2">Can see: {current.areas.map((a) => SHARE_AREAS[a].label).join(', ')}. Read-only.</div>
      </Card>
    )

  return (
    <Card glow={!current} className="space-y-3">
      <div>
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">Your gym assigned you a trainer</div>
        <div className="font-display text-[19px] font-bold">📋 {name}</div>
      </div>
      <p className="text-[13px] text-dim">Choose what {name} can see. Nothing is shared until you say so. They can only look, never change anything. You can change this or stop any time, and access ends automatically if your membership lapses.</p>
      {(Object.keys(SHARE_AREAS) as ShareArea[]).map((a) => (
        <Toggle key={a} on={areas.includes(a)} onChange={(on) => setAreas(on ? [...areas, a] : areas.filter((x) => x !== a))} label={`${SHARE_AREAS[a].icon} ${SHARE_AREAS[a].label}`} hint={SHARE_AREAS[a].what} />
      ))}
      {areas.length > 0 && <p className="text-[12px] text-faint">Also shared so the numbers make sense: your goal, age, height, weight and calorie targets.</p>}
      <Button
        variant="primary"
        block
        disabled={busy || areas.length === 0}
        onClick={async () => {
          setBusy(true)
          try {
            await saveShare(gymId, { uid: member.trainerUid!, name }, areas)
            setShare(await myShare())
            setEditing(false)
            toast(`Sharing with ${name} ✓`)
          } catch (e) {
            toast((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {current ? 'Save' : `Share with ${name}`}
      </Button>
      {current ? (
        <Button
          block
          variant="danger"
          disabled={busy}
          onClick={async () => {
            await stopSharing()
            setShare(null)
            setAreas([])
            setEditing(false)
            toast('Stopped sharing')
          }}
        >
          Stop sharing
        </Button>
      ) : null}
      {editing && (
        <Button block variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      )}
    </Card>
  )
}

/** Feedback your trainer sent you. */
export function TrainerNotes({ gymId }: { gymId: string }) {
  const cloud = useCloud()
  const [notes, setNotes] = useState<TrainerNote[] | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (!cloud.user) return
    memberNotes(gymId, cloud.user.uid)
      .then((n) => {
        setNotes(n)
        markNotesRead(gymId, n).catch(() => {})
      })
      .catch(() => setNotes([]))
  }, [gymId, cloud.user])
  if (!notes?.length || !cloud.user) return null
  const unread = notes.filter((n) => !n.read).length
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">From your trainer</div>
        {unread > 0 && <Badge>{unread} new</Badge>}
      </div>
      {(all ? notes : notes.slice(0, 3)).map((n) => (
        <div key={n.id} className={cx('rounded-2xl px-3 py-2.5 border', n.read ? 'border-line bg-surface-2' : 'border-acid/40 bg-acid/[0.06]')}>
          <div className="flex items-center justify-between text-[11px] text-dim">
            <span>
              {NOTE_AREAS[n.area]} · {n.fromName} · {new Date(n.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </span>
            <button className="text-faint" onClick={() => deleteNote(gymId, cloud.user!.uid, n.id).then(() => setNotes(notes.filter((x) => x.id !== n.id)))} aria-label="Delete">
              ✕
            </button>
          </div>
          <div className="text-[14px] mt-1 whitespace-pre-line">{n.text}</div>
        </div>
      ))}
      {notes.length > 3 && (
        <button className="text-[12px] text-cyan" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${notes.length}`}
        </button>
      )}
    </Card>
  )
}
