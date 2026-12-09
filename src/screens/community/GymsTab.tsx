import { useCallback, useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { patch } from '../../lib/db'
import { cloudEnabled, useCloud } from '../../lib/cloud'
import { ymd } from '../../lib/dates'
import { cachedGyms, directionsUrl, findGyms, getPosition, type Gym } from '../../lib/gyms'
import { getGym, getMember, isAdmin, membershipState, myGyms, nearbyGyms, publishMemberStats, type GymListing, type GymMember } from '../../lib/gymhub'
import { publishMyStats } from '../../lib/social'
import { Badge, Button, Card, Chip, Empty, SectionTitle, cx, toast } from '../../ui/kit'
import { AdminSheet } from './AdminSheet'
import { GymPage } from './GymPage'
import { ExpiredScreen, MyMembership } from './MyMembership'
import { OwnerDashboard } from './OwnerDashboard'
import { RegisterGym } from './RegisterGym'

type Nearby = GymListing & { distanceKm: number }

export function GymsTab({ profile }: { profile: Profile }) {
  const cloud = useCloud()
  const signedIn = cloudEnabled && !!cloud.user
  // your membership
  const [mGym, setMGym] = useState<GymListing | null>(null)
  const [member, setMember] = useState<GymMember | null | undefined>(undefined)
  // owner / admin
  const [mine, setMine] = useState<GymListing[]>([])
  const [admin, setAdmin] = useState(false)
  // sheets
  const [register, setRegister] = useState<{ edit?: GymListing; claim?: Gym } | null>(null)
  const [manage, setManage] = useState<GymListing | null>(null)
  const [adminOpen, setAdminOpen] = useState(false)
  const [page, setPage] = useState<{ gym: GymListing; km?: number } | null>(null)
  // nearby
  const [repd, setRepd] = useState<Nearby[] | null>(null)
  const [osm, setOsm] = useState<Gym[] | null>(null)
  const [radius, setRadius] = useState(5)
  const [busy, setBusy] = useState<'repd' | 'osm' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const gymId = profile.membership?.gymId
  const loadMembership = useCallback(async () => {
    if (!signedIn || !gymId) {
      setMember(null)
      setMGym(null)
      return
    }
    try {
      const [g, m] = await Promise.all([getGym(gymId).catch(() => null), getMember(gymId)])
      setMGym(g)
      setMember(m)
      if (m?.status === 'active') publishMemberStats(profile).catch(() => {})
    } catch {
      setMember(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, gymId])

  const loadOwner = useCallback(() => {
    if (!signedIn) return
    myGyms().then(setMine).catch(() => {})
    isAdmin().then(setAdmin)
  }, [signedIn])

  useEffect(() => {
    loadMembership()
  }, [loadMembership])
  useEffect(loadOwner, [loadOwner])
  useEffect(() => {
    cachedGyms().then((c) => {
      if (!c) return
      setOsm(c.gyms)
      if (signedIn) nearbyGyms(c.at, radius).then(setRepd).catch(() => {})
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn])

  async function search(r = radius) {
    setError(null)
    setBusy('repd')
    try {
      const pos = await getPosition()
      if (signedIn) setRepd(await nearbyGyms(pos, r).catch(() => []))
      setBusy('osm')
      setOsm((await findGyms(r, pos)).gyms)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  async function setHomeGym(g: Gym | null) {
    const next = { ...profile, homeGym: g ? { name: g.name, lat: g.lat, lon: g.lon, id: g.id } : null }
    await patch<Profile>('profile', 'me', { homeGym: next.homeGym })
    publishMyStats(next).catch(() => {})
    toast(g ? `${g.name} is now your gym ✓` : 'Gym cleared')
  }

  const refreshAll = () => {
    loadMembership()
    loadOwner()
  }

  const state = membershipState(member, ymd())
  const claimed = new Set((repd ?? []).map((g) => g.osmId).filter(Boolean))
  const others = (osm ?? []).filter((g) => !claimed.has(g.id))

  const sheets = (
    <>
      {page && <GymPage gym={page.gym} distanceKm={page.km} profile={profile} onClose={() => setPage(null)} onJoined={refreshAll} />}
      {register && <RegisterGym edit={register.edit} claim={register.claim} onClose={() => setRegister(null)} onSaved={loadOwner} />}
      {manage && (
        <OwnerDashboard
          gym={manage}
          onClose={() => setManage(null)}
          onChanged={loadOwner}
          onEdit={() => {
            setRegister({ edit: manage })
            setManage(null)
          }}
        />
      )}
      {adminOpen && <AdminSheet onClose={() => setAdminOpen(false)} />}
    </>
  )

  // After the cool-off, the gym section becomes the "membership expired" screen until they renew or leave.
  if (gymId && mGym && member && state.kind === 'expired')
    return (
      <>
        <ExpiredScreen gym={mGym} member={member} onChanged={refreshAll} />
        {sheets}
      </>
    )

  return (
    <>
      {gymId && member !== undefined && cloud.user && (
        <MyMembership gymId={gymId} gymName={profile.membership!.gymName} gym={mGym} member={member} state={state} myUid={cloud.user.uid} onChanged={refreshAll} onOpenGym={() => mGym && setPage({ gym: mGym })} />
      )}

      {mine.map((g) => (
        <Card key={g.id} onClick={() => setManage(g)} className="cursor-pointer">
          <div className="flex items-center gap-3">
            {g.cover ? <img src={g.cover} alt="" className="w-12 h-12 rounded-xl object-cover" /> : <div className="w-12 h-12 rounded-xl bg-surface-2 flex items-center justify-center text-xl">🏋️</div>}
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Your gym · owner</div>
              <div className="font-semibold truncate">{g.name}</div>
            </div>
            {g.status === 'verified' ? <Badge>Live</Badge> : g.status === 'pending' ? <Badge tone="warn">Verifying</Badge> : <Badge tone="dim">Rejected</Badge>}
            <span className="text-dim">›</span>
          </div>
        </Card>
      ))}

      {admin && (
        <Button block onClick={() => setAdminOpen(true)}>
          🛡️ Admin · verify gyms
        </Button>
      )}

      <Card>
        <div className="flex items-center justify-between gap-3">
          <div className="text-[14px] text-dim">Within</div>
          <div className="flex gap-2">
            {[2, 5, 10].map((r) => (
              <Chip
                key={r}
                active={radius === r}
                onClick={() => {
                  setRadius(r)
                  if (osm || repd) search(r)
                }}
              >
                {r} km
              </Chip>
            ))}
          </div>
        </div>
        <Button variant="primary" block className="mt-3" disabled={!!busy} onClick={() => search()}>
          {busy === 'repd' ? 'Finding gyms…' : busy === 'osm' ? 'Loading more from the map…' : osm ? '📍 Refresh gyms near me' : '📍 Find gyms near me'}
        </Button>
        {error && <p className="text-warn text-[13px] mt-2">{error}</p>}
      </Card>

      {repd && repd.length > 0 && (
        <>
          <SectionTitle>On REPD</SectionTitle>
          {repd.map((g) => (
            <Card key={g.id} onClick={() => setPage({ gym: g, km: g.distanceKm })} className={cx('cursor-pointer !p-0 overflow-hidden', gymId === g.id && 'border-acid/40')}>
              {g.cover && <img src={g.cover} alt="" className="w-full h-32 object-cover" />}
              <div className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">
                      {g.name} <span className="text-acid">✓</span>
                    </div>
                    {g.address && <div className="text-[12px] text-dim truncate">{g.address}</div>}
                  </div>
                  <div className="num text-[15px] font-bold shrink-0">{g.distanceKm} km</div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {g.plans.length > 0 && (
                    <span className="text-[11px] px-2 py-1 rounded-full bg-acid/10 text-acid border border-acid/25 num">
                      from {g.currency}
                      {Math.min(...g.plans.map((p) => Math.round(p.price / p.months))).toLocaleString()}/mo
                    </span>
                  )}
                  {g.facilities.slice(0, 3).map((f) => (
                    <span key={f} className="text-[11px] px-2 py-1 rounded-full bg-surface-2 border border-line">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            </Card>
          ))}
        </>
      )}

      {osm && (
        <>
          <SectionTitle>{repd?.length ? 'Other gyms nearby' : 'Gyms nearby'}</SectionTitle>
          {others.length === 0 && (
            <Card>
              <Empty icon="🏋️" title="No other gyms found">
                Try a bigger radius. These listings come from OpenStreetMap and can miss smaller gyms.
              </Empty>
            </Card>
          )}
          {others.map((g) => {
            const home = profile.homeGym?.id === g.id
            return (
              <Card key={g.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{g.name}</div>
                    {g.address && <div className="text-[12px] text-dim truncate">{g.address}</div>}
                    {g.hours && <div className="text-[12px] text-faint truncate">🕒 {g.hours}</div>}
                  </div>
                  <div className="num text-[15px] font-bold shrink-0">{g.distanceKm} km</div>
                </div>
                <div className="flex gap-2 mt-3 flex-wrap">
                  <a href={directionsUrl(g)} target="_blank" rel="noreferrer">
                    <Button size="sm">🧭 Directions</Button>
                  </a>
                  {home ? (
                    <Button size="sm" variant="ghost" onClick={() => setHomeGym(null)}>
                      ✓ My gym
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setHomeGym(g)}>
                      Set as my gym
                    </Button>
                  )}
                  {signedIn && (
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setRegister({ claim: g })}>
                      Own it? Claim
                    </Button>
                  )}
                </div>
              </Card>
            )
          })}
        </>
      )}

      <Card className="!bg-transparent">
        <div className="font-semibold">Own or manage a gym?</div>
        <p className="text-[13px] text-dim mt-1">Put your gym on REPD for free. People nearby see your photos, facilities and membership prices, and you manage members and expiry dates in one place.</p>
        {signedIn ? (
          <Button size="sm" className="mt-3" onClick={() => setRegister({})}>
            Register your gym
          </Button>
        ) : (
          <p className="text-[13px] text-faint mt-2">Sign in with Google in the Me tab first.</p>
        )}
      </Card>

      <p className="text-[11px] text-faint px-1">
        “Other gyms” come from OpenStreetMap (© OpenStreetMap contributors). Your location is only used to search and isn’t saved. It’s rounded to about 100 m before it goes to the map service.
      </p>
      {sheets}
    </>
  )
}
