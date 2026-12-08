import { useState } from 'react'
import type { Program, Workout } from '../../lib/db'
import { remove } from '../../lib/db'
import { fmtDate, fmtDuration } from '../../lib/dates'
import { doneSets, e1rm, summarize } from '../../lib/training'
import { Badge, Button, Card, Empty, Sheet, toast } from '../../ui/kit'

export function HistoryTab({ workouts }: { workouts: Workout[]; program: Program }) {
  const [open, setOpen] = useState<Workout | null>(null)
  const list = workouts.filter((w) => w.kind === 'workout')
  if (!list.length)
    return (
      <Card>
        <Empty icon="🗓" title="No workouts yet">
          Finished sessions show up here.
        </Empty>
      </Card>
    )
  return (
    <>
      <Card className="!p-0 overflow-hidden">
        {list.map((w) => {
          const sets = w.exercises.reduce((a, e) => a + doneSets(e).length, 0)
          const vol = w.exercises.reduce((a, e) => a + doneSets(e).reduce((b, s) => b + (s.weight ?? 0) * (s.reps ?? 0), 0), 0)
          return (
            <button key={w.id} onClick={() => setOpen(w)} className="w-full text-left flex items-center justify-between gap-3 px-4 py-3.5 border-b border-line last:border-0 active:bg-surface-2">
              <div className="min-w-0">
                <div className="font-semibold flex items-center gap-2">
                  {w.dayName}
                  {w.deload && <Badge tone="violet">Deload</Badge>}
                  {w.partial && <Badge tone="dim">Partial</Badge>}
                  {w.progressed.length > 0 && <Badge>↑ {w.progressed.length}</Badge>}
                </div>
                <div className="text-[12px] text-dim num">
                  {fmtDate(w.date, { weekday: 'short', day: 'numeric', month: 'short' })} · {fmtDuration(w.finishedAt - w.startedAt)} · {sets} sets · {Math.round(vol).toLocaleString()} kg
                </div>
              </div>
              <span className="text-faint">›</span>
            </button>
          )
        })}
      </Card>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.dayName} full>
        {open && (
          <div className="space-y-3">
            <div className="text-dim text-[14px]">
              {fmtDate(open.date, { weekday: 'long', day: 'numeric', month: 'long' })} · {new Date(open.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {fmtDuration(open.finishedAt - open.startedAt)}
            </div>
            {open.exercises.map((e, i) => {
              const sets = doneSets(e)
              const best = Math.max(0, ...sets.map((s) => e1rm(s.weight ?? 0, s.reps ?? 0)))
              return (
                <div key={i} className="rounded-2xl bg-surface border border-line p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold">{e.name}</div>
                    {open.progressed.includes(e.exId) && <Badge>↑ weight</Badge>}
                  </div>
                  <div className="mt-2 space-y-1">
                    {sets.map((s, j) => (
                      <div key={j} className="flex justify-between text-[14px] num">
                        <span className="text-dim">Set {j + 1}</span>
                        <span>
                          {e.bodyweight ? (s.weight ? `BW+${s.weight}` : 'BW') : `${s.weight ?? 0} kg`} × {s.reps}
                        </span>
                      </div>
                    ))}
                  </div>
                  {!e.bodyweight && best > 0 && <div className="text-[12px] text-faint mt-2 num">Est. 1RM {best.toFixed(1)} kg · {summarize(sets, false)}</div>}
                  {e.note && <div className="text-[13px] text-dim mt-2 italic">“{e.note}”</div>}
                </div>
              )
            })}
            <Button
              variant="danger"
              block
              onClick={async () => {
                await remove('workouts', open.id)
                setOpen(null)
                toast('Workout deleted')
              }}
            >
              Delete workout
            </Button>
          </div>
        )}
      </Sheet>
    </>
  )
}
