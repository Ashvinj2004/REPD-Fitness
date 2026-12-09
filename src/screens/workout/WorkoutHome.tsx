import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import type { ExerciseDef, ExLog, Profile, Program, Workout } from '../../lib/db'
import { kvGet, kvSet, patch } from '../../lib/db'
import { addDays, daysBetween, fmtDate, weekStart } from '../../lib/dates'
import { repLabel, restLabel } from '../../lib/programs'
import { WEEKDAYS, dayIndexForDate, deloadDue, suggest, weekdayIndex } from '../../lib/training'
import { useScans, useToday } from '../../lib/hooks'
import { Badge, Button, Card, Chip, Screen, SectionTitle, cx } from '../../ui/kit'
import { ActiveWorkout, type Draft } from './ActiveWorkout'
import { ProgramEditor } from './ProgramEditor'
import { CardioCard } from './CardioCard'

export function WorkoutHome({ profile, program, workouts }: { profile: Profile; program: Program; workouts: Workout[] }) {
  const today = useToday()
  const scans = useScans()
  const draft = useLiveQuery(() => kvGet<Draft>('activeWorkout'), [], undefined)
  const [picked, setPicked] = useState<string | null>(null) // a date this week; null = today
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(true)

  // Plan days follow the calendar: day 1 = Monday. The tab always opens on today's workout.
  const ws0 = weekStart(today)
  const selDate = picked ?? today
  const isToday = selDate === today
  const idx = dayIndexForDate(program, profile.cycleStart, selDate)
  const day = program.days[idx]
  const selWeekday = WEEKDAYS[weekdayIndex(selDate)]
  const chips = useRef<HTMLDivElement>(null)
  // Keep today's (or the picked) weekday chip in view.
  useEffect(() => {
    const el = chips.current?.children[weekdayIndex(selDate)] as HTMLElement | undefined
    el?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [selDate, open])
  const dl = deloadDue(profile, today)
  const lastScan = scans[scans.length - 1]
  const rescanDue = lastScan ? daysBetween(lastScan.date, today) >= profile.rescanEveryWeeks * 7 : daysBetween(profile.cycleStart, today) >= 14
  const ws = weekStart(today)
  const thisWeek = workouts.filter((w) => w.kind === 'workout' && w.date >= ws)
  const planned = program.days.filter((d) => !d.rest).length

  if (draft && open) return <ActiveWorkout draft={draft} profile={profile} history={workouts} onMinimize={() => setOpen(false)} />

  async function start() {
    if (!day) return
    const deload = dl.active
    const exercises: ExLog[] = day.exercises.map((ex) => {
      const s = suggest(ex, workouts, profile, deload)
      return {
        exId: ex.id,
        name: ex.name,
        compound: ex.compound,
        bodyweight: ex.bodyweight,
        repMin: ex.repMin,
        repMax: ex.repMax,
        targetSets: s.reps.length,
        restSec: ex.restSec,
        note: '',
        sets: s.reps.map((r) => ({ weight: s.weight, reps: r, done: false })),
      }
    })
    const d: Draft = { dayId: day.id, dayIndex: idx, dayName: day.name, startedAt: Date.now(), deload, exercises, meta: Object.fromEntries(day.exercises.map((ex) => [ex.id, suggestMeta(ex)])) }
    await kvSet('activeWorkout', d)
    setOpen(true)
    setPicked(null)
  }

  function suggestMeta(ex: ExerciseDef) {
    const s = suggest(ex, workouts, profile, dl.active)
    return { addWeight: s.addWeight, lowerWeight: s.lowerWeight, firstTime: s.firstTime, estimated: s.estimated, bodyweight: !!ex.bodyweight, last: s.lastSummary, notes: ex.notes }
  }

  return (
    <Screen
      kicker={fmtDate(today, { weekday: 'long', day: 'numeric', month: 'short' })}
      title="Workout"
      right={
        <Button size="sm" onClick={() => setEditing(true)}>
          Edit plan
        </Button>
      }
    >
      {draft && !open && (
        <Card glow onClick={() => setOpen(true)}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">In progress</div>
              <div className="font-display text-[20px] font-bold">{draft.dayName}</div>
            </div>
            <span className="text-acid font-semibold">Resume →</span>
          </div>
        </Card>
      )}

      {dl.active && <Banner tone="violet" title="Deload week" text={`Same exercises, about half the sets, same weights. Ends ${fmtDate(profile.deloadUntil!)}.`} />}
      {dl.due && (
        <Banner
          tone="violet"
          title={`Deload due · week ${dl.weeksIn}`}
          text="Every 6–8 weeks, a lighter week lets fatigue drop so you come back stronger."
          action={
            <Button size="sm" onClick={() => patch<Profile>('profile', 'me', { deloadUntil: addDays(today, 6), lastDeloadAt: today })}>
              Start deload
            </Button>
          }
          secondary={
            <Button size="sm" variant="ghost" onClick={() => patch<Profile>('profile', 'me', { lastDeloadAt: addDays(today, -7 * (profile.deloadEveryWeeks - 1)) })}>
              Next week
            </Button>
          }
        />
      )}
      {rescanDue && <Banner tone="cyan" title="Time for a rescan" text={lastScan ? `Last body scan was ${fmtDate(lastScan.date)}. Rescan on a rest day or before training, same time of day.` : 'Add a body-composition scan in Progress to sharpen your calorie targets.'} />}

      <div ref={chips} className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 pt-1 pb-5 -mb-2">
        {WEEKDAYS.map((wd, i) => {
          const date = addDays(ws0, i)
          const d = program.days[dayIndexForDate(program, profile.cycleStart, date)]
          return (
            <Chip key={wd} active={date === selDate} onClick={() => setPicked(date === today ? null : date)}>
              {date === today && <span className="w-1.5 h-1.5 rounded-full bg-acid mr-1.5 inline-block align-middle" />}
              <span className="font-semibold">{wd.slice(0, 3)}</span>
              <span className="opacity-70"> · {d?.rest ? 'Rest' : d?.name}</span>
            </Chip>
          )
        })}
      </div>

      {day ? (
        day.rest ? (
          <Card className="!p-6" hero>
            <div className="text-[11px] font-bold tracking-[0.14em] uppercase text-accent">{isToday ? `Today · ${selWeekday}` : selWeekday}</div>
            <div className="font-display text-[36px] font-bold mt-1">Rest day 🧘</div>
            <p className="text-dim mt-2 text-[15px]">Recovery is where you grow. Get your easy cardio or steps in below, sleep 7–9 h, hit your protein.</p>
          </Card>
        ) : (
          <Card className="!p-0 overflow-hidden" hero={isToday}>
            <div className="p-5 pb-4">
              <div className="flex items-center gap-2">
                <span className={cx('text-[11px] font-bold tracking-[0.14em] uppercase', isToday ? 'text-accent' : 'text-dim')}>{isToday ? `Today · ${selWeekday}` : selWeekday}</span>
                {dl.active && <Badge tone="violet">Deload</Badge>}
              </div>
              <div className="font-display text-[38px] leading-tight font-bold">{day.name}</div>
              <div className="text-dim text-[14px] mt-1">
                {day.exercises.length} exercises · {day.exercises.reduce((a, e) => a + (dl.active ? Math.ceil(e.sets / 2) : e.sets), 0)} sets
              </div>
            </div>
            <div className="divide-y divide-line border-t border-line">
              {day.exercises.map((ex) => {
                const s = suggest(ex, workouts, profile, dl.active)
                return (
                  <div key={ex.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{ex.name}</div>
                      <div className="text-[12px] text-dim num">
                        {dl.active ? Math.ceil(ex.sets / 2) : ex.sets} × {repLabel(ex)} · {restLabel(ex.restSec)}
                        {s.lastSummary && <span className="text-faint"> · last {s.lastSummary}</span>}
                      </div>
                    </div>
                    {s.addWeight && <Badge>↑ add weight</Badge>}
                    {s.lowerWeight && <Badge tone="warn">↓ go lighter</Badge>}
                    {s.firstTime && <Badge tone="cyan">new</Badge>}
                  </div>
                )
              })}
              {!day.exercises.length && <div className="px-5 py-6 text-dim text-[14px]">No exercises yet. Tap “Edit plan” to add some.</div>}
            </div>
            <div className="p-4">
              <Button variant="primary" size="lg" block disabled={!day.exercises.length || !!draft} onClick={start}>
                {draft ? 'Finish your current workout first' : `Start ${day.name}`}
              </Button>
            </div>
          </Card>
        )
      ) : (
        <Card>
          <p className="text-dim">Your plan has no days yet.</p>
          <Button className="mt-3" onClick={() => setEditing(true)}>
            Build your plan
          </Button>
        </Card>
      )}

      <CardioCard profile={profile} today={today} />

      <SectionTitle>This week</SectionTitle>
      <Card>
        <div className="flex items-end justify-between">
          <div className="num text-[34px] font-bold leading-none">
            {thisWeek.length}
            <span className="text-dim text-[18px]">/{planned}</span>
          </div>
          <div className="text-dim text-[13px]">workouts done</div>
        </div>
        <div className="flex gap-1.5 mt-4">
          {Array.from({ length: 7 }, (_, i) => {
            const d = addDays(ws, i)
            const w = workouts.find((x) => x.date === d)
            return (
              <div key={d} className="flex-1 text-center">
                <div className={cx('h-10 rounded-xl border flex items-center justify-center text-[11px] font-bold', w?.kind === 'workout' ? 'bg-acid text-black border-acid' : w?.kind === 'rest' ? 'bg-cyan/15 border-cyan/30 text-cyan' : d === today ? 'border-white/40' : 'border-line')}>
                  {w?.kind === 'workout' ? '✓' : w?.kind === 'rest' ? 'R' : ''}
                </div>
                <div className={cx('text-[10px] mt-1', d === today ? 'text-white' : 'text-faint')}>{'MTWTFSS'[i]}</div>
              </div>
            )
          })}
        </div>
      </Card>

      {editing && <ProgramEditor program={program} profile={profile} onClose={() => setEditing(false)} />}
    </Screen>
  )
}

function Banner({ tone, title, text, action, secondary }: { tone: 'violet' | 'cyan'; title: string; text: string; action?: React.ReactNode; secondary?: React.ReactNode }) {
  return (
    <div className={cx('rounded-3xl p-4 border rise', tone === 'violet' ? 'bg-violet/[0.07] border-violet/25' : 'bg-cyan/[0.06] border-cyan/25')}>
      <div className={cx('font-semibold', tone === 'violet' ? 'text-violet' : 'text-cyan')}>{title}</div>
      <div className="text-[13px] text-dim mt-1">{text}</div>
      {(action || secondary) && (
        <div className="flex gap-2 mt-3">
          {action}
          {secondary}
        </div>
      )}
    </div>
  )
}

