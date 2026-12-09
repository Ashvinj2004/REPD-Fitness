import { collection, deleteDoc, deleteField, doc, endAt, getDoc, getDocs, orderBy, query, serverTimestamp, setDoc, startAt, updateDoc, where, writeBatch } from 'firebase/firestore'
import { distanceBetween, geohashForLocation, geohashQueryBounds } from 'geofire-common'
import { alive, db, patch, type Profile } from './db'
import { cloudHandles } from './cloud'
import { addDays, daysBetween, parseYmd, ymd } from './dates'
import { computeShareStats } from './social'

/**
 * Gym pages + memberships (Firestore):
 *   gyms/{id}                     public listing; only visible to others once you (admin) verify it by phone
 *   gyms/{id}/photos/{n}          up to 6 photos, loaded only when someone opens the gym page
 *   gyms/{id}/private/contact     owner name + phone for the verification call (owner + admin only)
 *   gyms/{id}/members/{uid}       join requests and memberships (member + gym owner; active members see the board)
 *   admins/{uid}                  created by hand in the Firebase console
 */

export const FACILITIES = ['Free weights', 'Machines', 'Squat racks', 'Cardio area', 'AC', 'Showers', 'Lockers', 'Changing rooms', 'Parking', 'Personal training', 'Group classes', 'Steam / sauna', 'Women-only hours', 'Supplements', 'Wi-Fi'] as const
export const GRACE_DAYS = 5
export const MAX_PHOTOS = 6

export interface GymPlan {
  name: string
  /** 0 = day pass */
  months: number
  price: number
  /** membership that also includes a personal trainer */
  includesPT?: boolean
  /** personal-training add-on bought on top of an active membership (doesn't change membership dates) */
  addon?: boolean
}

/** Does this gym sell personal training (so trainers are only for members who paid for it)? */
export const sellsPT = (plans: GymPlan[]) => plans.some((p) => p.includesPT || p.addon)
/** Is personal training active for this member today? */
export const ptActive = (m: Pick<GymMember, 'ptUntil'> | null | undefined, today = ymd()) => !!m?.ptUntil && m.ptUntil >= today

/** "HH:MM" 24h. A day can have several sessions, e.g. morning 5–11 and evening 4–10. */
export interface Slot {
  open: string
  close: string
}
/** 7 entries, Monday first. Empty slots = closed that day. */
export type WeekSchedule = { slots: Slot[] }[]

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DEFAULT_SCHEDULE: WeekSchedule = Array.from({ length: 7 }, (_, i) => ({ slots: i === 6 ? [{ open: '06:00', close: '11:00' }] : [{ open: '05:00', close: '11:00' }, { open: '16:00', close: '22:00' }] }))

const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5)
/** "5 am", "4:30 pm" */
export function fmtTime(t: string): string {
  const h = +t.slice(0, 2)
  const m = t.slice(3, 5)
  const h12 = h % 12 || 12
  return `${h12}${m !== '00' ? ':' + m : ''} ${h < 12 || h === 24 ? 'am' : 'pm'}`
}
export const fmtSlots = (slots: Slot[]) => (slots.length ? slots.map((s) => `${fmtTime(s.open)}–${fmtTime(s.close)}`).join(', ') : 'Closed')

/** Pure + testable: is the gym open at `now`, and what's next. */
export function openStatus(schedule: WeekSchedule | null | undefined, now: Date): { open: boolean; label: string } | null {
  if (!schedule || schedule.length !== 7) return null
  const dow = (now.getDay() + 6) % 7
  const t = now.getHours() * 60 + now.getMinutes()
  const today = schedule[dow].slots
  const cur = today.find((s) => mins(s.open) <= t && t < mins(s.close))
  if (cur) return { open: true, label: `Open now · closes ${fmtTime(cur.close)}` }
  const later = today.find((s) => mins(s.open) > t)
  if (later) return { open: false, label: `Closed · opens ${fmtTime(later.open)}` }
  for (let i = 1; i <= 7; i++) {
    const d = schedule[(dow + i) % 7].slots
    if (d.length) return { open: false, label: `Closed · opens ${i === 1 ? 'tomorrow' : WEEKDAY_SHORT[(dow + i) % 7]} ${fmtTime(d[0].open)}` }
  }
  return { open: false, label: 'Closed' }
}

/** Cheapest per-month price among monthly+ plans, and the day pass if any. */
export function priceSummary(plans: GymPlan[]): { perMonth: number | null; dayPass: number | null } {
  const monthly = plans.filter((p) => p.months > 0 && p.price > 0)
  const day = plans.find((p) => p.months === 0 && p.price > 0)
  return { perMonth: monthly.length ? Math.min(...monthly.map((p) => Math.round(p.price / p.months))) : null, dayPass: day?.price ?? null }
}

export type GymStatus = 'pending' | 'verified' | 'rejected'

export interface GymListing {
  id: string
  ownerUid: string
  name: string
  about: string
  address: string
  lat: number
  lon: number
  geohash: string
  phone: string
  hours: string
  facilities: string[]
  plans: GymPlan[]
  schedule?: WeekSchedule | null
  /** e.g. "Ladies batch 11 am–1 pm" */
  hoursNote?: string
  /** where members pay (UPI VPA, ideally a business/merchant one) */
  upiId?: string
  payeeName?: string
  /** free trial length in days (0/undefined = no trial). One per account per gym. */
  trialDays?: number
  /** online payments via Razorpay are set up for this gym (admin switches it on after Route onboarding) */
  onlinePay?: boolean
  currency: string
  cover: string | null
  photoCount: number
  osmId: string | null
  status: GymStatus
  reviewNote?: string
  createdAt?: unknown
}

export interface GymContact {
  ownerName: string
  ownerPhone: string
}

export type MemberStatus = 'requested' | 'active' | 'ended'

export interface GymMember {
  uid: string
  name: string
  photo: string | null
  status: MemberStatus
  note?: string
  onBoard: boolean
  plan?: string
  startDate?: string
  endDate?: string
  /** end of the 5-day cool-off, ms — enforced by the security rules */
  accessUntil?: number
  renewRequested?: boolean
  stats?: { workoutsThisMonth: number; streakWeeks: number }
  /** what they asked for (join or renewal): a plan / day pass, or the free trial */
  request?: MemberRequest | null
  /** owner approved the request; for paid plans the member can now pay */
  approved?: boolean
  /** member says they paid (UPI ref optional); the owner still confirms */
  paidClaimAt?: number | null
  payRef?: string | null
  /** the current period is the gym's free trial */
  trial?: boolean
  /** personal training paid until (inclusive); trainers only get access while this (+ cool-off) lasts */
  ptUntil?: string | null
  ptAccessUntil?: number | null
  /** assigned by the gym owner */
  trainerUid?: string
  trainerName?: string
}

export interface MemberRequest {
  kind: 'plan' | 'trial'
  plan: GymPlan | null
  /** trial length (days) at the time of the request */
  days?: number
}

export type MembershipState =
  | { kind: 'none' }
  | { kind: 'requested' }
  | { kind: 'approved' }
  | { kind: 'active'; daysLeft: number }
  | { kind: 'grace'; daysLeftToRenew: number }
  | { kind: 'expired' }

/** Pure + testable. */
export function membershipState(m: Pick<GymMember, 'status' | 'endDate' | 'approved'> | null | undefined, today: string): MembershipState {
  if (!m) return { kind: 'none' }
  if (m.status === 'requested') return { kind: (m as GymMember).approved ? 'approved' : 'requested' }
  if (m.status === 'ended' || !m.endDate) return { kind: 'expired' }
  const left = daysBetween(today, m.endDate)
  if (left >= 0) return { kind: 'active', daysLeft: left }
  const graceLeft = GRACE_DAYS + left
  return graceLeft >= 0 ? { kind: 'grace', daysLeftToRenew: graceLeft } : { kind: 'expired' }
}

/** Membership end date: start + N months − 1 day (a 1-month plan from 9 Dec runs to 8 Jan). */
export function planEndDate(start: string, months: number): string {
  if (months <= 0) return start // day pass
  const d = parseYmd(start)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return addDays(ymd(d), -1)
}

/** ms when member-only access ends: end of the last day + the cool-off. */
export const accessUntil = (endDate: string) => parseYmd(addDays(endDate, GRACE_DAYS + 1)).getTime()

function need() {
  const h = cloudHandles()
  if (!h) throw new Error('Sign in with Google (Me tab) first.')
  return h
}

// ───────────── listings ─────────────

export async function nearbyGyms(at: { lat: number; lon: number }, radiusKm: number): Promise<(GymListing & { distanceKm: number })[]> {
  const h = cloudHandles()
  if (!h) return []
  const bounds = geohashQueryBounds([at.lat, at.lon], radiusKm * 1000)
  const snaps = await Promise.all(bounds.map(([s, e]) => getDocs(query(collection(h.fs, 'gyms'), where('status', '==', 'verified'), orderBy('geohash'), startAt(s), endAt(e)))))
  const seen = new Set<string>()
  const out: (GymListing & { distanceKm: number })[] = []
  for (const snap of snaps)
    for (const d of snap.docs) {
      if (seen.has(d.id)) continue
      seen.add(d.id)
      const g = { ...(d.data() as GymListing), id: d.id }
      const km = distanceBetween([at.lat, at.lon], [g.lat, g.lon])
      if (km <= radiusKm) out.push({ ...g, distanceKm: Math.round(km * 10) / 10 })
    }
  return out.sort((a, b) => a.distanceKm - b.distanceKm)
}

export async function getGym(id: string): Promise<GymListing | null> {
  const { fs } = need()
  const s = await getDoc(doc(fs, 'gyms', id))
  return s.exists() ? { ...(s.data() as GymListing), id: s.id } : null
}

export async function gymPhotos(g: Pick<GymListing, 'id' | 'photoCount'>): Promise<string[]> {
  const { fs } = need()
  const snaps = await Promise.all(Array.from({ length: g.photoCount }, (_, i) => getDoc(doc(fs, 'gyms', g.id, 'photos', String(i)))))
  return snaps.filter((s) => s.exists()).map((s) => (s.data() as { data: string }).data)
}

export async function myGyms(): Promise<GymListing[]> {
  const h = cloudHandles()
  if (!h) return []
  const snap = await getDocs(query(collection(h.fs, 'gyms'), where('ownerUid', '==', h.user.uid)))
  return snap.docs.map((d) => ({ ...(d.data() as GymListing), id: d.id }))
}

export type GymDraft = Omit<GymListing, 'id' | 'ownerUid' | 'geohash' | 'status' | 'cover' | 'photoCount' | 'createdAt' | 'reviewNote'>

/** Create or update your gym. New gyms start as "pending" until verified by phone. */
export async function saveGym(id: string | null, draft: GymDraft, photos: string[], cover: string | null, contact: GymContact): Promise<string> {
  const { fs, user } = need()
  const ref = id ? doc(fs, 'gyms', id) : doc(collection(fs, 'gyms'))
  const base = {
    ...draft,
    name: draft.name.trim().slice(0, 60),
    about: draft.about.trim().slice(0, 1000),
    geohash: geohashForLocation([draft.lat, draft.lon]),
    cover,
    photoCount: photos.length,
    ownerUid: user.uid,
    updatedAt: serverTimestamp(),
  }
  // Photos first (each its own doc, so the listing stays small for nearby searches).
  const prev = id ? ((await getDoc(ref)).data() as GymListing | undefined) : undefined
  const old = prev?.photoCount ?? 0
  if (id) await setDoc(ref, prev?.status === 'rejected' ? { ...base, status: 'pending' } : base, { merge: true })
  else await setDoc(ref, { ...base, status: 'pending', createdAt: serverTimestamp() })
  const b = writeBatch(fs)
  photos.forEach((p, i) => b.set(doc(fs, 'gyms', ref.id, 'photos', String(i)), { data: p }))
  for (let i = photos.length; i < old; i++) b.delete(doc(fs, 'gyms', ref.id, 'photos', String(i)))
  b.set(doc(fs, 'gyms', ref.id, 'private', 'contact'), { ownerName: contact.ownerName.trim().slice(0, 60), ownerPhone: contact.ownerPhone.trim().slice(0, 20) })
  await b.commit()
  return ref.id
}

export async function getContact(gymId: string): Promise<GymContact | null> {
  const { fs } = need()
  const s = await getDoc(doc(fs, 'gyms', gymId, 'private', 'contact'))
  return s.exists() ? (s.data() as GymContact) : null
}

export async function deleteGym(g: GymListing): Promise<void> {
  const { fs } = need()
  const members = await getDocs(collection(fs, 'gyms', g.id, 'members'))
  const b = writeBatch(fs)
  members.docs.forEach((d) => b.delete(d.ref))
  for (let i = 0; i < MAX_PHOTOS; i++) b.delete(doc(fs, 'gyms', g.id, 'photos', String(i)))
  b.delete(doc(fs, 'gyms', g.id, 'private', 'contact'))
  b.delete(doc(fs, 'gyms', g.id))
  await b.commit()
}

// ───────────── admin (phone verification) ─────────────

export async function isAdmin(): Promise<boolean> {
  const h = cloudHandles()
  if (!h) return false
  try {
    return (await getDoc(doc(h.fs, 'admins', h.user.uid))).exists()
  } catch {
    return false
  }
}

export async function gymsByStatus(status: GymStatus): Promise<GymListing[]> {
  const { fs } = need()
  const snap = await getDocs(query(collection(fs, 'gyms'), where('status', '==', status)))
  return snap.docs.map((d) => ({ ...(d.data() as GymListing), id: d.id }))
}

export async function reviewGym(id: string, status: GymStatus, reviewNote = ''): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', id), { status, reviewNote: reviewNote.slice(0, 300), reviewedAt: serverTimestamp() })
}

// ───────────── memberships ─────────────

export async function getMember(gymId: string, uid?: string): Promise<GymMember | null> {
  const { fs, user } = need()
  const s = await getDoc(doc(fs, 'gyms', gymId, 'members', uid ?? user.uid))
  return s.exists() ? (s.data() as GymMember) : null
}

export async function requestJoin(gym: Pick<GymListing, 'id' | 'name'>, name: string, onBoard: boolean, note: string, profile: Profile, request: MemberRequest | null = null): Promise<void> {
  const { fs, user } = need()
  const prev = profile.membership
  if (prev && prev.gymId !== gym.id) {
    // Switching gyms: withdraw a pending request at the old one (an old membership stays on the owner's records).
    const old = await getMember(prev.gymId).catch(() => null)
    if (old?.status === 'requested') await deleteDoc(doc(fs, 'gyms', prev.gymId, 'members', user.uid)).catch(() => {})
  }
  const ref = doc(fs, 'gyms', gym.id, 'members', user.uid)
  const existing = await getDoc(ref)
  if (existing.exists()) {
    // Ended → asking to come back
    await updateDoc(ref, { status: 'requested', name: name.slice(0, 40), photo: user.photo, onBoard, note: note.slice(0, 200), request, paidClaimAt: null, payRef: null, requestedAt: serverTimestamp() })
  } else {
    await setDoc(ref, { uid: user.uid, name: name.trim().slice(0, 40) || 'Member', photo: user.photo, status: 'requested', onBoard, note: note.trim().slice(0, 200), request, requestedAt: serverTimestamp() })
  }
  await patch<Profile>('profile', 'me', { membership: { gymId: gym.id, gymName: gym.name } })
}

export async function requestRenewal(gymId: string, plan: GymPlan | null = null): Promise<void> {
  const { fs, user } = need()
  const ref = doc(fs, 'gyms', gymId, 'members', user.uid)
  const m = await getMember(gymId)
  const request: MemberRequest | null = plan ? { kind: 'plan', plan } : null
  if (m?.status === 'ended') await updateDoc(ref, { status: 'requested', request, paidClaimAt: null, payRef: null, requestedAt: serverTimestamp() })
  else await updateDoc(ref, { renewRequested: true, request, paidClaimAt: null, payRef: null })
}

/** Member: "I've paid" (after paying the gym by UPI). The owner still confirms before anything activates. */
export async function claimPaid(gymId: string, ref: string): Promise<void> {
  const { fs, user } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', user.uid), { paidClaimAt: Date.now(), payRef: ref.trim().slice(0, 40) || null })
}

/** Has this account already used its free trial at this gym? */
export async function trialUsed(gymId: string, uid?: string): Promise<boolean> {
  const { fs, user } = need()
  try {
    return (await getDoc(doc(fs, 'trials', `${gymId}_${uid ?? user.uid}`))).exists()
  } catch {
    return false
  }
}

/** Leave (or cancel a request). Back to browsing gyms. */
export async function leaveGym(gymId: string): Promise<void> {
  const { fs, user } = need()
  await deleteDoc(doc(fs, 'gyms', gymId, 'members', user.uid)).catch(() => {})
  await patch<Profile>('profile', 'me', { membership: null })
}

export async function gymMembers(gymId: string): Promise<GymMember[]> {
  const { fs } = need()
  const snap = await getDocs(collection(fs, 'gyms', gymId, 'members'))
  return snap.docs.map((d) => d.data() as GymMember)
}

/** Owner: approve a request, renew or extend. Extensions start the day after the current end date. */
export async function activateMember(gymId: string, m: GymMember, plan: GymPlan | { name: string; months: number }, startDate: string, endDate?: string): Promise<void> {
  const { fs } = need()
  const end = endDate ?? planEndDate(startDate, plan.months)
  await updateDoc(doc(fs, 'gyms', gymId, 'members', m.uid), {
    status: 'active',
    plan: plan.name,
    startDate,
    endDate: end,
    accessUntil: accessUntil(end),
    renewRequested: deleteField(),
    approvedAt: serverTimestamp(),
  })
}

/** Owner: approve a join/renewal request. Paid plans then wait for payment; nothing activates yet. */
export async function approveRequest(gymId: string, uid: string): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', uid), { approved: true, approvedAt: serverTimestamp() })
}

/** Owner: start the free trial (one per account per gym — the security rules refuse a second). */
export async function startTrial(gymId: string, m: GymMember, days: number): Promise<void> {
  const { fs } = need()
  const start = ymd()
  const end = addDays(start, Math.max(1, days) - 1)
  const b = writeBatch(fs)
  b.set(doc(fs, 'trials', `${gymId}_${m.uid}`), { gymId, uid: m.uid, days, startedAt: Date.now() })
  b.update(doc(fs, 'gyms', gymId, 'members', m.uid), {
    status: 'active',
    trial: true,
    plan: `Free trial (${days} day${days === 1 ? '' : 's'})`,
    startDate: start,
    endDate: end,
    accessUntil: accessUntil(end),
    request: null,
    approved: false,
    renewRequested: deleteField(),
  })
  await b.commit()
}

export type PayMethod = 'upi' | 'cash' | 'razorpay'
export interface Sale {
  id?: string
  memberUid: string
  memberName: string
  plan: string
  months: number
  amount: number
  currency: string
  method: PayMethod
  month: string
  createdAt: number
}

/**
 * Owner: "Payment received". Activates (or extends) the membership and records the sale.
 * Sales made through REPD are what the monthly REPD commission is based on.
 */
export async function confirmPayment(gym: Pick<GymListing, 'id' | 'currency'>, m: GymMember, plan: GymPlan, startDate: string, method: PayMethod): Promise<void> {
  const { fs } = need()
  const end = planEndDate(startDate, plan.months)
  const b = writeBatch(fs)
  const pt = plan.includesPT || plan.addon ? { ptUntil: end, ptAccessUntil: accessUntil(end) } : {}
  if (plan.addon) {
    // PT add-on: membership dates stay as they are; only personal training is extended.
    b.update(doc(fs, 'gyms', gym.id, 'members', m.uid), { ...pt, request: null, approved: false, paidClaimAt: null, payRef: null, renewRequested: deleteField() })
  } else
  b.update(doc(fs, 'gyms', gym.id, 'members', m.uid), {
    ...pt,
    status: 'active',
    trial: false,
    plan: plan.name,
    startDate,
    endDate: end,
    accessUntil: accessUntil(end),
    request: null,
    approved: false,
    paidClaimAt: null,
    payRef: null,
    renewRequested: deleteField(),
    approvedAt: serverTimestamp(),
  })
  const sale: Sale = { memberUid: m.uid, memberName: m.name, plan: plan.addon ? `${plan.name} (PT add-on)` : plan.name, months: plan.months, amount: plan.price, currency: gym.currency, method, month: ymd().slice(0, 7), createdAt: Date.now() }
  b.set(doc(collection(fs, 'gyms', gym.id, 'sales')), sale)
  await b.commit()
}

export async function gymSales(gymId: string): Promise<Sale[]> {
  const { fs } = need()
  const snap = await getDocs(collection(fs, 'gyms', gymId, 'sales'))
  return snap.docs.map((d) => ({ ...(d.data() as Sale), id: d.id })).sort((a, b) => b.createdAt - a.createdAt)
}

/** UPI deep link (opens GPay / PhonePe / Paytm with the amount filled in). */
export function upiLink(p: { vpa: string; name: string; amount: number; note: string }): string {
  const q = new URLSearchParams({ pa: p.vpa, pn: p.name, am: p.amount.toFixed(2), cu: 'INR', tn: p.note.slice(0, 50) })
  return `upi://pay?${q.toString().replace(/\+/g, '%20').replace(/%40/g, '@')}`
}
export const validVpa = (v: string) => /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{2,64}$/.test(v.trim())

/** Owner: small field updates on a member record (e.g. "payment not received"). */
export async function updateMember(gymId: string, uid: string, changes: Partial<GymMember>): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', uid), changes)
}

export async function endMember(gymId: string, uid: string): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', uid), { status: 'ended', accessUntil: 0, renewRequested: deleteField() })
}

export async function declineMember(gymId: string, uid: string): Promise<void> {
  const { fs } = need()
  await deleteDoc(doc(fs, 'gyms', gymId, 'members', uid))
}

/** Active members who chose to appear on the gym board (visible to other active members). */
export async function gymBoard(gymId: string): Promise<GymMember[]> {
  const { fs } = need()
  const snap = await getDocs(query(collection(fs, 'gyms', gymId, 'members'), where('status', '==', 'active'), where('onBoard', '==', true)))
  return snap.docs.map((d) => d.data() as GymMember).sort((a, b) => (b.stats?.workoutsThisMonth ?? 0) - (a.stats?.workoutsThisMonth ?? 0))
}

/** Keep your numbers on the gym board fresh (after each sync / when the gym tab opens). */
export async function publishMemberStats(profile?: Profile | null): Promise<void> {
  const h = cloudHandles()
  const p = profile ?? (await db.profile.get('me'))
  if (!h || !p?.membership) return
  const m = await getMember(p.membership.gymId).catch(() => null)
  if (!m || m.status !== 'active') return
  const [workouts, cardio, prs] = await Promise.all([db.workouts.toArray(), db.cardio.toArray(), db.prs.toArray()])
  const s = computeShareStats(alive(workouts), alive(cardio), alive(prs), ymd())
  await updateDoc(doc(h.fs, 'gyms', p.membership.gymId, 'members', h.user.uid), { stats: { workoutsThisMonth: s.workoutsThisMonth, streakWeeks: s.streakWeeks } })
}

export const mapsUrl = (g: { lat: number; lon: number }) => `https://www.google.com/maps/search/?api=1&query=${g.lat},${g.lon}`
export const daysUntil = (date: string) => daysBetween(ymd(), date)
