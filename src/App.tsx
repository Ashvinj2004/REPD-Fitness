import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { kvGet } from './lib/db'
import { useProfile, useProgram, useWorkouts } from './lib/hooks'
import { useCloud } from './lib/cloud'
import { useCardioSession } from './lib/cardio'
import { onAfterSync } from './lib/cloud'
import { publishMyStats } from './lib/social'
import { publishMemberStats } from './lib/gymhub'
import { Community } from './screens/community/Community'
import { Onboarding } from './screens/Onboarding'
import { WorkoutHome } from './screens/workout/WorkoutHome'
import { Diet } from './screens/diet/Diet'
import { Progress } from './screens/progress/Progress'
import { ProfileScreen } from './screens/ProfileScreen'
import { ToastHost, cx } from './ui/kit'

type Tab = 'workout' | 'diet' | 'progress' | 'community' | 'me'

function initialTab(): { tab: Tab; weight: boolean } {
  const q = new URLSearchParams(location.search)
  if (q.get('action') === 'weight') return { tab: 'progress', weight: true }
  const t = q.get('tab') as Tab | null
  return { tab: t && ['workout', 'diet', 'progress', 'community', 'me'].includes(t) ? t : 'workout', weight: false }
}

export default function App() {
  const profile = useProfile()
  const program = useProgram()
  const workouts = useWorkouts()
  const cloud = useCloud()
  const init = initialTab()
  const [tab, setTab] = useState<Tab>(init.tab)
  const activeDraft = useLiveQuery(() => kvGet('activeWorkout'), [], undefined)
  const cardioSession = useCardioSession()

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  // Keep the friends' view of your stats fresh after each cloud sync (no-op until you set up Friends).
  useEffect(
    () =>
      onAfterSync(() => {
        publishMyStats().catch(() => {})
        publishMemberStats().catch(() => {})
      }),
    [],
  )

  if (profile === undefined || program === undefined || !cloud.ready) return <Splash />
  if (!profile || !profile.onboarded || !program) return (
    <>
      <Onboarding />
      <ToastHost />
    </>
  )

  return (
    <div className="min-h-full max-w-lg mx-auto">
      {tab === 'workout' && <WorkoutHome profile={profile} program={program} workouts={workouts} />}
      {tab === 'diet' && <Diet profile={profile} program={program} workouts={workouts} />}
      {tab === 'progress' && <Progress profile={profile} program={program} workouts={workouts} />}
      {tab === 'community' && <Community profile={profile} />}
      {tab === 'me' && <ProfileScreen profile={profile} program={program} />}

      <ToastHost />

      <nav className="fixed bottom-0 left-0 right-0 z-30 glass border-t border-line pb-safe">
        <div className="max-w-lg mx-auto flex items-stretch px-2">
          <NavBtn active={tab === 'workout'} onClick={() => setTab('workout')} label="Workout" dot={(!!activeDraft || !!cardioSession?.runningSince) && tab !== 'workout'} icon={<IconDumbbell />} />
          <NavBtn active={tab === 'diet'} onClick={() => setTab('diet')} label="Diet" icon={<IconBowl />} />
          <NavBtn active={tab === 'progress'} onClick={() => setTab('progress')} label="Progress" icon={<IconChart />} />
          <NavBtn active={tab === 'community'} onClick={() => setTab('community')} label="Community" icon={<IconPeople />} />
          <button onClick={() => setTab('me')} className="w-16 flex flex-col items-center justify-center gap-1 h-[68px]" aria-label="Profile">
            {cloud.user?.photo ? (
              <img src={cloud.user.photo} alt="" referrerPolicy="no-referrer" className={cx('w-7 h-7 rounded-full border-2', tab === 'me' ? 'border-acid' : 'border-transparent opacity-70')} />
            ) : (
              <span className={cx('w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold border-2', tab === 'me' ? 'border-acid text-acid' : 'border-line text-dim')}>{(profile.name || 'Me').slice(0, 1).toUpperCase()}</span>
            )}
            <span className={cx('text-[10px] font-semibold', tab === 'me' ? 'text-white' : 'text-faint')}>Me</span>
          </button>
        </div>
      </nav>
    </div>
  )
}

function NavBtn({ active, onClick, label, icon, dot }: { active: boolean; onClick: () => void; label: string; icon: React.ReactNode; dot?: boolean }) {
  return (
    <button onClick={onClick} className={cx('relative flex-1 flex flex-col items-center justify-center gap-1 h-[68px] transition', active ? 'text-acid' : 'text-faint')}>
      {active && <span className="absolute top-0 w-10 h-0.5 rounded-full bg-acid shadow-[0_0_12px_2px_rgb(200_255_62/0.6)]" />}
      <span className="relative">
        {icon}
        {dot && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-acid animate-pulse" />}
      </span>
      <span className={cx('text-[11px] font-semibold', active ? 'text-white' : '')}>{label}</span>
    </button>
  )
}

function Splash() {
  return (
    <div className="h-full flex items-center justify-center">
      <div className="w-10 h-10 rounded-full border-2 border-acid border-t-transparent animate-spin" />
    </div>
  )
}

const IconDumbbell = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12" />
  </svg>
)
const IconBowl = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 11h18a9 9 0 0 1-18 0Z" />
    <path d="M8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5" />
  </svg>
)
const IconChart = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 17l5-5 4 3 8-8" />
    <path d="M15 7h5v5" />
  </svg>
)
const IconPeople = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M16 14.2c3 0 5.5 2 5.5 5" />
  </svg>
)
