import { useEffect, useState } from 'react'
import { updateMember } from '../../lib/gymhub'
import { addDays, fmtDate, ymd } from '../../lib/dates'
import { ptActive, sellsPT, approveRequest, confirmPayment, startTrial, declineMember, type PayMethod, deleteGym, endMember, getContact, gymMembers, membershipState, planEndDate, type GymListing, type GymMember } from '../../lib/gymhub'
import { approveTrainer, assignTrainer, gymTrainers, removeTrainer, type Trainer } from '../../lib/coach'
import { Badge, Button, Card, Field, SectionTitle, Segmented, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { money, planLabel } from './GymPage'
import { requestLabel } from './Pay'

/** Sheet version (from the Gym tab). */
export function OwnerDashboard({ gym, onClose, onEdit, onChanged }: { gym: GymListing; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  return (
    <Sheet open onClose={onClose} title={gym.name} full>
      <OwnerPanel
        gym={gym}
        onEdit={onEdit}
        onDeleted={() => {
          onChanged()
          onClose()
        }}
      />
    </Sheet>
  )
}

type View = 'members' | 'trainers'

/** Gym owner: page status, join requests, members + expiry dates, trainers and who trains whom. */
export function OwnerPanel({ gym, onEdit, onDeleted }: { gym: GymListing; onEdit: () => void; onDeleted: () => void }) {
  const [members, setMembers] = useState<GymMember[] | null>(null)
  const [trainers, setTrainers] = useState<Trainer[] | null>(null)
  const [phone, setPhone] = useState('')
  const [activate, setActivate] = useState<GymMember | null>(null)
  const [assign, setAssign] = useState<GymMember | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [view, setView] = useState<View>('members')
  const today = ymd()
  const live = gym.status === 'verified'

  const load = () => {
    if (!live) return
    gymMembers(gym.id).then(setMembers).catch(() => setMembers([]))
    gymTrainers(gym.id).then(setTrainers).catch(() => setTrainers([]))
  }
  useEffect(() => {
    setMembers(null)
    setTrainers(null)
    load()
    getContact(gym.id).then((c) => c && setPhone(c.ownerPhone))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gym.id, gym.status])

  const requests = members?.filter((m) => m.status === 'requested') ?? []
  const renewals = members?.filter((m) => m.status === 'active' && m.renewRequested) ?? []
  const active = (members?.filter((m) => m.status === 'active') ?? []).sort((a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? ''))
  const ended = members?.filter((m) => m.status === 'ended') ?? []
  const expiring = active.filter((m) => {
    const s = membershipState(m, today)
    return s.kind !== 'active' || s.daysLeft <= 7
  }).length
  const trainerRequests = trainers?.filter((t) => t.status === 'requested') ?? []
  const activeTrainers = trainers?.filter((t) => t.status === 'active') ?? []
  const clientsOf = (uid: string) => active.filter((m) => m.trainerUid === uid)

  return (
    <div className="space-y-4">
      {gym.status === 'pending' && (
        <Card className="!border-warn/40">
          <Badge tone="warn">Waiting for verification</Badge>
          <p className="text-[14px] mt-2">We’ll call you on <b>{phone || 'your number'}</b> to confirm you run this gym. Your page goes live for people nearby as soon as it’s verified.</p>
        </Card>
      )}
      {gym.status === 'rejected' && (
        <Card className="!border-bad/40">
          <Badge tone="dim">Not approved</Badge>
          <p className="text-[14px] mt-2">{gym.reviewNote || 'We couldn’t verify this gym.'}</p>
          <p className="text-[13px] text-dim mt-1">Fix the details and save to resubmit.</p>
        </Card>
      )}
      {live && (
        <div className="grid grid-cols-4 gap-2 text-center">
          <Mini label="Members" value={active.length} />
          <Mini label="Requests" value={requests.length + renewals.length + trainerRequests.length} warn={requests.length + renewals.length + trainerRequests.length > 0} />
          <Mini label="Expiring" value={expiring} warn={expiring > 0} />
          <Mini label="Trainers" value={activeTrainers.length} />
        </div>
      )}

      <div className="flex gap-2">
        <Button block onClick={onEdit}>
          ✏️ Edit page
        </Button>
        {live && (
          <Button block onClick={load}>
            ↻ Refresh
          </Button>
        )}
      </div>

      {live && <Segmented value={view} onChange={setView} options={[{ value: 'members', label: `Members${requests.length + renewals.length ? ` · ${requests.length + renewals.length}` : ''}` }, { value: 'trainers', label: `Trainers${trainerRequests.length ? ` · ${trainerRequests.length}` : ''}` }]} />}

      {live && members === null && <div className="text-center text-dim py-6">Loading…</div>}

      {live && view === 'members' && members && (
        <>
          {(requests.length > 0 || renewals.length > 0) && (
            <>
              <SectionTitle>Requests</SectionTitle>
              {[...requests, ...renewals].map((m) => (
                <RequestCard key={m.uid} gym={gym} m={m} onActivate={() => setActivate(m)} onChanged={load} />
              ))}
            </>
          )}

          {active.length > 0 && (
            <>
              <SectionTitle>Members</SectionTitle>
              <Card className="!p-0 overflow-hidden">
                {active.map((m) => {
                  const s = membershipState(m, today)
                  return (
                    <div key={m.uid} className="px-4 py-3 border-b border-line last:border-0">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.name} photo={m.photo} />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{m.name}</div>
                          <div className={cx('text-[12px]', s.kind === 'active' && s.daysLeft > 7 ? 'text-dim' : 'text-warn')}>
                            {m.plan} · {s.kind === 'active' ? `${s.daysLeft} days left (${fmtDate(m.endDate!)})` : `expired ${fmtDate(m.endDate!)}`}
                          </div>
                        </div>
                        <Button size="sm" onClick={() => setActivate(m)}>
                          Extend
                        </Button>
                      </div>
                      {/* No PT record at all = assigned before the gym sold PT: keeps their trainer */}
                      {!sellsPT(gym.plans) || ptActive(m) || (!m.ptUntil && m.trainerUid) ? (
                        <button className="mt-2 ml-12 text-[12px] text-cyan" onClick={() => setAssign(m)}>
                          {sellsPT(gym.plans) && m.ptUntil && `👤 PT until ${fmtDate(m.ptUntil)} · `}
                          {m.trainerName ? `📋 Trainer: ${m.trainerName} · change` : '+ Assign a trainer'}
                        </button>
                      ) : (
                        <div className="mt-2 ml-12 text-[12px] text-faint">{m.trainerName ? `PT ended · ${m.trainerName} no longer has access` : 'No personal training on their plan'}</div>
                      )}
                    </div>
                  )
                })}
              </Card>
            </>
          )}

          {ended.length > 0 && (
            <details className="text-[14px]">
              <summary className="text-dim cursor-pointer py-2">Past members ({ended.length})</summary>
              {ended.map((m) => (
                <div key={m.uid} className="flex items-center justify-between py-2 border-b border-line">
                  <span>{m.name}</span>
                  <button className="text-[12px] text-faint" onClick={() => declineMember(gym.id, m.uid).then(load)}>
                    Remove
                  </button>
                </div>
              ))}
            </details>
          )}

          {members.length === 0 && (
            <Card>
              <div className="text-[14px] text-dim">No members yet. Tell members to open REPD → Gym, find {gym.name} and tap “Join”.</div>
            </Card>
          )}
        </>
      )}

      {live && view === 'trainers' && trainers && (
        <>
          {trainerRequests.length > 0 && (
            <>
              <SectionTitle>Want to join as trainers</SectionTitle>
              {trainerRequests.map((t) => (
                <Card key={t.uid}>
                  <div className="flex items-center gap-3">
                    <Avatar name={t.name} photo={t.photo} />
                    <div className="flex-1 min-w-0 font-semibold truncate">{t.name}</div>
                  </div>
                  {t.bio && <div className="text-[13px] mt-2 text-dim">{t.bio}</div>}
                  <div className="flex gap-2 mt-3">
                    <Button
                      size="sm"
                      variant="primary"
                      className="flex-1"
                      onClick={async () => {
                        await approveTrainer(gym.id, t.uid)
                        toast(`${t.name} is now a trainer at ${gym.name}`)
                        load()
                      }}
                    >
                      Approve trainer
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await removeTrainer(gym.id, t.uid)
                        load()
                      }}
                    >
                      Decline
                    </Button>
                  </div>
                </Card>
              ))}
            </>
          )}
          <SectionTitle>Trainers</SectionTitle>
          {activeTrainers.length === 0 ? (
            <Card>
              <div className="text-[14px] text-dim">No trainers yet. Ask your trainers to install REPD, choose <b>“I’m a trainer”</b>, find {gym.name} and tap “I train here”. Then approve them here.</div>
            </Card>
          ) : (
            activeTrainers.map((t) => <TrainerRow key={t.uid} gym={gym} t={t} clients={clientsOf(t.uid)} onChanged={load} />)
          )}
          <p className="text-[12px] text-faint px-1">Assign trainers from the Members list. A trainer only sees a member’s data after the member agrees, and only the parts they choose to share.</p>
        </>
      )}

      <div className="pt-4 text-center">
        {confirmDelete ? (
          <div className="space-y-2">
            <p className="text-[13px] text-bad">Delete {gym.name}, its photos and all member records? This can’t be undone.</p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                block
                onClick={async () => {
                  await deleteGym(gym)
                  toast('Gym deleted')
                  onDeleted()
                }}
              >
                Delete permanently
              </Button>
              <Button block onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <button className="text-[12px] text-faint" onClick={() => setConfirmDelete(true)}>
            Delete this gym page
          </button>
        )}
      </div>

      {activate && (
        <ActivateSheet
          gym={gym}
          m={activate}
          onClose={() => setActivate(null)}
          onDone={() => {
            setActivate(null)
            load()
          }}
        />
      )}
      {assign && (
        <Sheet open onClose={() => setAssign(null)} title={`Trainer for ${assign.name}`}>
          <div className="space-y-2">
            {activeTrainers.length === 0 && <p className="text-[14px] text-dim">No approved trainers yet. Approve them in the Trainers tab first.</p>}
            {activeTrainers.map((t) => (
              <button
                key={t.uid}
                onClick={async () => {
                  await assignTrainer(gym.id, assign.uid, t)
                  toast(`${t.name} now trains ${assign.name}. ${assign.name} will be asked what to share.`)
                  setAssign(null)
                  load()
                }}
                className={cx('w-full flex items-center gap-3 px-4 h-14 rounded-2xl border text-left', assign.trainerUid === t.uid ? 'border-acid bg-acid/10' : 'border-line bg-surface-2')}
              >
                <Avatar name={t.name} photo={t.photo} />
                <span className="flex-1 font-medium">{t.name}</span>
                <span className="text-[12px] text-dim">{clientsOf(t.uid).length} clients</span>
              </button>
            ))}
            {assign.trainerUid && (
              <Button
                block
                variant="ghost"
                onClick={async () => {
                  await assignTrainer(gym.id, assign.uid, null)
                  toast('Trainer removed')
                  setAssign(null)
                  load()
                }}
              >
                No trainer
              </Button>
            )}
          </div>
        </Sheet>
      )}
    </div>
  )
}

function TrainerRow({ gym, t, clients, onChanged }: { gym: GymListing; t: Trainer; clients: GymMember[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  return (
    <Card>
      <button className="w-full flex items-center gap-3 text-left" onClick={() => setOpen(!open)}>
        <Avatar name={t.name} photo={t.photo} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{t.name}</div>
          <div className="text-[12px] text-dim">
            {clients.length} client{clients.length === 1 ? '' : 's'}
          </div>
        </div>
        <span className={cx('text-dim transition', open && 'rotate-90')}>›</span>
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          {t.bio && <div className="text-[13px] text-dim">{t.bio}</div>}
          {clients.length === 0 ? (
            <div className="text-[13px] text-faint">No clients yet. Assign members from the Members tab.</div>
          ) : (
            <div className="rounded-2xl border border-line overflow-hidden">
              {clients.map((c) => (
                <div key={c.uid} className="flex items-center gap-3 px-3 py-2.5 border-b border-line last:border-0">
                  <Avatar name={c.name} photo={c.photo} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] truncate">{c.name}</div>
                    <div className="text-[11px] text-dim">
                      {c.stats ? `${c.stats.workoutsThisMonth} workouts this month · ` : ''}
                      {c.plan} until {c.endDate ? fmtDate(c.endDate) : '—'}
                    </div>
                  </div>
                  <button
                    className="text-[12px] text-faint"
                    onClick={async () => {
                      await assignTrainer(gym.id, c.uid, null)
                      toast(`${c.name} unassigned`)
                      onChanged()
                    }}
                  >
                    Unassign
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="text-right">
            {confirm ? (
              <span className="text-[12px]">
                Remove {t.name}? Their clients are unassigned.{' '}
                <button
                  className="text-bad font-semibold ml-1"
                  onClick={async () => {
                    await removeTrainer(gym.id, t.uid)
                    toast('Trainer removed')
                    onChanged()
                  }}
                >
                  Remove
                </button>
                <button className="text-dim ml-3" onClick={() => setConfirm(false)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button className="text-[12px] text-faint" onClick={() => setConfirm(true)}>
                Remove trainer
              </button>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

function ActivateSheet({ gym, m, onClose, onDone }: { gym: GymListing; m: GymMember; onClose: () => void; onDone: () => void }) {
  const today = ymd()
  const extending = m.status === 'active' && m.endDate
  // Extensions continue from the current end date, unless it has already passed.
  const defaultStart = extending && m.endDate! >= today ? addDays(m.endDate!, 1) : today
  const plans = gym.plans.length ? gym.plans : [{ name: 'Monthly', months: 1, price: 0 }]
  const asked = m.request?.plan ? plans.findIndex((x) => x.name === m.request!.plan!.name && x.months === m.request!.plan!.months) : -1
  const [plan, setPlan] = useState(Math.max(0, asked))
  const [method, setMethod] = useState<PayMethod>(m.paidClaimAt ? 'upi' : 'upi')
  const [start, setStart] = useState(defaultStart)
  const [busy, setBusy] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const p = plans[plan]
  const end = planEndDate(start, p.months)
  return (
    <Sheet open onClose={onClose} title={`${extending ? 'Extend' : 'Activate'} ${m.name}`}>
      <div className="space-y-4">
        {m.paidClaimAt && (
          <Card className="!border-acid/40 text-[13px]">
            {m.name} says they paid{m.request?.plan ? ` ${money(gym.currency, m.request.plan.price)}` : ''}
            {m.payRef ? <> · UPI ref <b className="num">{m.payRef}</b></> : ''}. Check your UPI app / bank before confirming.
          </Card>
        )}
        <div className="space-y-2">
          {plans.map((x, i) => (
            <button key={i} onClick={() => setPlan(i)} className={cx('w-full flex items-center justify-between px-4 h-14 rounded-2xl border text-left', i === plan ? 'border-acid bg-acid/10' : 'border-line bg-surface-2')}>
              <span>
                <b>{x.name}</b>
                {x.name.toLowerCase() !== planLabel(x.months).toLowerCase() && <span className="text-dim text-[13px]"> · {planLabel(x.months)}</span>}
              </span>
              {x.price > 0 && <span className="num">{money(gym.currency, x.price)}</span>}
            </button>
          ))}
        </div>
        <div>
          <div className="text-[12px] font-medium text-dim mb-1.5 px-1">Paid by</div>
          <Segmented value={method} onChange={setMethod} options={[{ value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash / card at desk' }]} />
        </div>
        <Field label={extending ? 'Starts (day after current end)' : 'Starts'}>
          <input type="date" className={inputCls} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
        </Field>
        <Card>
          <div className="text-[13px] text-dim">Active until</div>
          <div className="font-display text-[22px] font-bold">{fmtDate(end, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</div>
          <div className="text-[12px] text-faint mt-1">After that they get 5 days to renew before gym features lock.</div>
        </Card>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await confirmPayment(gym, m, { name: p.name, months: p.months, price: p.price }, start, method)
              toast(`${m.name} is active until ${fmtDate(end)}`)
              onDone()
            } catch (e) {
              toast((e as Error).message)
              setBusy(false)
            }
          }}
        >
          Payment received{p.price > 0 ? ` · ${money(gym.currency, p.price)}` : ''}
        </Button>
        {m.status === 'active' &&
          (confirmEnd ? (
            <div className="space-y-2">
              <p className="text-[13px] text-bad text-center">End {m.name}’s membership today? Their gym features and trainer access stop right away.</p>
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  block
                  disabled={busy}
                  onClick={async () => {
                    await endMember(gym.id, m.uid)
                    toast('Membership ended')
                    onDone()
                  }}
                >
                  Yes, end it
                </Button>
                <Button block onClick={() => setConfirmEnd(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" block disabled={busy} onClick={() => setConfirmEnd(true)}>
              End membership now
            </Button>
          ))}
      </div>
    </Sheet>
  )
}

function Mini({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface border border-line py-3">
      <div className={cx('num text-[22px] font-bold', warn && 'text-warn')}>{value}</div>
      <div className="text-[9px] text-dim uppercase tracking-wider">{label}</div>
    </div>
  )
}

export function Avatar({ name, photo }: { name: string; photo: string | null }) {
  return photo ? <img src={photo} alt="" referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" /> : <div className="w-9 h-9 rounded-full bg-surface-2 border border-line flex items-center justify-center text-[13px] font-bold shrink-0">{name.slice(0, 1).toUpperCase()}</div>
}

/** One join/renewal request: trial → start it; paid plan → approve, then wait for payment, then confirm. */
function RequestCard({ gym, m, onActivate, onChanged }: { gym: GymListing; m: GymMember; onActivate: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const renewal = m.status === 'active'
  const r = m.request
  const run = (f: () => Promise<void>, msg: string) => async () => {
    setBusy(true)
    try {
      await f()
      toast(msg)
      onChanged()
    } catch (e) {
      toast((e as Error).message.includes('permission') ? 'Not allowed: they may have already used their free trial here.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Avatar name={m.name} photo={m.photo} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{m.name}</div>
          <div className="text-[12px] text-dim">
            {r?.plan?.addon ? 'Wants personal training' : renewal ? `Renewal · ends ${fmtDate(m.endDate!)}` : 'New member'} · {requestLabel(r, gym.currency)}
          </div>
        </div>
        {m.paidClaimAt ? <Badge>Paid?</Badge> : m.approved ? <Badge tone="cyan">Awaiting payment</Badge> : r?.kind === 'trial' ? <Badge tone="violet">Trial</Badge> : null}
      </div>
      {m.note && <div className="text-[13px] mt-2 px-3 py-2 rounded-xl bg-surface-2">“{m.note}”</div>}
      {m.paidClaimAt && (
        <div className="text-[13px] mt-2 px-3 py-2 rounded-xl bg-acid/10 border border-acid/30">
          Says they paid {r?.plan ? money(gym.currency, r.plan.price) : ''} by UPI{m.payRef ? ` · ref ${m.payRef}` : ''}. Check your UPI app, then confirm.
        </div>
      )}
      <div className="flex gap-2 mt-3 flex-wrap">
        {r?.kind === 'trial' && !renewal ? (
          <Button size="sm" variant="primary" className="flex-1" disabled={busy} onClick={run(() => startTrial(gym.id, m, r.days ?? gym.trialDays ?? 1), `${m.name}’s free trial started`)}>
            Start {r.days ?? gym.trialDays}-day free trial
          </Button>
        ) : !m.approved && r?.plan ? (
          <Button size="sm" variant="primary" className="flex-1" disabled={busy} onClick={run(() => approveRequest(gym.id, m.uid), `Approved. ${m.name} can now pay in the app`)}>
            Approve · {money(gym.currency, r.plan.price)}
          </Button>
        ) : (
          <Button size="sm" variant="primary" className="flex-1" disabled={busy} onClick={onActivate}>
            Payment received
          </Button>
        )}
        {m.approved && !m.paidClaimAt && (
          <Button size="sm" disabled={busy} onClick={onActivate}>
            Paid at desk
          </Button>
        )}
        {m.paidClaimAt && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={run(() => updateMember(gym.id, m.uid, { paidClaimAt: null, payRef: null }), 'Marked as not received')}>
            Not received
          </Button>
        )}
        {!renewal && !m.approved && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={run(() => declineMember(gym.id, m.uid), 'Declined')}>
            Decline
          </Button>
        )}
      </div>
    </Card>
  )
}
