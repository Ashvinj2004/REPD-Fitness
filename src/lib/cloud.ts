import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from 'firebase/app-check'
import { connectAuthEmulator, getAuth, initializeAuth, indexedDBLocalPersistence, GoogleAuthProvider, signInWithCredential, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut as fbSignOut, type Auth, type User } from 'firebase/auth'
import { Capacitor } from '@capacitor/core'
import { connectFirestoreEmulator, getFirestore, initializeFirestore, memoryLocalCache, addDoc, serverTimestamp, doc, setDoc, collection, getDocs, query, where, type Firestore } from 'firebase/firestore'
import { useSyncExternalStore } from 'react'
import { db, kvGet, kvSet, setPusher, SYNCED_TABLES, wipeLocalData, type Synced, type SyncedTable } from './db'

/**
 * Google sign-in + cloud backup via Firebase.
 * Local IndexedDB stays the source of truth (so the app is fully offline);
 * every write is mirrored to Firestore at users/{uid}/{table}/{id}, and on sign-in/focus
 * we pull anything newer from the cloud (last-write-wins by updatedAt).
 */

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

export const cloudEnabled = Boolean(cfg.apiKey && cfg.projectId)

let app: FirebaseApp | null = null
let auth: Auth | null = null
let fs: Firestore | null = null

/** Firestore + signed-in user for features beyond sync (community). */
export function cloudHandles(): { fs: Firestore; user: NonNullable<CloudState['user']> } | null {
  initCloud()
  return fs && st.user ? { fs, user: st.user } : null
}

/** Shared Firebase app (null when cloud isn't configured). Used by the AI features too. */
export function firebaseApp(): FirebaseApp | null {
  initCloud()
  return app
}

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'synced' | 'error'
interface CloudState {
  user: { uid: string; name: string | null; email: string | null; photo: string | null } | null
  ready: boolean
  status: SyncStatus
  lastSync: number | null
  error: string | null
}
let st: CloudState = { user: null, ready: !cloudEnabled, status: 'off', lastSync: null, error: null }
const subs = new Set<() => void>()
const set = (p: Partial<CloudState>) => {
  st = { ...st, ...p }
  subs.forEach((f) => f())
}

export function useCloud(): CloudState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => st,
  )
}

/** Dev-only: talk to the local Firebase emulators instead of the real project. */
export const EMULATORS = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === '1'

export function initCloud() {
  if (!cloudEnabled || app) return
  // Reuse an existing app if this module is re-run (hot reload) instead of failing.
  const reused = getApps().length > 0
  app = reused ? getApp() : initializeApp(cfg)
  // App Check must start before any other Firebase service (Auth, Firestore, AI).
  if (!reused && !EMULATORS) setupAppCheck(app)
  // In the store apps, sign-in goes through the phone's native Google account picker (see signIn), so skip
  // the browser pop-up/redirect machinery, which doesn't work inside an app's web view.
  const native = Capacitor.isNativePlatform()
  if (native && !reused) {
    try {
      auth = initializeAuth(app, { persistence: indexedDBLocalPersistence })
    } catch {
      auth = getAuth(app)
    }
  } else auth = getAuth(app)
  try {
    // Memory-only cache: REPD's own IndexedDB is already the offline copy, so a persistent Firestore cache
    // would store every workout, meal and photo a second time on the phone. Unsynced edits are re-pushed
    // by doSync() (rows newer than the last push), so nothing is lost if the app closes offline.
    fs = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true })
  } catch {
    fs = getFirestore(app)
  }
  if (EMULATORS && !reused) {
    // Local test mode (npm run dev:emu): fake Google sign-in + a throwaway local database. Never in production builds.
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(fs, '127.0.0.1', 8080)
    // Test sign-in as any fake account: __emuSignIn('owner1', 'Ravi', 'ravi@test.com')
    ;(window as unknown as Record<string, unknown>).__emuSignIn = (sub: string, name: string, email = `${sub}@test.com`) => signInWithCredential(auth!, GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name })))
  }
  if (!native) getRedirectResult(auth).catch((e) => set({ error: friendly(e) }))
  onAuthStateChanged(auth, (u) => {
    if (u) {
      void (async () => {
        // Data on this phone belongs to another account → start clean, so one person's data never
        // shows up in (or gets uploaded to) someone else's account. Data made without an account is kept and uploaded.
        const owner = await kvGet<string>('localOwner')
        if (owner && owner !== u.uid) await wipeLocalData()
        await kvSet('localOwner', u.uid)
        set({ user: toUser(u), ready: true, status: 'idle', error: null })
        attach(u.uid)
        void syncNow()
      })()
    } else {
      setPusher(null)
      set({ user: null, ready: true, status: 'off' })
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && st.user) void syncNow()
  })
  window.addEventListener('online', () => st.user && void syncNow())
}

/**
 * App Check proves requests come from the real REPD app, so nobody can spend the free Gemini quota
 * (AI Logic enforces it). Production web uses Google Cloud Fraud Defense (reCAPTCHA Enterprise) — free up to
 * 10,000 checks/month without billing (VITE_RECAPTCHA_SITE_KEY);
 * development uses a debug token registered in Firebase console → App Check → Manage debug tokens.
 * The native store apps will use Play Integrity / App Attest.
 */
function setupAppCheck(a: FirebaseApp) {
  // Debug tokens bypass App Check, so they must never be baked into a production build.
  const debugToken = import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined
  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY
  if (debugToken) (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string }).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken
  if (!debugToken && !siteKey) return
  try {
    // With a debug token the provider is never asked for a token, so in dev use a no-op provider instead of loading reCAPTCHA.
    const provider = siteKey && !debugToken ? new ReCaptchaEnterpriseProvider(siteKey) : new CustomProvider({ getToken: () => Promise.reject(new Error('No App Check provider configured')) })
    initializeAppCheck(a, { provider, isTokenAutoRefreshEnabled: true })
  } catch (e) {
    console.warn('App Check not started', e)
  }
}

const toUser = (u: User) => ({ uid: u.uid, name: u.displayName, email: u.email, photo: u.photoURL })

function friendly(e: unknown): string {
  const code = (e as { code?: string })?.code ?? ''
  if (code.includes('popup-closed')) return 'Sign-in was cancelled.'
  if (code.includes('network')) return 'No connection — try again when you’re online.'
  if (code.includes('unauthorized-domain')) return 'This domain isn’t authorised in Firebase → Authentication → Settings → Authorized domains.'
  return (e as Error)?.message ?? 'Something went wrong.'
}

export async function signIn() {
  if (!auth) throw new Error('Cloud sync is not configured for this build.')
  const provider = new GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  if (Capacitor.isNativePlatform()) return nativeGoogleSignIn()
  // Installed web apps on iPhone (Home Screen) handle pop-ups badly: use a full-page redirect there.
  // This only works when the site is opened on the same domain as authDomain (repd-11179.firebaseapp.com).
  if (isStandaloneIOS()) return signInWithRedirect(auth, provider)
  try {
    await signInWithPopup(auth, provider)
  } catch (e) {
    const code = (e as { code?: string }).code ?? ''
    if (code.includes('popup-blocked') || code.includes('operation-not-supported') || code.includes('cancelled-popup')) {
      await signInWithRedirect(auth, provider)
    } else {
      set({ error: friendly(e) })
      throw e
    }
  }
}

/** Signs out and removes this account's data from the device (it stays in the cloud backup). */
export async function signOut() {
  // Push anything not yet backed up first.
  if (st.user && navigator.onLine) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8000))])
  if (Capacitor.isNativePlatform()) {
    try {
      const { SocialLogin } = await import('@capgo/capacitor-social-login')
      await SocialLogin.logout({ provider: 'google' })
    } catch {
      /* not signed in natively */
    }
  }
  if (auth) await fbSignOut(auth)
  await wipeLocalData()
  location.reload()
}

function attach(uid: string) {
  setPusher((table, row) => {
    if (!fs) return
    set({ status: 'syncing' })
    setDoc(doc(fs, 'users', uid, table, row.id), row)
      .then(() => set({ status: 'synced', lastSync: Date.now() }))
      .catch((e) => set({ status: 'error', error: friendly(e) }))
  })
}

let syncing: Promise<void> | null = null
export function syncNow(): Promise<void> {
  if (!syncing) syncing = doSync().finally(() => (syncing = null))
  return syncing
}

async function doSync() {
  const user = st.user
  if (!fs || !user) return
  set({ status: 'syncing' })
  try {
    for (const table of SYNCED_TABLES) {
      const pullKey = `sync.pull.${user.uid}.${table}`
      const pushKey = `sync.push.${user.uid}.${table}`
      const lastPull = (await kvGet<number>(pullKey)) ?? 0
      const lastPush = (await kvGet<number>(pushKey)) ?? 0
      const firstTime = lastPull === 0
      const t = db[table as SyncedTable] as unknown as import('dexie').Table<Synced, string>

      // Pull
      const snap = await getDocs(query(collection(fs, 'users', user.uid, table), where('updatedAt', '>', lastPull)))
      let maxSeen = lastPull
      const remoteIds = new Set<string>()
      for (const d of snap.docs) {
        const remote = d.data() as Synced
        remoteIds.add(remote.id)
        maxSeen = Math.max(maxSeen, remote.updatedAt)
        const local = await t.get(remote.id)
        // First sync on a device: the cloud copy of the profile & program wins, so a fresh install never clobbers your account.
        const cloudWins = firstTime && (table === 'profile' || table === 'program')
        if (!local || remote.updatedAt > local.updatedAt || cloudWins) await t.put(remote)
      }
      await kvSet(pullKey, maxSeen)

      // Push local changes made while signed out/offline
      const pushStart = Date.now()
      const dirty = await t.where('updatedAt').above(lastPush).toArray()
      for (const row of dirty) {
        if (remoteIds.has(row.id)) {
          const fresh = await t.get(row.id)
          if (fresh && fresh.updatedAt <= maxSeen) continue
        }
        await setDoc(doc(fs, 'users', user.uid, table, row.id), row)
      }
      await kvSet(pushKey, pushStart)
    }
    set({ status: 'synced', lastSync: Date.now(), error: null })
    afterSyncHooks.forEach((f) => f())
  } catch (e) {
    set({ status: 'error', error: friendly(e) })
  }
}

function isStandaloneIOS(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches
  return ios && standalone
}

let socialReady: Promise<void> | null = null

/** Android/iOS: Google's native account picker → ID token → Firebase credential (same Firebase user as the web app). */
async function nativeGoogleSignIn() {
  const webClientId = import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID
  if (!webClientId) throw new Error('Google sign-in isn’t configured for the app build (VITE_GOOGLE_WEB_CLIENT_ID).')
  const { SocialLogin } = await import('@capgo/capacitor-social-login')
  socialReady ??= SocialLogin.initialize({ google: { webClientId, skipAuthOnlyAuthorizationAfterSignIn: true } })
  try {
    await socialReady
    const res = await SocialLogin.login({ provider: 'google', options: {} })
    const idToken = (res.result as { idToken?: string | null }).idToken
    if (!idToken) throw new Error('Google didn’t return a sign-in token. Try again.')
    await signInWithCredential(auth!, GoogleAuthProvider.credential(idToken))
  } catch (e) {
    socialReady = null
    const msg = String((e as Error)?.message ?? e)
    const friendlyMsg = /cancel/i.test(msg) ? 'Sign-in was cancelled.' : /no credential|No credentials available/i.test(msg) ? 'Add a Google account to this phone (Settings → Accounts) and try again.' : /network/i.test(msg) ? 'No connection — try again when you’re online.' : msg
    set({ error: friendlyMsg })
    throw new Error(friendlyMsg)
  }
}

export type FeedbackKind = 'bug' | 'idea' | 'other'

/** Saves a tester's feedback to Firestore `feedback/{auto}` (readable only from the Firebase console). */
export async function sendFeedback(kind: FeedbackKind, message: string, includeDevice: boolean): Promise<void> {
  if (!fs || !st.user) throw new Error('Sign in to send feedback.')
  const text = message.trim().slice(0, 3000)
  if (!text) throw new Error('Write a message first.')
  await addDoc(collection(fs, 'feedback'), {
    uid: st.user.uid,
    email: st.user.email,
    kind,
    message: text,
    appVersion: __APP_VERSION__,
    platform: Capacitor.getPlatform(),
    device: includeDevice ? { userAgent: navigator.userAgent.slice(0, 300), screen: `${screen.width}x${screen.height}@${devicePixelRatio}`, language: navigator.language } : null,
    createdAt: serverTimestamp(),
  })
}

const afterSyncHooks = new Set<() => void>()
/** Run something after each successful sync (e.g. publish friend stats). */
export function onAfterSync(f: () => void) {
  afterSyncHooks.add(f)
  return () => {
    afterSyncHooks.delete(f)
  }
}
