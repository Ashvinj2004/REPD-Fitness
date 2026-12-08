import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import type { Profile } from '../../lib/db'
import { kvGet, kvSet, patch, patchDaily } from '../../lib/db'
import { addDays, daysBetween, fmtDate } from '../../lib/dates'
import { useDailies, useToday } from '../../lib/hooks'
import { coach, rollingAvg } from '../../lib/nutrition'
import { Legend, TrendChart } from '../../ui/charts'
import { Button, Card, NumInput, SectionTitle, Stat, cx, toast } from '../../ui/kit'

export function BodyTab({ profile }: { profile: Profile }) {
  const today = useToday()
  const dailies = useDailies()
  const weights = dailies.filter((d) => d.weightKg).map((d) => ({ date: d.id, kg: d.weightKg! }))
  const waists = dailies.filter((d) => d.waistCm).map((d) => ({ date: d.id, cm: d.waistCm! }))
  const todayRow = dailies.find((d) => d.id === today)
  const [w, setW] = useState<number | null>(null)
  const [waist, setWaist] = useState<number | null>(null)
  const coachAt = useLiveQuery(() => kvGet<string>('coachAppliedAt'), [], undefined)

  const c = coach(profile, weights, waists, today)
  const avg = rollingAvg(weights, today)
  const prevAvg = rollingAvg(weights, addDays(today, -7))
  const lastWaist = waists[waists.length - 1]
  const waistDue = !lastWaist || daysBetween(lastWaist.date, today) >= 14
  const cooldown = coachAt && daysBetween(coachAt, today) < 7

  const chartData = weights.slice(-90).map((p) => ({ date: p.date, weight: p.kg, avg: Math.round((rollingAvg(weights, p.date) ?? p.kg) * 10) / 10 }))

  async function logWeight() {
    if (!w) return
    await patchDaily(today, { weightKg: w })
    await patch<Profile>('profile', 'me', { weightKg: w })
    setW(null)
    toast('Weight logged ✓')
  }

  return (
    <>
      <Card glow={!todayRow?.weightKg}>
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">Morning weigh-in</div>
        {todayRow?.weightKg ? (
          <div className="flex items-end justify-between mt-1">
            <div className="num text-[34px] font-bold">
              {todayRow.weightKg}
              <span className="text-dim text-[16px]"> kg</span>
            </div>
            <button className="text-dim text-[13px] pb-2" onClick={() => patchDaily(today, { weightKg: null })}>
              Edit
            </button>
          </div>
        ) : (
          <div className="flex gap-2 mt-2">
            <NumInput value={w} onChange={setW} placeholder={weights.length ? String(weights[weights.length - 1].kg) : 'kg'} suffix="kg" className="flex-1" />
            <Button variant="primary" className="!h-13" onClick={logWeight} disabled={!w}>
              Log
            </Button>
          </div>
        )}
        <div className="text-[12px] text-faint mt-2">After the bathroom, before food or water. Same scale each time.</div>
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Card>
          <Stat label="7-day avg" value={avg ? avg.toFixed(1) : '—'} unit="kg" sub={avg && prevAvg ? `${avg - prevAvg >= 0 ? '+' : ''}${(avg - prevAvg).toFixed(2)} vs last wk` : undefined} />
        </Card>
        <Card>
          <Stat label="Waist" value={lastWaist ? lastWaist.cm : '—'} unit="cm" sub={lastWaist ? fmtDate(lastWaist.date) : 'not logged'} />
        </Card>
      </div>

      <Card className={cx(c.tone === 'good' && 'border-acid/30', c.tone === 'down' && 'border-warn/30', c.tone === 'up' && 'border-cyan/30')}>
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Coach</div>
        <div className={cx('font-display text-[22px] font-bold mt-1', c.tone === 'good' && 'text-acid', c.tone === 'down' && 'text-warn', c.tone === 'up' && 'text-cyan')}>{c.title}</div>
        <div className="text-[14px] text-dim mt-1">{c.detail}</div>
        {c.kcalChange !== 0 && (
          <div className="mt-3">
            <Button
              size="sm"
              disabled={!!cooldown}
              onClick={async () => {
                await patch<Profile>('profile', 'me', { kcalAdjust: (profile.kcalAdjust || 0) + c.kcalChange })
                await kvSet('coachAppliedAt', today)
                toast(`Targets updated: ${c.kcalChange > 0 ? '+' : ''}${c.kcalChange} kcal of carbs`)
              }}
            >
              {cooldown ? 'Applied — give it a week' : 'Apply to my targets'}
            </Button>
          </div>
        )}
        {profile.kcalAdjust !== 0 && <div className="text-[12px] text-faint mt-2">Coach adjustments so far: {profile.kcalAdjust > 0 ? '+' : ''}{profile.kcalAdjust} kcal/day</div>}
      </Card>

      <SectionTitle right={<Legend series={[{ key: 'w', label: 'Daily', color: '#55555e' }, { key: 'a', label: '7-day avg', color: '#c8ff3e' }]} />}>Weight</SectionTitle>
      <Card>
        <TrendChart
          data={chartData}
          unit="kg"
          series={[
            { key: 'weight', label: 'Daily', color: '#6b6b76', dots: true, dashed: true },
            { key: 'avg', label: '7-day avg', color: '#c8ff3e', area: true },
          ]}
        />
        {profile.weightMin != null && profile.weightMax != null && <div className="text-[12px] text-faint mt-1">Target band {profile.weightMin}–{profile.weightMax} kg (weekly average)</div>}
      </Card>

      <SectionTitle>Waist</SectionTitle>
      <Card>
        {waistDue && (
          <div className="flex gap-2 mb-3">
            <NumInput value={waist} onChange={setWaist} placeholder="Around the navel" suffix="cm" className="flex-1" />
            <Button
              className="!h-13"
              disabled={!waist}
              onClick={async () => {
                await patchDaily(today, { waistCm: waist })
                setWaist(null)
                toast('Waist logged ✓')
              }}
            >
              Log
            </Button>
          </div>
        )}
        <TrendChart data={waists.map((x) => ({ date: x.date, waist: x.cm }))} unit="cm" series={[{ key: 'waist', label: 'Waist', color: '#5ee7ff', dots: true, area: true }]} />
        <div className="text-[12px] text-faint mt-1">{waistDue ? 'Every ~2 weeks, relaxed, tape level at the belly button.' : `Next check around ${fmtDate(addDays(lastWaist!.date, 14))}.`}</div>
      </Card>
    </>
  )
}
