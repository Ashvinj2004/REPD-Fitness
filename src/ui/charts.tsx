import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { fmtDate } from '../lib/dates'

export interface Series {
  key: string
  label: string
  color: string
  dashed?: boolean
  dots?: boolean
  area?: boolean
}

/** Minimal dark line chart. `data` rows must have a `date` ('YYYY-MM-DD') plus the series keys. */
export function TrendChart({ data, series, height = 200, unit, domainPad = 1 }: { data: Record<string, number | string | null>[]; series: Series[]; height?: number; unit?: string; domainPad?: number }) {
  if (data.length < 2) return <div className="h-[120px] flex items-center justify-center text-[13px] text-faint">Log at least two entries to see a chart</div>
  return (
    <div style={{ height }} className="-ml-3">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d)} tick={{ fill: '#55555e', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis width={44} tick={{ fill: '#55555e', fontSize: 11 }} axisLine={false} tickLine={false} domain={[(min: number) => Math.floor(min - domainPad), (max: number) => Math.ceil(max + domainPad)]} allowDecimals={false} />
          <Tooltip
            contentStyle={{ background: '#16161a', border: '1px solid rgba(255,255,255,.1)', borderRadius: 14, fontSize: 13 }}
            labelFormatter={(d) => fmtDate(String(d), { weekday: 'short', day: 'numeric', month: 'short' })}
            formatter={(v, name) => [`${typeof v === 'number' ? Math.round(v * 10) / 10 : v}${unit ? ' ' + unit : ''}`, series.find((s) => s.key === name)?.label ?? name]}
          />
          {series.map((s) =>
            s.area ? (
              <Area key={s.key} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={2.5} fill={`url(#g-${s.key})`} dot={false} connectNulls isAnimationActive={false} />
            ) : (
              <Line key={s.key} type="monotone" dataKey={s.key} stroke={s.color} strokeWidth={s.dashed ? 1.5 : 2.5} strokeDasharray={s.dashed ? '4 4' : undefined} dot={s.dots ? { r: 2.5, fill: s.color, strokeWidth: 0 } : false} connectNulls isAnimationActive={false} />
            ),
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="flex gap-4 text-[12px] text-dim">
      {series.map((s) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="w-3 h-0.5 rounded" style={{ background: s.color }} />
          {s.label}
        </span>
      ))}
    </div>
  )
}
