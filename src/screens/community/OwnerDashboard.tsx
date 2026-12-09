import { useEffect, useState } from 'react'
import { addDays, fmtDate, ymd } from '../../lib/dates'
import { activateMember, declineMember, deleteGym, endMember, getContact, gymMembers, membershipState, planEndDate, type GymListing, type GymMember } from '../../lib/gymhub'
import { Badge, Button, Card, Field, SectionTitle, Sheet, cx, inputCls, toast } from '../../ui/kit'
import { money, planLabel } from './GymPage'

/** Gym owner: page status, join requests, members and expiry dates. */
export function OwnerDashboard({ gym, onClose, onEdit, onChanged }: { gym: GymListing; onClose: () => void; onEdit: () => void; onChanged: () => void }) {
  const [members, setMembers] = useState<GymMember[] | null>(null)
  const [phone, setPhone] = useState('')
  const [activate, setActivate] = useState<GymMember | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const today = ymd()

  const load = () => gymMembers(gym.id).then(setMembers).catch(() => setMembers([]))
  useEffect(() => {
    if (gym.status === 'verified') load()
    getContact(gym.id).then((c) => c && setPhone(c.ownerPhone))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gym.id])

  const requests = members?.filter((m) => m.status === 'requested') ?? []
  const renewals = members?.filter((m) => m.status === 'active' && m.renewRequested) ?? []
  const active = (members?.filter((m) => m.status === 'active') ?? []).sort((a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? ''))
  const ended = members?.filter((m) => m.status === 'ended') ?? []
  const expiringSoon = active.filter((m) => {
    const s = membershipState(m, today)
    return (s.kind === 'active' && s.daysLeft <= 7) || s.kind !== 'active'
  }).length

  return (
    <Sheet open onClose={onClose} title={gym.name} full>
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
        {gym.status === 'verified' && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Mini label="Active" value={active.length} />
            <Mini label="Requests" value={requests.length + renewals.length} warn={requests.length + renewals.length > 0} />
            <Mini label="Expiring" value={expiringSoon} warn={expiringSoon > 0} />
          </div>
        )}

        <div className="flex gap-2">
          <Button block onClick={onEdit}>
            ✏️ Edit page
          </Button>
          {gym.status === 'verified' && (
            <Button block onClick={load}>
              ↻ Refresh
            </Button>
          )}
        </div>

        {gym.status === 'verified' && members === null && <div className="text-center text-dim py-6">Loading members…</div>}

        {(requests.length > 0 || renewals.length > 0) && (
          <>
            <SectionTitle>Requests</SectionTitle>
            {[...requests, ...renewals].map((m) => (
              <Card key={m.uid}>
                <div className="flex items-center gap-3">
                  <Avatar m={m} />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{m.name}</div>
                    <div className="text-[12px] text-dim">{m.status === 'active' ? `Wants to renew · ends ${fmtDate(m.endDate!)}` : 'Wants to join'}</div>
                  </div>
                </div>
                {m.note && <div className="text-[13px] mt-2 px-3 py-2 rounded-xl bg-surface-2">“{m.note}”</div>}
                <div className="flex gap-2 mt-3">
                  <Button size="sm" variant="primary" className="flex-1" onClick={() => setActivate(m)}>
                    {m.status === 'active' ? 'Extend' : 'Approve'}
                  </Button>
                  {m.status === 'requested' && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await declineMember(gym.id, m.uid)
                        toast('Declined')
                        load()
                      }}
                    >
                      Decline
                    </Button>
                  )}
                </div>
              </Card>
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
                  <div key={m.uid} className="flex items-center gap-3 px-4 py-3 border-b border-line last:border-0">
                    <Avatar m={m} />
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

        {gym.status === 'verified' && members?.length === 0 && (
          <Card>
            <div className="text-[14px] text-dim">No members yet. Tell members to open REPD → Community → Gyms, find {gym.name} and tap “I’m a member”.</div>
          </Card>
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
                    onChanged()
                    onClose()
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
    </Sheet>
  )
}

function ActivateSheet({ gym, m, onClose, onDone }: { gym: GymListing; m: GymMember; onClose: () => void; onDone: () => void }) {
  const today = ymd()
  const extending = m.status === 'active' && m.endDate
  // Extensions continue from the current end date, unless it has already passed.
  const defaultStart = extending && m.endDate! >= today ? addDays(m.endDate!, 1) : today
  const plans = gym.plans.length ? gym.plans : [{ name: 'Monthly', months: 1, price: 0 }]
  const [plan, setPlan] = useState(0)
  const [start, setStart] = useState(defaultStart)
  const [busy, setBusy] = useState(false)
  const p = plans[plan]
  const end = planEndDate(start, p.months)
  return (
    <Sheet open onClose={onClose} title={`${extending ? 'Extend' : 'Approve'} ${m.name}`}>
      <div className="space-y-4">
        <div className="space-y-2">
          {plans.map((x, i) => (
            <button key={i} onClick={() => setPlan(i)} className={cx('w-full flex items-center justify-between px-4 h-14 rounded-2xl border text-left', i === plan ? 'border-acid bg-acid/10' : 'border-line bg-surface-2')}>
              <span>
                <b>{x.name}</b> <span className="text-dim text-[13px]">· {planLabel(x.months)}</span>
              </span>
              {x.price > 0 && <span className="num">{money(gym.currency, x.price)}</span>}
            </button>
          ))}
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
              await activateMember(gym.id, m, p, start)
              toast(`${m.name} is active until ${fmtDate(end)}`)
              onDone()
            } catch (e) {
              toast((e as Error).message)
              setBusy(false)
            }
          }}
        >
          Confirm (payment received)
        </Button>
        {m.status === 'active' && (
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
            End membership now
          </Button>
        )}
      </div>
    </Sheet>
  )
}

function Mini({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface border border-line py-3">
      <div className={cx('num text-[22px] font-bold', warn && 'text-warn')}>{value}</div>
      <div className="text-[10px] text-dim uppercase tracking-wider">{label}</div>
    </div>
  )
}

function Avatar({ m }: { m: GymMember }) {
  return m.photo ? <img src={m.photo} alt="" referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" /> : <div className="w-9 h-9 rounded-full bg-surface-2 border border-line flex items-center justify-center text-[13px] font-bold shrink-0">{m.name.slice(0, 1).toUpperCase()}</div>
}
