import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import type { ManualPR, Program, Workout } from '../../lib/db'
import { alive, db, remove, save } from '../../lib/db'
import { fmtDate, ymd } from '../../lib/dates'
import { LIBRARY } from '../../lib/programs'
import { liftSeries, mainLiftNames, personalRecords, weekSummaries } from '../../lib/training'
import { useToday } from '../../lib/hooks'
import { Legend, TrendChart } from '../../ui/charts'
import { Badge, Button, Card, Chip, Empty, Field, NumInput, SectionTitle, Sheet, inputCls, toast } from '../../ui/kit'

export function LiftsTab({ program, workouts }: { program: Program; workouts: Workout[] }) {
  const today = useToday()
  const manual = useLiveQuery(async () => alive(await db.prs.toArray()), [], []) ?? []
  const prs = useMemo(() => personalRecords(workouts, manual), [workouts, manual])
  const loggedNames = useMemo(() => {
    const s = new Set<string>()
    for (const w of workouts) for (const e of w.exercises) s.add(e.name)
    return s
  }, [workouts])
  const lifts = useMemo(() => {
    const main = mainLiftNames(program.days).filter((n) => loggedNames.has(n))
    const rest = [...loggedNames].filter((n) => !main.includes(n)).sort()
    return [...main, ...rest]
  }, [program, loggedNames])
  const [sel, setSel] = useState<string | null>(null)
  const current = sel ?? lifts[0]
  const series = current ? liftSeries(current, workouts) : []
  const cardio = useLiveQuery(async () => alive(await db.cardio.toArray()), [], []) ?? []
  const weeks = weekSummaries(workouts, program, 6, today, cardio)
  const [adding, setAdding] = useState(false)

  return (
    <>
      <SectionTitle>Weekly summary</SectionTitle>
      <Card className="!p-0 overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-3 px-4 py-2 text-[11px] uppercase tracking-wider text-faint font-semibold border-b border-line">
          <div>Week of</div>
          <div className="text-right">Done</div>
          <div className="text-right">Sets</div>
          <div className="text-right">↑ wt</div>
          <div className="text-right">Cardio</div>
        </div>
        {weeks.map((w, i) => (
          <div key={w.start} className="grid grid-cols-[1fr_auto_auto_auto_auto] gap-x-3 px-4 py-2.5 text-[14px] border-b border-line last:border-0 num">
            <div className={i === 0 ? 'text-white font-semibold' : 'text-dim'}>{i === 0 ? 'This week' : fmtDate(w.start)}</div>
            <div className="text-right">
              <span className={w.workouts >= w.planned && w.planned ? 'text-acid font-bold' : ''}>{w.workouts}</span>
              <span className="text-faint">/{w.planned}</span>
            </div>
            <div className="text-right w-10">{w.sets}</div>
            <div className="text-right w-8">{w.progressed}</div>
            <div className="text-right w-14 text-cyan">{w.cardioMin ? `${w.cardioMin}m` : '—'}</div>
          </div>
        ))}
      </Card>

      <SectionTitle right={<Button size="sm" onClick={() => setAdding(true)}>+ Add max</Button>}>Personal records</SectionTitle>
      {prs.length ? (
        <Card className="!p-0 overflow-hidden">
          {prs.slice(0, 12).map((p) => (
            <div key={p.name} className="flex items-center justify-between px-4 py-3 border-b border-line last:border-0">
              <div className="min-w-0">
                <div className="font-medium truncate flex items-center gap-2">
                  {p.name} {p.source === 'manual' && <Badge tone="dim">manual</Badge>}
                </div>
                <div className="text-[12px] text-dim num">
                  {p.weight} kg × {p.reps} · {fmtDate(p.date)}
                </div>
              </div>
              <div className="text-right">
                <div className="num text-[20px] font-bold text-acid">{p.e1rm}</div>
                <div className="text-[10px] text-faint uppercase tracking-wider">est. 1RM</div>
              </div>
            </div>
          ))}
        </Card>
      ) : (
        <Card>
          <Empty icon="🏆" title="No PRs yet">
            Log workouts and your best lifts show up here automatically, or add a max you already know.
          </Empty>
        </Card>
      )}
      {manual.length > 0 && (
        <div className="text-[12px] text-faint px-1">
          Manual entries:{' '}
          {manual.map((m) => (
            <button key={m.id} className="underline mr-2" onClick={() => remove('prs', m.id).then(() => toast('Removed'))}>
              {m.exercise} {m.weightKg}×{m.reps} ✕
            </button>
          ))}
        </div>
      )}

      <SectionTitle>Lift progress</SectionTitle>
      {lifts.length ? (
        <>
          <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4">
            {lifts.map((l) => (
              <Chip key={l} active={l === current} onClick={() => setSel(l)}>
                {l}
              </Chip>
            ))}
          </div>
          <Card>
            <div className="flex items-center justify-between mb-2">
              <Legend
                series={[
                  { key: 'b', label: 'Best set', color: '#c8ff3e' },
                  { key: 'e', label: 'Est. 1RM (Epley)', color: '#a78bfa' },
                ]}
              />
            </div>
            <TrendChart
              data={series.map((p) => ({ date: p.date, best: p.best, e1rm: p.e1rm }))}
              unit="kg"
              domainPad={2.5}
              series={[
                { key: 'best', label: 'Best set', color: '#c8ff3e', dots: true },
                { key: 'e1rm', label: 'Est. 1RM', color: '#a78bfa', dashed: true },
              ]}
            />
            {series.length > 1 && (
              <div className="text-[13px] text-dim mt-2">
                {series[0].best} → <b className="text-white">{series[series.length - 1].best} kg</b> over {series.length} sessions
              </div>
            )}
          </Card>
        </>
      ) : (
        <Card>
          <Empty icon="📈" title="Charts appear after your first workout" />
        </Card>
      )}

      {adding && <AddPRSheet names={[...new Set([...lifts, ...LIBRARY.filter((l) => l.compound).map((l) => l.name)])]} onClose={() => setAdding(false)} />}
    </>
  )
}

function AddPRSheet({ names, onClose }: { names: string[]; onClose: () => void }) {
  const [ex, setEx] = useState(names[0] ?? 'Bench press')
  const [w, setW] = useState<number | null>(null)
  const [r, setR] = useState<number | null>(1)
  const [date, setDate] = useState(ymd())
  return (
    <Sheet open onClose={onClose} title="Add a max">
      <div className="space-y-3">
        <Field label="Exercise">
          <input list="pr-names" className={inputCls} value={ex} onChange={(e) => setEx(e.target.value)} />
          <datalist id="pr-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weight">
            <NumInput value={w} onChange={setW} suffix="kg" />
          </Field>
          <Field label="Reps">
            <NumInput value={r} onChange={setR} />
          </Field>
        </div>
        <Field label="Date">
          <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!w || !r || !ex.trim()}
          onClick={async () => {
            await save<ManualPR>('prs', { exercise: ex.trim(), weightKg: w!, reps: r!, date })
            toast('Max saved ✓')
            onClose()
          }}
        >
          Save
        </Button>
      </div>
    </Sheet>
  )
}
