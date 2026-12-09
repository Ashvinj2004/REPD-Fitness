import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Activity, DayDef, Experience, Goal, Profile, Program, Scan, Sex, Split } from '../lib/db'
import { kvSet, patch, save } from '../lib/db'
import { ymd } from '../lib/dates'
import { ACTIVITY, GOALS, computeTargets, creatineDose, waterTarget } from '../lib/nutrition'
import { SPLITS, blankProgram, generateCustom, generateProgram, trainingDaysPerWeek, type CustomDay } from '../lib/programs'
import { SplitBuilder } from './workout/SplitBuilder'
import { importPlanFile } from '../lib/planImport'
import { cloudEnabled, signIn, useCloud } from '../lib/cloud'
import { Button, Card, Field, NumInput, Segmented, cx, inputCls, toast } from '../ui/kit'
import { ScanForm, emptyScan } from './progress/ScanForm'
import { RolePicker, StaffSetup, type Role } from './RoleSetup'

type Step = 'welcome' | 'basics' | 'activity' | 'scan' | 'goal' | 'creatine' | 'split' | 'summary'
const ORDER: Step[] = ['welcome', 'basics', 'activity', 'scan', 'goal', 'creatine', 'split', 'summary']

export function defaultProfile(): Profile {
  return {
    id: 'me',
    updatedAt: 0,
    onboarded: false,
    name: '',
    sex: 'male',
    age: 22,
    heightCm: 175,
    weightKg: 75,
    activity: 'light',
    goal: 'muscle',
    experience: 'intermediate',
    creatine: false,
    creatineG: 5,
    kcalAdjust: 0,
    compoundIncrement: 2.5,
    smallIncrement: 1.25,
    deloadEveryWeeks: 7,
    rescanEveryWeeks: 7,
    cycleStart: ymd(),
    sound: true,
    vibrate: true,
    acceptedDisclaimer: false,
    cardioGoalMin: 25,
    stepsGoal: 8000,
  }
}

export function Onboarding({ existing = null }: { existing?: Profile | null }) {
  const cloud = useCloud()
  const [step, setStep] = useState<Step>('welcome')
  // A trainer/owner switching to "I train" comes back here with role already set: skip the picker.
  const [role, setRole] = useState<Role | null>(existing?.role === 'lifter' ? 'lifter' : null)
  const [p, setP] = useState<Profile>(() => ({ ...defaultProfile(), name: existing?.name || (cloud.user?.name ?? '').split(' ')[0] || '' }))
  // Signed in after the screen opened: fill in the first name from Google (only if they haven't typed one).
  useEffect(() => {
    const first = (cloud.user?.name ?? '').split(' ')[0]
    if (first) setP((x) => (x.name ? x : { ...x, name: first }))
  }, [cloud.user?.name])
  const [scan, setScan] = useState<Omit<Scan, 'id' | 'updatedAt'> | null>(null)
  const [scanAuto, setScanAuto] = useState(false)
  const [split, setSplit] = useState<Split | null>(null)
  const [mode, setMode] = useState<'auto' | 'self'>('auto')
  const [imported, setImported] = useState<DayDef[] | null>(null)
  const [custom, setCustom] = useState<CustomDay[]>(() => (['push', 'pull', 'legs', 'rest', 'upper', 'lower', 'rest'] as const).map((focus) => ({ focus })))
  const [busy, setBusy] = useState(false)
  const up = (c: Partial<Profile>) => setP((x) => ({ ...x, ...c }))
  const idx = ORDER.indexOf(step)
  const next = () => setStep(ORDER[Math.min(ORDER.length - 1, idx + 1)])
  const back = () => {
    // From the first lifter step, go back to "How will you use REPD?" (unless they came from switching roles in Me).
    if (step === 'basics' && existing?.role !== 'lifter') return setRole(null)
    setStep(ORDER[Math.max(0, idx - 1)])
  }

  const days = useMemo<DayDef[]>(() => {
    if (imported) return imported
    if (!split) return []
    if (split === 'custom') return generateCustom(custom, p.goal, p.experience, mode === 'auto')
    return mode === 'auto' ? generateProgram(split, p.goal, p.experience) : blankProgram(split)
  }, [split, mode, p.goal, p.experience, imported, custom])

  const fullScan = scan ? ({ ...scan, id: 'tmp', updatedAt: 0 } as Scan) : null
  const targets = useMemo(() => computeTargets(p, fullScan, trainingDaysPerWeek(days)), [p, fullScan, days])

  const basicsOk = p.age >= 13 && p.age <= 100 && p.heightCm >= 120 && p.heightCm <= 230 && p.weightKg >= 30 && p.weightKg <= 300 && p.acceptedDisclaimer

  async function finish() {
    setBusy(true)
    try {
      const today = ymd()
      if (scan) await save<Scan>('scans', { ...scan })
      // No automatic weigh-in: the morning weight log only ever holds what the user enters.
      await save<Program>('program', { id: 'me', split: imported ? 'custom' : (split ?? 'custom'), name: imported ? 'My imported plan' : split && split !== 'custom' ? SPLITS[split].label : 'My split', source: imported ? 'import' : mode === 'auto' ? 'auto' : 'user', days })
      // Brand-new setup → show the intro tour once (existing users switching roles don't get it).
      if (!existing?.onboarded && existing?.lifterSetup !== false) await kvSet('intro.pending', 'lifter')
      await save<Profile>('profile', { ...(existing ?? {}), ...p, role: 'lifter', lifterSetup: true, onboarded: true, cycleStart: today, creatineStart: p.creatine ? today : undefined })
    } finally {
      setBusy(false)
    }
  }

  if (step !== 'welcome' && role !== 'lifter')
    return (
      <div className="ambient min-h-full flex flex-col px-5 pt-safe">
        {role === null ? (
          <RolePicker
            onPick={(r) => {
              setRole(r)
              if (r === 'lifter') setStep('basics')
            }}
          />
        ) : (
          <StaffSetup role={role} existing={existing} onBack={() => setRole(null)} />
        )}
      </div>
    )

  return (
    <div className="ambient min-h-full flex flex-col px-5 pt-safe">
      {step !== 'welcome' && (
        <div className="flex items-center gap-3 pt-3">
          <button onClick={back} className="w-10 h-10 -ml-2 rounded-full text-xl text-dim active:bg-white/5" aria-label="Back">
            ←
          </button>
          <div className="flex-1 flex gap-1.5">
            {ORDER.slice(1).map((s, i) => (
              <div key={s} className={cx('h-1 flex-1 rounded-full transition', i < idx ? 'bg-acid' : 'bg-white/10')} />
            ))}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col pb-safe pb-6">
        {step === 'welcome' && (
          <div className="flex-1 flex flex-col justify-between pt-12">
            <div className="rise">
              <Logo />
              <h1 className="font-display text-[44px] leading-[0.95] font-bold tracking-tight mt-10">
                Train.<br />Eat.<br />
                <span className="text-acid">Level up.</span>
              </h1>
              <p className="text-dim text-[16px] mt-5 max-w-[32ch]">Your workouts, food and progress in one place, built for the gym floor.</p>
              <div className="mt-6 space-y-2.5">
                {[
                  ['📷', 'Snap a meal → calories & macros in seconds'],
                  ['🏋️', 'A plan that adds weight as you get stronger'],
                  ['🏢', 'Find gyms, free trials and day passes nearby'],
                  ['📋', 'Your trainer, right in the app'],
                ].map(([icon, text], k) => (
                  <div key={text} className="flex items-center gap-3 intro-pop" style={{ animationDelay: `${0.25 + k * 0.1}s` }}>
                    <span className="w-9 h-9 rounded-xl bg-white/[0.05] border border-line flex items-center justify-center text-[17px] shrink-0">{icon}</span>
                    <span className="text-[14px]">{text}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="space-y-3 pt-10">
              {cloudEnabled && !cloud.user && (
                <Button
                  variant="primary"
                  size="lg"
                  block
                  onClick={() => signIn().catch(() => {})}
                >
                  <GoogleG /> Continue with Google
                </Button>
              )}
              {cloud.user && (
                <Card className="!p-3 flex items-center gap-3">
                  {cloud.user.photo && <img src={cloud.user.photo} className="w-9 h-9 rounded-full" alt="" />}
                  <div className="text-[14px]">
                    Signed in as <b>{cloud.user.name ?? cloud.user.email}</b>
                    <div className="text-dim text-[12px]">{cloud.status === 'syncing' ? 'Checking for your data…' : 'No saved profile yet — let’s set you up.'}</div>
                  </div>
                </Card>
              )}
              <Button variant={cloud.user || !cloudEnabled ? 'primary' : 'subtle'} size="lg" block onClick={next}>
                {cloud.user ? 'Set up my profile' : cloudEnabled ? 'Try without an account' : 'Get started'}
              </Button>
              {cloud.error && <p className="text-bad text-[13px] text-center">{cloud.error}</p>}
              {existing?.lifterSetup === false && (
                <button className="w-full text-[13px] text-dim py-2" onClick={() => patch<Profile>('profile', 'me', { role: existing.staffRole ?? (existing.trainerAt ? 'trainer' : 'owner'), onboarded: true })}>
                  ← Back to my {(existing.staffRole ?? (existing.trainerAt ? 'trainer' : 'owner')) === 'trainer' ? 'clients' : 'gym'}
                </button>
              )}
              {!cloud.user && <p className="text-faint text-[12px] text-center">{cloudEnabled ? 'Sign in to back up your data and sync across devices.' : 'Data is stored on this device. Export a backup any time from Profile.'}</p>}
            </div>
          </div>
        )}

        {step === 'basics' && (
          <StepWrap title="About you" sub="Used to estimate your energy needs. Stays private.">
            <Field label="Name (optional)">
              <input className={inputCls} value={p.name} onChange={(e) => up({ name: e.target.value })} placeholder="What should we call you?" />
            </Field>
            <Field label="Sex (for metabolism equations)">
              <Segmented<Sex> value={p.sex} onChange={(v) => up({ sex: v })} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Age">
                <NumInput value={p.age} onChange={(v) => up({ age: v ?? 0 })} />
              </Field>
              <Field label="Height">
                <NumInput value={p.heightCm} onChange={(v) => up({ heightCm: v ?? 0 })} suffix="cm" />
              </Field>
              <Field label="Weight">
                <NumInput value={p.weightKg} onChange={(v) => up({ weightKg: v ?? 0 })} suffix="kg" />
              </Field>
            </div>
            {p.age > 0 && p.age < 16 && <Note tone="warn">Under 16? Train with a coach or parent around, and check with a doctor before changing how you eat.</Note>}
            <button onClick={() => up({ acceptedDisclaimer: !p.acceptedDisclaimer })} className="flex gap-3 text-left items-start pt-2">
              <span className={cx('mt-0.5 w-6 h-6 shrink-0 rounded-lg border flex items-center justify-center text-[14px] font-bold', p.acceptedDisclaimer ? 'bg-acid border-acid text-black' : 'border-line')}>{p.acceptedDisclaimer && '✓'}</span>
              <span className="text-[13px] text-dim">
                I understand REPD gives general fitness and nutrition guidance, not medical advice. If I have a medical condition, am pregnant, or have a history of disordered eating, I’ll check with a professional first.
              </span>
            </button>
            <Cta disabled={!basicsOk} onClick={next} />
          </StepWrap>
        )}

        {step === 'activity' && (
          <StepWrap title="Daily activity" sub="Outside the gym. Be honest — most people overestimate this.">
            {(Object.keys(ACTIVITY) as Activity[]).map((a) => (
              <Option key={a} active={p.activity === a} onClick={() => up({ activity: a })} title={ACTIVITY[a].label} sub={ACTIVITY[a].hint} />
            ))}
            <Cta onClick={next} />
          </StepWrap>
        )}

        {step === 'scan' && (
          <StepWrap title="Body composition" sub="Got an InBody or similar scan? Upload the PDF or a photo and we’ll read it, or type the numbers. This makes your calorie estimate more accurate.">
            {scan ? (
              <>
                <ScanForm value={scan} onChange={setScan} autoUpload={scanAuto} />
                <Cta
                  onClick={() => {
                    if (scan.weightKg) up({ weightKg: scan.weightKg })
                    next()
                  }}
                />
                <Button variant="ghost" block onClick={() => setScan(null)}>
                  Remove scan
                </Button>
              </>
            ) : (
              <>
                <Option title="📄  Upload my report" sub="PDF, screenshot or photo — reads weight, body fat, muscle & more" onClick={() => {
                    setScanAuto(true)
                    setScan(emptyScan(p.weightKg))
                  }} />
                <Option title="✍️  Enter numbers manually" sub="From any scale or DEXA report" onClick={() => {
                    setScanAuto(false)
                    setScan(emptyScan(p.weightKg))
                  }} />
                <Option title="Skip for now" sub="We’ll use age, height & weight. Add a scan later in Progress." onClick={next} />
              </>
            )}
          </StepWrap>
        )}

        {step === 'goal' && (
          <StepWrap title="Your goal" sub="We tune calories, rep ranges and rest times to this.">
            {(Object.keys(GOALS) as Goal[]).map((g) => (
              <Option key={g} active={p.goal === g} onClick={() => up({ goal: g })} title={`${GOALS[g].emoji}  ${GOALS[g].label}`} sub={GOALS[g].blurb} />
            ))}
            <Field label="Training experience">
              <Segmented<Experience> value={p.experience} onChange={(v) => up({ experience: v })} options={[{ value: 'beginner', label: '< 1 yr' }, { value: 'intermediate', label: '1–3 yrs' }, { value: 'advanced', label: '3+ yrs' }]} />
            </Field>
            <Cta onClick={next} />
          </StepWrap>
        )}

        {step === 'creatine' && (
          <StepWrap title="Creatine?" sub="The most researched supplement for strength and muscle. We’ll add a daily check-off and adjust your water target.">
            <Option active={p.creatine} onClick={() => up({ creatine: true, creatineG: creatineDose(p.weightKg) })} title="Yes, I take it" sub="Or I’m about to start" />
            <Option active={!p.creatine} onClick={() => up({ creatine: false })} title="No" sub="Totally optional — food and training matter far more" />
            {p.creatine && (
              <>
                <Field label="Daily dose" hint="3–5 g of creatine monohydrate a day is the evidence-based dose. A loading phase isn’t required. Any time of day works.">
                  <NumInput value={p.creatineG} onChange={(v) => up({ creatineG: v ?? 5 })} suffix="g" />
                </Field>
                <Note>Expect the scale to go up ~1–2 kg in the first weeks. That’s water stored inside the muscle, not fat. Reviews find no dehydration or cramping effect. Skip it if you have kidney disease or are pregnant, unless your doctor says otherwise.</Note>
              </>
            )}
            <Cta onClick={next} />
          </StepWrap>
        )}

        {step === 'split' && (
          <SplitStep
            split={split}
            setSplit={(s) => {
              setSplit(s)
              setImported(null)
            }}
            mode={mode}
            setMode={setMode}
            imported={imported}
            setImported={(d) => {
              setImported(d)
              setSplit('custom')
            }}
            custom={custom}
            setCustom={setCustom}
            goal={p.goal}
            experience={p.experience}
            onNext={next}
          />
        )}

        {step === 'summary' && (
          <StepWrap title="Your plan" sub="Starting points. The app adjusts as your weekly average weight moves.">
            <Card glow>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">Training day</div>
                  <div className="num text-[30px] font-bold">{targets.training.kcal.toLocaleString()}</div>
                  <Macros t={targets.training} />
                </div>
                <div>
                  <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-cyan">Rest day</div>
                  <div className="num text-[30px] font-bold">{targets.rest.kcal.toLocaleString()}</div>
                  <Macros t={targets.rest} />
                </div>
              </div>
            </Card>
            <Card>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Water</div>
                  <div className="num text-[24px] font-bold">{(waterTarget(p, true).ml / 1000).toFixed(1)} L <span className="text-dim text-[14px] font-medium">training</span></div>
                </div>
                <div className="num text-[18px] text-dim">{(waterTarget(p, false).ml / 1000).toFixed(1)} L rest</div>
              </div>
            </Card>
            <Card>
              <div className="text-[13px] text-dim space-y-1.5">
                <div>
                  Resting burn <b className="text-white num">{targets.rmr}</b> kcal · {targets.rmrMethod}
                </div>
                <div>
                  × {ACTIVITY[p.activity].factor} activity → maintenance <b className="text-white num">{targets.tdee}</b> kcal
                </div>
                <div>
                  {targets.goalDelta === 0 ? 'No adjustment' : `${targets.goalDelta > 0 ? '+' : ''}${targets.goalDelta} kcal`} for “{GOALS[p.goal].label}” → avg <b className="text-white num">{targets.dailyAvg}</b> kcal/day
                </div>
                <div>
                  Protein {targets.proteinPerKg} g/kg · fat ~25% · carbs fill the rest, shifted onto training days
                </div>
                {targets.notes.map((n) => (
                  <div key={n} className="text-warn">
                    {n}
                  </div>
                ))}
              </div>
            </Card>
            <p className="text-[12px] text-faint px-1">These are estimates (equations are typically within ±10%). Your 7-day weight trend is the real test — the coach in Progress tells you when to adjust.</p>
            <Button variant="primary" size="lg" block disabled={busy} onClick={() => finish().catch((e) => toast(String(e)))}>
              Let’s go →
            </Button>
          </StepWrap>
        )}
      </div>
    </div>
  )
}

function SplitStep({ split, setSplit, mode, setMode, imported, setImported, custom, setCustom, goal, experience, onNext }: { split: Split | null; setSplit: (s: Split) => void; mode: 'auto' | 'self'; setMode: (m: 'auto' | 'self') => void; imported: DayDef[] | null; setImported: (d: DayDef[]) => void; custom: CustomDay[]; setCustom: (d: CustomDay[]) => void; goal: Goal; experience: Experience; onNext: () => void }) {
  const file = useRef<HTMLInputElement>(null)
  return (
    <StepWrap title="Pick your split" sub="How you spread training across the week. They all work — pick the one you’ll stick to.">
      {(Object.keys(SPLITS) as (keyof typeof SPLITS)[]).map((s) => (
        <Option key={s} active={split === s && !imported} onClick={() => setSplit(s)} title={SPLITS[s].label} badge={SPLITS[s].days} sub={SPLITS[s].blurb} />
      ))}
      <Option active={split === 'custom' && !imported} onClick={() => setSplit('custom')} title="🧩  Build your own split" sub="Choose what each day trains — any number of days, rest days wherever you want." />
      {split === 'custom' && !imported && <SplitBuilder value={custom} onChange={setCustom} goal={goal} experience={experience} />}
      <Option
        active={!!imported}
        onClick={() => file.current?.click()}
        title="📄  Import my own plan"
        sub={imported ? `${imported.length} days, ${imported.reduce((a, d) => a + d.exercises.length, 0)} exercises loaded ✓` : 'Excel or CSV with Day · Exercise · Sets · Reps · Start · Rest · Notes'}
      />
      <input
        ref={file}
        type="file"
        accept=".xlsx,.csv"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          try {
            setImported(await importPlanFile(f))
            toast('Plan imported ✓')
          } catch (err) {
            toast((err as Error).message)
          }
          e.target.value = ''
        }}
      />
      {split && !imported && (
        <Field label="Who builds the workouts?">
          <Segmented value={mode} onChange={setMode} options={[{ value: 'auto', label: '✨ Plan it for me' }, { value: 'self', label: '🛠 I’ll build it' }]} />
        </Field>
      )}
      <p className="text-[12px] text-faint px-1">You can add, remove, reorder and edit every exercise later in Workout → Edit plan.</p>
      <Cta disabled={(!split && !imported) || (split === 'custom' && !imported && !custom.some((d) => d.focus !== 'rest'))} onClick={onNext} />
    </StepWrap>
  )
}

function Macros({ t }: { t: { protein: number; fat: number; carbs: number } }) {
  return (
    <div className="text-[12px] text-dim mt-1 num">
      P {t.protein} · F {t.fat} · C {t.carbs}
    </div>
  )
}

function StepWrap({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="pt-6 space-y-4 rise" key={title}>
      <div className="pb-2">
        <h1 className="font-display text-[32px] font-bold leading-tight tracking-tight">{title}</h1>
        {sub && <p className="text-dim text-[15px] mt-2">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

function Option({ title, sub, active, onClick, badge }: { title: ReactNode; sub?: ReactNode; active?: boolean; onClick: () => void; badge?: string }) {
  return (
    <button onClick={onClick} className={cx('w-full text-left p-4 rounded-3xl border transition active:scale-[0.99]', active ? 'border-acid/70 bg-acid/[0.06] glow-acid' : 'border-line bg-surface')}>
      <div className="flex items-center justify-between gap-3">
        <div className="font-semibold text-[16px]">{title}</div>
        {badge && <span className="text-[11px] text-dim font-semibold uppercase tracking-wider">{badge}</span>}
      </div>
      {sub && <div className="text-[13px] text-dim mt-1">{sub}</div>}
    </button>
  )
}

function Cta({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <div className="pt-3">
      <Button variant="primary" size="lg" block disabled={disabled} onClick={onClick}>
        Continue
      </Button>
    </div>
  )
}

export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return <div className={cx('text-[13px] rounded-2xl p-3.5 border', tone === 'warn' ? 'bg-warn/[0.07] border-warn/25 text-warn' : 'bg-cyan/[0.05] border-cyan/20 text-[#bdeffa]')}>{children}</div>
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg width={small ? 26 : 40} height={small ? 26 : 40} viewBox="0 0 512 512">
        <rect width="512" height="512" rx="112" fill="#141418" />
        <g fill="none" stroke="#c8ff3e" strokeWidth="40" strokeLinecap="round">
          <path d="M136 196v120M376 196v120M96 230v52M416 230v52M136 256h240" />
        </g>
      </svg>
      <span className={cx('font-display font-bold tracking-[0.2em]', small ? 'text-[15px]' : 'text-[18px]')}>REPD</span>
    </div>
  )
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}
