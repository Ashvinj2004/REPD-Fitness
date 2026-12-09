import { useCallback, useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { useCloud } from '../../lib/cloud'
import { isAdmin, myGyms, type GymListing } from '../../lib/gymhub'
import { Button, Card, Chip, Screen } from '../../ui/kit'
import { AdminSheet } from '../community/AdminSheet'
import { OwnerPanel } from '../community/OwnerDashboard'
import { RegisterGym } from '../community/RegisterGym'
import { OwnerBilling } from './OwnerBilling'
import { findGyms, type Gym } from '../../lib/gyms'

/** Home screen for gym owners: their gym's dashboard. */
export function OwnerHome({ profile }: { profile: Profile }) {
  const cloud = useCloud()
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [register, setRegister] = useState<{ edit?: GymListing; claim?: Gym } | null>(null)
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
        <>
        <Card glow className="space-y-3">
          <div className="text-[40px]">🏢</div>
          <div className="font-display text-[22px] font-bold">Put your gym on REPD</div>
          <p className="text-[14px] text-dim">Add your location, photos, facilities and membership prices. We call you to verify ownership, then people nearby can find your gym and join. You approve members, track expiry dates and assign trainers here.</p>
          <Button variant="primary" size="lg" block onClick={() => setRegister({})}>
            Register your gym
          </Button>
        </Card>
          <ClaimFromMap onClaim={(g) => setRegister({ claim: g })} />
        </>
      ) : (
        <>
          {gyms.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 pt-1 pb-5 -mb-2">
              {gyms.map((g) => (
                <Chip key={g.id} active={g.id === sel} onClick={() => setSel(g.id)}>
                  {g.name}
                </Chip>
              ))}
              <Chip onClick={() => setRegister({})}>+ Add gym</Chip>
            </div>
          )}
          {gym && <OwnerBilling key={`b${gym.id}`} gym={gym} />}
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
      {register && <RegisterGym edit={register.edit} claim={register.claim} onClose={() => setRegister(null)} onSaved={load} />}
      {adminOpen && <AdminSheet onClose={() => setAdminOpen(false)} />}
    </Screen>
  )
}

/** Gyms already on the free map: the owner picks theirs and the form starts pre-filled (name, location, address). */
function ClaimFromMap({ onClaim }: { onClaim: (g: Gym) => void }) {
  const [gyms, setGyms] = useState<Gym[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Card className="space-y-3">
      <div className="font-semibold">Already on the map?</div>
      <p className="text-[13px] text-dim">Stand at your gym and search. If it’s listed, tap it and the form fills in the name, location and address for you.</p>
      <Button
        block
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            setGyms((await findGyms(1)).gyms)
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Searching the map…' : '📍 Find my gym on the map'}
      </Button>
      {error && <p className="text-[13px] text-warn">{error}</p>}
      {gyms?.length === 0 && <p className="text-[13px] text-dim">Nothing listed within 1 km. Use “Register your gym” above.</p>}
      {gyms?.slice(0, 8).map((g) => (
        <button key={g.id} onClick={() => onClaim(g)} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl border border-line bg-surface-2 text-left">
          <div className="flex-1 min-w-0">
            <div className="font-medium truncate">{g.name}</div>
            <div className="text-[12px] text-dim truncate">
              {g.distanceKm} km{g.address ? ` · ${g.address}` : ''}
            </div>
          </div>
          <span className="text-[12px] text-acid font-semibold shrink-0">This is mine ›</span>
        </button>
      ))}
    </Card>
  )
}
