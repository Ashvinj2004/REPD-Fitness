import { useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { patch } from '../../lib/db'
import { cachedGyms, directionsUrl, findGyms, type Gym } from '../../lib/gyms'
import { publishMyStats } from '../../lib/social'
import { Badge, Button, Card, Chip, Empty, cx, toast } from '../../ui/kit'

export function GymsTab({ profile }: { profile: Profile }) {
  const [gyms, setGyms] = useState<Gym[] | null>(null)
  const [radius, setRadius] = useState(5)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    cachedGyms().then((c) => c && setGyms(c.gyms))
  }, [])

  async function search(r = radius) {
    setBusy(true)
    setError(null)
    try {
      setGyms((await findGyms(r)).gyms)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function setMyGym(g: Gym | null) {
    const next = { ...profile, homeGym: g ? { name: g.name, lat: g.lat, lon: g.lon, id: g.id } : null }
    await patch<Profile>('profile', 'me', { homeGym: next.homeGym })
    publishMyStats(next).catch(() => {})
    toast(g ? `${g.name} is now your gym ✓` : 'Gym cleared')
  }

  return (
    <>
      {profile.homeGym && (
        <Card glow>
          <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-acid">My gym</div>
          <div className="font-display text-[20px] font-bold mt-0.5">{profile.homeGym.name}</div>
          <div className="flex gap-2 mt-3">
            <a href={`https://www.google.com/maps/dir/?api=1&destination=${profile.homeGym.lat},${profile.homeGym.lon}`} target="_blank" rel="noreferrer" className="flex-1">
              <Button block size="sm">
                🧭 Directions
              </Button>
            </a>
            <Button size="sm" variant="ghost" onClick={() => setMyGym(null)}>
              Clear
            </Button>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="text-[14px] text-dim">Within</div>
          <div className="flex gap-2">
            {[2, 5, 10].map((r) => (
              <Chip key={r} active={radius === r} onClick={() => {
                setRadius(r)
                if (gyms) search(r)
              }}>
                {r} km
              </Chip>
            ))}
          </div>
        </div>
        <Button variant="primary" block className="mt-3" disabled={busy} onClick={() => search()}>
          {busy ? 'Finding gyms…' : gyms ? '📍 Refresh gyms near me' : '📍 Find gyms near me'}
        </Button>
        {error && <p className="text-warn text-[13px] mt-2">{error}</p>}
        <p className="text-[11px] text-faint mt-2">Gym listings come from OpenStreetMap (© OpenStreetMap contributors), which can miss gyms, especially smaller ones. Searching can take up to 30 seconds. Your location is only used to search, rounded to about 100 m, and isn’t saved.</p>
      </Card>

      {gyms && gyms.length === 0 && (
        <Card>
          <Empty icon="🏋️" title="No gyms found">
            Try a bigger radius. Gym listings come from OpenStreetMap, so small or new gyms may be missing.
          </Empty>
        </Card>
      )}

      {gyms?.map((g) => {
        const mine = profile.homeGym?.id === g.id
        return (
          <Card key={g.id} className={cx(mine && 'border-acid/40')}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold truncate">{g.name}</div>
                {g.address && <div className="text-[12px] text-dim truncate">{g.address}</div>}
                {g.hours && <div className="text-[12px] text-faint truncate">🕒 {g.hours}</div>}
              </div>
              <div className="num text-[15px] font-bold shrink-0">{g.distanceKm} km</div>
            </div>
            <div className="flex gap-2 mt-3">
              <a href={directionsUrl(g)} target="_blank" rel="noreferrer">
                <Button size="sm">🧭 Directions</Button>
              </a>
              {g.phone && (
                <a href={`tel:${g.phone}`}>
                  <Button size="sm" variant="ghost">
                    📞 Call
                  </Button>
                </a>
              )}
              {mine ? (
                <Badge>✓ My gym</Badge>
              ) : (
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setMyGym(g)}>
                  Set as my gym
                </Button>
              )}
            </div>
          </Card>
        )
      })}
    </>
  )
}
