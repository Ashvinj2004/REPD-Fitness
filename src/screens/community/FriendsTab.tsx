import { useEffect, useState } from 'react'
import type { Profile } from '../../lib/db'
import { cloudEnabled, useCloud } from '../../lib/cloud'
import { fmtDate } from '../../lib/dates'
import { acceptRequest, createMyProfile, declineRequest, friendCards, getMyProfile, incomingRequests, publishMyStats, removeFriend, sendRequest, type FriendRequest, type PublicProfile } from '../../lib/social'
import { Badge, Button, Card, Empty, SectionTitle, cx, inputCls, toast } from '../../ui/kit'

export function FriendsTab({ profile }: { profile: Profile }) {
  const cloud = useCloud()
  const [me, setMe] = useState<PublicProfile | null | undefined>(undefined)
  const [friends, setFriends] = useState<PublicProfile[]>([])
  const [requests, setRequests] = useState<FriendRequest[]>([])
  const [code, setCode] = useState('')
  const [name, setName] = useState(profile.name || cloud.user?.name || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    setError(null)
    try {
      const mine = await getMyProfile()
      setMe(mine)
      if (mine) {
        await publishMyStats(profile).catch(() => {})
        const [f, r] = await Promise.all([friendCards(), incomingRequests()])
        setFriends(f)
        setRequests(r)
        setMe((await getMyProfile()) ?? mine)
      }
    } catch (e) {
      setMe(null)
      setError(navigator.onLine ? (e as Error).message : 'You’re offline — Friends needs a connection.')
    }
  }

  useEffect(() => {
    if (cloud.user) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloud.user?.uid])

  if (!cloudEnabled || !cloud.user)
    return (
      <Card>
        <Empty icon="👥" title="Train with your friends">
          Sign in with Google in the <b>Me</b> tab, then share your friend code. Only friends you accept can see your progress.
        </Empty>
      </Card>
    )

  if (me === undefined) return <div className="text-center text-dim py-10">Loading…</div>

  if (me === null)
    return (
      <Card className="space-y-3">
        <div className="font-display text-[20px] font-bold">Set up your friend card</div>
        <p className="text-[14px] text-dim">
          Friends you accept will see your <b>name, photo, gym, weekly streak, workouts this week and month, cardio minutes, last workout and top 3 PRs</b>. Nothing else: no weight, body scans, food or photos. Nothing is public.
        </p>
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" maxLength={40} />
        {error && <p className="text-warn text-[13px]">{error}</p>}
        <Button
          variant="primary"
          size="lg"
          block
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true)
            try {
              setMe(await createMyProfile(name, profile))
              toast('Your friend card is ready 🎉')
            } catch (e) {
              toast((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          Create my friend card
        </Button>
      </Card>
    )

  const board = [me, ...friends].sort((a, b) => b.stats.workoutsThisMonth - a.stats.workoutsThisMonth)
  const share = async () => {
    const text = `Add me on REPD 💪 My friend code: ${me.code}`
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(me.code)
        toast('Code copied ✓')
      }
    } catch {
      /* cancelled */
    }
  }

  return (
    <>
      <Card glow>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Your friend code</div>
            <div className="num text-[32px] font-bold tracking-[0.18em] text-acid">{me.code}</div>
          </div>
          <Button size="sm" onClick={share}>
            Share
          </Button>
        </div>
        <div className="flex gap-2 mt-3">
          <input className={cx(inputCls, 'flex-1 uppercase tracking-[0.2em] num')} value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="Friend’s code" />
          <Button
            variant="primary"
            className="!h-13"
            disabled={busy || code.length !== 6}
            onClick={async () => {
              setBusy(true)
              try {
                await sendRequest(code, me.name)
                setCode('')
                toast('Request sent ✓ They’ll see it in Community → Friends')
              } catch (e) {
                toast((e as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            Add
          </Button>
        </div>
      </Card>

      {requests.length > 0 && (
        <>
          <SectionTitle>Friend requests</SectionTitle>
          {requests.map((r) => (
            <Card key={r.fromUid}>
              <div className="flex items-center gap-3">
                <Avatar name={r.name} photo={r.photo} />
                <div className="flex-1 font-semibold truncate">{r.name}</div>
                <Button size="sm" variant="primary" onClick={async () => {
                  await acceptRequest(r.fromUid)
                  toast(`You and ${r.name} are now friends 🤝`)
                  load()
                }}>
                  Accept
                </Button>
                <Button size="sm" variant="ghost" onClick={async () => {
                  await declineRequest(r.fromUid)
                  load()
                }}>
                  ✕
                </Button>
              </div>
            </Card>
          ))}
        </>
      )}

      <SectionTitle right={<span className="text-[12px] text-dim">{new Date().toLocaleDateString(undefined, { month: 'long' })}</span>}>Leaderboard · workouts</SectionTitle>
      <Card className="!p-0 overflow-hidden">
        {board.map((p, i) => (
          <div key={p.uid} className={cx('flex items-center gap-3 px-4 py-3 border-b border-line last:border-0', p.uid === me.uid && 'bg-acid/[0.04]')}>
            <div className={cx('num w-6 text-center font-bold', i === 0 ? 'text-acid' : 'text-dim')}>{i + 1}</div>
            <Avatar name={p.name} photo={p.photo} />
            <div className="flex-1 min-w-0 font-medium truncate">{p.uid === me.uid ? 'You' : p.name}</div>
            <div className="num font-bold">{p.stats.workoutsThisMonth}</div>
          </div>
        ))}
      </Card>

      <SectionTitle>Friends</SectionTitle>
      {friends.length === 0 ? (
        <Card>
          <Empty icon="🤝" title="No friends yet">
            Share your code above. Once they accept, you’ll see each other’s streaks and PRs here.
          </Empty>
        </Card>
      ) : (
        friends.map((f) => <FriendCard key={f.uid} p={f} onRemove={async () => {
          await removeFriend(f.uid)
          toast('Removed')
          load()
        }} />)
      )}
    </>
  )
}

function FriendCard({ p, onRemove }: { p: PublicProfile; onRemove: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const s = p.stats
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Avatar name={p.name} photo={p.photo} />
        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate">{p.name}</div>
          {p.gym && <div className="text-[12px] text-dim truncate">📍 {p.gym}</div>}
        </div>
        {s.streakWeeks > 0 && <Badge tone="warn">🔥 {s.streakWeeks} wk</Badge>}
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3 text-center">
        <Mini label="This week" value={s.workoutsThisWeek} />
        <Mini label="This month" value={s.workoutsThisMonth} />
        <Mini label="Cardio wk" value={`${s.cardioMinThisWeek}m`} />
      </div>
      {s.lastWorkout && <div className="text-[12px] text-dim mt-3">Last: <b className="text-white">{s.lastWorkout.name}</b> · {fmtDate(s.lastWorkout.date, { weekday: 'short', day: 'numeric', month: 'short' })}</div>}
      {s.topPrs.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {s.topPrs.map((pr) => (
            <span key={pr.name} className="text-[11px] px-2 py-1 rounded-full bg-surface-2 border border-line num">
              🏆 {pr.name} {pr.weight}×{pr.reps}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 text-right">
        {confirm ? (
          <span className="text-[12px]">
            Remove {p.name}?{' '}
            <button className="text-bad font-semibold ml-1" onClick={onRemove}>
              Remove
            </button>{' '}
            <button className="text-dim ml-2" onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </span>
        ) : (
          <button className="text-[12px] text-faint" onClick={() => setConfirm(true)}>
            Remove friend
          </button>
        )}
      </div>
    </Card>
  )
}

function Mini({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl bg-surface-2 py-2">
      <div className="num text-[18px] font-bold">{value}</div>
      <div className="text-[10px] text-dim uppercase tracking-wider">{label}</div>
    </div>
  )
}

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  return photo ? <img src={photo} alt="" referrerPolicy="no-referrer" className="w-9 h-9 rounded-full shrink-0" /> : <div className="w-9 h-9 rounded-full bg-surface-2 border border-line flex items-center justify-center text-[13px] font-bold shrink-0">{name.slice(0, 1).toUpperCase()}</div>
}
