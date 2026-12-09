import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { kvDel, kvGet } from './lib/db'
import { IntroSlides } from './screens/IntroSlides'
import { useProfile, useProgram, useWorkouts } from './lib/hooks'
import { useCloud } from './lib/cloud'
import { useCardioSession } from './lib/cardio'
import { onAfterSync } from './lib/cloud'
import { publishMyStats } from './lib/social'
import { publishMemberStats } from './lib/gymhub'
import { resolveRole } from './lib/roles'
import { autoApplyCoaching, coachingPending, getCoaching, memberNotes } from './lib/coach'
import { Community } from './screens/community/Community'
import { OwnerHome } from './screens/staff/OwnerHome'
import { TrainerHome } from './screens/staff/TrainerHome'
import { OwnerPage } from './screens/staff/OwnerPage'
import { Onboarding } from './screens/Onboarding'
import { WorkoutHome } from './screens/workout/WorkoutHome'
import { Diet } from './screens/diet/Diet'
import { Progress } from './screens/progress/Progress'
import { ProfileScreen } from './screens/ProfileScreen'
import { ToastHost, cx } from './ui/kit'

type Tab = 'workout' | 'diet' | 'progress' | 'community' | 'me' | 'gym' | 'clients' | 'page'

/** Each tab has its own accent colour (buttons, rings, glows, nav), like the intro tour. */
const ACCENT: Record<Tab, string> = {
  workout: '#5ee7ff',
  diet: '#a78bfa',
  progress: '#ffb547',
  community: '#c8ff3e',
  gym: '#c8ff3e',
  page: '#5ee7ff',
  clients: '#5ee7ff',
  me: '#ff7ab6',
}

const TABS_FOR: Record<'lifter' | 'trainer' | 'owner', Tab[]> = {
  lifter: ['workout', 'diet', 'progress', 'community', 'me'],
  trainer: ['clients', 'community', 'me'],
  owner: ['gym', 'page', 'me'],
}

function initialTab(): { tab: Tab; weight: boolean } {
  const q = new URLSearchParams(location.search)
  if (q.get('action') === 'weight') return { tab: 'progress', weight: true }
  const t = q.get('tab') as Tab | null
  return { tab: t && ['workout', 'diet', 'progress', 'community', 'me', 'gym', 'clients', 'page'].includes(t) ? t : 'workout', weight: false }
}

export default function App() {
  const profile = useProfile()
  const program = useProgram()
  const workouts = useWorkouts()
  const cloud = useCloud()
  const init = initialTab()
  const [tab, setTab] = useState<Tab>(init.tab)
  const activeDraft = useLiveQuery(() => kvGet('activeWorkout'), [], undefined)
  // Intro tour: only right after a brand-new account is set up (or when replayed from Me), never on later launches.
  const introPending = useLiveQuery(() => kvGet<string>('intro.pending'), [], null)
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
        resolveRole().catch(() => {})
        autoApplyCoaching().catch(() => {})
      }),
    [],
  )

  // Dot on Community when the member's trainer sent feedback they haven't read.
  const [notesDot, setNotesDot] = useState(false)
  const memberGym = profile?.membership?.gymId
  useEffect(() => {
    if (!cloud.user || !memberGym) return setNotesDot(false)
    const me = cloud.user.uid
    Promise.all([memberNotes(memberGym, me).catch(() => []), getCoaching(memberGym).catch(() => null)])
      .then(([n, c]) => setNotesDot(n.some((x) => !x.read && x.fromUid !== me) || coachingPending(c)))
      .catch(() => setNotesDot(false))
  }, [cloud.user, memberGym, tab])


  if (profile === undefined || program === undefined || !cloud.ready) return <Splash />
  if (!profile || !profile.onboarded || !program) return (
    <>
      <Onboarding existing={profile} />
      <ToastHost />
    </>
  )

  const role = profile.role ?? 'lifter'
  const allowed = TABS_FOR[role]
  const view: Tab = allowed.includes(tab) ? tab : allowed[0]
  document.documentElement.style.setProperty('--accent', ACCENT[view])
  const nav = (t: Tab) => setTab(t)

  return (
    <div className="min-h-full max-w-lg mx-auto">
      {view === 'gym' && <OwnerHome profile={profile} />}
      {view === 'clients' && <TrainerHome profile={profile} />}
      {view === 'page' && <OwnerPage />}
      {view === 'workout' && <WorkoutHome profile={profile} program={program} workouts={workouts} />}
      {view === 'diet' && <Diet profile={profile} program={program} workouts={workouts} />}
      {view === 'progress' && <Progress profile={profile} program={program} workouts={workouts} />}
      {view === 'community' && <Community profile={profile} />}
      {view === 'me' && <ProfileScreen profile={profile} program={program} />}

      <ToastHost />
      {/* Role-specific intro, shown once per role after setup (Me → "Show the app tour" replays it). Synced, so not again on other phones. */}
      {introPending === role && <IntroSlides role={role} onDone={() => kvDel('intro.pending')} />}

      <nav className="fixed bottom-0 left-0 right-0 z-30 glass border-t border-line pb-safe">
        <div className="max-w-lg mx-auto flex items-stretch px-2">
          {role === 'owner' && <NavBtn active={view === 'gym'} onClick={() => nav('gym')} label="My gym" icon={<IconBuilding />} />}
          {role === 'trainer' && <NavBtn active={view === 'clients'} onClick={() => nav('clients')} label="Clients" icon={<IconClipboard />} />}
          {role === 'lifter' && (
            <>
              <NavBtn active={view === 'workout'} onClick={() => nav('workout')} label="Workout" dot={(!!activeDraft || !!cardioSession?.runningSince) && view !== 'workout'} icon={<IconDumbbell />} />
              <NavBtn active={view === 'diet'} onClick={() => nav('diet')} label="Diet" icon={<IconBowl />} />
              <NavBtn active={view === 'progress'} onClick={() => nav('progress')} label="Progress" icon={<IconChart />} />
            </>
          )}
          {role === 'owner' && <NavBtn active={view === 'page'} onClick={() => nav('page')} label="Gym page" icon={<IconStorefront />} />}
          {role !== 'owner' && <NavBtn active={view === 'community'} onClick={() => nav('community')} label="Gym" dot={notesDot && view !== 'community'} icon={<IconPeople />} />}
          <button onClick={() => setTab('me')} className="relative flex-1 flex flex-col items-center justify-center gap-1 h-[68px]" aria-label="Profile">
            {view === 'me' && <span className="absolute top-0 w-10 h-0.5 rounded-full bg-accent shadow-[0_0_14px_2px_var(--accent)]" />}
            {cloud.user?.photo ? (
              <img src={cloud.user.photo} alt="" referrerPolicy="no-referrer" className={cx('w-6 h-6 rounded-full border-2', view === 'me' ? 'border-[var(--accent)]' : 'border-transparent opacity-70')} />
            ) : (
              <span className={cx('w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border-2', view === 'me' ? 'border-[var(--accent)] text-accent' : 'border-line text-dim')}>{(profile.name || 'Me').slice(0, 1).toUpperCase()}</span>
            )}
            <span className={cx('text-[11px] font-semibold', view === 'me' ? 'text-white' : 'text-faint')}>Me</span>
          </button>
        </div>
      </nav>
    </div>
  )
}

function NavBtn({ active, onClick, label, icon, dot }: { active: boolean; onClick: () => void; label: string; icon: React.ReactNode; dot?: boolean }) {
  return (
    <button onClick={onClick} className={cx('relative flex-1 flex flex-col items-center justify-center gap-1 h-[68px] transition-colors', active ? 'text-accent' : 'text-faint')}>
      {active && <span className="absolute top-0 w-10 h-0.5 rounded-full bg-accent shadow-[0_0_14px_2px_var(--accent)]" />}
      {active && <span className="absolute inset-x-3 top-1 bottom-1 rounded-2xl opacity-60" style={{ background: 'radial-gradient(60% 70% at 50% 0%, color-mix(in srgb, var(--accent) 18%, transparent), transparent 70%)' }} />}
      <span className="relative">
        {icon}
        {dot && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-accent animate-pulse" />}
      </span>
      <span className={cx('relative text-[11px] font-semibold', active ? 'text-white' : '')}>{label}</span>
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
const IconBuilding = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 21V5l8-3 8 3v16" />
    <path d="M9 21v-5h6v5M8 9h1M15 9h1M8 13h1M15 13h1" />
  </svg>
)
const IconClipboard = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" />
  </svg>
)
const IconStorefront = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 9l1.5-5h15L21 9" />
    <path d="M3 9c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3" />
    <path d="M5 12v9h14v-9M10 21v-5h4v5" />
  </svg>
)
