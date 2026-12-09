import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, cx } from '../ui/kit'

type Role = 'lifter' | 'trainer' | 'owner'
interface Slide {
  icon: string
  title: string
  body: string
  points: string[]
}

const SLIDES: Record<Role, Slide[]> = {
  lifter: [
    { icon: '🏋️', title: 'Your plan, every day', body: 'Open the app and today’s workout is ready.', points: ['Weekly schedule built for your goal', 'Suggested weights that go up as you get stronger', 'Log a set in one tap, finish early anytime'] },
    { icon: '🍽️', title: 'Eat for your goal', body: 'Calories and macros set from your body and training.', points: ['Barcode scan and food search', '“Ask REPD”: describe a meal, get the numbers', 'Water and creatine tracking'] },
    { icon: '📈', title: 'See it working', body: 'Progress you can actually trust.', points: ['Weekly weight average, not daily noise', 'PRs and lift history', 'Body scans and progress photos'] },
    { icon: '🏃', title: 'Cardio that counts', body: 'Accurate calories, not guesses.', points: ['Uses heart rate, watts, steps or distance', 'Daily steps or minutes goal', 'Health Connect / Apple Health'] },
    { icon: '🏢', title: 'Your gym, in the app', body: 'Find gyms near you and join in a few taps.', points: ['Free trials and day passes', 'Pay the gym by UPI here', 'Your trainer can coach you: plans, targets, messages'] },
    { icon: '👥', title: 'Train with friends', body: 'Friends-only. Nothing is public.', points: ['Add friends with a code', 'Streaks and a monthly leaderboard', 'You choose what a trainer can see'] },
  ],
  trainer: [
    { icon: '📋', title: 'Your clients in one place', body: 'Your gym assigns members to you. They show up on your Clients tab.', points: ['Who’s training this week, at a glance', 'Membership dates for each client', 'New messages flagged'] },
    { icon: '👀', title: 'See how they’re doing', body: 'Only what each client chooses to share.', points: ['Workouts with sets, weights and PRs', 'Food vs calorie and protein targets', 'Weigh-ins, scans, steps, photos'] },
    { icon: '✏️', title: 'Edit plans & targets', body: 'Change their training plan and calorie/macro targets.', points: ['Same plan editor members use', 'They apply your update with one tap, or automatically', 'You never change their logs'] },
    { icon: '💬', title: 'Coach with messages', body: 'Feedback after a session, answers to their questions.', points: ['Tag training, food or body', 'Two-way messages', 'See when they’ve read it'] },
    { icon: '🔒', title: 'Trust built in', body: 'Clients control access, and it ends automatically when their membership does.', points: ['Ask your gym owner to approve you', 'Then wait for clients to share', 'Get started in Clients'] },
  ],
  owner: [
    { icon: '🏢', title: 'Put your gym on REPD', body: 'Register in a minute. We call you to verify, then people nearby find you.', points: ['Photos, facilities, morning/evening hours', 'Membership prices, day pass, free trial', 'Live preview in the Gym page tab'] },
    { icon: '✅', title: 'Members join in the app', body: 'They pick a plan, day pass or free trial and send a request.', points: ['You approve with one tap', 'They pay you directly by UPI', 'You tap “Payment received”, and they’re in'] },
    { icon: '📅', title: 'Expiry dates, handled', body: 'Every member’s plan and days left in one list.', points: ['Renewal requests come to you', '5-day grace, then an expired screen', 'Extend or end memberships anytime'] },
    { icon: '📋', title: 'Your trainers', body: 'Trainers join your gym in REPD. You approve them.', points: ['Assign members to trainers', 'See who trains whom', 'Trainers coach with plans, targets and messages'] },
    { icon: '💸', title: 'Simple, small pricing', body: 'A small monthly fee plus a small cut of memberships sold through REPD.', points: ['Statement every month in My gym', 'Pay REPD by UPI', 'Have a coupon? Get free months'] },
  ],
}

/** Swipeable intro shown once after choosing how you use REPD (replayable from Me). */
export function IntroSlides({ role, onDone }: { role: Role; onDone: () => void }) {
  const slides = SLIDES[role]
  const [i, setI] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const go = (n: number) => {
    const el = track.current
    if (el) el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' })
    setI(n)
  }
  const last = i === slides.length - 1
  return createPortal(
    <div className="fixed inset-0 z-[60] flex flex-col pt-safe pb-safe" style={{ background: 'radial-gradient(120% 60% at 50% 0%, rgb(200 255 62 / 0.08), transparent 60%), #0a0a0c' }}>
      <div className="flex justify-end px-5 pt-3">
        <button className="text-[14px] text-dim h-10 px-2" onClick={onDone}>
          Skip
        </button>
      </div>
      <div ref={track} className="flex-1 flex overflow-x-auto snap-x snap-mandatory no-scrollbar" onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {slides.map((s, k) => (
          <div key={k} className="w-full shrink-0 snap-center px-7 flex flex-col justify-center">
            <div className="w-24 h-24 rounded-[28px] bg-acid/10 border border-acid/30 flex items-center justify-center text-[48px] shadow-[0_0_60px_-10px_rgb(200_255_62/0.5)]">{s.icon}</div>
            <h2 className="font-display text-[32px] leading-tight font-bold mt-8">{s.title}</h2>
            <p className="text-dim text-[16px] mt-3">{s.body}</p>
            <ul className="mt-6 space-y-3">
              {s.points.map((p) => (
                <li key={p} className="flex gap-3 text-[15px]">
                  <span className="text-acid">✓</span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="px-5 pb-6 space-y-5">
        <div className="flex justify-center gap-1.5">
          {slides.map((_, k) => (
            <button key={k} onClick={() => go(k)} className={cx('h-1.5 rounded-full transition-all', k === i ? 'w-6 bg-acid' : 'w-1.5 bg-white/25')} aria-label={`Slide ${k + 1}`} />
          ))}
        </div>
        <Button variant="primary" size="lg" block onClick={() => (last ? onDone() : go(i + 1))}>
          {last ? 'Let’s go' : 'Next'}
        </Button>
      </div>
    </div>,
    document.body,
  )
}
