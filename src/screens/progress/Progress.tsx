import { useState } from 'react'
import type { Profile, Program, Workout } from '../../lib/db'
import { Chip, Screen } from '../../ui/kit'
import { BodyTab } from './BodyTab'
import { LiftsTab } from './LiftsTab'
import { ScansTab } from './ScansTab'
import { PhotosTab } from './PhotosTab'
import { HistoryTab } from './HistoryTab'

type Tab = 'body' | 'lifts' | 'scans' | 'photos' | 'history'
const TABS: { id: Tab; label: string }[] = [
  { id: 'body', label: 'Body' },
  { id: 'lifts', label: 'Lifts & PRs' },
  { id: 'scans', label: 'Scans' },
  { id: 'photos', label: 'Photos' },
  { id: 'history', label: 'History' },
]

export function Progress({ profile, program, workouts, initialTab }: { profile: Profile; program: Program; workouts: Workout[]; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'body')
  return (
    <Screen kicker="Your journey" title="Progress">
      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 pt-1 pb-5 -mb-2">
        {TABS.map((t) => (
          <Chip key={t.id} active={tab === t.id} onClick={() => setTab(t.id)}>
            {t.label}
          </Chip>
        ))}
      </div>
      {tab === 'body' && <BodyTab profile={profile} />}
      {tab === 'lifts' && <LiftsTab program={program} workouts={workouts} />}
      {tab === 'scans' && <ScansTab profile={profile} />}
      {tab === 'photos' && <PhotosTab />}
      {tab === 'history' && <HistoryTab workouts={workouts} program={program} />}
    </Screen>
  )
}
