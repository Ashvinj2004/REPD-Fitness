import { useState } from 'react'
import type { Profile, Scan } from '../../lib/db'
import { patch, remove, save } from '../../lib/db'
import { addDays, daysBetween, fmtDate } from '../../lib/dates'
import { useScans, useToday } from '../../lib/hooks'
import { TrendChart } from '../../ui/charts'
import { Button, Card, Empty, SectionTitle, Sheet, Segmented, cx, toast } from '../../ui/kit'
import { ScanForm, emptyScan, type ScanDraft } from './ScanForm'

type Metric = { key: keyof Scan; label: string; unit: string; good: 'up' | 'down' | 'none'; dp: number }
const METRICS: Metric[] = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', good: 'none', dp: 1 },
  { key: 'smmKg', label: 'Skeletal muscle', unit: 'kg', good: 'up', dp: 1 },
  { key: 'fatMassKg', label: 'Fat mass', unit: 'kg', good: 'down', dp: 1 },
  { key: 'bodyFatPct', label: 'Body fat', unit: '%', good: 'down', dp: 1 },
  { key: 'visceral', label: 'Visceral fat', unit: 'lvl', good: 'down', dp: 0 },
]

export function ScansTab({ profile }: { profile: Profile }) {
  const today = useToday()
  const scans = useScans()
  const [draft, setDraft] = useState<ScanDraft | null>(null)
  const [auto, setAuto] = useState(false)
  const [vs, setVs] = useState<'first' | 'prev'>('first')
  const [chart, setChart] = useState<'bodyFatPct' | 'smmKg' | 'fatMassKg'>('bodyFatPct')
  const latest = scans[scans.length - 1]
  const base = vs === 'first' ? scans[0] : scans[scans.length - 2]
  const nextScan = latest ? addDays(latest.date, profile.rescanEveryWeeks * 7) : null

  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="primary"
          onClick={() => {
            setAuto(true)
            setDraft(emptyScan(profile.weightKg))
          }}
        >
          📄 Upload scan
        </Button>
        <Button
          onClick={() => {
            setAuto(false)
            setDraft(emptyScan(profile.weightKg))
          }}
        >
          ✍️ Enter manually
        </Button>
      </div>
      {nextScan && <div className="text-[12px] text-faint px-1">{daysBetween(today, nextScan) > 0 ? `Next rescan around ${fmtDate(nextScan)} (every ${profile.rescanEveryWeeks} weeks). Same time of day, on a rest day or before training.` : 'Rescan due — same time of day, on a rest day or before training.'}</div>}

      {scans.length === 0 && (
        <Card>
          <Empty icon="🧬" title="No scans yet">
            Add an InBody / DEXA / smart-scale reading to track muscle vs fat — not just weight.
          </Empty>
        </Card>
      )}

      {scans.length >= 2 && base && latest && (
        <>
          <SectionTitle>Your change</SectionTitle>
          <Segmented value={vs} onChange={setVs} options={[{ value: 'first', label: 'Since first scan' }, { value: 'prev', label: 'Since last scan' }]} />
          <Card>
            <div className="text-[12px] text-dim mb-3">
              {fmtDate(base.date, { day: 'numeric', month: 'short', year: '2-digit' })} → {fmtDate(latest.date, { day: 'numeric', month: 'short', year: '2-digit' })} · {Math.round(daysBetween(base.date, latest.date) / 7)} weeks
            </div>
            <div className="space-y-3">
              {METRICS.map((m) => {
                const a = base[m.key] as number | null | undefined
                const b = latest[m.key] as number | null | undefined
                if (a == null || b == null) return null
                const d = b - a
                const good = m.good === 'none' ? null : (m.good === 'up' ? d > 0 : d < 0)
                return (
                  <div key={m.key} className="flex items-center justify-between">
                    <div className="text-[14px]">{m.label}</div>
                    <div className="flex items-center gap-3 num">
                      <span className="text-dim text-[14px]">
                        {a.toFixed(m.dp)} → <span className="text-white">{b.toFixed(m.dp)}</span>
                      </span>
                      <span className={cx('min-w-16 text-right font-bold text-[15px]', d === 0 ? 'text-dim' : good == null ? 'text-white' : good ? 'text-acid' : 'text-warn')}>
                        {d > 0 ? '+' : ''}
                        {d.toFixed(m.dp)} {m.unit}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </Card>

          <SectionTitle>Trend</SectionTitle>
          <Segmented
            value={chart}
            onChange={setChart}
            options={[
              { value: 'bodyFatPct', label: 'Body fat %' },
              { value: 'smmKg', label: 'Muscle' },
              { value: 'fatMassKg', label: 'Fat mass' },
            ]}
          />
          <Card>
            <TrendChart data={scans.map((s) => ({ date: s.date, v: (s[chart] as number | null) ?? null }))} unit={chart === 'bodyFatPct' ? '%' : 'kg'} series={[{ key: 'v', label: chart === 'bodyFatPct' ? 'Body fat' : chart === 'smmKg' ? 'Skeletal muscle' : 'Fat mass', color: chart === 'smmKg' ? '#c8ff3e' : '#ff6bb5', dots: true, area: true }]} />
          </Card>
        </>
      )}

      {scans.length > 0 && (
        <>
          <SectionTitle>All scans</SectionTitle>
          <Card className="!p-0 overflow-hidden">
            {[...scans].reverse().map((s) => (
              <button key={s.id} onClick={() => setDraft({ ...s })} className="w-full text-left flex items-center justify-between px-4 py-3 border-b border-line last:border-0 active:bg-surface-2">
                <div>
                  <div className="font-medium">{fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                  <div className="text-[12px] text-dim num">
                    {s.weightKg} kg{s.bodyFatPct != null ? ` · ${s.bodyFatPct}% fat` : ''}
                    {s.smmKg != null ? ` · ${s.smmKg} kg muscle` : ''}
                  </div>
                </div>
                <span className="text-faint">›</span>
              </button>
            ))}
          </Card>
        </>
      )}

      <Sheet open={!!draft} onClose={() => setDraft(null)} title="Body scan" full>
        {draft && (
          <div className="space-y-3">
            <ScanForm value={draft} onChange={setDraft} autoUpload={auto} />
            <Button
              variant="primary"
              size="lg"
              block
              disabled={!draft.weightKg}
              onClick={async () => {
                await save<Scan>('scans', draft)
                if (draft.date >= (latest?.date ?? '')) await patch<Profile>('profile', 'me', { weightKg: draft.weightKg })
                toast('Scan saved — targets updated ✓')
                setDraft(null)
              }}
            >
              Save scan
            </Button>
            {'id' in draft && (
              <Button
                variant="danger"
                block
                onClick={async () => {
                  await remove('scans', (draft as Scan).id)
                  setDraft(null)
                }}
              >
                Delete scan
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </>
  )
}
