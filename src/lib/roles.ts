import { collectionGroup, getDocs, query, where } from 'firebase/firestore'
import { db, patch, type Profile } from './db'
import { cloudHandles } from './cloud'
import { getGym, isAdmin, myGyms } from './gymhub'

/** Where a trainer works, found from the server (works on a fresh install too). */
export async function findTrainerGym(): Promise<{ gymId: string; gymName: string } | null> {
  const h = cloudHandles()
  if (!h) return null
  const snap = await getDocs(query(collectionGroup(h.fs, 'trainers'), where('uid', '==', h.user.uid)))
  const d = snap.docs[0]
  const gymId = d?.ref.parent.parent?.id
  if (!gymId) return null
  const g = await getGym(gymId).catch(() => null)
  return { gymId, gymName: g?.name ?? 'Your gym' }
}

/**
 * The account's role comes from what it actually is on the server: owning a gym → owner, being on a
 * gym's staff → trainer. Runs after each sync so signing in on any device lands on the right home screen.
 * Admin accounts keep whatever they switched to.
 */
export async function resolveRole(): Promise<void> {
  const p = await db.profile.get('me')
  if (!p?.onboarded || !cloudHandles()) return
  if (await isAdmin()) return
  const role = p.role ?? 'lifter'
  if (role !== 'owner' && (await myGyms().catch(() => [])).length) {
    await patch<Profile>('profile', 'me', { role: 'owner', staffRole: 'owner' })
    return
  }
  if (role === 'lifter' || (role === 'trainer' && !p.trainerAt)) {
    const t = await findTrainerGym().catch(() => null)
    if (t) await patch<Profile>('profile', 'me', { role: 'trainer', staffRole: 'trainer', trainerAt: t })
  }
}
