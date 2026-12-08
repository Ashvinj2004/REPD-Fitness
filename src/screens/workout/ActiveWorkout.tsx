import { useEffect, useState } from 'react'
import type { ExLog, Profile, SetLog, Workout } from '../../lib/db'
import { kvDel, kvSet, save } from '../../lib/db'
import { fmtDuration, ymd } from '../../lib/dates'
import { repLabel, restLabel } from '../../lib/programs'
import { computeProgressed, doneSets } from '../../lib/training'
import { Badge, Button, NumInput, cx, toast } from '../../ui/kit'

export interface Draft {
  dayId: string
  dayIndex: number
  dayName: string
  startedAt: number
  deload: boolean
  exercises: ExLog[]
  meta: Record<string, { addWeight: boolean; lowerWeight?: boolean; firstTime?: boolean; estimated?: boolean; bodyweight?: boolean; last: string | null; notes: string }>
}

/** Draft-only flag: the user typed into this set (vs. values pre-filled from last session). */
type DraftSet = SetLog & { touched?: boolean }
const counts = (s: DraftSet) => s.done || (!!s.touched && s.reps != null && s.reps > 0)

export function ActiveWorkout({ draft: initial, profile, history, onMinimize }: { draft: Draft; profile: Profile; history: Workout[]; onMinimize: () => void }) {
  const [d, setD] = useState<Draft>(initial)
  const [now, setNow] = useState(Date.now())
  const [openNote, setOpenNote] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'finish' | 'discard' | null>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(t)
  }, [])

  const update = (fn: (x: Draft) => Draft) =>
    setD((cur) => {
      const n = fn(structuredClone(cur))
      void kvSet('activeWorkout', n)
      return n
    })

  const setField = (ei: number, si: number, field: 'weight' | 'reps', v: number | null) =>
    update((x) => {
      const sets = x.exercises[ei].sets as DraftSet[]
      const old = sets[si][field]
      sets[si][field] = v
      sets[si].touched = true
      // carry a weight change forward to the following, not-yet-done sets that had the same value
      if (field === 'weight') for (let j = si + 1; j < sets.length; j++) if (!sets[j].done && sets[j].weight === old) sets[j].weight = v
      return x
    })

  const toggle = (ei: number, si: number) => {
    const s = d.exercises[ei].sets[si]
    if (!s.done && (s.reps == null || s.reps <= 0)) return toast('Enter reps first')
    const nowDone = !s.done
    update((x) => {
      x.exercises[ei].sets[si].done = nowDone
      return x
    })
    if (nowDone && 'vibrate' in navigator && profile.vibrate) navigator.vibrate(15)
  }

  const total = d.exercises.reduce((a, e) => a + e.sets.length, 0)
  const done = d.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0)
  // Sets that get saved: ticked ones, plus ones you typed into (pre-filled sets you never touched are skipped)
  const kept = d.exercises.map((e) => ({ ...e, sets: e.sets.filter(counts).map(({ weight, reps }) => ({ weight, reps, done: true })) }))
  const keptSets = kept.reduce((a, e) => a + e.sets.length, 0)
  const keptExercises = kept.filter((e) => e.sets.length > 0).length
  const skippedExercises = d.exercises.length - keptExercises

  async function finish() {
    const w: Omit<Workout, 'id' | 'updatedAt'> & { id?: string } = {
      kind: 'workout',
      dayId: d.dayId,
      dayIndex: d.dayIndex,
      dayName: d.dayName,
      date: ymd(new Date(d.startedAt)),
      startedAt: d.startedAt,
      finishedAt: Date.now(),
      deload: d.deload,
      exercises: kept.filter((e) => e.sets.length > 0 || e.note),
      progressed: [],
      partial: keptSets < total,
    }
    const full = { ...w, id: 'tmp', updatedAt: 0 } as Workout
    w.progressed = computeProgressed(full, history)
    await save<Workout>('workouts', w)
    await kvDel('activeWorkout')
    const vol = w.exercises.reduce((a, e) => a + doneSets(e).reduce((b, s) => b + (s.weight ?? 0) * (s.reps ?? 0), 0), 0)
    toast(`Saved 💥 ${keptSets} sets · ${Math.round(vol).toLocaleString()} kg moved${w.progressed.length ? ` · ↑ weight on ${w.progressed.length}` : ''}`)
  }

  async function discard() {
    await kvDel('activeWorkout')
  }

  return (
    <div className="ambient min-h-full pb-48">
      <header className="sticky top-0 z-20 glass border-b border-line px-4 pt-safe">
        <div className="flex items-center justify-between py-3">
          <button onClick={onMinimize} className="w-10 h-10 -ml-2 rounded-full text-dim text-xl active:bg-white/5" aria-label="Minimize">
            ⌄
          </button>
          <div className="text-center">
            <div className="font-display font-bold text-[17px]">
              {d.dayName} {d.deload && <span className="text-violet text-[12px] align-middle ml-1">DELOAD</span>}
            </div>
            <div className="text-[12px] text-dim num">
              {fmtDuration(now - d.startedAt)} · {done}/{total} sets
            </div>
          </div>
          <Button size="sm" variant="primary" onClick={() => setConfirm('finish')}>
            Finish
          </Button>
        </div>
        <div className="h-0.5 -mx-4 bg-white/5">
          <div className="h-full bg-acid transition-all duration-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>
      </header>

      <div className="px-4 pt-4 space-y-3">
        {d.exercises.map((ex, ei) => {
          const meta = d.meta[ex.exId]
          const allDone = ex.sets.length > 0 && ex.sets.every((s) => s.done)
          return (
            <section key={ex.exId + ei} className={cx('rounded-3xl border p-4 transition', allDone ? 'border-acid/30 bg-acid/[0.03]' : 'border-line bg-surface')}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-display text-[20px] font-bold leading-tight">{ex.name}</h3>
                  <div className="text-[13px] text-dim mt-0.5 num">
                    {ex.targetSets} × {repLabel(ex)} reps · rest {restLabel(ex.restSec)}
                  </div>
                </div>
                {meta?.addWeight && <Badge>↑ add weight</Badge>}
                {meta?.lowerWeight && <Badge tone="warn">↓ go lighter</Badge>}
              </div>
              {meta?.firstTime && (
                <div className="mt-2 rounded-2xl bg-cyan/[0.06] border border-cyan/20 px-3 py-2 text-[12px] text-[#bdeffa]">
                  <b>First time?</b> Do 1–2 light warm-up sets, then pick a weight where you’d have 2–3 reps left at the top of the range.{' '}
                  {meta.estimated ? 'The weight shown is a rough, on-the-light-side guess from your bodyweight — change it freely.' : meta.bodyweight ? '' : 'Machines differ, so find your own number.'} REPD adjusts it next session from your reps.
                </div>
              )}
              {meta?.lowerWeight && <div className="mt-2 text-[12px] text-warn">You missed the bottom of the rep range on every set last time, so this is about 10% lighter. Build back up from here.</div>}
              {(meta?.last || meta?.notes) && (
                <div className="mt-2 text-[13px] space-y-0.5">
                  {meta.last && (
                    <div className="text-dim">
                      Last: <span className="text-white num">{meta.last}</span>
                    </div>
                  )}
                  {meta.notes && <div className="text-faint">{meta.notes}</div>}
                </div>
              )}

              <div className="mt-3 grid grid-cols-[28px_1fr_1fr_60px] gap-2 text-[11px] uppercase tracking-wider text-faint font-semibold px-0.5">
                <div>Set</div>
                <div>{ex.bodyweight ? '+kg' : 'kg'}</div>
                <div>Reps</div>
                <div />
              </div>
              <div className="space-y-2 mt-1.5">
                {ex.sets.map((s, si) => (
                  <div key={si} className="grid grid-cols-[28px_1fr_1fr_60px] gap-2 items-center">
                    <div className={cx('num text-[15px] font-bold text-center', s.done ? 'text-acid' : 'text-dim')}>{si + 1}</div>
                    <NumInput value={s.weight} placeholder={ex.bodyweight ? 'BW' : '—'} onChange={(v) => setField(ei, si, 'weight', v)} className={cx(s.done && 'opacity-60')} />
                    <NumInput value={s.reps} placeholder={ex.repMax == null ? 'max' : '—'} onChange={(v) => setField(ei, si, 'reps', v)} className={cx(s.done && 'opacity-60')} />
                    <button onClick={() => toggle(ei, si)} className={cx('h-13 rounded-2xl text-[22px] font-bold transition active:scale-90', s.done ? 'bg-acid text-black shadow-[0_0_20px_-4px_rgb(200_255_62/0.7)]' : 'bg-surface-2 border border-line text-dim')} aria-label={s.done ? 'Undo set' : 'Log set'}>
                      ✓
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex gap-2 mt-3">
                <Button
                  size="sm"
                  onClick={() =>
                    update((x) => {
                      const sets = x.exercises[ei].sets
                      const last = sets[sets.length - 1]
                      sets.push({ weight: last?.weight ?? null, reps: last?.reps ?? null, done: false })
                      return x
                    })
                  }
                >
                  + Set
                </Button>
                {ex.sets.length > 1 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      update((x) => {
                        x.exercises[ei].sets.pop()
                        return x
                      })
                    }
                  >
                    − Set
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setOpenNote(openNote === ex.exId ? null : ex.exId)}>
                  {ex.note ? '📝 Note' : '+ Note'}
                </Button>
              </div>
              {(openNote === ex.exId || ex.note) && (
                <textarea
                  value={ex.note}
                  placeholder="How did it feel? Seat height, grip, pain…"
                  onChange={(e) =>
                    update((x) => {
                      x.exercises[ei].note = e.target.value
                      return x
                    })
                  }
                  className="mt-2 w-full min-h-20 rounded-2xl bg-surface-2 border border-line p-3 text-[14px] outline-none focus:border-acid/60"
                />
              )}
            </section>
          )
        })}

        <Button variant="danger" block onClick={() => setConfirm('discard')}>
          Discard workout
        </Button>
      </div>

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setConfirm(null)} />
          <div className="relative w-full max-w-sm rounded-3xl bg-[#121215] border border-line p-6 rise">
            {confirm === 'finish' && keptSets > 0 ? (
              <>
                <div className="font-display text-[22px] font-bold">{keptSets === total ? 'Finish workout?' : 'Finish early?'}</div>
                <p className="text-dim text-[14px] mt-2">
                  {keptSets === total
                    ? 'Every set logged. Nice work.'
                    : `Saving ${keptSets} of ${total} sets from ${keptExercises} exercise${keptExercises === 1 ? '' : 's'}${skippedExercises ? `, ${skippedExercises} skipped` : ''}. That’s fine — it still counts, and next time picks up where the plan goes next.`}
                </p>
                <p className="text-faint text-[12px] mt-2">Saved: sets you ticked ✓ or typed numbers into. Untouched pre-filled sets are left out.</p>
              </>
            ) : confirm === 'finish' ? (
              <>
                <div className="font-display text-[22px] font-bold">Nothing logged yet</div>
                <p className="text-dim text-[14px] mt-2">No sets were ticked or edited, so there’s nothing to save. Tick ✓ the sets you did, or end without saving.</p>
              </>
            ) : (
              <>
                <div className="font-display text-[22px] font-bold">Discard workout?</div>
                <p className="text-dim text-[14px] mt-2">All sets from this session will be lost.</p>
              </>
            )}
            <div className="flex gap-2 mt-5">
              <Button block onClick={() => setConfirm(null)}>
                {confirm === 'finish' && keptSets === 0 ? 'Keep going' : 'Cancel'}
              </Button>
              {confirm === 'finish' && keptSets > 0 ? (
                <Button block variant="primary" onClick={finish}>
                  Save {keptSets} set{keptSets === 1 ? '' : 's'}
                </Button>
              ) : (
                <Button block variant="danger" onClick={discard}>
                  {confirm === 'finish' ? 'Don’t save' : 'Discard'}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
