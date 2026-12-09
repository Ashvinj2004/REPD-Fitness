import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { alive, db, kvGet, kvSet, type Cardio, type ManualPR, type Profile, type Workout } from './db'
import { cloudHandles } from './cloud'
import { addDays, weekStart, ymd } from './dates'
import { personalRecords } from './training'

/**
 * Friends-only community. Nothing is public:
 *   publicProfiles/{uid}           your card — readable only by people on your friends list (rules)
 *   friendCodes/{CODE}             code → uid lookup
 *   friendRequests/{to}/incoming/{from}   pending requests (with the sender's name so you know who it is)
 *   friends/{owner}/list/{friend}  accepted friendships, written on both sides when a request is accepted
 */

export interface ShareStats {
  workoutsThisWeek: number
  workoutsThisMonth: number
  /** consecutive weeks (ending this week or last) with at least one workout */
  streakWeeks: number
  cardioMinThisWeek: number
  lastWorkout: { name: string; date: string } | null
  topPrs: { name: string; weight: number; reps: number; e1rm: number }[]
}

export interface PublicProfile {
  uid: string
  name: string
  photo: string | null
  code: string
  gym: string | null
  stats: ShareStats
  updatedAt?: unknown
}

export interface FriendRequest {
  fromUid: string
  name: string
  photo: string | null
}

/** Pure + testable: what friends get to see. */
export function computeShareStats(workouts: Workout[], cardio: Cardio[], prs: ManualPR[], today: string): ShareStats {
  const done = workouts.filter((w) => w.kind === 'workout' && !w.deleted)
  const ws = weekStart(today)
  const month = today.slice(0, 7)
  let streak = 0
  for (let start = ws, i = 0; i < 104; i++, start = addDays(start, -7)) {
    const end = addDays(start, 7)
    const any = done.some((w) => w.date >= start && w.date < end)
    if (any) streak++
    else if (i === 0) continue // this week not trained yet doesn't break the streak
    else break
  }
  const last = [...done].sort((a, b) => b.finishedAt - a.finishedAt)[0]
  return {
    workoutsThisWeek: done.filter((w) => w.date >= ws).length,
    workoutsThisMonth: done.filter((w) => w.date.startsWith(month)).length,
    streakWeeks: streak,
    cardioMinThisWeek: cardio.filter((c) => !c.deleted && c.date >= ws).reduce((a, c) => a + c.minutes, 0),
    lastWorkout: last ? { name: last.dayName, date: last.date } : null,
    topPrs: personalRecords(done, prs.filter((p) => !p.deleted)).slice(0, 3).map((p) => ({ name: p.name, weight: p.weight, reps: p.reps, e1rm: p.e1rm })),
  }
}

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O/1/I/L
export function makeCode(): string {
  const r = crypto.getRandomValues(new Uint32Array(6))
  return Array.from(r, (n) => CODE_CHARS[n % CODE_CHARS.length]).join('')
}

function need() {
  const h = cloudHandles()
  if (!h) throw new Error('Sign in with Google (Me tab) to use Friends.')
  return h
}

export async function getMyProfile(): Promise<PublicProfile | null> {
  const { fs, user } = need()
  const snap = await getDoc(doc(fs, 'publicProfiles', user.uid))
  return snap.exists() ? (snap.data() as PublicProfile) : null
}

/** First-time setup: creates your card and a unique friend code. */
export async function createMyProfile(name: string, profile: Profile): Promise<PublicProfile> {
  const { fs, user } = need()
  let code = ''
  for (let i = 0; i < 6; i++) {
    const c = makeCode()
    if (!(await getDoc(doc(fs, 'friendCodes', c))).exists()) {
      code = c
      break
    }
  }
  if (!code) throw new Error('Couldn’t create a friend code. Try again.')
  await setDoc(doc(fs, 'friendCodes', code), { uid: user.uid })
  const p: PublicProfile = { uid: user.uid, name: name.trim().slice(0, 40) || 'REPD user', photo: user.photo, code, gym: profile.membership?.gymName ?? profile.homeGym?.name ?? null, stats: await localStats() }
  await setDoc(doc(fs, 'publicProfiles', user.uid), { ...p, updatedAt: serverTimestamp() })
  await kvSet('social.enabled', true)
  return p
}

async function localStats(): Promise<ShareStats> {
  const [workouts, cardio, prs] = await Promise.all([db.workouts.toArray(), db.cardio.toArray(), db.prs.toArray()])
  return computeShareStats(alive(workouts), alive(cardio), alive(prs), ymd())
}

/** Refresh your card's stats (called on Community open and after each sync). */
export async function publishMyStats(profile?: Profile | null): Promise<void> {
  const h = cloudHandles()
  if (!h || !(await kvGet<boolean>('social.enabled'))) return
  const patch: Partial<PublicProfile> & { updatedAt: unknown } = { stats: await localStats(), updatedAt: serverTimestamp() }
  if (profile !== undefined) patch.gym = profile?.membership?.gymName ?? profile?.homeGym?.name ?? null
  await setDoc(doc(h.fs, 'publicProfiles', h.user.uid), patch, { merge: true })
}

export async function sendRequest(codeRaw: string, myName: string): Promise<string> {
  const { fs, user } = need()
  const code = codeRaw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length !== 6) throw new Error('Friend codes are 6 characters.')
  const snap = await getDoc(doc(fs, 'friendCodes', code))
  if (!snap.exists()) throw new Error('No one has that code. Check it and try again.')
  const to = (snap.data() as { uid: string }).uid
  if (to === user.uid) throw new Error('That’s your own code 🙂')
  if ((await getDoc(doc(fs, 'friends', user.uid, 'list', to))).exists()) throw new Error('You’re already friends.')
  await setDoc(doc(fs, 'friendRequests', to, 'incoming', user.uid), { fromUid: user.uid, name: myName, photo: user.photo, createdAt: serverTimestamp() })
  return to
}

export async function incomingRequests(): Promise<FriendRequest[]> {
  const { fs, user } = need()
  const snap = await getDocs(collection(fs, 'friendRequests', user.uid, 'incoming'))
  return snap.docs.map((d) => d.data() as FriendRequest)
}

export async function acceptRequest(fromUid: string): Promise<void> {
  const { fs, user } = need()
  const b = writeBatch(fs)
  b.set(doc(fs, 'friends', user.uid, 'list', fromUid), { since: serverTimestamp() })
  b.set(doc(fs, 'friends', fromUid, 'list', user.uid), { since: serverTimestamp() })
  b.delete(doc(fs, 'friendRequests', user.uid, 'incoming', fromUid))
  await b.commit()
}

export async function declineRequest(fromUid: string): Promise<void> {
  const { fs, user } = need()
  await deleteDoc(doc(fs, 'friendRequests', user.uid, 'incoming', fromUid))
}

export async function removeFriend(uid: string): Promise<void> {
  const { fs, user } = need()
  const b = writeBatch(fs)
  b.delete(doc(fs, 'friends', user.uid, 'list', uid))
  b.delete(doc(fs, 'friends', uid, 'list', user.uid))
  await b.commit()
}

export async function friendCards(): Promise<PublicProfile[]> {
  const { fs, user } = need()
  const list = await getDocs(collection(fs, 'friends', user.uid, 'list'))
  const cards = await Promise.all(
    list.docs.map(async (d) => {
      try {
        const s = await getDoc(doc(fs, 'publicProfiles', d.id))
        return s.exists() ? (s.data() as PublicProfile) : null
      } catch {
        return null // friend hasn't set up their card yet
      }
    }),
  )
  return cards.filter((c): c is PublicProfile => !!c)
}
