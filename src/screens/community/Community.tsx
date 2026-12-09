import { useState } from 'react'
import type { Profile } from '../../lib/db'
import { Screen, Segmented } from '../../ui/kit'
import { GymsTab } from './GymsTab'
import { FriendsTab } from './FriendsTab'

/** The "Gym" tab: your gym / gyms near you, and friends. */
export function Community({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<'gyms' | 'friends'>('gyms')
  return (
    <Screen kicker={profile.membership ? profile.membership.gymName : 'Train together'} title="Gym">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'gyms', label: '🏋️ Gyms' }, { value: 'friends', label: '👥 Friends' }]} />
      {tab === 'friends' ? <FriendsTab profile={profile} /> : <GymsTab profile={profile} />}
    </Screen>
  )
}
