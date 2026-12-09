import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { connectHealth, healthAvailable, isHealthConnected, isNative, sessionTotals, stepsToday } from '../../lib/health'
import type { Cardio, CardioType, Intensity, Profile } from '../../lib/db'
import { alive, db, getDaily, patchDaily, remove, save } from '../../lib/db'
import { CARDIO_TYPES, INTENSITY, accuracyInputs, cardioGoal, dayCardio, entryKcal, estimateCardioKcal, type Body, elapsedMs, fmtStopwatch, stopwatch, useCardioSession, useTick, type CardioSession } from '../../lib/cardio'
import { Badge, Bar, Button, Card, Chip, Field, NumInput, SectionTitle, Segmented, Sheet, cx, toast } from '../../ui/kit'

interface DraftLog {
  type: CardioType
  intensity: Intensity
  minutes: number | null
  distanceKm: number | null
  inclinePct?: number | null
  avgHr?: number | null
  avgWatts?: number | null
  startedAt: number | null
  kcal: number | null
  steps: number | null
  source?: 'estimate' | 'machine' | 'health'
}

export function CardioCard({ profile, today }: { profile: Profile; today: string }) {
  const session = useCardioSession()
  const entries = useLiveQuery(async () => alive(await db.cardio.where('date').equals(today).toArray()).sort((a, b) => a.updatedAt - b.updatedAt), [today], []) ?? []
  const daily = useLiveQuery(() => getDaily(today), [today])
  const [type, setType] = useState<CardioType>('incline')
  const [log, setLog] = useState<DraftLog | null>(null)
  const [stepsOpen, setStepsOpen] = useState(false)
  const [steps, setSteps] = useState<number | null>(null)
  useTick(!!session?.runningSince)
  const [health, setHealth] = useState<'unavailable' | 'off' | 'on'>('unavailable')
  const healthName = Capacitor.getPlatform() === 'ios' ? 'Apple Health' : 'Health Connect'

  useEffect(() => {
    if (!isNative()) return
    ;(async () => {
      if (!(await healthAvailable()).available) return
      const on = await isHealthConnected()
      setHealth(on ? 'on' : 'off')
      if (on) {
        const st = await stepsToday()
        if (st != null) await patchDaily(today, { steps: st })
      }
    })()
  }, [today])

  const g = cardioGoal(profile)
  const body: Body = { weightKg: profile.weightKg, sex: profile.sex, age: profile.age }
  const d = dayCardio(entries, daily?.steps, profile)

  async function finishSession(s: CardioSession) {
    const ms = elapsedMs(s)
    await stopwatch.pause(s)
    const base: DraftLog = { type: s.type, intensity: s.intensity, minutes: Math.max(1, Math.round(ms / 60000)), distanceKm: null, startedAt: s.startedAt, kcal: null, steps: null }
    if (health === 'on') {
      const t = await sessionTotals(s.startedAt, Date.now())
      if (t.kcal != null || t.steps != null) return setLog({ ...base, kcal: t.kcal, steps: t.steps, distanceKm: t.distanceKm, source: 'health' })
    }
    setLog(base)
  }

  return (
    <>
      <SectionTitle right={d.met ? <Badge>✓ done today</Badge> : undefined}>Cardio · every day</SectionTitle>
      <Card glow={!!session}>
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="num text-[30px] font-bold leading-none">
              {d.minutes}
              <span className="text-dim text-[15px] font-medium"> / {g.minutes} min</span>
            </div>
            <button onClick={() => setStepsOpen(true)} className="text-[13px] text-dim mt-1.5 num underline decoration-dotted underline-offset-4">
              {d.steps ? `${d.steps.toLocaleString()} steps` : 'Add steps'} · goal {g.steps.toLocaleString()}
            </button>
          </div>
          {d.kcal > 0 && <div className="text-[12px] text-faint text-right num">≈ {d.kcal} kcal</div>}
        </div>
        <div className="mt-3">
          <Bar value={d.progress} max={1} color="var(--color-cyan)" />
        </div>
        <div className="text-[12px] text-faint mt-2">
          {g.minutes} min easy cardio <b className="font-medium text-dim">or</b> {g.steps.toLocaleString()} steps. After lifting or at another time — not right before a heavy session.
        </div>

        {health === 'off' && (
          <button
            onClick={async () => {
              const ok = await connectHealth()
              setHealth(ok ? 'on' : 'off')
              toast(ok ? `Connected to ${healthName} ✓` : `${healthName} access wasn’t granted`)
              if (ok) {
                const st = await stepsToday()
                if (st != null) await patchDaily(today, { steps: st })
              }
            }}
            className="mt-3 w-full text-left rounded-2xl border border-cyan/30 bg-cyan/[0.06] px-4 py-3 text-[13px]"
          >
            <b className="text-cyan">Connect {healthName}</b>
            <span className="text-dim"> — auto-fill steps & calories from your phone or watch</span>
          </button>
        )}
        {health === 'on' && <div className="text-[11px] text-cyan/80 mt-2">● Steps & calories from {healthName}</div>}

        {session ? (
          <Stopwatch session={session} onFinish={() => finishSession(session)} />
        ) : (
          <>
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 mt-4">
              {(Object.keys(CARDIO_TYPES) as CardioType[]).map((t) => (
                <Chip key={t} active={type === t} onClick={() => setType(t)}>
                  {CARDIO_TYPES[t].icon} {CARDIO_TYPES[t].label}
                </Chip>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <Button variant="primary" onClick={() => stopwatch.start(type, 'easy')}>
                ▶ Start timer
              </Button>
              <Button onClick={() => setLog({ type, intensity: 'easy', minutes: g.minutes, distanceKm: null, startedAt: null, kcal: null, steps: null })}>+ Log</Button>
            </div>
          </>
        )}

        {entries.length > 0 && (
          <div className="mt-4 border-t border-line pt-2">
            {entries.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2">
                <div className="text-[14px]">
                  {CARDIO_TYPES[c.type].icon} {CARDIO_TYPES[c.type].label}
                  <span className="text-dim num">
                    {' '}
                    · {c.minutes} min{c.distanceKm ? ` · ${c.distanceKm} km` : ''} · {entryKcal(c, body)} kcal{c.kcal != null ? ' (device)' : ''}
                  </span>
                </div>
                <button className="w-9 h-9 text-faint" aria-label="Delete cardio entry" onClick={() => remove('cardio', c.id).then(() => toast('Removed'))}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {log && (
        <LogSheet
          draft={log}
          body={body}
          onClose={() => setLog(null)}
          onSave={async (x) => {
            await save<Cardio>('cardio', { date: today, type: x.type, intensity: x.intensity, minutes: x.minutes!, distanceKm: x.distanceKm, inclinePct: x.inclinePct ?? null, avgHr: x.avgHr ?? null, avgWatts: x.avgWatts ?? null, startedAt: x.startedAt, kcal: x.kcal, steps: x.steps, source: x.kcal != null ? (x.source === 'health' ? 'health' : 'machine') : 'estimate' })
            if (x.startedAt) await stopwatch.clear()
            setLog(null)
            toast(`${CARDIO_TYPES[x.type].label} logged · ${x.minutes} min ✓`)
          }}
        />
      )}

      <Sheet open={stepsOpen} onClose={() => setStepsOpen(false)} title="Steps today">
        <div className="space-y-3">
          <Field label="Total steps so far today" hint="Copy it from your phone’s health app or watch. Entering a new number replaces the old one.">
            <NumInput value={steps ?? daily?.steps ?? null} onChange={setSteps} autoFocus />
          </Field>
          <Button
            variant="primary"
            size="lg"
            block
            onClick={async () => {
              await patchDaily(today, { steps: steps == null ? null : Math.round(steps) })
              setStepsOpen(false)
              setSteps(null)
              toast('Steps saved ✓')
            }}
          >
            Save
          </Button>
        </div>
      </Sheet>
    </>
  )
}

function Stopwatch({ session, onFinish }: { session: CardioSession; onFinish: () => void }) {
  const ms = elapsedMs(session)
  const running = !!session.runningSince
  return (
    <div className="mt-4 rounded-2xl bg-surface-2 border border-line p-4">
      <div className="flex items-center justify-between">
        <div className="text-[13px] text-dim">
          {CARDIO_TYPES[session.type].icon} {CARDIO_TYPES[session.type].label} {running ? '' : '· paused'}
        </div>
        {running && <span className="w-2 h-2 rounded-full bg-cyan animate-pulse" />}
      </div>
      <div className={cx('num text-[56px] font-bold leading-none mt-2 text-center tracking-tight', running ? 'text-white' : 'text-dim')}>{fmtStopwatch(ms)}</div>
      <div className="grid grid-cols-3 gap-2 mt-4">
        <Button variant="ghost" onClick={() => stopwatch.clear().then(() => toast('Cardio discarded'))}>
          Discard
        </Button>
        <Button onClick={() => (running ? stopwatch.pause(session) : stopwatch.resume(session))}>{running ? '❚❚ Pause' : '▶ Resume'}</Button>
        <Button variant="primary" onClick={onFinish}>
          ■ Finish
        </Button>
      </div>
      <p className="text-[11px] text-faint text-center mt-2">Keeps counting if you lock your phone or switch apps.</p>
    </div>
  )
}

function LogSheet({ draft, body, onClose, onSave }: { draft: DraftLog; body: Body; onClose: () => void; onSave: (d: DraftLog) => void }) {
  const [x, setX] = useState(draft)
  const up = (c: Partial<DraftLog>) => setX((v) => ({ ...v, ...c }))
  const est = x.minutes ? estimateCardioKcal({ type: x.type, intensity: x.intensity, minutes: x.minutes, distanceKm: x.distanceKm, inclinePct: x.inclinePct, avgHr: x.avgHr, avgWatts: x.avgWatts, steps: x.steps }, body) : { kcal: 0, method: '' }
  const need = accuracyInputs(x.type)
  const rough = /rough/.test(est.method)
  const tip = need.watts ? 'average watts or heart rate' : need.steps ? 'the steps shown on the machine or your heart rate' : need.distance ? 'the distance or your heart rate' : 'your average heart rate'
  return (
    <Sheet open onClose={onClose} title={draft.startedAt ? 'Save cardio' : 'Log cardio'}>
      <div className="space-y-4">
        <div className="flex gap-2 flex-wrap">
          {(Object.keys(CARDIO_TYPES) as CardioType[]).map((t) => (
            <Chip key={t} active={x.type === t} onClick={() => up({ type: t })}>
              {CARDIO_TYPES[t].icon} {CARDIO_TYPES[t].label}
            </Chip>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Duration">
            <NumInput value={x.minutes} onChange={(v) => up({ minutes: v == null ? null : Math.round(v) })} suffix="min" />
          </Field>
          <Field label="Avg heart rate" hint="Watch / chest strap / machine">
            <NumInput value={x.avgHr ?? null} onChange={(v) => up({ avgHr: v == null ? null : Math.round(v) })} suffix="bpm" />
          </Field>
          {need.distance && (
            <Field label="Distance">
              <NumInput value={x.distanceKm} onChange={(v) => up({ distanceKm: v })} suffix="km" />
            </Field>
          )}
          {need.incline && (
            <Field label="Incline" hint="Empty = flat">
              <NumInput value={x.inclinePct ?? null} onChange={(v) => up({ inclinePct: v })} suffix="%" />
            </Field>
          )}
          {need.watts && (
            <Field label="Avg power" hint="From the bike / rower screen">
              <NumInput value={x.avgWatts ?? null} onChange={(v) => up({ avgWatts: v == null ? null : Math.round(v) })} suffix="W" />
            </Field>
          )}
          <Field label={need.steps ? 'Steps (machine)' : 'Steps (optional)'}>
            <NumInput value={x.steps} onChange={(v) => up({ steps: v == null ? null : Math.round(v) })} />
          </Field>
        </div>
        {rough && (
          <Field label="How hard? (only used without the numbers above)" hint={INTENSITY[x.intensity]}>
            <Segmented<Intensity> value={x.intensity} onChange={(v) => up({ intensity: v })} options={[{ value: 'easy', label: 'Easy' }, { value: 'moderate', label: 'Moderate' }, { value: 'hard', label: 'Hard' }]} />
          </Field>
        )}

        <div className={cx('rounded-2xl border p-4', x.kcal != null ? 'border-line' : rough ? 'border-warn/30 bg-warn/[0.04]' : 'border-acid/30 bg-acid/[0.04]')}>
          <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">{x.kcal != null ? 'Calories (entered)' : 'Estimated calories'}</div>
          <div className="num text-[30px] font-bold leading-tight">
            {x.kcal ?? est.kcal}
            <span className="text-dim text-[15px] font-medium"> kcal</span>
          </div>
          <div className="text-[12px] text-dim mt-1">
            {x.kcal != null ? 'Using the number you entered.' : est.method ? `${est.method} · ${body.weightKg} kg` : 'Enter the duration'}
            {x.kcal == null && rough ? ` — add ${tip} for an accurate number.` : ''}
          </div>
        </div>

        <Field label={x.source === 'health' ? 'Calories (from health app)' : 'Calories on the machine / watch (optional)'} hint="Overrides the estimate">
          <NumInput value={x.kcal} onChange={(v) => up({ kcal: v == null ? null : Math.round(v) })} suffix="kcal" />
        </Field>
        <p className="text-[12px] text-faint">Daily movement is already in your calorie targets, so don’t eat these back.</p>
        <Button variant="primary" size="lg" block disabled={!x.minutes || x.minutes <= 0} onClick={() => onSave(x)}>
          Save
        </Button>
      </div>
    </Sheet>
  )
}
