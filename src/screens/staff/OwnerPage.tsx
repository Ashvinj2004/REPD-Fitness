import { useCallback, useEffect, useState } from 'react'
import { useCloud } from '../../lib/cloud'
import { gymPhotos, myGyms, openStatus, priceSummary, type GymListing } from '../../lib/gymhub'
import { Badge, Button, Card, Chip, Screen } from '../../ui/kit'
import { GymCard, GymPageBody } from '../community/GymView'
import { RegisterGym } from '../community/RegisterGym'

/** Owner's "Gym page" tab: exactly what people see, plus what's still missing, and an edit button. */
export function OwnerPage() {
  const cloud = useCloud()
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [photos, setPhotos] = useState<string[] | null>(null)
  const [edit, setEdit] = useState(false)

  const load = useCallback(() => {
    myGyms()
      .then((g) => {
        setGyms(g)
        setSel((s) => (s && g.some((x) => x.id === s) ? s : (g[0]?.id ?? null)))
      })
      .catch(() => setGyms([]))
  }, [])
  useEffect(() => {
    if (cloud.user) load()
  }, [cloud.user, load])
  const gym = gyms?.find((g) => g.id === sel) ?? null
  useEffect(() => {
    setPhotos(null)
    if (gym?.photoCount) gymPhotos(gym).then(setPhotos).catch(() => setPhotos([]))
  }, [gym])

  const todo = gym
    ? [
        !gym.photoCount && 'photos',
        !openStatus(gym.schedule, new Date()) && 'opening hours',
        !priceSummary(gym.plans).perMonth && 'membership prices',
        !priceSummary(gym.plans).dayPass && 'a day pass (optional)',
        !gym.facilities.length && 'facilities',
        !gym.about && 'a short description',
      ].filter(Boolean)
    : []

  return (
    <Screen kicker="What people nearby see" title="Gym page" right={gym && <Button size="sm" variant="primary" onClick={() => setEdit(true)}>✏️ Edit</Button>}>
      {!cloud.user ? (
        <Card className="text-[14px] text-dim">Sign in with Google in the Me tab.</Card>
      ) : gyms === null ? (
        <div className="text-center text-dim py-10">Loading…</div>
      ) : !gym ? (
        <Card className="text-[14px] text-dim">Register your gym in the My gym tab first.</Card>
      ) : (
        <>
          {gyms.length > 1 && (
            <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-5 px-5 pt-1 pb-5 -mb-2">
              {gyms.map((g) => (
                <Chip key={g.id} active={g.id === sel} onClick={() => setSel(g.id)}>
                  {g.name}
                </Chip>
              ))}
            </div>
          )}
          {gym.status !== 'verified' && (
            <Card className="!border-warn/40">
              <Badge tone="warn">{gym.status === 'pending' ? 'Not live yet' : 'Not approved'}</Badge>
              <p className="text-[13px] mt-2">{gym.status === 'pending' ? 'Your page goes live once we’ve verified you by phone. Fill it in now so it’s ready.' : gym.reviewNote || 'Fix the details and save to resubmit.'}</p>
            </Card>
          )}
          {todo.length > 0 && (
            <Card className="!border-acid/30 !bg-acid/[0.04]">
              <div className="text-[14px]">
                <b>Make your page stand out:</b> add {todo.join(', ')}.
              </div>
              <Button size="sm" variant="primary" className="mt-3" onClick={() => setEdit(true)}>
                Complete my page
              </Button>
            </Card>
          )}
          <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim">Card in search</div>
          <GymCard gym={gym} />
          <div className="text-[12px] font-semibold tracking-[0.14em] uppercase text-dim pt-2">Full page</div>
          <div className="px-5 -mx-5">
            <GymPageBody gym={gym} photos={photos} />
          </div>
        </>
      )}
      {edit && gym && <RegisterGym edit={gym} onClose={() => setEdit(false)} onSaved={load} />}
    </Screen>
  )
}
