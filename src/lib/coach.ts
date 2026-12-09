import { addDoc, collection, deleteDoc, deleteField, doc, documentId, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'
import { db, patch, save, type Cardio, type Daily, type DayDef, type FoodEntry, type MacroTargets, type ManualPR, type Photo, type Profile, type Program, type Scan, type Workout } from './db'
import { cloudHandles } from './cloud'
import { addDays, ymd } from './dates'
import type { GymListing, GymMember } from './gymhub'

/**
 * Trainers:
 *   gyms/{gymId}/trainers/{uid}   staff record — the trainer asks, the owner activates
 *   gyms/{gymId}/members/{uid}    the owner sets trainerUid/trainerName to assign a trainer
 *   shares/{memberUid}            what the member agreed to share with that trainer (only the member writes it)
 * The security rules only let a trainer read users/{member}/{table} when all three line up and the
 * membership is still active. Read-only: trainers can never change a member's data.
 */

export type TrainerStatus = 'requested' | 'active'
export interface Trainer {
  uid: string
  name: string
  photo: string | null
  status: TrainerStatus
  bio?: string
}

export type ShareArea = 'training' | 'food' | 'body' | 'photos'
export const SHARE_AREAS: Record<ShareArea, { label: string; icon: string; what: string; tables: string[] }> = {
  training: { label: 'Training', icon: '🏋️', what: 'Your plan, workouts (exercises, sets, weights), PRs and cardio', tables: ['program', 'workouts', 'prs', 'cardio'] },
  food: { label: 'Food', icon: '🍽️', what: 'Your food log, calories, macros and water', tables: ['foods', 'daily'] },
  body: { label: 'Body', icon: '⚖️', what: 'Your weigh-ins, waist, body scans and steps', tables: ['daily', 'scans'] },
  photos: { label: 'Progress photos', icon: '📸', what: 'Your progress photos', tables: ['photos'] },
}
/** Always included with any share: goal, targets, age, height and weight (so the numbers make sense). */
const BASE_TABLES = ['profile']

export interface Share {
  trainerUid: string
  trainerName: string
  gymId: string
  areas: ShareArea[]
  tables: string[]
}

export function tablesFor(areas: ShareArea[]): string[] {
  return [...new Set([...BASE_TABLES, ...areas.flatMap((a) => SHARE_AREAS[a].tables)])]
}

function need() {
  const h = cloudHandles()
  if (!h) throw new Error('Sign in with Google (Me tab) first.')
  return h
}

// ───────────── trainer side ─────────────

export async function requestTrainer(gym: Pick<GymListing, 'id' | 'name'>, name: string, bio: string): Promise<void> {
  const { fs, user } = need()
  await setDoc(doc(fs, 'gyms', gym.id, 'trainers', user.uid), { uid: user.uid, name: name.trim().slice(0, 40) || 'Trainer', photo: user.photo, status: 'requested', bio: bio.trim().slice(0, 300), requestedAt: serverTimestamp() })
  await patch<Profile>('profile', 'me', { trainerAt: { gymId: gym.id, gymName: gym.name } })
}

export async function getMyTrainerRecord(gymId: string): Promise<Trainer | null> {
  const { fs, user } = need()
  const s = await getDoc(doc(fs, 'gyms', gymId, 'trainers', user.uid))
  return s.exists() ? (s.data() as Trainer) : null
}

export async function leaveAsTrainer(gymId: string): Promise<void> {
  const { fs, user } = need()
  await deleteDoc(doc(fs, 'gyms', gymId, 'trainers', user.uid)).catch(() => {})
  await patch<Profile>('profile', 'me', { trainerAt: null })
}

export async function myClients(gymId: string): Promise<GymMember[]> {
  const { fs, user } = need()
  const snap = await getDocs(query(collection(fs, 'gyms', gymId, 'members'), where('trainerUid', '==', user.uid)))
  // Only current members: once a membership ends (after the cool-off) the trainer can't see their data anyway.
  return snap.docs
    .map((d) => d.data() as GymMember)
    .filter((m) => m.status === 'active' && (m.accessUntil ?? 0) > Date.now() && (m.ptAccessUntil ?? m.accessUntil ?? 0) > Date.now())
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The member's consent record, or null if they haven't shared with you (yet). */
export async function clientShare(memberUid: string): Promise<Share | null> {
  const { fs, user } = need()
  try {
    const s = await getDoc(doc(fs, 'shares', memberUid))
    const d = s.exists() ? (s.data() as Share) : null
    return d && d.trainerUid === user.uid ? d : null
  } catch {
    return null // rules deny reading a share that isn't yours
  }
}

export interface ClientData {
  profile?: Profile
  program?: Program
  workouts: Workout[]
  prs: ManualPR[]
  cardio: Cardio[]
  foods: FoodEntry[]
  daily: (Daily & { id: string })[]
  scans: Scan[]
  photos: Photo[]
}

/** Read-only fetch of what the client shared, last `days` days for logs. */
export async function clientData(memberUid: string, tables: string[], days = 42): Promise<ClientData> {
  const { fs } = need()
  const since = addDays(ymd(), -days)
  const has = (t: string) => tables.includes(t)
  const col = (t: string) => collection(fs, 'users', memberUid, t)
  const rows = async <T,>(t: string, byDate: 'date' | 'id' | null) => {
    if (!has(t)) return [] as T[]
    const q = byDate === 'date' ? query(col(t), where('date', '>=', since)) : byDate === 'id' ? query(col(t), where(documentId(), '>=', since)) : col(t)
    const snap = await getDocs(q)
    return snap.docs.map((d) => d.data() as T & { deleted?: boolean }).filter((r) => !r.deleted) as T[]
  }
  const one = async <T,>(t: string) => (has(t) ? ((await getDoc(doc(fs, 'users', memberUid, t, 'me'))).data() as T | undefined) : undefined)
  const [profile, program, workouts, prs, cardio, foods, daily, scans, photos] = await Promise.all([
    one<Profile>('profile'),
    one<Program>('program'),
    rows<Workout>('workouts', 'date'),
    rows<ManualPR>('prs', null),
    rows<Cardio>('cardio', 'date'),
    rows<FoodEntry>('foods', 'date'),
    rows<Daily & { id: string }>('daily', 'id'),
    rows<Scan>('scans', null),
    rows<Photo>('photos', null),
  ])
  return { profile, program, workouts, prs, cardio, foods, daily, scans, photos }
}

// ───────────── owner side ─────────────

export async function gymTrainers(gymId: string, activeOnly = false): Promise<Trainer[]> {
  const { fs } = need()
  const c = collection(fs, 'gyms', gymId, 'trainers')
  const snap = await getDocs(activeOnly ? query(c, where('status', '==', 'active')) : c)
  return snap.docs.map((d) => d.data() as Trainer)
}

export async function approveTrainer(gymId: string, uid: string): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'trainers', uid), { status: 'active', approvedAt: serverTimestamp() })
}

/** Remove a trainer and unassign all their clients (their access ends immediately). */
export async function removeTrainer(gymId: string, uid: string): Promise<void> {
  const { fs } = need()
  const clients = await getDocs(query(collection(fs, 'gyms', gymId, 'members'), where('trainerUid', '==', uid)))
  const b = writeBatch(fs)
  clients.docs.forEach((d) => b.update(d.ref, { trainerUid: deleteField(), trainerName: deleteField() }))
  b.delete(doc(fs, 'gyms', gymId, 'trainers', uid))
  await b.commit()
}

export async function assignTrainer(gymId: string, memberUid: string, t: Pick<Trainer, 'uid' | 'name'> | null): Promise<void> {
  const { fs } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', memberUid), t ? { trainerUid: t.uid, trainerName: t.name } : { trainerUid: deleteField(), trainerName: deleteField() })
}

// ───────────── member side (consent) ─────────────

export async function myShare(): Promise<Share | null> {
  const h = cloudHandles()
  if (!h) return null
  const s = await getDoc(doc(h.fs, 'shares', h.user.uid))
  return s.exists() ? (s.data() as Share) : null
}

export async function saveShare(gymId: string, trainer: { uid: string; name: string }, areas: ShareArea[]): Promise<void> {
  const { fs, user } = need()
  if (!areas.length) return stopSharing()
  await setDoc(doc(fs, 'shares', user.uid), { trainerUid: trainer.uid, trainerName: trainer.name, gymId, areas, tables: tablesFor(areas), updatedAt: serverTimestamp() })
}

export async function stopSharing(): Promise<void> {
  const { fs, user } = need()
  await deleteDoc(doc(fs, 'shares', user.uid))
}

// ───────────── trainer → member feedback ─────────────

export type NoteArea = 'general' | 'training' | 'food' | 'body'
export const NOTE_AREAS: Record<NoteArea, string> = { general: '💬 General', training: '🏋️ Training', food: '🍽️ Food', body: '⚖️ Body' }

export interface TrainerNote {
  id: string
  fromUid: string
  fromName: string
  text: string
  area: NoteArea
  createdAt: number
  read?: boolean
}

export async function sendNote(gymId: string, memberUid: string, fromName: string, text: string, area: NoteArea): Promise<void> {
  const { fs, user } = need()
  await addDoc(collection(fs, 'gyms', gymId, 'members', memberUid, 'notes'), { fromUid: user.uid, fromName: fromName.slice(0, 40), text: text.trim().slice(0, 1000), area, createdAt: Date.now(), read: false })
}

export async function memberNotes(gymId: string, memberUid: string): Promise<TrainerNote[]> {
  const { fs } = need()
  const snap = await getDocs(query(collection(fs, 'gyms', gymId, 'members', memberUid, 'notes'), orderBy('createdAt', 'desc'), limit(30)))
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TrainerNote, 'id'>), id: d.id }))
}

/** Mark messages read: only the ones sent *to* me (works for both the client and their trainer). */
export async function markNotesRead(gymId: string, notes: TrainerNote[], memberUid?: string): Promise<void> {
  const { fs, user } = need()
  const unread = notes.filter((n) => !n.read && n.fromUid !== user.uid)
  if (!unread.length) return
  const b = writeBatch(fs)
  unread.forEach((n) => b.update(doc(fs, 'gyms', gymId, 'members', memberUid ?? user.uid, 'notes', n.id), { read: true }))
  await b.commit()
}

/** Client → trainer reply. */
export async function replyToTrainer(gymId: string, myName: string, text: string): Promise<void> {
  const { fs, user } = need()
  await addDoc(collection(fs, 'gyms', gymId, 'members', user.uid, 'notes'), { fromUid: user.uid, fromName: myName.slice(0, 40), text: text.trim().slice(0, 1000), area: 'general', createdAt: Date.now(), read: false })
}

// ───────────── trainer edits: plan + calorie targets (client applies) ─────────────

export interface Coaching {
  fromUid: string
  fromName: string
  program: DayDef[] | null
  programName: string | null
  targets: { training: MacroTargets; rest: MacroTargets } | null
  note: string
  updatedAt: number
  appliedAt?: number | null
  dismissedAt?: number | null
}

export async function getCoaching(gymId: string, memberUid?: string): Promise<Coaching | null> {
  const { fs, user } = need()
  const s = await getDoc(doc(fs, 'gyms', gymId, 'members', memberUid ?? user.uid, 'coaching', 'current')).catch(() => null)
  return s?.exists() ? (s.data() as Coaching) : null
}

/** Trainer: publish a new plan and/or targets for a client (keeps the other part if not given). */
export async function publishCoaching(gymId: string, memberUid: string, fromName: string, update: { program?: DayDef[]; programName?: string; targets?: Coaching['targets']; note?: string }): Promise<void> {
  const { fs, user } = need()
  const prev = await getCoaching(gymId, memberUid)
  const next: Coaching = {
    fromUid: user.uid,
    fromName: fromName.slice(0, 40) || 'Your trainer',
    program: update.program ?? prev?.program ?? null,
    programName: update.programName ?? prev?.programName ?? null,
    targets: update.targets !== undefined ? update.targets : (prev?.targets ?? null),
    note: (update.note ?? '').slice(0, 500),
    updatedAt: Date.now(),
    appliedAt: null,
    dismissedAt: null,
  }
  await setDoc(doc(fs, 'gyms', gymId, 'members', memberUid, 'coaching', 'current'), next)
}

/** Client: does this update still need a decision? */
export const coachingPending = (c: Coaching | null) => !!c && !c.appliedAt && !c.dismissedAt && (!!c.program || !!c.targets)

/** Client: apply the trainer's plan/targets to my own data (my plan, my calorie targets). */
export async function applyCoaching(gymId: string, c: Coaching): Promise<void> {
  const { fs, user } = need()
  if (c.program?.length) {
    const cur = await db.program.get('me')
    await save<Program>('program', { ...(cur ?? { split: 'custom' as const }), id: 'me', name: c.programName || `Plan from ${c.fromName}`, split: 'custom', source: 'user', days: c.program })
  }
  if (c.targets) await patch<Profile>('profile', 'me', { overrideTraining: c.targets.training, overrideRest: c.targets.rest })
  await updateDoc(doc(fs, 'gyms', gymId, 'members', user.uid, 'coaching', 'current'), { appliedAt: Date.now() })
}

export async function dismissCoaching(gymId: string): Promise<void> {
  const { fs, user } = need()
  await updateDoc(doc(fs, 'gyms', gymId, 'members', user.uid, 'coaching', 'current'), { dismissedAt: Date.now() })
}

/** After sync: clients who opted in ("let my trainer update directly") get updates applied automatically. */
export async function autoApplyCoaching(): Promise<void> {
  const p = await db.profile.get('me')
  if (!p?.coachAuto || !p.membership || !cloudHandles()) return
  const c = await getCoaching(p.membership.gymId)
  if (c && coachingPending(c)) await applyCoaching(p.membership.gymId, c)
}

export async function deleteNote(gymId: string, memberUid: string, id: string): Promise<void> {
  const { fs } = need()
  await deleteDoc(doc(fs, 'gyms', gymId, 'members', memberUid, 'notes', id))
}
