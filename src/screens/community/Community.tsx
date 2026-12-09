import { useState } from 'react'
import type { Profile } from '../../lib/db'
import { Screen, Segmented } from '../../ui/kit'
import { GymsTab } from './GymsTab'
import { FriendsTab } from './FriendsTab'

export function Community({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<'friends' | 'gyms'>('friends')
  return (
    <Screen kicker="Train together" title="Community">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'friends', label: '👥 Friends' }, { value: 'gyms', label: '📍 Gyms near me' }]} />
      {tab === 'friends' ? <FriendsTab profile={profile} /> : <GymsTab profile={profile} />}
    </Screen>
  )
}
