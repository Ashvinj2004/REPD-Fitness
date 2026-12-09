// Runs against the Firestore emulator: npm run test:rules
import { afterAll, beforeAll, describe, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, getDocs, collection, setDoc, writeBatch } from 'firebase/firestore'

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
