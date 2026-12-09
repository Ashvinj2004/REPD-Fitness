import { useCallback, useEffect, useMemo, useState } from 'react'
import { addDays, fmtDate, weekStart, ymd } from '../../lib/dates'
import { NOTE_AREAS, SHARE_AREAS, clientData, deleteNote, getCoaching, markNotesRead, memberNotes, publishCoaching, sendNote, type ClientData, type Coaching, type NoteArea, type Share, type ShareArea, type TrainerNote } from '../../lib/coach'
import type { MacroTargets, Program } from '../../lib/db'
import { ProgramEditor } from '../workout/ProgramEditor'
import type { GymMember } from '../../lib/gymhub'
import { GOALS, computeTargets } from '../../lib/nutrition'
import { trainingDaysPerWeek } from '../../lib/programs'
import { personalRecords } from '../../lib/training'
import { Badge, Button, Card, Empty, Field, NumInput, SectionTitle, Sheet, Stat, cx, inputCls, toast } from '../../ui/kit'

/** Read-only view of one client: only the areas they chose to share. */
export function ClientView({ gymId, myName, member, share, onClose }: { gymId: string; myName: string; member: GymMember; share: Share | null; onClose: () => void }) {
  const [data, setData] = useState<ClientData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const areas = (Object.keys(SHARE_AREAS) as ShareArea[]).filter((a) => share?.areas.includes(a))
  const [tab, setTab] = useState<ShareArea | 'feedback' | 'coach'>(areas[0] ?? 'feedback')

  useEffect(() => {
    if (!share) return
    clientData(member.uid, share.tables)
      .then(setData)
      .catch((e) => setError((e as Error).message))
  }, [member.uid, share])

  const p = data?.profile
  return (
    <Sheet open onClose={onClose} title={member.name} full>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5 items-center">
          {member.plan && <Badge tone="dim">{member.plan}</Badge>}
          {member.endDate && <span className="text-[12px] text-dim">member until {fmtDate(member.endDate)}</span>}
        </div>
        {p && (
          <Card className="!p-3">
            <div className="text-[13px]">
              {GOALS[p.goal]?.emoji} <b>{GOALS[p.goal]?.label}</b> · {p.age} y · {p.heightCm} cm · {p.weightKg} kg · {p.experience}
            </div>
          </Card>
        )}
        {member.stats && (
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Workouts this month" value={member.stats.workoutsThisMonth} />
            <Stat label="Week streak" value={member.stats.streakWeeks} unit="wk" />
          </div>
        )}
        {!share && (
          <Card className="!border-warn/30">
            <div className="font-semibold">Waiting for {member.name} to share</div>
            <p className="text-[13px] text-dim mt-1">They’ve been asked to choose what you can see (training, food, body, photos). Their data appears here once they agree. You can already send them feedback below.</p>
          </Card>
        )}
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5 pt-1 pb-5 -mb-3">
          {areas.map((a) => (
            <button key={a} onClick={() => setTab(a)} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border whitespace-nowrap', tab === a ? 'bg-white text-black border-white' : 'border-line text-dim')}>
              {SHARE_AREAS[a].icon} {SHARE_AREAS[a].label.replace('Progress photos', 'Photos')}
            </button>
          ))}
          <button onClick={() => setTab('coach')} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border whitespace-nowrap', tab === 'coach' ? 'bg-acid text-acid-ink border-acid' : 'border-acid/40 text-acid')}>
            ✏️ Coach
          </button>
          <button onClick={() => setTab('feedback')} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border whitespace-nowrap', tab === 'feedback' ? 'bg-acid text-acid-ink border-acid' : 'border-acid/40 text-acid')}>
            💬 Messages
          </button>
        </div>
        {tab === 'feedback' && <Feedback gymId={gymId} myName={myName} member={member} />}
        {tab === 'coach' && <CoachTools gymId={gymId} myName={myName} member={member} data={data} sharedTraining={!!share?.areas.includes('training')} />}
        {tab !== 'feedback' && tab !== 'coach' && error && <Card className="text-warn text-[14px]">Couldn’t load: {error}. Their membership may have ended, or they stopped sharing.</Card>}
        {tab !== 'feedback' && tab !== 'coach' && share && !data && !error && <div className="text-center text-dim py-10">Loading…</div>}
        {data && tab === 'training' && <Training d={data} />}
        {data && tab === 'food' && <Food d={data} />}
        {data && tab === 'body' && <Body d={data} />}
        {data && tab === 'photos' && <Photos d={data} />}
        {tab !== 'feedback' && share && <p className="text-[11px] text-faint text-center">Read-only · last 6 weeks · {member.name} controls what you see and can stop sharing any time.</p>}
      </div>
    </Sheet>
  )
}

function Training({ d }: { d: ClientData }) {
  const today = ymd()
  const ws = weekStart(today)
  const done = d.workouts.filter((w) => w.kind === 'workout').sort((a, b) => b.date.localeCompare(a.date) || b.finishedAt - a.finishedAt)
  const thisWeek = done.filter((w) => w.date >= ws).length
  const last4 = done.filter((w) => w.date >= addDays(today, -28)).length
  const planDays = d.program ? trainingDaysPerWeek(d.program.days) : null
  const cardioWeek = d.cardio.filter((c) => c.date >= addDays(today, -6)).reduce((a, c) => a + c.minutes, 0)
  const prs = personalRecords(done, d.prs).slice(0, 6)
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="This week" value={thisWeek} unit={planDays ? `/ ${planDays}` : ''} />
        <Stat label="Last 4 wks" value={last4} unit={planDays ? `/ ${planDays * 4}` : ''} />
        <Stat label="Cardio 7d" value={cardioWeek} unit="min" />
      </div>
      {d.program && <div className="text-[13px] text-dim px-1">Plan: <b className="text-white">{d.program.name}</b> · {d.program.days.map((x) => (x.rest ? 'Rest' : x.name)).join(' · ')}</div>}
      <SectionTitle>Recent workouts</SectionTitle>
      {done.length === 0 && (
        <Card>
          <Empty icon="🏋️" title="No workouts in the last 6 weeks" />
        </Card>
      )}
      {done.slice(0, 12).map((w) => (
        <Card key={w.id}>
          <div className="flex items-center justify-between">
            <div className="font-semibold">{w.dayName}</div>
            <div className="text-[12px] text-dim">
              {fmtDate(w.date, { weekday: 'short', day: 'numeric', month: 'short' })}
              {w.partial && ' · partial'}
              {w.deload && ' · deload'}
            </div>
          </div>
          <div className="mt-2 space-y-1">
            {w.exercises.map((e) => {
              const sets = e.sets.filter((s) => s.done && s.reps)
              const best = [...sets].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0]
              return (
                <div key={e.exId} className="flex justify-between text-[13px]">
                  <span className={cx('truncate', !sets.length && 'text-faint line-through')}>
                    {e.name}
                    {w.progressed.includes(e.exId) && <span className="text-acid"> ↑</span>}
                  </span>
                  <span className="num text-dim shrink-0 ml-2">
                    {sets.length ? `${sets.length}× · best ${best.weight ?? 'BW'}${best.weight ? ' kg' : ''} × ${best.reps}` : 'skipped'}
                  </span>
                </div>
              )
            })}
          </div>
          {w.note && <div className="text-[12px] text-dim mt-2">“{w.note}”</div>}
        </Card>
      ))}
      {prs.length > 0 && (
        <>
          <SectionTitle>Best lifts (est. 1RM)</SectionTitle>
          <Card className="!p-0 overflow-hidden">
            {prs.map((p) => (
              <div key={p.name} className="flex justify-between px-4 py-2.5 border-b border-line last:border-0 text-[14px]">
                <span className="truncate">{p.name}</span>
                <span className="num">
                  {p.weight} × {p.reps} <span className="text-dim">· {Math.round(p.e1rm)} kg</span>
                </span>
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  )
}

function Food({ d }: { d: ClientData }) {
  const today = ymd()
  const targets = useMemo(() => {
    if (!d.profile) return null
    const scan = [...d.scans].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
    return computeTargets(d.profile, scan, d.program ? trainingDaysPerWeek(d.program.days) : 4)
  }, [d])
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, -i))
  const byDay = days.map((day) => {
    const f = d.foods.filter((x) => x.date === day)
    const water = d.daily.find((x) => x.id === day)?.waterMl ?? 0
    return { day, n: f.length, kcal: Math.round(f.reduce((a, x) => a + x.kcal, 0)), protein: Math.round(f.reduce((a, x) => a + x.protein, 0)), water }
  })
  const logged = byDay.filter((x) => x.n > 0)
  const avg = (k: 'kcal' | 'protein') => (logged.length ? Math.round(logged.reduce((a, x) => a + x[k], 0) / logged.length) : 0)
  const todays = d.foods.filter((x) => x.date === today).sort((a, b) => a.at - b.at)
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Avg kcal" value={avg('kcal')} sub={targets ? `target ${targets.training.kcal}` : undefined} />
        <Stat label="Avg protein" value={avg('protein')} unit="g" sub={targets ? `target ${targets.training.protein}g` : undefined} />
        <Stat label="Days logged" value={logged.length} unit="/ 7" />
      </div>
      {targets && <p className="text-[12px] text-faint px-1">Their targets: {targets.training.kcal} kcal on training days, {targets.rest.kcal} on rest days, {targets.training.protein} g protein.</p>}
      <SectionTitle>Last 7 days</SectionTitle>
      <Card className="!p-0 overflow-hidden">
        {byDay.map((x) => (
          <div key={x.day} className="flex items-center justify-between px-4 py-2.5 border-b border-line last:border-0 text-[14px]">
            <span className={cx(x.day === today && 'text-acid')}>{x.day === today ? 'Today' : fmtDate(x.day, { weekday: 'short', day: 'numeric' })}</span>
            {x.n ? (
              <span className="num">
                {x.kcal} kcal · <span className="text-dim">{x.protein} g P</span>
                {x.water > 0 && <span className="text-faint"> · {(x.water / 1000).toFixed(1)} L</span>}
              </span>
            ) : (
              <span className="text-faint">not logged</span>
            )}
          </div>
        ))}
      </Card>
      {todays.length > 0 && (
        <>
          <SectionTitle>Today’s food</SectionTitle>
          <Card className="!p-0 overflow-hidden">
            {todays.map((f) => (
              <div key={f.id} className="flex justify-between px-4 py-2 border-b border-line last:border-0 text-[13px]">
                <span className="truncate">
                  <span className="text-faint capitalize">{f.meal} · </span>
                  {f.label}
                </span>
                <span className="num shrink-0 ml-2">
                  {Math.round(f.kcal)} · {Math.round(f.protein)}P
                </span>
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  )
}

function Body({ d }: { d: ClientData }) {
  const weights = d.daily.filter((x) => x.weightKg).sort((a, b) => b.id.localeCompare(a.id))
  const today = ymd()
  const avgIn = (from: number, to: number) => {
    const w = weights.filter((x) => x.id > addDays(today, -to) && x.id <= addDays(today, -from)).map((x) => x.weightKg!)
    return w.length ? Math.round((w.reduce((a, b) => a + b, 0) / w.length) * 10) / 10 : null
  }
  const now = avgIn(0, 7)
  const prev = avgIn(7, 14)
  const waist = d.daily.filter((x) => x.waistCm).sort((a, b) => b.id.localeCompare(a.id))[0]
  const scan = [...d.scans].sort((a, b) => b.date.localeCompare(a.date))[0]
  const steps = d.daily.filter((x) => x.steps && x.id > addDays(today, -7))
  return (
    <>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="7-day avg" value={now ?? '—'} unit={now ? 'kg' : ''} />
        <Stat label="vs last wk" value={now && prev ? `${now - prev > 0 ? '+' : ''}${(now - prev).toFixed(1)}` : '—'} unit={now && prev ? 'kg' : ''} />
        <Stat label="Steps/day" value={steps.length ? Math.round(steps.reduce((a, x) => a + (x.steps ?? 0), 0) / steps.length).toLocaleString() : '—'} />
      </div>
      {waist && <div className="text-[13px] text-dim px-1">Waist: <b className="text-white">{waist.waistCm} cm</b> ({fmtDate(waist.id)})</div>}
      {scan && (
        <Card>
          <div className="text-[12px] text-dim">Latest body scan · {fmtDate(scan.date, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
          <div className="text-[14px] mt-1 num">
            {scan.weightKg} kg{scan.bodyFatPct ? ` · ${scan.bodyFatPct}% fat` : ''}
            {scan.smmKg ? ` · ${scan.smmKg} kg muscle` : ''}
          </div>
        </Card>
      )}
      <SectionTitle>Weigh-ins</SectionTitle>
      {weights.length === 0 ? (
        <Card>
          <Empty icon="⚖️" title="No weigh-ins in the last 6 weeks" />
        </Card>
      ) : (
        <Card className="!p-0 overflow-hidden">
          {weights.slice(0, 21).map((x) => (
            <div key={x.id} className="flex justify-between px-4 py-2 border-b border-line last:border-0 text-[14px]">
              <span>{fmtDate(x.id, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <span className="num">{x.weightKg} kg</span>
            </div>
          ))}
        </Card>
      )}
    </>
  )
}

function Photos({ d }: { d: ClientData }) {
  const photos = [...d.photos].sort((a, b) => b.date.localeCompare(a.date))
  if (!photos.length)
    return (
      <Card>
        <Empty icon="📸" title="No progress photos yet" />
      </Card>
    )
  return (
    <div className="grid grid-cols-2 gap-2">
      {photos.map((p) => (
        <div key={p.id}>
          <img src={p.dataUrl} alt="" className="w-full aspect-[3/4] object-cover rounded-2xl" />
          <div className="text-[11px] text-dim mt-1 capitalize">
            {fmtDate(p.date)} · {p.pose}
          </div>
        </div>
      ))}
    </div>
  )
}

function Feedback({ gymId, myName, member }: { gymId: string; myName: string; member: GymMember }) {
  const [notes, setNotes] = useState<TrainerNote[] | null>(null)
  const [text, setText] = useState('')
  const [area, setArea] = useState<NoteArea>('general')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    memberNotes(gymId, member.uid)
      .then((n) => {
        setNotes(n)
        markNotesRead(gymId, n, member.uid).catch(() => {})
      })
      .catch(() => setNotes([]))
  }, [gymId, member.uid])
  useEffect(load, [load])
  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <div className="flex gap-1.5 flex-wrap">
          {(Object.keys(NOTE_AREAS) as NoteArea[]).map((a) => (
            <button key={a} onClick={() => setArea(a)} className={cx('h-8 px-3 rounded-full text-[12px] border', area === a ? 'bg-white text-black border-white font-semibold' : 'border-line text-dim')}>
              {NOTE_AREAS[a]}
            </button>
          ))}
        </div>
        <textarea className={cx(inputCls, 'h-28 py-3 text-[15px]')} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder={`Feedback for ${member.name}: what went well, what to change next session…`} />
        <Button
          variant="primary"
          block
          disabled={busy || !text.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              await sendNote(gymId, member.uid, myName || 'Your trainer', text, area)
              setText('')
              toast(`Sent to ${member.name} ✓`)
              load()
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          Send feedback
        </Button>
      </Card>
      {notes && notes.length > 0 && <SectionTitle>Conversation</SectionTitle>}
      {notes?.map((n) => {
        const fromClient = n.fromUid === member.uid
        return (
        <Card key={n.id} className={cx('!p-3', fromClient ? 'mr-8 !border-cyan/30' : 'ml-8')}>
          <div className="flex items-center justify-between text-[12px] text-dim">
            <span>
              {fromClient ? `${member.name} replied` : NOTE_AREAS[n.area]} · {new Date(n.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              {!fromClient && n.read ? ' · seen ✓' : ''}
            </span>
            {!fromClient && (
              <button className="text-faint" onClick={() => deleteNote(gymId, member.uid, n.id).then(load)}>
                Delete
              </button>
            )}
          </div>
          <div className="text-[14px] mt-1 whitespace-pre-line">{n.text}</div>
        </Card>
        )
      })}
    </div>
  )
}

/** Trainer edits: the client's plan and calorie/macro targets, sent as an update the client applies. */
function CoachTools({ gymId, myName, member, data, sharedTraining }: { gymId: string; myName: string; member: GymMember; data: ClientData | null; sharedTraining: boolean }) {
  const [c, setC] = useState<Coaching | null | undefined>(undefined)
  const [editPlan, setEditPlan] = useState(false)
  const [editTargets, setEditTargets] = useState(false)
  const load = useCallback(() => {
    getCoaching(gymId, member.uid).then(setC).catch(() => setC(null))
  }, [gymId, member.uid])
  useEffect(load, [load])

  const program: Program | null = c?.program
    ? { id: 'me', updatedAt: 0, split: 'custom', name: c.programName ?? 'Plan', source: 'user', days: c.program }
    : (data?.program ?? null)
  const computed = useMemo(() => {
    if (!data?.profile) return null
    const scan = [...data.scans].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
    return computeTargets(data.profile, scan, data.program ? trainingDaysPerWeek(data.program.days) : 4)
  }, [data])
  const targets = c?.targets ?? (data?.profile?.overrideTraining && data.profile.overrideRest ? { training: data.profile.overrideTraining, rest: data.profile.overrideRest } : computed ? { training: computed.training, rest: computed.rest } : null)

  if (c === undefined) return <div className="text-center text-dim py-6">Loading…</div>
  return (
    <div className="space-y-3">
      {c && (
        <Card className={cx('!p-3', c.appliedAt ? '!border-acid/30' : '!border-warn/30')}>
          <div className="text-[13px]">
            Last update {fmtDate(c.updatedAt, { day: 'numeric', month: 'short' })}:{' '}
            {[c.program && 'plan', c.targets && 'calorie targets'].filter(Boolean).join(' + ')} ·{' '}
            <b className={c.appliedAt ? 'text-acid' : c.dismissedAt ? 'text-bad' : 'text-warn'}>{c.appliedAt ? `applied by ${member.name} ✓` : c.dismissedAt ? `${member.name} kept their own` : `waiting for ${member.name}`}</b>
          </div>
        </Card>
      )}
      <Card className="space-y-2">
        <div className="font-semibold">🏋️ Training plan</div>
        <p className="text-[13px] text-dim">{program ? `${program.name}: ${program.days.map((d) => (d.rest ? 'Rest' : d.name)).join(' · ')}` : 'Ask them to share Training so you can start from their current plan.'}</p>
        <Button block disabled={!program} onClick={() => setEditPlan(true)}>
          ✏️ Edit {member.name}’s plan
        </Button>
        {!sharedTraining && program && <p className="text-[12px] text-faint">They don’t share Training, so you won’t see how the sessions go.</p>}
      </Card>
      <Card className="space-y-2">
        <div className="font-semibold">🍽️ Calorie & macro targets</div>
        <p className="text-[13px] text-dim num">
          {targets ? `Training days ${targets.training.kcal} kcal · ${targets.training.protein} g protein · Rest days ${targets.rest.kcal} kcal` : 'Not available yet.'}
        </p>
        <Button block disabled={!targets} onClick={() => setEditTargets(true)}>
          ✏️ Set {member.name}’s targets
        </Button>
      </Card>
      <p className="text-[12px] text-faint px-1">{member.name} gets your update in REPD and applies it (or has it applied automatically if they allow that). You can’t change their logs.</p>

      {editPlan && program && data?.profile && (
        <ProgramEditor
          program={program}
          profile={data.profile}
          title={`${member.name}’s plan`}
          saveLabel={`Send to ${member.name}`}
          onClose={() => setEditPlan(false)}
          onSave={async (days) => {
            await publishCoaching(gymId, member.uid, myName, { program: days, programName: program.name.startsWith('Plan from') ? program.name : `Plan from ${myName || 'your trainer'}` })
            toast(`Plan sent to ${member.name} ✓`)
            load()
          }}
        />
      )}
      {editPlan && program && !data?.profile && <Sheet open onClose={() => setEditPlan(false)} title="Plan">{<p className="text-dim text-[14px]">Loading their profile…</p>}</Sheet>}
      {editTargets && targets && (
        <TargetsSheet
          name={member.name}
          value={targets}
          onClose={() => setEditTargets(false)}
          onSave={async (t, note) => {
            await publishCoaching(gymId, member.uid, myName, { targets: t, note })
            toast(`Targets sent to ${member.name} ✓`)
            setEditTargets(false)
            load()
          }}
        />
      )}
    </div>
  )
}

function TargetsSheet({ name, value, onClose, onSave }: { name: string; value: { training: MacroTargets; rest: MacroTargets }; onClose: () => void; onSave: (t: { training: MacroTargets; rest: MacroTargets }, note: string) => Promise<void> }) {
  const [t, setT] = useState(structuredClone(value))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const row = (k: 'training' | 'rest', label: string) => (
    <div>
      <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim mb-2">{label}</div>
      <div className="grid grid-cols-4 gap-2">
        {(['kcal', 'protein', 'carbs', 'fat'] as const).map((f) => (
          <Field key={f} label={f === 'kcal' ? 'kcal' : `${f} g`}>
            <NumInput value={t[k][f]} onChange={(v) => setT({ ...t, [k]: { ...t[k], [f]: Math.max(0, Math.round(v ?? 0)) } })} />
          </Field>
        ))}
      </div>
    </div>
  )
  const mkcal = (m: MacroTargets) => m.protein * 4 + m.carbs * 4 + m.fat * 9
  return (
    <Sheet open onClose={onClose} title={`${name}’s targets`}>
      <div className="space-y-4">
        {row('training', 'Training days')}
        {row('rest', 'Rest days')}
        {(Math.abs(mkcal(t.training) - t.training.kcal) > 80 || Math.abs(mkcal(t.rest) - t.rest.kcal) > 80) && <p className="text-[12px] text-warn">Macros add up to {mkcal(t.training)} / {mkcal(t.rest)} kcal, which doesn’t match the calorie targets.</p>}
        <Field label="Note (optional)">
          <input className={inputCls} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. small deficit for 4 weeks, keep protein high" />
        </Field>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={busy || t.training.kcal < 1000 || t.rest.kcal < 1000}
          onClick={async () => {
            setBusy(true)
            try {
              await onSave(t, note)
            } finally {
              setBusy(false)
            }
          }}
        >
          Send to {name}
        </Button>
      </div>
    </Sheet>
  )
}
