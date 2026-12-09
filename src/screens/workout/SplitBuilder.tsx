import type { Experience, Goal } from '../../lib/db'
import { FOCUS, generateCustom, weeklySetsByMuscle, type CustomDay, type Focus } from '../../lib/programs'
import { Button, cx } from '../../ui/kit'
import { WEEKDAYS } from '../../lib/training'

const PRESETS: { label: string; days: Focus[] }[] = [
  { label: 'Full body ×3', days: ['full', 'rest', 'full', 'rest', 'full', 'rest', 'rest'] },
  { label: 'Upper / Lower', days: ['upper', 'lower', 'rest', 'upper', 'lower', 'rest', 'rest'] },
  { label: 'PPL + Upper/Lower', days: ['push', 'pull', 'legs', 'rest', 'upper', 'lower', 'rest'] },
  { label: 'Arnold', days: ['chest', 'back', 'shoulders', 'arms', 'legs', 'rest', 'rest'] },
]

const ORDER: Focus[] = ['push', 'pull', 'legs', 'upper', 'lower', 'full', 'chest', 'back', 'shoulders', 'arms', 'glutes', 'core', 'rest']

/** Lay out your own rotation: any number of days, each with a focus (or rest) and an optional name. */
export function SplitBuilder({ value, onChange, goal, experience }: { value: CustomDay[]; onChange: (d: CustomDay[]) => void; goal: Goal; experience: Experience }) {
  const set = (i: number, c: Partial<CustomDay>) => onChange(value.map((d, j) => (j === i ? { ...d, ...c } : d)))
  const training = value.filter((d) => d.focus !== 'rest').length
  const sets = weeklySetsByMuscle(generateCustom(value, goal, experience, true))
  const main = ['Chest', 'Back', 'Shoulders', 'Quads', 'Hamstrings', 'Biceps', 'Triceps'].map((m) => [m, sets[m] ?? 0] as const)

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
        {PRESETS.map((p) => (
          <button key={p.label} onClick={() => onChange(p.days.map((focus) => ({ focus })))} className="h-9 px-3.5 rounded-full border border-line bg-surface text-[13px] text-dim whitespace-nowrap active:scale-95">
            {p.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {value.map((d, i) => (
          <div key={i} className={cx('flex items-center gap-2 rounded-2xl border p-2 pl-3', d.focus === 'rest' ? 'border-line bg-surface/50' : 'border-line bg-surface')}>
            <span className="text-[11px] font-bold text-faint w-9 shrink-0 uppercase">{value.length === 7 ? WEEKDAYS[i].slice(0, 3) : `Day ${i + 1}`}</span>
            <select value={d.focus} onChange={(e) => set(i, { focus: e.target.value as Focus })} className="h-11 rounded-xl bg-surface-2 border border-line px-2 text-[15px] min-w-0 flex-1" aria-label={`Day ${i + 1} focus`}>
              {ORDER.map((f) => (
                <option key={f} value={f}>
                  {FOCUS[f].label}
                </option>
              ))}
            </select>
            <input value={d.name ?? ''} onChange={(e) => set(i, { name: e.target.value })} placeholder="Name" className="h-11 rounded-xl bg-surface-2 border border-line px-3 text-[14px] min-w-0 flex-1" aria-label={`Day ${i + 1} name`} />
            <button onClick={() => onChange(value.filter((_, j) => j !== i))} disabled={value.length <= 1} className="w-9 h-9 text-faint disabled:opacity-30" aria-label={`Remove day ${i + 1}`}>
              ✕
            </button>
          </div>
        ))}
      </div>
      {value.length < 10 && (
        <Button size="sm" onClick={() => onChange([...value, { focus: 'rest' }])}>
          + Add day
        </Button>
      )}

      <div className="rounded-2xl bg-surface-2/60 border border-line p-3">
        <div className="text-[12px] text-dim">
          {training} training day{training === 1 ? '' : 's'} in a {value.length}-day cycle{value.length === 7 ? ' (day 1 = Monday)' : ', repeating along the calendar from Monday'} · hard sets per muscle per week (aim for ~10–20):
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {main.map(([m, n]) => (
            <span key={m} className={cx('text-[11px] font-semibold px-2 py-1 rounded-full border num', n < 8 ? 'text-warn border-warn/30' : n > 22 ? 'text-violet border-violet/30' : 'text-acid border-acid/30')}>
              {m} {n}
            </span>
          ))}
        </div>
        <div className="text-[11px] text-faint mt-1.5">Orange = probably too few for growth, purple = a lot to recover from. Counts are direct sets only: presses also work triceps and rows also work biceps. They assume REPD fills in the exercises.</div>
      </div>
    </div>
  )
}
