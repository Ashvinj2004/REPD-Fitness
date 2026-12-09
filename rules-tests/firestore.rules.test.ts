// Runs against the Firestore emulator: npm run test:rules
import { afterAll, beforeAll, describe, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { collectionGroup, deleteDoc, doc, getDoc, getDocs, collection, query, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore'

let env: RulesTestEnvironment
const card = (uid: string) => ({ uid, name: uid.toUpperCase(), photo: null, code: 'ABC234', gym: null, stats: {} })

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'repd-rules-test', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } })
})
afterAll(async () => env?.cleanup())

describe('private user data', () => {
  it('only the owner can read/write users/{uid}', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const bob = env.authenticatedContext('bob').firestore()
    await assertSucceeds(setDoc(doc(alice, 'users/alice/workouts/w1'), { id: 'w1', updatedAt: 1 }))
    await assertFails(getDoc(doc(bob, 'users/alice/workouts/w1')))
    await assertFails(setDoc(doc(bob, 'users/alice/workouts/w2'), { id: 'w2', updatedAt: 1 }))
  })
})

describe('feedback', () => {
  it('signed-in users can send, nobody can read', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    await assertSucceeds(setDoc(doc(alice, 'feedback/f1'), { uid: 'alice', kind: 'bug', message: 'hi' }))
    await assertFails(setDoc(doc(alice, 'feedback/f2'), { uid: 'bob', kind: 'bug', message: 'spoof' }))
    await assertFails(getDoc(doc(alice, 'feedback/f1')))
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'feedback/f3'), { uid: 'x', kind: 'bug', message: 'anon' }))
  })
})

describe('friends-only community', () => {
  it('cards are private until a request is accepted', async () => {
    const alice = env.authenticatedContext('alice').firestore()
    const bob = env.authenticatedContext('bob').firestore()
    const eve = env.authenticatedContext('eve').firestore()

    await assertSucceeds(setDoc(doc(alice, 'publicProfiles/alice'), card('alice')))
    await assertSucceeds(setDoc(doc(bob, 'publicProfiles/bob'), card('bob')))
    await assertFails(setDoc(doc(eve, 'publicProfiles/alice'), card('alice'))) // can't overwrite someone's card
    await assertFails(getDoc(doc(bob, 'publicProfiles/alice'))) // not friends yet

    // codes: lookup one, never list
    await assertSucceeds(setDoc(doc(alice, 'friendCodes/ABC234'), { uid: 'alice' }))
    await assertSucceeds(getDoc(doc(bob, 'friendCodes/ABC234')))
    await assertFails(getDocs(collection(bob, 'friendCodes')))
    await assertFails(setDoc(doc(eve, 'friendCodes/ZZZ999'), { uid: 'alice' })) // can't claim a code for someone else

    // can't self-friend without a request, can't send requests as someone else
    await assertFails(setDoc(doc(eve, 'friends/eve/list/alice'), { since: 1 }))
    await assertFails(setDoc(doc(eve, 'friends/alice/list/eve'), { since: 1 }))
    await assertFails(setDoc(doc(eve, 'friendRequests/alice/incoming/bob'), { fromUid: 'bob', name: 'BOB' }))

    // bob → alice request; alice accepts in one batch
    await assertSucceeds(setDoc(doc(bob, 'friendRequests/alice/incoming/bob'), { fromUid: 'bob', name: 'BOB', photo: null }))
    await assertFails(getDocs(collection(eve, 'friendRequests/alice/incoming'))) // others can't see alice's requests
    await assertSucceeds(getDocs(collection(alice, 'friendRequests/alice/incoming')))
    const b = writeBatch(alice)
    b.set(doc(alice, 'friends/alice/list/bob'), { since: 1 })
    b.set(doc(alice, 'friends/bob/list/alice'), { since: 1 })
    b.delete(doc(alice, 'friendRequests/alice/incoming/bob'))
    await assertSucceeds(b.commit())

    // now they can see each other's cards; eve still can't
    await assertSucceeds(getDoc(doc(bob, 'publicProfiles/alice')))
    await assertSucceeds(getDoc(doc(alice, 'publicProfiles/bob')))
    await assertFails(getDoc(doc(eve, 'publicProfiles/alice')))
    await assertFails(getDocs(collection(eve, 'friends/alice/list')))

    // either side can unfriend, and then access is gone
    await assertSucceeds(deleteDoc(doc(bob, 'friends/bob/list/alice')))
    await assertSucceeds(deleteDoc(doc(bob, 'friends/alice/list/bob')))
    await assertFails(getDoc(doc(bob, 'publicProfiles/alice')))
  })
})

describe('gym pages + memberships', () => {
  const gym = (owner: string, status = 'pending') => ({ ownerUid: owner, name: 'Iron House', about: '', address: 'MG Road', lat: 16.5, lon: 80.6, geohash: 'tepz', phone: '', hours: '', facilities: ['AC'], plans: [{ name: 'Monthly', months: 1, price: 1500 }], currency: '₹', cover: null, photoCount: 0, osmId: null, status })
  const future = () => Date.now() + 30 * 86400e3

  it('pending until an admin verifies by phone; owners cannot self-verify', async () => {
    await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'admins/boss'), { by: 'console' }))
    const owner = env.authenticatedContext('owner').firestore()
    const boss = env.authenticatedContext('boss').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const anon = env.unauthenticatedContext().firestore()

    await assertFails(setDoc(doc(owner, 'gyms/g1'), gym('owner', 'verified'))) // can't create already-verified
    await assertFails(setDoc(doc(rando, 'gyms/g1'), gym('owner'))) // can't create for someone else
    await assertSucceeds(setDoc(doc(owner, 'gyms/g1'), gym('owner')))
    await assertSucceeds(setDoc(doc(owner, 'gyms/g1/private/contact'), { ownerName: 'Ravi', ownerPhone: '+91 90000 00000' }))
    await assertSucceeds(setDoc(doc(owner, 'gyms/g1/photos/0'), { data: 'data:image/jpeg;base64,AAAA' }))

    await assertFails(getDoc(doc(rando, 'gyms/g1'))) // hidden while pending
    await assertFails(getDoc(doc(rando, 'gyms/g1/photos/0')))
    await assertFails(getDoc(doc(rando, 'gyms/g1/private/contact')))
    await assertFails(updateDoc(doc(owner, 'gyms/g1'), { status: 'verified' })) // no self-verify
    await assertFails(getDoc(doc(owner, 'admins/boss')))

    await assertSucceeds(getDoc(doc(boss, 'admins/boss')))
    await assertSucceeds(getDocs(query(collection(boss, 'gyms'), where('status', '==', 'pending'))))
    await assertSucceeds(getDoc(doc(boss, 'gyms/g1/private/contact'))) // admin sees the phone to call
    await assertFails(updateDoc(doc(boss, 'gyms/g1'), { name: 'Admin renamed' })) // admin only touches verification
    await assertSucceeds(updateDoc(doc(boss, 'gyms/g1'), { status: 'verified', reviewNote: 'Called Ravi' }))

    await assertSucceeds(getDoc(doc(anon, 'gyms/g1'))) // verified pages are public
    await assertSucceeds(getDocs(query(collection(rando, 'gyms'), where('status', '==', 'verified'))))
    await assertFails(getDocs(collection(rando, 'gyms'))) // but you can't list unverified ones
    await assertSucceeds(getDoc(doc(rando, 'gyms/g1/photos/0')))
    await assertFails(getDoc(doc(rando, 'gyms/g1/private/contact')))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1'), { about: 'Best gym in town' })) // owner can still edit details
    await assertFails(updateDoc(doc(owner, 'gyms/g1'), { ownerUid: 'rando' }))
  })

  it('members ask to join, only the owner activates, cool-off is enforced', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const m1 = env.authenticatedContext('m1').firestore()
    const m2 = env.authenticatedContext('m2').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const req = (uid: string, onBoard = true) => ({ uid, name: uid, photo: null, status: 'requested', onBoard, note: '' })

    await assertFails(setDoc(doc(m1, 'gyms/g1/members/m1'), { ...req('m1'), status: 'active' })) // can't join as active
    await assertFails(setDoc(doc(m1, 'gyms/g1/members/m2'), req('m2'))) // can't request for someone else
    await assertSucceeds(setDoc(doc(m1, 'gyms/g1/members/m1'), req('m1')))
    await assertSucceeds(setDoc(doc(m2, 'gyms/g1/members/m2'), req('m2')))
    await assertFails(updateDoc(doc(m1, 'gyms/g1/members/m1'), { status: 'active', endDate: '2099-01-01' })) // no self-activate
    await assertFails(getDocs(collection(rando, 'gyms/g1/members'))) // strangers can't see members

    await assertSucceeds(getDocs(collection(owner, 'gyms/g1/members')))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m1'), { status: 'active', plan: 'Monthly', startDate: '2026-12-09', endDate: '2027-01-08', accessUntil: future() }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m2'), { status: 'active', plan: 'Monthly', startDate: '2026-12-09', endDate: '2027-01-08', accessUntil: future() }))

    // active members see the opted-in board, can update their own stats but not their dates
    const board = query(collection(m1, 'gyms/g1/members'), where('status', '==', 'active'), where('onBoard', '==', true))
    await assertSucceeds(getDocs(board))
    await assertSucceeds(updateDoc(doc(m1, 'gyms/g1/members/m1'), { stats: { workoutsThisMonth: 4, streakWeeks: 2 } }))
    await assertFails(updateDoc(doc(m1, 'gyms/g1/members/m1'), { endDate: '2099-01-01' }))
    await assertFails(updateDoc(doc(m1, 'gyms/g1/members/m1'), { accessUntil: future() * 2 }))
    await assertSucceeds(updateDoc(doc(m1, 'gyms/g1/members/m1'), { renewRequested: true }))

    // after the cool-off, the board is locked server-side even if the app is tampered with
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m1'), { accessUntil: Date.now() - 1000 }))
    await assertFails(getDocs(board))
    await assertSucceeds(getDoc(doc(m1, 'gyms/g1/members/m1'))) // can still see your own status (expired screen)

    // owner ends m2; m2 can ask to come back but not reactivate
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m2'), { status: 'ended', accessUntil: 0 }))
    await assertFails(updateDoc(doc(m2, 'gyms/g1/members/m2'), { status: 'active' }))
    await assertSucceeds(updateDoc(doc(m2, 'gyms/g1/members/m2'), { status: 'requested' }))
    await assertSucceeds(deleteDoc(doc(m2, 'gyms/g1/members/m2'))) // leave
  })
})

describe('trainers', () => {
  // continues from the gym tests: g1 is verified, owned by `owner`; m1 is an active member (access expired in that test)
  it('trainer sees only what the member shares, only while assigned and the membership is active', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const coach = env.authenticatedContext('coach').firestore()
    const other = env.authenticatedContext('coach2').firestore()
    const mem = env.authenticatedContext('m3').firestore()
    const future = Date.now() + 30 * 86400e3

    // m3 joins and is activated
    await assertSucceeds(setDoc(doc(mem, 'gyms/g1/members/m3'), { uid: 'm3', name: 'M3', photo: null, status: 'requested', onBoard: false, note: '' }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { status: 'active', endDate: '2027-01-08', accessUntil: future }))
    await assertSucceeds(setDoc(doc(mem, 'users/m3/workouts/w1'), { id: 'w1', updatedAt: 1 }))
    await assertSucceeds(setDoc(doc(mem, 'users/m3/foods/f1'), { id: 'f1', updatedAt: 1 }))

    // coach applies; can't make themselves active
    await assertFails(setDoc(doc(coach, 'gyms/g1/trainers/coach'), { uid: 'coach', name: 'Coach', photo: null, status: 'active' }))
    await assertSucceeds(setDoc(doc(coach, 'gyms/g1/trainers/coach'), { uid: 'coach', name: 'Coach', photo: null, status: 'requested' }))
    await assertFails(updateDoc(doc(coach, 'gyms/g1/trainers/coach'), { status: 'active' }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/trainers/coach'), { status: 'active' }))
    await assertSucceeds(setDoc(doc(other, 'gyms/g1/trainers/coach2'), { uid: 'coach2', name: 'Coach 2', photo: null, status: 'requested' }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/trainers/coach2'), { status: 'active' }))

    // members can't assign themselves a trainer; the owner can
    await assertFails(updateDoc(doc(mem, 'gyms/g1/members/m3'), { trainerUid: 'coach' }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { trainerUid: 'coach', trainerName: 'Coach' }))
    await assertSucceeds(getDocs(query(collection(coach, 'gyms/g1/members'), where('trainerUid', '==', 'coach'))))
    await assertFails(getDocs(collection(coach, 'gyms/g1/members'))) // only their own clients

    // assigned but no consent yet → nothing
    await assertFails(getDocs(collection(coach, 'users/m3/workouts')))
    // member shares training only
    await assertFails(setDoc(doc(coach, 'shares/m3'), { trainerUid: 'coach', gymId: 'g1', tables: ['workouts', 'foods'] })) // trainer can't grant themselves
    await assertFails(setDoc(doc(mem, 'shares/m3'), { trainerUid: 'coach', gymId: 'g1', tables: ['workouts', 'secrets'] }))
    await assertSucceeds(setDoc(doc(mem, 'shares/m3'), { trainerUid: 'coach', gymId: 'g1', tables: ['workouts'] }))
    await assertSucceeds(getDocs(collection(coach, 'users/m3/workouts')))
    await assertFails(getDocs(collection(coach, 'users/m3/foods'))) // not shared
    await assertFails(setDoc(doc(coach, 'users/m3/workouts/w2'), { id: 'w2', updatedAt: 1 })) // read-only
    await assertFails(getDocs(collection(other, 'users/m3/workouts'))) // a different trainer

    // owner reassigns → old trainer loses access even though the share still names them
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { trainerUid: 'coach2' }))
    await assertFails(getDocs(collection(coach, 'users/m3/workouts')))
    await assertFails(getDocs(collection(other, 'users/m3/workouts'))) // new trainer needs the member's consent
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { trainerUid: 'coach' }))
    await assertSucceeds(getDocs(collection(coach, 'users/m3/workouts')))

    // membership lapses (past cool-off) → access ends
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { accessUntil: Date.now() - 1000 }))
    await assertFails(getDocs(collection(coach, 'users/m3/workouts')))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { accessUntil: future }))

    // member revokes
    await assertSucceeds(deleteDoc(doc(mem, 'shares/m3')))
    await assertFails(getDocs(collection(coach, 'users/m3/workouts')))
  })
})

describe('trainer feedback + role lookup', () => {
  it('only the assigned trainer can send feedback; member reads it', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const coach = env.authenticatedContext('coach').firestore()
    const other = env.authenticatedContext('coach2').firestore()
    const mem = env.authenticatedContext('m3').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const note = (from: string) => ({ fromUid: from, fromName: 'Coach', text: 'Great squat session!', area: 'training', createdAt: Date.now(), read: false })
    // from the trainers test: m3 is assigned to coach, both active
    await assertSucceeds(setDoc(doc(coach, 'gyms/g1/members/m3/notes/n1'), note('coach')))
    await assertFails(setDoc(doc(other, 'gyms/g1/members/m3/notes/n2'), note('coach2'))) // not their client
    await assertFails(setDoc(doc(coach, 'gyms/g1/members/m3/notes/n3'), note('owner'))) // can't impersonate
    await assertFails(setDoc(doc(coach, 'gyms/g1/members/m3/notes/n4'), { ...note('coach'), area: 'secrets' }))
    await assertSucceeds(getDocs(collection(mem, 'gyms/g1/members/m3/notes')))
    await assertSucceeds(getDocs(collection(owner, 'gyms/g1/members/m3/notes')))
    await assertFails(getDocs(collection(rando, 'gyms/g1/members/m3/notes')))
    await assertSucceeds(updateDoc(doc(mem, 'gyms/g1/members/m3/notes/n1'), { read: true }))
    await assertFails(updateDoc(doc(mem, 'gyms/g1/members/m3/notes/n1'), { text: 'edited' }))
    await assertFails(updateDoc(doc(coach, 'gyms/g1/members/m3/notes/n1'), { read: false }))
    await assertSucceeds(deleteDoc(doc(mem, 'gyms/g1/members/m3/notes/n1')))
  })
  it('a trainer can find their own staff record from any device, not other people’s', async () => {
    const coach = env.authenticatedContext('coach').firestore()
    await assertSucceeds(getDocs(query(collectionGroup(coach, 'trainers'), where('uid', '==', 'coach'))))
    await assertFails(getDocs(query(collectionGroup(coach, 'trainers'), where('uid', '==', 'coach2'))))
  })
  it('shared free-map cache: signed-in read/write, size-limited', async () => {
    const a = env.authenticatedContext('alice').firestore()
    await assertSucceeds(setDoc(doc(a, 'gymAreas/tepz1_5'), { gyms: [{ id: 'node/1', name: 'X', lat: 1, lon: 2 }], savedAt: Date.now() }))
    await assertSucceeds(getDoc(doc(a, 'gymAreas/tepz1_5')))
    await assertFails(setDoc(doc(a, 'gymAreas/tepz1_5'), { gyms: Array.from({ length: 61 }, () => ({})), savedAt: Date.now() }))
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'gymAreas/tepz1_5')))
  })
})

describe('in-app memberships, free trials and REPD billing', () => {
  it('one free trial per account per gym; members cannot activate themselves', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const t1 = env.authenticatedContext('t1').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const req = { uid: 't1', name: 'T1', photo: null, status: 'requested', onBoard: false, note: '', request: { kind: 'trial', plan: null, days: 3 } }
    await assertSucceeds(setDoc(doc(t1, 'gyms/g1/members/t1'), req))
    await assertFails(updateDoc(doc(t1, 'gyms/g1/members/t1'), { approved: true })) // only the owner approves
    await assertSucceeds(updateDoc(doc(t1, 'gyms/g1/members/t1'), { paidClaimAt: Date.now(), payRef: 'UPI123' }))

    const trial = { status: 'active', trial: true, endDate: '2026-12-11', accessUntil: Date.now() + 9e8 }
    // owner can't start a trial without the one-per-account record…
    await assertFails(updateDoc(doc(owner, 'gyms/g1/members/t1'), trial))
    // …nor write a trial record for a gym they don't own
    await assertFails(setDoc(doc(rando, 'trials/g1_t1'), { gymId: 'g1', uid: 't1', days: 3 }))
    const b = writeBatch(owner)
    b.set(doc(owner, 'trials/g1_t1'), { gymId: 'g1', uid: 't1', days: 3 })
    b.update(doc(owner, 'gyms/g1/members/t1'), trial)
    await assertSucceeds(b.commit())
    await assertSucceeds(getDoc(doc(t1, 'trials/g1_t1'))) // member can see they used it

    // trial over, owner ends it, member asks again → second trial is impossible
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/t1'), { status: 'ended', trial: false, accessUntil: 0 }))
    const b2 = writeBatch(owner)
    b2.set(doc(owner, 'trials/g1_t1'), { gymId: 'g1', uid: 't1', days: 3 })
    b2.update(doc(owner, 'gyms/g1/members/t1'), trial)
    await assertFails(b2.commit())
    await assertFails(deleteDoc(doc(owner, 'trials/g1_t1'))) // can't reset it either
    // a paid plan is fine
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/t1'), { status: 'active', trial: false, endDate: '2027-01-08', accessUntil: Date.now() + 9e8 }))
  })

  it('sales: only the gym owner records them; only admins can change them', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const boss = env.authenticatedContext('boss').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const sale = { memberUid: 't1', memberName: 'T1', plan: 'Monthly', months: 1, amount: 1500, currency: '₹', method: 'upi', month: '2026-12', createdAt: Date.now() }
    await assertSucceeds(setDoc(doc(owner, 'gyms/g1/sales/s1'), sale))
    await assertFails(setDoc(doc(rando, 'gyms/g1/sales/s2'), sale))
    await assertFails(getDocs(collection(rando, 'gyms/g1/sales')))
    await assertFails(updateDoc(doc(owner, 'gyms/g1/sales/s1'), { amount: 1 })) // owner can't shrink the commission base
    await assertFails(deleteDoc(doc(owner, 'gyms/g1/sales/s1')))
    await assertSucceeds(getDocs(collection(boss, 'gyms/g1/sales')))
  })

  it('coupons and gym billing', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const boss = env.authenticatedContext('boss').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    const month = 31 * 86400e3
    await assertFails(setDoc(doc(owner, 'coupons/FREE99'), { code: 'FREE99', months: 99, active: true }))
    await assertSucceeds(setDoc(doc(boss, 'coupons/LAUNCH3'), { code: 'LAUNCH3', months: 3, active: true }))
    await assertSucceeds(setDoc(doc(boss, 'coupons/OLD1'), { code: 'OLD1', months: 1, active: false }))
    await assertSucceeds(setDoc(doc(boss, 'config/billing'), { subscription: 199, commissionPct: 2, upiId: 'repd@okaxis', payeeName: 'REPD' }))
    await assertFails(setDoc(doc(owner, 'config/billing'), { subscription: 0, commissionPct: 0, upiId: 'x@y', payeeName: 'x' }))
    await assertFails(getDocs(collection(owner, 'coupons'))) // can't list codes

    await assertFails(setDoc(doc(owner, 'billing/g1'), { coupon: 'OLD1', couponAt: 1, trialUntil: Date.now() + month })) // inactive
    await assertFails(setDoc(doc(owner, 'billing/g1'), { coupon: 'LAUNCH3', couponAt: 1, trialUntil: Date.now() + 12 * month })) // longer than allowed
    await assertFails(setDoc(doc(rando, 'billing/g1'), { coupon: 'LAUNCH3', couponAt: 1, trialUntil: Date.now() + 2 * month })) // not their gym
    await assertSucceeds(setDoc(doc(owner, 'billing/g1'), { coupon: 'LAUNCH3', couponAt: 1, trialUntil: Date.now() + 3 * 30 * 86400e3 }))
    await assertFails(setDoc(doc(owner, 'billing/g1'), { coupon: 'LAUNCH3', couponAt: 2, trialUntil: Date.now() + 3 * month }, { merge: true })) // only once

    await assertSucceeds(setDoc(doc(owner, 'billing/g1/payments/p1'), { month: '2026-12', amount: 229, ref: 'UPI9', status: 'claimed', createdAt: 1 }))
    await assertFails(setDoc(doc(owner, 'billing/g1/payments/p2'), { month: '2026-12', amount: 229, ref: null, status: 'confirmed', createdAt: 1 })) // can't self-confirm
    await assertFails(updateDoc(doc(owner, 'billing/g1/payments/p1'), { status: 'confirmed' }))
    await assertSucceeds(updateDoc(doc(boss, 'billing/g1/payments/p1'), { status: 'confirmed' }))
    await assertFails(getDoc(doc(rando, 'billing/g1')))
  })
})

describe('trainer edits + two-way messages', () => {
  it('only the assigned trainer publishes plan/targets; client only marks applied/dismissed', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const coach = env.authenticatedContext('coach').firestore()
    const other = env.authenticatedContext('coach2').firestore()
    const mem = env.authenticatedContext('m3').firestore()
    // make sure m3 is active and assigned to coach again
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { status: 'active', trainerUid: 'coach', accessUntil: Date.now() + 9e8 }))
    const c = { fromUid: 'coach', fromName: 'Coach', program: [{ id: 'd1', name: 'Push', rest: false, exercises: [] }], programName: 'Plan', targets: { training: { kcal: 2400, protein: 150, carbs: 280, fat: 70 }, rest: { kcal: 2100, protein: 150, carbs: 200, fat: 70 } }, note: '', updatedAt: Date.now(), appliedAt: null, dismissedAt: null }
    await assertFails(setDoc(doc(other, 'gyms/g1/members/m3/coaching/current'), { ...c, fromUid: 'coach2' })) // not their client
    await assertFails(setDoc(doc(mem, 'gyms/g1/members/m3/coaching/current'), { ...c, fromUid: 'm3' })) // client can't forge it
    await assertSucceeds(setDoc(doc(coach, 'gyms/g1/members/m3/coaching/current'), c))
    await assertSucceeds(getDoc(doc(mem, 'gyms/g1/members/m3/coaching/current')))
    await assertFails(updateDoc(doc(mem, 'gyms/g1/members/m3/coaching/current'), { 'targets.training.kcal': 5000 }))
    await assertSucceeds(updateDoc(doc(mem, 'gyms/g1/members/m3/coaching/current'), { appliedAt: Date.now() }))
    // trainer still can't write the client's own data
    await assertFails(setDoc(doc(coach, 'users/m3/program/me'), { id: 'me', updatedAt: 1 }))
  })
  it('client replies; each side marks only the other’s messages read', async () => {
    const coach = env.authenticatedContext('coach').firestore()
    const mem = env.authenticatedContext('m3').firestore()
    const rando = env.authenticatedContext('rando').firestore()
    await assertSucceeds(setDoc(doc(mem, 'gyms/g1/members/m3/notes/r1'), { fromUid: 'm3', fromName: 'M3', text: 'Thanks coach!', area: 'general', createdAt: Date.now(), read: false }))
    await assertFails(setDoc(doc(rando, 'gyms/g1/members/m3/notes/r2'), { fromUid: 'rando', fromName: 'R', text: 'spam', area: 'general', createdAt: Date.now(), read: false }))
    await assertFails(updateDoc(doc(mem, 'gyms/g1/members/m3/notes/r1'), { read: true })) // own message
    await assertSucceeds(updateDoc(doc(coach, 'gyms/g1/members/m3/notes/r1'), { read: true }))
  })
})

describe('personal training gates trainer access', () => {
  it('trainer access ends when paid PT ends, even if the membership is still active', async () => {
    const owner = env.authenticatedContext('owner').firestore()
    const coach = env.authenticatedContext('coach').firestore()
    const mem = env.authenticatedContext('m3').firestore()
    await assertSucceeds(setDoc(doc(mem, 'shares/m3'), { trainerUid: 'coach', gymId: 'g1', tables: ['workouts'] }))
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { status: 'active', trainerUid: 'coach', accessUntil: Date.now() + 9e8, ptUntil: '2099-01-01', ptAccessUntil: Date.now() + 9e8 }))
    await assertSucceeds(getDocs(collection(coach, 'users/m3/workouts')))
    const c = { fromUid: 'coach', fromName: 'C', program: null, programName: null, targets: null, note: 'x', updatedAt: Date.now() }
    await assertSucceeds(setDoc(doc(coach, 'gyms/g1/members/m3/coaching/current'), c))
    // PT lapses (membership still active)
    await assertSucceeds(updateDoc(doc(owner, 'gyms/g1/members/m3'), { ptUntil: '2026-01-01', ptAccessUntil: Date.now() - 1000 }))
    await assertFails(getDocs(collection(coach, 'users/m3/workouts')))
    await assertFails(setDoc(doc(coach, 'gyms/g1/members/m3/coaching/current'), { ...c, updatedAt: Date.now() }))
  })
})

describe('Razorpay records are server-only', () => {
  it('no one can write payment orders from the app; owners cannot self-enable online pay', async () => {
    const mem = env.authenticatedContext('m3').firestore()
    const owner = env.authenticatedContext('owner').firestore()
    const boss = env.authenticatedContext('boss').firestore()
    await assertFails(setDoc(doc(mem, 'payments/order_x'), { kind: 'membership', uid: 'm3', gymId: 'g1', amount: 1, status: 'paid' }))
    await env.withSecurityRulesDisabled(async (c) => setDoc(doc(c.firestore(), 'payments/order_y'), { kind: 'membership', uid: 'm3', gymId: 'g1', amount: 100, status: 'paid' }))
    await assertSucceeds(getDoc(doc(mem, 'payments/order_y'))) // own order
    await assertFails(getDoc(doc(owner, 'payments/order_y'))) // not theirs
    await assertFails(updateDoc(doc(mem, 'payments/order_y'), { status: 'created' }))
    await assertFails(updateDoc(doc(owner, 'gyms/g1'), { onlinePay: true }))
    await assertSucceeds(updateDoc(doc(boss, 'gyms/g1'), { onlinePay: true }))
    await assertFails(setDoc(doc(owner, 'billing/g1'), { razorpayAccountId: 'acc_hijack' }, { merge: true })) // only admins connect payouts
  })
})
