import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import type { Daily, FoodEntry, Meal, Profile, Program, Workout } from '../../lib/db'
import { alive, db, getDaily, patch, patchDaily, remove } from '../../lib/db'
import { addDays, fmtDate } from '../../lib/dates'
import { useDayType, useScans, useTargets, useToday } from '../../lib/hooks'
import { ACTIVITY, GOALS } from '../../lib/nutrition'
import { Badge, Bar, Button, Card, Ring, Screen, SectionTitle, Sheet, cx, toast } from '../../ui/kit'
import { AddFoodSheet } from './AddFood'

export const MEALS: { id: Meal; label: string; icon: string }[] = [
  { id: 'breakfast', label: 'Breakfast', icon: '🌅' },
  { id: 'lunch', label: 'Lunch', icon: '☀️' },
  { id: 'dinner', label: 'Dinner', icon: '🌙' },
  { id: 'snacks', label: 'Snacks', icon: '🍌' },
]

export function Diet({ profile, program, workouts }: { profile: Profile; program: Program; workouts: Workout[] }) {
  const today = useToday()
  const [date, setDate] = useState(today)
  const scans = useScans()
  const isToday = date === today
  const dt = useDayType(program, workouts, today, profile.cycleStart)
  const trainedOnDate = workouts.some((w) => w.kind === 'workout' && w.date === date)
  const isTraining = isToday ? dt.isTraining : trainedOnDate
  const t = useTargets(profile, program, scans, isTraining)
  const foods = useLiveQuery(async () => alive(await db.foods.where('date').equals(date).toArray()).sort((a, b) => a.at - b.at), [date], []) ?? []
  const daily = useLiveQuery(() => getDaily(date), [date]) as Daily | undefined
  const [adding, setAdding] = useState<Meal | null>(null)
  const [why, setWhy] = useState(false)
  const [entry, setEntry] = useState<FoodEntry | null>(null)

  if (!t) return null
  const sum = foods.reduce((a, f) => ({ kcal: a.kcal + f.kcal, protein: a.protein + f.protein, fat: a.fat + f.fat, carbs: a.carbs + f.carbs }), { kcal: 0, protein: 0, fat: 0, carbs: 0 })
  const tgt = t.today
  const left = Math.round(tgt.kcal - sum.kcal)
  const water = daily?.waterMl ?? 0

  return (
    <Screen
      kicker={
        <span className="flex items-center gap-2">
          <button onClick={() => setDate(addDays(date, -1))} className="px-1 text-white/70">
            ‹
          </button>
          {isToday ? 'Today' : fmtDate(date, { weekday: 'short', day: 'numeric', month: 'short' })}
          {!isToday && (
            <button onClick={() => setDate(addDays(date, 1))} className="px-1 text-white/70">
              ›
            </button>
          )}
        </span>
      }
      title="Diet"
      right={<Badge tone={isTraining ? 'acid' : 'cyan'}>{isTraining ? 'Training day' : 'Rest day'}</Badge>}
    >
      <Card className="!p-5" hero>
        <div className="flex items-center gap-5">
          <Ring value={sum.kcal} max={tgt.kcal} size={140}>
            <div className="num text-[30px] font-bold leading-none">{Math.abs(left).toLocaleString()}</div>
            <div className={cx('text-[11px] font-semibold uppercase tracking-wider mt-1', left < 0 ? 'text-warn' : 'text-dim')}>{left < 0 ? 'kcal over' : 'kcal left'}</div>
          </Ring>
          <div className="flex-1 space-y-3">
            <MacroBar label="Protein" v={sum.protein} max={tgt.protein} color="var(--color-pink)" />
            <MacroBar label="Carbs" v={sum.carbs} max={tgt.carbs} color="var(--color-cyan)" />
            <MacroBar label="Fat" v={sum.fat} max={tgt.fat} color="var(--color-violet)" />
          </div>
        </div>
        <div className="flex items-center justify-between mt-4 pt-3 border-t border-line text-[13px]">
          <span className="text-dim num">
            {Math.round(sum.kcal).toLocaleString()} / {tgt.kcal.toLocaleString()} kcal
          </span>
          <button className="text-acid font-medium" onClick={() => setWhy(true)}>
            Why these numbers?
          </button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-3">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-cyan">Water</div>
              <div className="num text-[26px] font-bold">
                {(water / 1000).toFixed(2)}
                <span className="text-dim text-[15px] font-medium"> / {(t.water.ml / 1000).toFixed(1)} L</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button className="h-12 px-3 rounded-2xl bg-surface-2 border border-line text-[13px] font-bold active:scale-95" onClick={() => patchDaily(date, { waterMl: Math.max(0, water - 250) })}>
                −
              </button>
              <button className="h-12 px-4 rounded-2xl bg-cyan/15 border border-cyan/30 text-cyan text-[14px] font-bold active:scale-95" onClick={() => patchDaily(date, { waterMl: water + 250 })}>
                +250
              </button>
              <button className="h-12 px-4 rounded-2xl bg-cyan/15 border border-cyan/30 text-cyan text-[14px] font-bold active:scale-95" onClick={() => patchDaily(date, { waterMl: water + 500 })}>
                +500
              </button>
            </div>
          </div>
          <div className="mt-3">
            <Bar value={water} max={t.water.ml} color="var(--color-cyan)" />
          </div>
          <div className="text-[12px] text-faint mt-2">{t.water.parts.map((p) => `${p.label} ${p.ml} ml`).join(' · ')}</div>
        </Card>

        {profile.creatine && (
          <Card onClick={() => patchDaily(date, { creatine: !daily?.creatine })}>
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold">Creatine · {profile.creatineG} g</div>
                <div className="text-[12px] text-dim">Any time of day. Consistency is what matters.</div>
              </div>
              <span className={cx('w-12 h-12 rounded-2xl flex items-center justify-center text-[22px] font-bold transition', daily?.creatine ? 'bg-acid text-black' : 'bg-surface-2 border border-line text-faint')}>✓</span>
            </div>
          </Card>
        )}
      </div>

      {MEALS.map((m) => {
        const items = foods.filter((f) => f.meal === m.id)
        const k = items.reduce((a, f) => a + f.kcal, 0)
        return (
          <div key={m.id}>
            <SectionTitle
              right={
                <span className="text-[12px] text-dim num">{k ? `${Math.round(k)} kcal` : ''}</span>
              }
            >
              {m.icon} {m.label}
            </SectionTitle>
            <div className="mt-2 rounded-3xl bg-surface border border-line overflow-hidden">
              {items.map((f) => (
                <button key={f.id} onClick={() => setEntry(f)} className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 border-b border-line active:bg-surface-2">
                  <div className="min-w-0">
                    <div className="font-medium truncate">{f.label}</div>
                    <div className="text-[12px] text-dim num">
                      {f.grams ? `${f.grams} g · ` : ''}P {Math.round(f.protein)} · C {Math.round(f.carbs)} · F {Math.round(f.fat)}
                    </div>
                  </div>
                  <div className="num font-semibold">{Math.round(f.kcal)}</div>
                </button>
              ))}
              <button onClick={() => setAdding(m.id)} className="w-full h-13 text-acid font-semibold text-[15px] active:bg-surface-2">
                + Add food
              </button>
            </div>
          </div>
        )
      })}

      {adding && <AddFoodSheet meal={adding} date={date} onClose={() => setAdding(null)} />}

      <Sheet open={!!entry} onClose={() => setEntry(null)} title={entry?.label}>
        {entry && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                ['kcal', entry.kcal],
                ['P', entry.protein],
                ['C', entry.carbs],
                ['F', entry.fat],
              ].map(([l, v]) => (
                <div key={l} className="rounded-2xl bg-surface-2 py-3">
                  <div className="num text-[20px] font-bold">{Math.round(v as number)}</div>
                  <div className="text-[11px] text-dim">{l}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              {MEALS.map((m) => (
                <button key={m.id} onClick={() => patch<FoodEntry>('foods', entry.id, { meal: m.id }).then(() => setEntry(null))} className={cx('flex-1 h-11 rounded-xl text-[12px] font-semibold border', entry.meal === m.id ? 'bg-white text-black' : 'border-line text-dim')}>
                  {m.label}
                </button>
              ))}
            </div>
            <Button
              variant="danger"
              block
              onClick={async () => {
                await remove('foods', entry.id)
                setEntry(null)
                toast('Removed')
              }}
            >
              Delete
            </Button>
          </div>
        )}
      </Sheet>

      <Sheet open={why} onClose={() => setWhy(false)} title="How your targets work">
        <div className="space-y-3 text-[14px] text-dim">
          <p>
            <b className="text-white">Resting burn:</b> {t.result.rmr} kcal ({t.result.rmrMethod}), the best-validated equation for that kind of input.
          </p>
          <p>
            <b className="text-white">Maintenance:</b> × {ACTIVITY[profile.activity].factor} for “{ACTIVITY[profile.activity].label}” = {t.result.tdee} kcal.
          </p>
          <p>
            <b className="text-white">Goal:</b> {GOALS[profile.goal].label} → {t.result.goalDelta >= 0 ? '+' : ''}
            {t.result.goalDelta} kcal{profile.kcalAdjust ? `, plus ${profile.kcalAdjust > 0 ? '+' : ''}${profile.kcalAdjust} kcal of coach adjustments` : ''}. Deficits are capped at 500 kcal/day, since bigger ones blunted muscle gain in a 2021 meta-analysis.
          </p>
          <p>
            <b className="text-white">Protein:</b> {t.result.proteinPerKg} g/kg. Studies show gains level off around 1.6 g/kg; the higher end helps protect muscle while dieting.
          </p>
          <p>
            <b className="text-white">Fat</b> ~25% of calories (never below 0.6 g/kg). <b className="text-white">Carbs</b> fill the rest and shift onto training days, with the same weekly total.
          </p>
          <p>
            <b className="text-white">Water:</b> EFSA recommends 2.0 L (women) / 2.5 L (men) total water a day; about 20% comes from food. We add extra for training sweat. Creatine doesn’t dehydrate you, so it only adds the glass you mix it in.
          </p>
          {t.result.notes.map((n) => (
            <p key={n} className="text-warn">
              {n}
            </p>
          ))}
          <p className="text-faint text-[12px]">Want different numbers? Profile → Nutrition lets you set your own targets.</p>
        </div>
      </Sheet>
    </Screen>
  )
}

function MacroBar({ label, v, max, color }: { label: string; v: number; max: number; color: string }) {
  return (
    <div>
      <div className="flex justify-between text-[12px] mb-1">
        <span className="font-semibold" style={{ color }}>
          {label}
        </span>
        <span className="text-dim num">
          {Math.round(v)}/{max} g
        </span>
      </div>
      <Bar value={v} max={max} color={color} thin />
    </div>
  )
}
