import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function Screen({ title, kicker, right, children }: { title: string; kicker?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="screen-bg min-h-full px-4 pt-safe pb-40">
      <header className="flex items-end justify-between gap-3 pt-3 pb-5 intro-pop">
        <div className="min-w-0">
          {kicker && <div className="text-[11px] font-bold tracking-[0.18em] uppercase text-accent">{kicker}</div>}
          <h1 className="font-display text-[32px] leading-none font-bold tracking-tight truncate mt-1.5">{title}</h1>
        </div>
        {right}
      </header>
      <div className="space-y-3 stagger">{children}</div>
    </div>
  )
}

/** `glow` = highlighted card in the tab's accent; `hero` = the big top card of a screen. */
export function Card({ children, className, onClick, glow, hero }: { children: ReactNode; className?: string; onClick?: () => void; glow?: boolean; hero?: boolean }) {
  const C = onClick ? 'button' : 'div'
  return (
    <C onClick={onClick} className={cx('block w-full text-left rounded-3xl bg-surface card-sheen border border-line p-4 rise', onClick && 'active:scale-[0.99] transition', glow && 'glow-accent', hero && 'hero !rounded-[28px]', className)}>
      {children}
    </C>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between pt-3 px-1">
      <h2 className="flex items-center gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-dim">
        <span className="w-1.5 h-1.5 rounded-full bg-accent shadow-[0_0_8px_var(--accent)]" />
        {children}
      </h2>
      {right}
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'subtle' | 'danger'; size?: 'md' | 'lg' | 'sm'; block?: boolean }
export function Button({ variant = 'subtle', size = 'md', block, className, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-2xl font-semibold transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100 select-none',
        size === 'lg' && 'h-14 px-6 text-[17px]',
        size === 'md' && 'h-12 px-5 text-[15px]',
        size === 'sm' && 'h-9 px-3.5 text-[13px] rounded-xl',
        variant === 'primary' && 'bg-accent text-black shadow-[0_10px_34px_-12px_var(--accent)]',
        variant === 'subtle' && 'bg-surface-2 text-white border border-line',
        variant === 'ghost' && 'text-dim hover:text-white',
        variant === 'danger' && 'bg-bad/15 text-bad border border-bad/30',
        block && 'w-full',
        className,
      )}
    />
  )
}

export function Chip({ active, children, onClick, className }: { active?: boolean; children: ReactNode; onClick?: () => void; className?: string }) {
  return (
    <button onClick={onClick} className={cx('h-10 px-4 rounded-full text-[14px] font-medium border transition whitespace-nowrap active:scale-95', active ? 'bg-accent text-black border-transparent font-semibold shadow-[0_4px_18px_-6px_color-mix(in_srgb,var(--accent)_75%,transparent)]' : 'bg-surface border-line text-dim', className)}>
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex p-1 rounded-2xl bg-surface border border-line">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx('flex-1 h-10 rounded-xl text-[14px] font-semibold transition', value === o.value ? 'bg-surface-2 text-white shadow ring-1 ring-[color-mix(in_srgb,var(--accent)_45%,transparent)]' : 'text-dim')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <div className="text-[12px] font-medium text-dim mb-1.5 px-1">{label}</div>
      {children}
      {hint && <div className="text-[12px] text-faint mt-1.5 px-1">{hint}</div>}
    </label>
  )
}

export const inputCls = 'w-full h-13 px-4 rounded-2xl bg-surface-2 border border-line text-[17px] outline-none focus:border-[color-mix(in_srgb,var(--accent)_60%,transparent)] placeholder:text-faint'

export function NumInput({ value, onChange, placeholder, suffix, className, step = 'any', autoFocus }: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string; suffix?: string; className?: string; step?: string; autoFocus?: boolean }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  useEffect(() => {
    const parsed = text === '' ? null : Number(text.replace(',', '.'))
    if (parsed !== value) setText(value == null ? '' : String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <div className={cx('relative', className)}>
      <input
        type="text"
        inputMode="decimal"
        step={step}
        autoFocus={autoFocus}
        value={text}
        placeholder={placeholder}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, '')
          setText(t)
          const n = t === '' ? null : Number(t.replace(',', '.'))
          if (n === null || !Number.isNaN(n)) onChange(n)
        }}
        className={cx(inputCls, 'num font-semibold', suffix && 'pr-12')}
      />
      {suffix && <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[13px] text-faint pointer-events-none">{suffix}</span>}
    </div>
  )
}

export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <button onClick={() => onChange(!on)} className="w-full flex items-center justify-between gap-4 py-2 text-left">
      <div>
        <div className="text-[15px] font-medium">{label}</div>
        {hint && <div className="text-[12px] text-dim mt-0.5">{hint}</div>}
      </div>
      <span className={cx('shrink-0 w-12 h-7 rounded-full p-0.5 transition', on ? 'bg-accent shadow-[0_0_14px_-2px_var(--accent)]' : 'bg-surface-2 border border-line')}>
        <span className={cx('block w-6 h-6 rounded-full transition', on ? 'translate-x-5 bg-black' : 'bg-dim')} />
      </span>
    </button>
  )
}

/** Starts at 0 and animates to the real value once it's on screen (bars fill, rings draw). */
function useDrawIn(): boolean {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(t)
  }, [])
  return shown
}

export function Bar({ value, max, color = 'var(--accent)', thin }: { value: number; max: number; color?: string; thin?: boolean }) {
  const shown = useDrawIn()
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const over = value > max * 1.05
  const c = over ? 'var(--color-warn)' : color
  return (
    <div className={cx('w-full rounded-full bg-white/[0.06] overflow-hidden', thin ? 'h-1.5' : 'h-2.5')}>
      <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: `${shown ? pct : 0}%`, background: c, boxShadow: pct > 0 ? `0 0 10px -1px ${c}` : undefined }} />
    </div>
  )
}

export function Ring({ value, max, size = 132, stroke = 12, children, color = 'var(--accent)' }: { value: number; max: number; size?: number; stroke?: number; children?: ReactNode; color?: string }) {
  const shown = useDrawIn()
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = shown && max > 0 ? Math.min(1, value / max) : 0
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgb(255 255 255 / 0.06)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)', filter: `drop-shadow(0 0 8px ${color})` }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}

/**
 * Page scroll lock shared by all open sheets. A counter (not "save & restore previous value") so that
 * sheets opening/closing in the same render — e.g. a sheet closing its parent — can never leave the page stuck.
 */
let scrollLocks = 0
const applyScrollLock = () => {
  document.body.style.overflow = scrollLocks > 0 ? 'hidden' : ''
}
if (typeof document !== 'undefined') applyScrollLock() // also clears a stale lock after hot reload

export function Sheet({ open, onClose, title, children, full }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; full?: boolean }) {
  useEffect(() => {
    if (!open) return
    scrollLocks++
    applyScrollLock()
    return () => {
      scrollLocks = Math.max(0, scrollLocks - 1)
      applyScrollLock()
    }
  }, [open])
  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('relative w-full max-w-lg bg-[#0f0f12] border-t border-line rounded-t-[28px] flex flex-col rise overflow-hidden', full ? 'h-[92dvh]' : 'max-h-[88dvh]')}>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40" style={{ background: 'radial-gradient(70% 100% at 50% 0%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 70%)' }} />
        <div className="relative mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/15" />
        <div className="relative flex items-center justify-between px-5 pt-3 pb-2">
          <div className="font-display text-[20px] font-bold">{title}</div>
          <button onClick={onClose} className="w-10 h-10 -mr-2 rounded-full text-dim text-xl active:bg-white/5" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="relative overflow-y-auto px-5 pb-safe pb-6 flex-1">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Stat({ label, value, unit, sub, accent }: { label: string; value: ReactNode; unit?: string; sub?: ReactNode; accent?: string }) {
  return (
    <div>
      <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">{label}</div>
      <div className="num text-[26px] font-bold leading-tight mt-1 intro-pop" style={accent ? { color: accent } : undefined}>
        {value}
        {unit && <span className="text-[14px] text-dim font-medium ml-1">{unit}</span>}
      </div>
      {sub && <div className="text-[12px] text-dim mt-0.5">{sub}</div>}
    </div>
  )
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-10 px-6">
      <div className="mx-auto mb-4 w-16 h-16 rounded-[22px] flex items-center justify-center text-[30px] intro-float" style={{ background: 'color-mix(in srgb, var(--accent) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)', boxShadow: '0 0 40px -12px var(--accent)' }}>
        {icon}
      </div>
      <div className="font-display text-[18px] font-semibold">{title}</div>
      {children && <div className="text-[14px] text-dim mt-1.5">{children}</div>}
    </div>
  )
}

let toastSet: ((s: string | null) => void) | null = null
export function toast(msg: string) {
  toastSet?.(msg)
}
export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    toastSet = setMsg
    return () => {
      toastSet = null
    }
  }, [])
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), 2600)
    return () => clearTimeout(t)
  }, [msg])
  if (!msg) return null
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-28 z-[60] px-5 py-3 rounded-2xl glass border border-line text-[14px] font-medium rise shadow-2xl max-w-[90vw]">
      {msg}
    </div>
  )
}

export function Badge({ children, tone = 'acid' }: { children: ReactNode; tone?: 'acid' | 'cyan' | 'warn' | 'dim' | 'violet' | 'accent' }) {
  const t = {
    accent: 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-accent border-[color-mix(in_srgb,var(--accent)_35%,transparent)]',
    acid: 'bg-acid/12 text-acid border-acid/30',
    cyan: 'bg-cyan/10 text-cyan border-cyan/30',
    warn: 'bg-warn/10 text-warn border-warn/30',
    violet: 'bg-violet/10 text-violet border-violet/30',
    dim: 'bg-white/5 text-dim border-line',
  }[tone]
  return <span className={cx('inline-flex items-center gap-1 h-6 px-2.5 rounded-full border text-[11px] font-bold tracking-wide uppercase', t)}>{children}</span>
}
