import { useRef, useState } from 'react'
import type { DayDef, ExerciseDef, Profile, Program, Split } from '../../lib/db'
import { save } from '../../lib/db'
import { uid } from '../../lib/dates'
import { GOALS } from '../../lib/nutrition'
import { LIBRARY, SPLITS, generateCustom, generateProgram, newExercise, repLabel, restLabel, type CustomDay } from '../../lib/programs'
import { SplitBuilder } from './SplitBuilder'
import { WEEKDAYS } from '../../lib/training'
import { importPlanFile } from '../../lib/planImport'
import { Button, Chip, Field, NumInput, Segmented, Sheet, Toggle, cx, inputCls, toast } from '../../ui/kit'

/** Edit a plan. `onSave` lets a trainer use the same editor for a client's plan (sent as a suggestion). */
export function ProgramEditor({ program, profile, onClose, onSave, title = 'Edit plan', saveLabel }: { program: Program; profile: Profile; onClose: () => void; onSave?: (days: DayDef[]) => Promise<void>; title?: string; saveLabel?: string }) {
  const [days, setDays] = useState<DayDef[]>(() => structuredClone(program.days))
  const [di, setDi] = useState(0)
  const [editEx, setEditEx] = useState<ExerciseDef | null>(null)
  const [adding, setAdding] = useState(false)
  const [regen, setRegen] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const day = days[di]

  const setDay = (fn: (d: DayDef) => DayDef) => setDays((ds) => ds.map((d, i) => (i === di ? fn(structuredClone(d)) : d)))
  const move = <T,>(arr: T[], i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= arr.length) return arr
    const c = [...arr]
    ;[c[i], c[j]] = [c[j], c[i]]
    return c
  }

  async function persist(next: DayDef[] = days, extra: Partial<Program> = {}) {
    if (onSave) {
      await onSave(next)
      onClose()
      return
    }
    await save<Program>('program', { ...program, days: next, source: program.source === 'auto' ? 'user' : program.source, ...extra })
    toast('Plan saved ✓')
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={title} full>
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 pb-3">
        {days.map((d, i) => (
          <Chip key={d.id} active={i === di} onClick={() => setDi(i)}>
            {days.length === 7 && <span className="font-semibold mr-1">{WEEKDAYS[i].slice(0, 3)} ·</span>}
            {d.name || `Day ${i + 1}`}
          </Chip>
        ))}
        <Chip
          onClick={() => {
            setDays((ds) => [...ds, { id: uid(), name: `Day ${ds.length + 1}`, rest: false, exercises: [] }])
            setDi(days.length)
          }}
        >
          + Day
        </Chip>
      </div>

      {day && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input className={cx(inputCls, 'flex-1')} value={day.name} onChange={(e) => setDay((d) => ({ ...d, name: e.target.value }))} />
            <Button onClick={() => {
                setDays((ds) => move(ds, di, -1))
                setDi(Math.max(0, di - 1))
              }} aria-label="Move day earlier">
              ←
            </Button>
            <Button onClick={() => {
                setDays((ds) => move(ds, di, 1))
                setDi(Math.min(days.length - 1, di + 1))
              }} aria-label="Move day later">
              →
            </Button>
          </div>
          <Toggle on={day.rest} onChange={(v) => setDay((d) => ({ ...d, rest: v }))} label="Rest day" hint="Rest days are skipped once their calendar day passes" />

          {!day.rest && (
            <>
              <div className="space-y-2">
                {day.exercises.map((ex, i) => (
                  <div key={ex.id} className="flex items-center gap-2 rounded-2xl bg-surface border border-line p-2 pl-4">
                    <button className="flex-1 min-w-0 text-left py-1" onClick={() => setEditEx(ex)}>
                      <div className="font-medium truncate">{ex.name}</div>
                      <div className="text-[12px] text-dim num">
                        {ex.sets} × {repLabel(ex)} · {restLabel(ex.restSec)}
                        {ex.startWeight != null && !ex.bodyweight ? ` · ${ex.startWeight} kg` : ''}
                      </div>
                    </button>
                    <div className="flex flex-col">
                      <button className="w-9 h-7 text-dim active:text-white" onClick={() => setDay((d) => ({ ...d, exercises: move(d.exercises, i, -1) }))} aria-label="Move up">
                        ▲
                      </button>
                      <button className="w-9 h-7 text-dim active:text-white" onClick={() => setDay((d) => ({ ...d, exercises: move(d.exercises, i, 1) }))} aria-label="Move down">
                        ▼
                      </button>
                    </div>
                    <button className="w-10 h-10 rounded-xl text-bad/80 active:bg-bad/10" onClick={() => setDay((d) => ({ ...d, exercises: d.exercises.filter((e) => e.id !== ex.id) }))} aria-label="Delete exercise">
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <Button block onClick={() => setAdding(true)}>
                + Add exercise
              </Button>
            </>
          )}

          {days.length > 1 && (
            <Button
              variant="ghost"
              block
              className="!text-bad"
              onClick={() => {
                setDays((ds) => ds.filter((_, i) => i !== di))
                setDi(Math.max(0, di - 1))
              }}
            >
              Delete this day
            </Button>
          )}
        </div>
      )}

      <div className="border-t border-line mt-5 pt-4 space-y-2">
        <Button block onClick={() => setRegen(true)}>
          ✨ New plan from a split (or build your own)
        </Button>
        <Button block onClick={() => file.current?.click()}>
          📄 Import from Excel / CSV
        </Button>
        <input
          ref={file}
          type="file"
          accept=".xlsx,.csv"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const imported = await importPlanFile(f)
              setDays(imported)
              setDi(0)
              toast(`Imported ${imported.length} days — tap Save to keep`)
            } catch (err) {
              toast((err as Error).message)
            }
            e.target.value = ''
          }}
        />
      </div>

      <div className="sticky bottom-0 -mx-5 px-5 pt-3 pb-2 mt-4 bg-gradient-to-t from-[#0f0f12] via-[#0f0f12] to-transparent">
        <Button variant="primary" size="lg" block onClick={() => persist()}>
          {saveLabel ?? 'Save plan'}
        </Button>
      </div>

      {editEx && (
        <ExerciseSheet
          ex={editEx}
          onClose={() => setEditEx(null)}
          onSave={(ex) => {
            setDay((d) => ({ ...d, exercises: d.exercises.map((e) => (e.id === ex.id ? ex : e)) }))
            setEditEx(null)
          }}
        />
      )}
      {adding && (
        <AddExerciseSheet
          onClose={() => setAdding(false)}
          onPick={(name) => {
            const ex = newExercise(name)
            setDay((d) => ({ ...d, exercises: [...d.exercises, ex] }))
            setAdding(false)
            setEditEx(ex)
          }}
        />
      )}
      {regen && (
        <RegenSheet
          profile={profile}
          onClose={() => setRegen(false)}
          onPick={(split, days) => persist(days, { split, name: split === 'custom' ? 'My split' : SPLITS[split].label, source: 'auto' })}
        />
      )}
    </Sheet>
  )
}

function ExerciseSheet({ ex, onClose, onSave }: { ex: ExerciseDef; onClose: () => void; onSave: (e: ExerciseDef) => void }) {
  const [e, setE] = useState(ex)
  const up = (c: Partial<ExerciseDef>) => setE((x) => ({ ...x, ...c }))
  const isMax = e.repMax == null
  return (
    <Sheet open onClose={onClose} title="Exercise">
      <div className="space-y-3">
        <Field label="Name">
          <input className={inputCls} value={e.name} onChange={(x) => up({ name: x.target.value })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Sets">
            <NumInput value={e.sets} onChange={(v) => up({ sets: Math.max(1, Math.round(v ?? 1)) })} />
          </Field>
          <Field label="Reps min">
            <NumInput value={isMax ? null : e.repMin} placeholder="—" onChange={(v) => up({ repMin: Math.round(v ?? 1) })} />
          </Field>
          <Field label="Reps max">
            <NumInput value={e.repMax} placeholder="Max" onChange={(v) => up({ repMax: v == null ? null : Math.round(v) })} />
          </Field>
        </div>
        <Toggle on={isMax} onChange={(v) => up(v ? { repMax: null, repMin: 1 } : { repMax: 10, repMin: 6 })} label="As many reps as possible (Max)" hint="Suggests adding weight once every set passes 10 reps" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rest">
            <NumInput value={e.restSec} onChange={(v) => up({ restSec: Math.round(v ?? 60) })} suffix="sec" />
          </Field>
          <Field label={e.bodyweight ? 'Added weight' : 'Start weight'}>
            <NumInput value={e.startWeight} placeholder="find it" onChange={(v) => up({ startWeight: v })} suffix="kg" />
          </Field>
        </div>
        <Toggle on={e.compound} onChange={(v) => up({ compound: v })} label="Compound lift" hint="Bigger jumps (+2.5 kg) and shown in lift charts" />
        <Toggle on={!!e.bodyweight} onChange={(v) => up({ bodyweight: v })} label="Bodyweight exercise" hint="Weight field means added weight (belt / vest)" />
        <Field label="Weight jump when you progress" hint="Leave empty to use the default from Profile">
          <NumInput value={e.increment ?? null} placeholder="default" onChange={(v) => up({ increment: v })} suffix="kg" />
        </Field>
        <Field label="Notes">
          <textarea className={cx(inputCls, 'h-24 py-3')} value={e.notes} onChange={(x) => up({ notes: x.target.value })} />
        </Field>
        <Button variant="primary" size="lg" block onClick={() => onSave(e)} disabled={!e.name.trim()}>
          Done
        </Button>
      </div>
    </Sheet>
  )
}

function AddExerciseSheet({ onClose, onPick }: { onClose: () => void; onPick: (name: string) => void }) {
  const [q, setQ] = useState('')
  const list = LIBRARY.filter((l) => (l.name + l.muscle).toLowerCase().includes(q.toLowerCase()))
  const groups = [...new Set(list.map((l) => l.muscle))]
  return (
    <Sheet open onClose={onClose} title="Add exercise" full>
      <input autoFocus className={inputCls} placeholder="Search or type a custom name" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && !LIBRARY.some((l) => l.name.toLowerCase() === q.trim().toLowerCase()) && (
        <Button className="mt-3" block onClick={() => onPick(q.trim())}>
          + Add “{q.trim()}”
        </Button>
      )}
      <div className="mt-3 space-y-4">
        {groups.map((g) => (
          <div key={g}>
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim mb-1.5">{g}</div>
            <div className="rounded-2xl border border-line divide-y divide-line overflow-hidden">
              {list
                .filter((l) => l.muscle === g)
                .map((l) => (
                  <button key={l.name} onClick={() => onPick(l.name)} className="w-full text-left px-4 h-13 flex items-center justify-between bg-surface active:bg-surface-2">
                    <span>{l.name}</span>
                    {l.compound && <span className="text-[11px] text-faint">compound</span>}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}

function RegenSheet({ profile, onClose, onPick }: { profile: Profile; onClose: () => void; onPick: (s: Split, days: DayDef[]) => void }) {
  const [s, setS] = useState<Split>('ppl')
  const [custom, setCustom] = useState<CustomDay[]>(() => (['upper', 'lower', 'rest', 'push', 'pull', 'legs', 'rest'] as const).map((focus) => ({ focus })))
  const [auto, setAuto] = useState(true)
  return (
    <Sheet open onClose={onClose} title="New plan" full={s === 'custom'}>
      <p className="text-dim text-[14px] mb-3">
        Builds a fresh plan for “{GOALS[profile.goal].label}” ({profile.experience}). This replaces your current plan; your workout history stays.
      </p>
      <Segmented value={s} onChange={setS} options={[{ value: 'bro', label: 'Bro' }, { value: 'ppl', label: 'PPL' }, { value: 'ul', label: 'U/L' }, { value: 'custom', label: '🧩 Mine' }]} />
      {s === 'custom' ? (
        <div className="mt-3 space-y-3">
          <SplitBuilder value={custom} onChange={setCustom} goal={profile.goal} experience={profile.experience} />
          <Segmented value={auto ? 'auto' : 'self'} onChange={(v) => setAuto(v === 'auto')} options={[{ value: 'auto', label: '✨ Fill exercises' }, { value: 'self', label: '🛠 Leave empty' }]} />
        </div>
      ) : (
        <p className="text-[13px] text-dim mt-3">{SPLITS[s].blurb}</p>
      )}
      <Button
        variant="primary"
        size="lg"
        block
        className="mt-4"
        disabled={s === 'custom' && !custom.some((d) => d.focus !== 'rest')}
        onClick={() => onPick(s, s === 'custom' ? generateCustom(custom, profile.goal, profile.experience, auto) : generateProgram(s, profile.goal, profile.experience))}
      >
        Replace my plan
      </Button>
    </Sheet>
  )
}
