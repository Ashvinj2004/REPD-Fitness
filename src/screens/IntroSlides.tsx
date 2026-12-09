import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cx } from '../ui/kit'

type Role = 'lifter' | 'trainer' | 'owner'
interface Slide {
  accent: string
  kicker: string
  title: string
  body: string
  visual: ReactNode
}

const ACID = '#c8ff3e'
const CYAN = '#5ee7ff'
const VIOLET = '#a78bfa'
const WARN = '#ffb547'
const PINK = '#ff7ab6'

// ───────────── tiny mock-UI building blocks for the illustrations ─────────────
function Phone({ children, accent }: { children: ReactNode; accent: string }) {
  return (
    <div className="relative mx-auto w-[260px] intro-float">
      <div className="absolute -inset-8 rounded-[48px] blur-3xl opacity-40" style={{ background: `radial-gradient(closest-side, ${accent}, transparent)` }} />
      <div className="relative rounded-[30px] border border-white/10 bg-[#121317]/95 p-3.5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] space-y-2.5">{children}</div>
    </div>
  )
}
const Pop = ({ i, children, className, style }: { i: number; children: ReactNode; className?: string; style?: CSSProperties }) => (
  <div className={cx('intro-pop', className)} style={{ animationDelay: `${0.15 + i * 0.12}s`, ...style }}>
    {children}
  </div>
)
const Row = ({ i, left, right, accent }: { i: number; left: ReactNode; right: ReactNode; accent?: string }) => (
  <Pop i={i} className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/[0.06] px-3 py-2 text-[12px]">
    <span className="truncate">{left}</span>
    <span className="num font-semibold shrink-0 ml-2" style={{ color: accent }}>
      {right}
    </span>
  </Pop>
)
const Chip = ({ children, color }: { children: ReactNode; color: string }) => (
  <span className="inline-flex items-center h-6 px-2 rounded-full text-[10px] font-bold" style={{ background: `${color}22`, color, border: `1px solid ${color}55` }}>
    {children}
  </span>
)
function Ring({ value, color, label, sub }: { value: number; color: string; label: string; sub: string }) {
  const r = 30
  const c = 2 * Math.PI * r
  return (
    <div className="flex flex-col items-center">
      <svg width="76" height="76" viewBox="0 0 76 76">
        <circle cx="38" cy="38" r={r} stroke="rgba(255,255,255,0.08)" strokeWidth="8" fill="none" />
        <circle cx="38" cy="38" r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} transform="rotate(-90 38 38)" className="intro-draw" />
        <text x="38" y="42" textAnchor="middle" className="num" fontSize="13" fontWeight="700" fill="white">
          {label}
        </text>
      </svg>
      <div className="text-[10px] text-white/50 mt-1">{sub}</div>
    </div>
  )
}

// ───────────── illustrations ─────────────
const MealPhoto = () => (
  <Phone accent={ACID}>
    <div className="relative h-36 rounded-2xl overflow-hidden" style={{ background: 'radial-gradient(circle at 50% 55%, #f6b04a 0 26%, #e9e2cf 27% 44%, #2a2016 45%)' }}>
      <div className="absolute left-[30%] top-[38%] w-10 h-8 rounded-full bg-[#c2491d] opacity-90" />
      <div className="absolute left-[52%] top-[50%] w-9 h-6 rounded-full bg-[#f8f4e6]" />
      <div className="absolute left-[44%] top-[30%] w-5 h-5 rounded-full bg-[#5f9e3f]" />
      <div className="absolute inset-x-3 h-0.5 intro-scan" style={{ background: ACID, boxShadow: `0 0 16px 3px ${ACID}` }} />
      <div className="absolute top-2 left-2">
        <Chip color={ACID}>📷 Analysing…</Chip>
      </div>
    </div>
    <Row i={1} left="🍛 Butter chicken · 200 g" right="410 kcal" />
    <Row i={2} left="🍚 Rice · 1 cup" right="205 kcal" />
    <Row i={3} left="🥗 Salad" right="45 kcal" />
    <Pop i={4} className="flex items-center justify-between px-1 pt-1">
      <span className="text-[12px] text-white/60">Total</span>
      <span className="num font-bold text-[15px]" style={{ color: ACID }}>
        660 kcal · 38 g protein
      </span>
    </Pop>
  </Phone>
)

const Workout = () => (
  <Phone accent={CYAN}>
    <Pop i={0} className="flex items-center justify-between">
      <div>
        <div className="text-[10px] tracking-widest text-white/50">TODAY · WEDNESDAY</div>
        <div className="font-display text-[18px] font-bold">Push A</div>
      </div>
      <Chip color={CYAN}>5 exercises</Chip>
    </Pop>
    <Row i={1} left="Bench press · set 1" right="60 kg × 8 ✓" accent={ACID} />
    <Row i={2} left="Bench press · set 2" right="60 kg × 8 ✓" accent={ACID} />
    <Row i={3} left="Bench press · set 3" right="60 kg × 7" />
    <Pop i={4} className="rounded-xl px-3 py-2 text-[12px]" style={{ background: `${CYAN}18`, border: `1px solid ${CYAN}44` }}>
      📈 Hit the top of the range → <b style={{ color: CYAN }}>62.5 kg next time</b>
    </Pop>
  </Phone>
)

const Macros = () => (
  <Phone accent={VIOLET}>
    <Pop i={0} className="flex justify-around pt-1">
      <Ring value={0.72} color={ACID} label="1,640" sub="of 2,280 kcal" />
      <Ring value={0.84} color={VIOLET} label="118 g" sub="of 140 g protein" />
    </Pop>
    <Row i={1} left="🔎 Search or scan a barcode" right="▦" />
    <Row i={2} left="💧 Water" right="2.1 / 3.0 L" accent={CYAN} />
    <Row i={3} left="💊 Creatine" right="5 g ✓" accent={ACID} />
  </Phone>
)

const ProgressChart = () => (
  <Phone accent={WARN}>
    <Pop i={0} className="flex items-baseline justify-between">
      <div className="text-[10px] tracking-widest text-white/50">WEEKLY AVERAGE</div>
      <div className="num text-[13px] font-bold" style={{ color: ACID }}>
        −1.8 kg / 4 wk
      </div>
    </Pop>
    <Pop i={1}>
      <svg viewBox="0 0 230 90" className="w-full h-24">
        <path d="M5 20 C40 22, 55 34, 80 38 S 130 52, 160 60 S 210 70, 225 74" fill="none" stroke={WARN} strokeWidth="3" strokeLinecap="round" className="intro-draw" />
        {[20, 38, 60, 74].map((y, i) => (
          <circle key={i} cx={[5, 80, 160, 225][i]} cy={y} r="3.5" fill={WARN} />
        ))}
      </svg>
    </Pop>
    <Row i={2} left="🏆 New PR · Squat" right="100 kg × 5" accent={ACID} />
    <Row i={3} left="📸 Progress photo · week 6" right="›" />
  </Phone>
)

const GymCardMock = () => (
  <Phone accent={ACID}>
    <Pop i={0} className="rounded-2xl overflow-hidden border border-white/10">
      <div className="h-20 relative" style={{ background: `radial-gradient(circle at 30% 20%, ${ACID}55, transparent 60%), linear-gradient(135deg,#1d2026,#0d0e11)` }}>
        <div className="absolute top-2 right-2">
          <Chip color="#ffffff">0.8 km</Chip>
        </div>
        <div className="absolute bottom-2 left-3 font-display font-bold text-[15px]">Iron House Fitness ✓</div>
      </div>
      <div className="px-3 py-2 flex justify-between text-[11px]">
        <span style={{ color: ACID }}>● Open now</span>
        <span className="num">
          from <b>₹1,333</b>/mo
        </span>
      </div>
    </Pop>
    <Row i={1} left="🎁 Free 3-day trial" right="FREE" accent={ACID} />
    <Row i={2} left="👤 Monthly + personal trainer" right="₹3,500" />
    <Pop i={3} className="rounded-xl py-2.5 text-center text-[13px] font-bold text-black" style={{ background: ACID }}>
      Pay ₹1,500 · confirmed instantly
    </Pop>
  </Phone>
)

const Social = () => (
  <Phone accent={PINK}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">LEADERBOARD · DECEMBER</Pop>
    <Row i={1} left="1  🔥 Priya" right="14" accent={ACID} />
    <Row i={2} left="2  You" right="12" />
    <Row i={3} left="3  Arjun" right="9" />
    <Pop i={4} className="rounded-2xl rounded-bl-md px-3 py-2 text-[12px] mr-6" style={{ background: `${PINK}1f`, border: `1px solid ${PINK}44` }}>
      <div className="text-[10px] text-white/50">Coach Arjun</div>
      Great squats today! Add 2.5 kg next session 💪
    </Pop>
  </Phone>
)

const Clients = () => (
  <Phone accent={CYAN}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">MY CLIENTS</Pop>
    <Row i={1} left="Priya · 14 workouts" right="2 new" accent={CYAN} />
    <Row i={2} left="Rahul · 9 workouts" right="›" />
    <Row i={3} left="Sneha · waiting to share" right="›" />
    <Pop i={4} className="flex gap-1.5">
      <Chip color={ACID}>🏋️ Training</Chip>
      <Chip color={VIOLET}>🍽️ Food</Chip>
      <Chip color={WARN}>⚖️ Body</Chip>
    </Pop>
  </Phone>
)

const ClientData = () => (
  <Phone accent={VIOLET}>
    <Pop i={0} className="grid grid-cols-3 gap-1.5 text-center">
      {[
        ['4/5', 'this week'],
        ['2,110', 'avg kcal'],
        ['132 g', 'protein'],
      ].map(([v, l]) => (
        <div key={l} className="rounded-xl bg-white/[0.04] border border-white/[0.06] py-2">
          <div className="num font-bold text-[14px]">{v}</div>
          <div className="text-[9px] text-white/50 uppercase">{l}</div>
        </div>
      ))}
    </Pop>
    <Row i={1} left="Legs A · Mon" right="Squat 90 × 5 ↑" accent={ACID} />
    <Row i={2} left="Push B · Tue" right="Bench 55 × 8" />
    <Row i={3} left="Weekly weight" right="−0.4 kg" accent={CYAN} />
  </Phone>
)

const EditPlan = () => (
  <Phone accent={ACID}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">PRIYA’S TARGETS</Pop>
    <Pop i={1} className="grid grid-cols-4 gap-1.5 text-center">
      {[
        ['2,200', 'kcal'],
        ['140', 'protein'],
        ['260', 'carbs'],
        ['65', 'fat'],
      ].map(([v, l]) => (
        <div key={l} className="rounded-lg bg-white/[0.05] border border-white/10 py-1.5">
          <div className="num font-bold text-[13px]">{v}</div>
          <div className="text-[9px] text-white/50">{l}</div>
        </div>
      ))}
    </Pop>
    <Row i={2} left="✏️ Plan · Upper / Lower" right="edited" accent={CYAN} />
    <Pop i={3} className="rounded-xl py-2.5 text-center text-[13px] font-bold text-black" style={{ background: ACID }}>
      Send to Priya
    </Pop>
    <Pop i={4} className="text-center text-[11px] text-white/50">
      She taps <b className="text-white">Apply</b> → her app updates
    </Pop>
  </Phone>
)

const Requests = () => (
  <Phone accent={ACID}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">REQUESTS</Pop>
    <Pop i={1} className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3 space-y-2">
      <div className="flex justify-between text-[12px]">
        <span>
          <b>Priya</b> · Monthly + PT
        </span>
        <Chip color={ACID}>PAID ✓</Chip>
      </div>
      <div className="text-[11px] text-white/50">₹3,500 · confirmed instantly</div>
    </Pop>
    <Pop i={2} className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3 flex items-center justify-between text-[12px]">
      <span>
        <b>Rahul</b> · Free trial
      </span>
      <span className="rounded-lg px-2.5 py-1 text-black font-bold text-[11px]" style={{ background: ACID }}>
        Start
      </span>
    </Pop>
    <Row i={3} left="⏳ 3 memberships end this week" right="›" accent={WARN} />
  </Phone>
)

const OwnerSetup = () => (
  <Phone accent={CYAN}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">YOUR GYM PAGE</Pop>
    <Row i={1} left="📸 Photos" right="6 ✓" accent={ACID} />
    <Row i={2} left="🕒 Mon–Sat 5–11 am, 4–10 pm" right="✓" accent={ACID} />
    <Row i={3} left="💳 Monthly · Day pass · PT" right="3 plans" />
    <Row i={4} left="🎁 Free trial" right="3 days" accent={ACID} />
    <Pop i={5} className="flex justify-center pt-1">
      <Chip color={CYAN}>✓ Verified by phone</Chip>
    </Pop>
  </Phone>
)

const Money = () => (
  <Phone accent={WARN}>
    <Pop i={0} className="text-[10px] tracking-widest text-white/50">THIS MONTH</Pop>
    <Pop i={1} className="grid grid-cols-2 gap-1.5 text-center">
      <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] py-2.5">
        <div className="num font-bold text-[16px]" style={{ color: ACID }}>
          ₹48,500
        </div>
        <div className="text-[9px] text-white/50 uppercase">sold in app</div>
      </div>
      <div className="rounded-xl bg-white/[0.04] border border-white/[0.06] py-2.5">
        <div className="num font-bold text-[16px]">23</div>
        <div className="text-[9px] text-white/50 uppercase">new members</div>
      </div>
    </Pop>
    <Row i={2} left="📋 Trainer · Arjun" right="8 clients" accent={CYAN} />
    <Row i={3} left="🎟️ Coupon LAUNCH3" right="3 months free" accent={ACID} />
  </Phone>
)

const SLIDES: Record<Role, Slide[]> = {
  lifter: [
    { accent: ACID, kicker: 'Snap · Eat · Track', title: 'Snap your meal. Get the calories.', body: 'Take a photo or just describe it. REPD works out calories, protein, carbs and fat in seconds.', visual: <MealPhoto /> },
    { accent: CYAN, kicker: 'Train smarter', title: 'Your plan, every day', body: 'Today’s workout is ready when you open the app. Weights go up automatically as you get stronger.', visual: <Workout /> },
    { accent: VIOLET, kicker: 'Eat for your goal', title: 'Targets built for you', body: 'Calories and macros from your body and training, plus barcode scanning, water and creatine.', visual: <Macros /> },
    { accent: WARN, kicker: 'See it working', title: 'Progress you can trust', body: 'A weekly weight average instead of daily noise, plus PRs, body scans and progress photos.', visual: <ProgressChart /> },
    { accent: ACID, kicker: 'Your gym, in the app', title: 'Find it. Try it. Join it.', body: 'Gyms near you with free trials and day passes. Pay in the app and you’re in.', visual: <GymCardMock /> },
    { accent: PINK, kicker: 'Better together', title: 'Friends & your trainer', body: 'Streaks and leaderboards with friends. Your trainer can update your plan and message you.', visual: <Social /> },
  ],
  trainer: [
    { accent: CYAN, kicker: 'For trainers', title: 'Every client in one place', body: 'The gym assigns members to you. See who’s training and who needs a nudge.', visual: <Clients /> },
    { accent: VIOLET, kicker: 'Real data', title: 'See what they actually do', body: 'Workouts, food against targets, weight trends. Only what each client chooses to share.', visual: <ClientData /> },
    { accent: ACID, kicker: 'Coach in the app', title: 'Edit plans & targets', body: 'Change their training plan and calories in seconds. They apply it with one tap.', visual: <EditPlan /> },
    { accent: PINK, kicker: 'Stay in touch', title: 'Feedback that lands', body: 'Two-way messages after every session. You can see when they’ve read them.', visual: <Social /> },
  ],
  owner: [
    { accent: CYAN, kicker: 'For gym owners', title: 'Put your gym on REPD', body: 'Photos, hours, prices, day passes and free trials. We verify you by phone, then people nearby find you.', visual: <OwnerSetup /> },
    { accent: ACID, kicker: 'Members join in-app', title: 'Approve. Get paid. Done.', body: 'Trials, day passes and memberships, paid in the app. Expiry dates are tracked for you.', visual: <Requests /> },
    { accent: WARN, kicker: 'Run the business', title: 'Sales, trainers, renewals', body: 'See what you sold, assign trainers to members who pay for PT, and catch renewals before they lapse.', visual: <Money /> },
  ],
}

/** Swipeable intro for brand-new accounts (and when replayed from Me). */
export function IntroSlides({ role, onDone }: { role: Role; onDone: () => void }) {
  const slides = SLIDES[role]
  const [i, setI] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const go = (n: number) => {
    const el = track.current
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
    setI(n)
  }
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  const last = i === slides.length - 1
  const s = slides[i]
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col pt-safe pb-safe bg-[#0a0a0c] overflow-hidden">
      <div className="absolute inset-0 transition-[background] duration-700" style={{ background: `radial-gradient(90% 55% at 50% 30%, ${s.accent}1f, transparent 70%)` }} />
      <div className="relative flex items-center gap-3 px-5 pt-4">
        <div className="flex-1 flex gap-1.5">
          {slides.map((_, k) => (
            <button key={k} onClick={() => go(k)} className="h-1 flex-1 rounded-full overflow-hidden bg-white/10" aria-label={`Slide ${k + 1}`}>
              <span className="block h-full rounded-full transition-all duration-500" style={{ width: k <= i ? '100%' : '0%', background: s.accent }} />
            </button>
          ))}
        </div>
        <button className="text-[14px] text-white/60 h-9 px-1" onClick={onDone}>
          Skip
        </button>
      </div>
      <div ref={track} className="relative flex-1 flex overflow-x-auto snap-x snap-mandatory no-scrollbar" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {slides.map((sl, k) => (
          <div key={k} className="w-full shrink-0 snap-center px-7 flex flex-col justify-center gap-8">
            <div className="h-[330px] flex items-center justify-center">{k === i ? sl.visual : <div className="opacity-0">{sl.visual}</div>}</div>
            <div>
              <div className="text-[11px] font-bold tracking-[0.18em] uppercase" style={{ color: sl.accent }}>
                {sl.kicker}
              </div>
              <h2 className="font-display text-[30px] leading-[1.05] font-bold mt-2">{sl.title}</h2>
              <p className="text-white/65 text-[15px] mt-3 leading-relaxed">{sl.body}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="relative px-5 pb-6 pt-2">
        <button onClick={() => (last ? onDone() : go(i + 1))} className="w-full h-14 rounded-2xl font-bold text-[17px] text-black transition active:scale-[0.98]" style={{ background: s.accent, boxShadow: `0 10px 40px -12px ${s.accent}` }}>
          {last ? 'Let’s go' : 'Next'}
        </button>
      </div>
    </div>,
    document.body,
  )
}
