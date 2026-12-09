import { useCallback, useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { useCloud } from '../../lib/cloud'
import { isAdmin, myGyms, type GymListing } from '../../lib/gymhub'
import { Button, Card, Chip, Screen } from '../../ui/kit'
import { AdminSheet } from '../community/AdminSheet'
import { OwnerPanel } from '../community/OwnerDashboard'
import { RegisterGym } from '../community/RegisterGym'

/** Home screen for gym owners: their gym's dashboard. */
export function OwnerHome({ profile }: { profile: Profile }) {
  const cloud = useCloud()
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [register, setRegister] = useState<{ edit?: GymListing } | null>(null)
  const [admin, setAdmin] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)

  const load = useCallback(() => {
    myGyms()
      .then((g) => {
        setGyms(g)
        setSel((s) => (s && g.some((x) => x.id === s) ? s : (g[0]?.id ?? null)))
      })
      .catch(() => setGyms([]))
    isAdmin().then(setAdmin)
  }, [])
  useEffect(() => {
    if (cloud.user) load()
  }, [cloud.user, load])

  const gym = gyms?.find((g) => g.id === sel) ?? null

  return (
    <Screen kicker={profile.name ? `Hey ${profile.name}` : 'Gym owner'} title={gym?.name ?? 'Your gym'}>
      {!cloud.user ? (
        <Card className="text-[14px] text-dim">Sign in with Google in the Me tab to manage your gym.</Card>
      ) : gyms === null ? (
        <div className="text-center text-dim py-10">Loading…</div>
      ) : gyms.length === 0 ? (
        <Card glow className="space-y-3">
          <div className="text-[40px]">🏢</div>
          <div className="font-display text-[22px] font-bold">Put your gym on REPD</div>
          <p className="text-[14px] text-dim">Add your location, photos, facilities and membership prices. We call you to verify ownership, then people nearby can find your gym and join. You approve members, track expiry dates and assign trainers here.</p>
          <Button variant="primary" size="lg" block onClick={() => setRegister({})}>
            Register your gym
          </Button>
          <p className="text-[12px] text-faint">Already listed on the map? Community → Gyms → find it → “Own it? Claim”.</p>
        </Card>
      ) : (
        <>
          {gyms.length > 1 && (
            <div className="flex gap-2 overflow-x-auto -mx-5 px-5">
              {gyms.map((g) => (
                <Chip key={g.id} active={g.id === sel} onClick={() => setSel(g.id)}>
                  {g.name}
                </Chip>
              ))}
              <Chip onClick={() => setRegister({})}>+ Add gym</Chip>
            </div>
          )}
          {gym && <OwnerPanel key={gym.id} gym={gym} onEdit={() => setRegister({ edit: gym })} onDeleted={load} />}
          {gyms.length === 1 && (
            <button className="text-[12px] text-faint w-full" onClick={() => setRegister({})}>
              + Add another gym
            </button>
          )}
        </>
      )}

      {admin && (
        <Button block onClick={() => setAdminOpen(true)}>
          🛡️ Admin · verify gyms
        </Button>
      )}
      {register && <RegisterGym edit={register.edit} onClose={() => setRegister(null)} onSaved={load} />}
      {adminOpen && <AdminSheet onClose={() => setAdminOpen(false)} />}
    </Screen>
  )
}
