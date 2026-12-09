import { useCallback, useEffect, useMemo, useState } from 'react'
import { addDays, fmtDate, weekStart, ymd } from '../../lib/dates'
import { NOTE_AREAS, SHARE_AREAS, clientData, deleteNote, memberNotes, sendNote, type ClientData, type NoteArea, type Share, type ShareArea, type TrainerNote } from '../../lib/coach'
import type { GymMember } from '../../lib/gymhub'
import { GOALS, computeTargets } from '../../lib/nutrition'
import { trainingDaysPerWeek } from '../../lib/programs'
import { personalRecords } from '../../lib/training'
import { Badge, Button, Card, Empty, SectionTitle, Sheet, Stat, cx, inputCls, toast } from '../../ui/kit'

/** Read-only view of one client: only the areas they chose to share. */
export function ClientView({ gymId, myName, member, share, onClose }: { gymId: string; myName: string; member: GymMember; share: Share | null; onClose: () => void }) {
  const [data, setData] = useState<ClientData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const areas = (Object.keys(SHARE_AREAS) as ShareArea[]).filter((a) => share?.areas.includes(a))
  const [tab, setTab] = useState<ShareArea | 'feedback'>(areas[0] ?? 'feedback')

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
        <div className="flex gap-1.5 overflow-x-auto -mx-5 px-5">
          {areas.map((a) => (
            <button key={a} onClick={() => setTab(a)} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border whitespace-nowrap', tab === a ? 'bg-white text-black border-white' : 'border-line text-dim')}>
              {SHARE_AREAS[a].icon} {SHARE_AREAS[a].label.replace('Progress photos', 'Photos')}
            </button>
          ))}
          <button onClick={() => setTab('feedback')} className={cx('h-9 px-3.5 rounded-full text-[13px] font-semibold border whitespace-nowrap', tab === 'feedback' ? 'bg-acid text-acid-ink border-acid' : 'border-acid/40 text-acid')}>
            💬 Feedback
          </button>
        </div>
        {tab === 'feedback' && <Feedback gymId={gymId} myName={myName} member={member} />}
        {tab !== 'feedback' && error && <Card className="text-warn text-[14px]">Couldn’t load: {error}. Their membership may have ended, or they stopped sharing.</Card>}
        {tab !== 'feedback' && share && !data && !error && <div className="text-center text-dim py-10">Loading…</div>}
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
    memberNotes(gymId, member.uid).then(setNotes).catch(() => setNotes([]))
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
      {notes && notes.length > 0 && <SectionTitle>Sent</SectionTitle>}
      {notes?.map((n) => (
        <Card key={n.id} className="!p-3">
          <div className="flex items-center justify-between text-[12px] text-dim">
            <span>
              {NOTE_AREAS[n.area]} · {new Date(n.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              {n.read ? ' · seen ✓' : ''}
            </span>
            <button className="text-faint" onClick={() => deleteNote(gymId, member.uid, n.id).then(load)}>
              Delete
            </button>
          </div>
          <div className="text-[14px] mt-1 whitespace-pre-line">{n.text}</div>
        </Card>
      ))}
    </div>
  )
}
