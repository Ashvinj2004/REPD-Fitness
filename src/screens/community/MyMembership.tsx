import { useCallback, useEffect, useState } from 'react'
import { fmtDate } from '../../lib/dates'
import { GRACE_DAYS, ptActive, sellsPT, claimPaid, gymBoard, leaveGym, requestRenewal, type GymListing, type GymMember, type MemberRequest, type MembershipState } from '../../lib/gymhub'
import { PaySheet, PlanPicker, requestLabel } from './Pay'
import { getBillingConfig } from '../../lib/billing'
import { payOnline } from '../../lib/razorpay'
import { EMULATORS } from '../../lib/cloud'
import { money } from './GymView'
import { NOTE_AREAS, SHARE_AREAS, applyCoaching, coachingPending, deleteNote, dismissCoaching, getCoaching, markNotesRead, memberNotes, myShare, replyToTrainer, saveShare, stopSharing, type Coaching, type Share, type ShareArea, type TrainerNote } from '../../lib/coach'
import { patch, type Profile } from '../../lib/db'
import { useCloud } from '../../lib/cloud'
import { Badge, Bar, Button, Card, Sheet, Toggle, cx, inputCls, toast } from '../../ui/kit'

interface Props {
  profile: Profile
  gymId: string
  gymName: string
  gym: GymListing | null
  member: GymMember | null
  state: MembershipState
  myUid: string
  onChanged: () => void
  onOpenGym: () => void
}

/** Pay step for an approved paid request (join or renewal): pay by UPI, then "I've paid"; the owner confirms. */
function PaymentStep({ gym, member, onChanged }: { gym: GymListing; member: GymMember; onChanged: () => void }) {
  const [paying, setPaying] = useState(false)
  const [onlineOn, setOnlineOn] = useState(false)
  useEffect(() => {
    if (gym.onlinePay) getBillingConfig().then((c) => setOnlineOn(!!c.razorpayEnabled))
  }, [gym.onlinePay])
  // Show the gym's own price for the requested plan (the server charges that, whatever the request says).
  const asked = member.request?.plan
  const plan = asked ? (gym.plans.find((p) => p.name === asked.name && p.months === asked.months) ?? asked) : null
  if (!member.approved || !plan) return null
  return (
    <div className="mt-3 rounded-2xl border border-acid/40 bg-acid/[0.06] p-3 space-y-2">
      {member.paidClaimAt ? (
        <>
          <div className="text-[14px] font-semibold">⏳ Payment sent, waiting for {gym.name} to confirm</div>
          <div className="text-[12px] text-dim">
            {money(gym.currency, plan.price)} · {plan.name}
            {member.payRef ? ` · ref ${member.payRef}` : ''}. Your membership starts as soon as they confirm.
          </div>
          <button className="text-[12px] text-cyan" onClick={() => setPaying(true)}>
            Didn’t go through? Pay again
          </button>
        </>
      ) : (
        <>
          <div className="text-[14px] font-semibold">✅ Approved! Pay {money(gym.currency, plan.price)} to start</div>
          <Button variant="primary" block onClick={() => setPaying(true)}>
            Pay {money(gym.currency, plan.price)} by UPI
          </Button>
        </>
      )}
      {paying && (
        <PaySheet
          gym={gym}
          plan={plan}
          memberName={member.name}
          onClose={() => setPaying(false)}
          onClaim={async (ref) => {
            await claimPaid(gym.id, ref)
            onChanged()
          }}
          online={
            onlineOn || EMULATORS
              ? async () => {
                  await payOnline({ gymId: gym.id, purpose: 'membership' })
                  onChanged()
                }
              : undefined
          }
        />
      )}
    </div>
  )
}

/** Renew: choose the plan (or day pass) you want; the gym approves, then you pay. */
function RenewSheet({ gym, onClose, onDone, mode = 'membership', title = 'Renew membership' }: { gym: GymListing; onClose: () => void; onDone: () => void; mode?: 'membership' | 'pt'; title?: string }) {
  const [choice, setChoice] = useState<MemberRequest | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet open onClose={onClose} title={title}>
      <div className="space-y-3">
        {mode === 'pt' && <p className="text-[13px] text-dim">A personal trainer plans your training and diet, checks your progress and messages you. Pick an option; the gym approves, then you pay here.</p>}
        <PlanPicker gym={{ ...gym, trialDays: 0 }} trialAvailable={false} value={choice} onChange={setChoice} mode={mode} />
        <Button
          variant="primary"
          block
          size="lg"
          disabled={busy || (gym.plans.length > 0 && !choice)}
          onClick={async () => {
            setBusy(true)
            try {
              await requestRenewal(gym.id, choice?.plan ?? null)
              toast('Renewal requested ✓ Once the gym approves, pay here')
              onDone()
              onClose()
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          {mode === 'pt' ? 'Request personal training' : 'Request'}
        </Button>
      </div>
    </Sheet>
  )
}

/** Your gym at the top of the Gyms tab: request pending / approved (pay), active (with the gym board), or in the cool-off. */
export function MyMembership({ profile, gymId, gymName, gym, member, state, myUid, onChanged, onOpenGym }: Props) {
  const [board, setBoard] = useState<GymMember[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [gettingPT, setGettingPT] = useState(false)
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

  if (state.kind === 'requested' || state.kind === 'approved')
    return (
      <Card>
        <div className="flex items-center justify-between gap-2">
          <div className="font-display text-[18px] font-bold truncate">{gym.name}</div>
          {state.kind === 'approved' ? <Badge>Approved</Badge> : <Badge tone="warn">Pending</Badge>}
        </div>
        <div className="text-[13px] mt-1">{requestLabel(member.request, gym.currency)}</div>
        {state.kind === 'requested' && (
          <p className="text-[13px] text-dim mt-1">
            {member.request?.kind === 'trial' ? 'The gym will start your free trial once they approve. Show this at the desk.' : 'Waiting for the gym to approve. Then you can pay here by UPI.'}
          </p>
        )}
        <PaymentStep gym={gym} member={member} onChanged={onChanged} />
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
          {state.kind === 'active' ? <Badge>{member.trial ? 'Trial' : 'Active'}</Badge> : <Badge tone="warn">Expired</Badge>}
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
            <Bar value={state.daysLeft} max={Math.max(member.trial ? 7 : 30, state.daysLeft)} color={state.daysLeft <= 7 ? 'var(--color-warn)' : undefined} thin />
          </>
        ) : (
          <p className="text-[13px] text-warn mt-2">
            Ended {fmtDate(end)}. Member features stay on for {state.kind === 'grace' ? state.daysLeftToRenew : 0} more day{state.kind === 'grace' && state.daysLeftToRenew === 1 ? '' : 's'}. Renew to keep them.
          </p>
        )}
        {member.renewRequested ? (
          member.approved ? (
            <PaymentStep gym={gym} member={member} onChanged={onChanged} />
          ) : (
            <div className="text-[13px] text-acid mt-3">✓ {member.request?.plan?.addon ? 'Personal training' : 'Renewal'} requested ({requestLabel(member.request, gym.currency)}), waiting for the gym to approve</div>
          )
        ) : (
          (state.kind === 'grace' || (state.kind === 'active' && (state.daysLeft <= 7 || member.trial))) && (
            <Button size="sm" variant="primary" className="mt-3" disabled={busy} onClick={() => setRenewing(true)}>
              {member.trial ? 'Become a member' : 'Renew'}
            </Button>
          )
        )}
        {member.ptUntil && member.ptUntil >= member.startDate! && (
          <div className={cx('text-[13px] mt-2', ptActive(member) ? 'text-cyan' : 'text-dim')}>👤 Personal training {ptActive(member) ? `until ${fmtDate(member.ptUntil)}` : `ended ${fmtDate(member.ptUntil)}`}</div>
        )}
        {state.kind === 'active' && !member.renewRequested && !member.trial && sellsPT(gym.plans) && !ptActive(member) && (
          <Button size="sm" className="mt-3 ml-2" onClick={() => setGettingPT(true)}>
            👤 Get personal training
          </Button>
        )}
      </Card>
      {renewing && <RenewSheet gym={gym} title={member.trial ? 'Become a member' : 'Renew membership'} onClose={() => setRenewing(false)} onDone={onChanged} />}
      {gettingPT && <RenewSheet gym={gym} mode="pt" title="Personal training" onClose={() => setGettingPT(false)} onDone={onChanged} />}

      {member.trainerUid && <TrainerConsent gymId={gym.id} member={member} />}
      {member.trainerUid && <CoachUpdate gymId={gym.id} profile={profile} />}
      {member.trainerUid && <TrainerNotes gymId={gym.id} myName={profile.name || member.name} />}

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
  const [renewing, setRenewing] = useState(false)
  const ended = member.status === 'ended'
  return (
    <Card className="text-center py-8 space-y-3">
      <div className="text-[44px]">⌛</div>
      <div className="font-display text-[24px] font-bold">{member.trial ? 'Free trial over' : 'Membership expired'}</div>
      <p className="text-[14px] text-dim">
        {ended ? `${gym.name} ended your membership.` : `Your ${member.plan ?? ''} at ${gym.name} ended on ${fmtDate(member.endDate!, { day: 'numeric', month: 'long' })}.`} Gym features are paused. Your workouts, food and progress are all still here.
      </p>
      {member.renewRequested && member.approved ? (
        <div className="text-left">
          <PaymentStep gym={gym} member={member} onChanged={onChanged} />
        </div>
      ) : member.renewRequested ? (
        <p className="text-acid text-[14px]">✓ Renewal requested. Once the gym approves, you can pay here.</p>
      ) : (
        <Button variant="primary" block size="lg" disabled={busy} onClick={() => setRenewing(true)}>
          {member.trial ? 'Become a member' : 'Renew membership'}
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
      {renewing && <RenewSheet gym={gym} title={member.trial ? 'Become a member' : 'Renew membership'} onClose={() => setRenewing(false)} onDone={onChanged} />}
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

/** Messages with your trainer: their feedback and your replies. */
export function TrainerNotes({ gymId, myName }: { gymId: string; myName: string }) {
  const cloud = useCloud()
  const [notes, setNotes] = useState<TrainerNote[] | null>(null)
  const [all, setAll] = useState(false)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const me = cloud.user?.uid
  const load = useCallback(() => {
    if (!me) return
    memberNotes(gymId, me)
      .then((n) => {
        setNotes(n)
        markNotesRead(gymId, n).catch(() => {})
      })
      .catch(() => setNotes([]))
  }, [gymId, me])
  useEffect(load, [load])
  if (!notes || !me) return null
  const unread = notes.filter((n) => !n.read && n.fromUid !== me).length
  return (
    <Card className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">Messages with your trainer</div>
        {unread > 0 && <Badge>{unread} new</Badge>}
      </div>
      {notes.length === 0 && <div className="text-[13px] text-dim">No messages yet. Ask your trainer anything.</div>}
      {(all ? notes : notes.slice(0, 4)).map((n) => {
        const mine = n.fromUid === me
        return (
          <div key={n.id} className={cx('rounded-2xl px-3 py-2.5 border', mine ? 'ml-8 border-line bg-surface' : n.read ? 'mr-4 border-line bg-surface-2' : 'mr-4 border-acid/40 bg-acid/[0.06]')}>
            <div className="flex items-center justify-between text-[11px] text-dim">
              <span>
                {mine ? 'You' : `${NOTE_AREAS[n.area]} · ${n.fromName}`} · {new Date(n.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                {mine && n.read ? ' · seen ✓' : ''}
              </span>
              <button className="text-faint" onClick={() => deleteNote(gymId, me, n.id).then(load)} aria-label="Delete">
                ✕
              </button>
            </div>
            <div className="text-[14px] mt-1 whitespace-pre-line">{n.text}</div>
          </div>
        )
      })}
      {notes.length > 4 && (
        <button className="text-[12px] text-cyan" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${notes.length}`}
        </button>
      )}
      <div className="flex gap-2 pt-1">
        <input className={cx(inputCls, '!h-11 text-[15px] flex-1')} value={reply} maxLength={1000} onChange={(e) => setReply(e.target.value)} placeholder="Reply or ask a question…" />
        <Button
          className="!h-11"
          disabled={busy || !reply.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              await replyToTrainer(gymId, myName, reply)
              setReply('')
              load()
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          Send
        </Button>
      </div>
    </Card>
  )
}

/** The trainer changed your plan and/or calorie targets: review and apply, or keep yours. */
export function CoachUpdate({ gymId, profile }: { gymId: string; profile: Profile }) {
  const [c, setC] = useState<Coaching | null>(null)
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false)
  const load = useCallback(() => {
    getCoaching(gymId).then(setC).catch(() => setC(null))
  }, [gymId])
  useEffect(load, [load])
  if (!c) return null
  const pending = coachingPending(c)
  return (
    <Card glow={pending} className="space-y-2">
      <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">{pending ? `${c.fromName} ${c.program && c.targets ? 'updated your plan & targets' : c.program ? 'updated your plan' : 'sent you new targets'}` : 'From your trainer'}</div>
      <div className="text-[14px]">
        {[c.program && `🏋️ ${c.programName ?? 'New training plan'}`, c.targets && `🍽️ ${c.targets.training.kcal} kcal training days · ${c.targets.rest.kcal} kcal rest days · ${c.targets.training.protein} g protein`].filter(Boolean).map((x) => (
          <div key={x as string}>{x}</div>
        ))}
      </div>
      {c.note && <div className="text-[13px] text-dim">“{c.note}”</div>}
      {c.program && (
        <button className="text-[12px] text-cyan" onClick={() => setDetails(!details)}>
          {details ? 'Hide plan' : 'See the plan'}
        </button>
      )}
      {details && c.program && (
        <div className="space-y-2">
          {c.program.map((d) => (
            <div key={d.id} className="rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
              <b>{d.rest ? 'Rest' : d.name}</b>
              {!d.rest && <div className="text-dim">{d.exercises.map((e) => `${e.name} ${e.sets}×${e.repMin}${e.repMax ? `–${e.repMax}` : '+'}`).join(' · ')}</div>}
            </div>
          ))}
        </div>
      )}
      {pending ? (
        <div className="flex gap-2">
          <Button
            variant="primary"
            className="flex-1"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await applyCoaching(gymId, c)
                toast('Applied ✓ Your plan and targets are updated')
                load()
              } finally {
                setBusy(false)
              }
            }}
          >
            Apply
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              await dismissCoaching(gymId)
              toast('Kept your own')
              load()
            }}
          >
            Keep mine
          </Button>
        </div>
      ) : (
        <div className="text-[12px] text-faint">{c.appliedAt ? `Applied ${new Date(c.appliedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.` : 'You kept your own plan.'}</div>
      )}
      <Toggle on={!!profile.coachAuto} onChange={(on) => patch<Profile>('profile', 'me', { coachAuto: on })} label="Apply my trainer’s updates automatically" hint="Your plan and calorie targets change as soon as they send an update." />
    </Card>
  )
}
