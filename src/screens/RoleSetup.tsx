import { useState } from 'react'
import type { Profile, Program } from '../lib/db'
import { db, kvSet, save } from '../lib/db'
import { ymd } from '../lib/dates'
import { cloudEnabled, signIn, useCloud } from '../lib/cloud'
import { generateProgram } from '../lib/programs'
import { Button, Card, Field, inputCls, toast } from '../ui/kit'

export type Role = 'lifter' | 'trainer' | 'owner'

export const ROLES: { value: Role; icon: string; title: string; body: string }[] = [
  { value: 'lifter', icon: '🏋️', title: 'I train', body: 'Track workouts, food and progress. Join your gym and share with your trainer.' },
  { value: 'trainer', icon: '📋', title: 'I’m a trainer', body: 'See the clients your gym assigns you: their workouts, food and progress (with their permission).' },
  { value: 'owner', icon: '🏢', title: 'I own or manage a gym', body: 'Put your gym on REPD, manage members, expiry dates and trainers.' },
]

export function RolePicker({ onPick }: { onPick: (r: Role) => void }) {
  return (
    <div className="flex-1 flex flex-col pt-8 rise">
      <h1 className="font-display text-[30px] font-bold leading-tight">How will you use REPD?</h1>
      <p className="text-dim mt-2">You can change this later in Me.</p>
      <div className="space-y-3 mt-6">
        {ROLES.map((r) => (
          <button key={r.value} onClick={() => onPick(r.value)} className="w-full text-left rounded-3xl border border-line bg-surface p-5 active:scale-[0.98] transition flex gap-4 items-start">
            <span className="text-[30px] leading-none">{r.icon}</span>
            <span>
              <span className="block font-display text-[19px] font-bold">{r.title}</span>
              <span className="block text-[14px] text-dim mt-1">{r.body}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Trainers and gym owners: just a name and a Google account. Body/training setup is optional (Me → switch to "I train"). */
export function StaffSetup({ role, existing, onBack }: { role: Exclude<Role, 'lifter'>; existing: Profile | null; onBack: () => void }) {
  const cloud = useCloud()
  const [name, setName] = useState(existing?.name || cloud.user?.name || '')
  const [busy, setBusy] = useState(false)
  const owner = role === 'owner'

  async function finish(base: Profile) {
    setBusy(true)
    try {
      if (!(await db.program.get('me'))) await save<Program>('program', { id: 'me', split: 'ppl', name: 'Push / Pull / Legs', source: 'auto', days: generateProgram('ppl', 'general', 'beginner') })
      if (!existing?.onboarded) await kvSet('intro.pending', role) // new account → intro tour once
      await save<Profile>('profile', { ...base, ...existing, name: name.trim(), role, onboarded: true, lifterSetup: existing?.lifterSetup ?? false, cycleStart: existing?.cycleStart ?? ymd() })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col pt-6 rise">
      <button onClick={onBack} className="w-10 h-10 -ml-2 rounded-full text-xl text-dim active:bg-white/5 self-start" aria-label="Back">
        ←
      </button>
      <div className="text-[44px] mt-2">{owner ? '🏢' : '📋'}</div>
      <h1 className="font-display text-[28px] font-bold leading-tight mt-2">{owner ? 'Set up your gym account' : 'Set up your trainer account'}</h1>
      <p className="text-dim mt-2 text-[15px]">
        {owner
          ? 'Next you’ll register your gym. We call you to verify it, then members nearby can find it and join.'
          : 'Next you’ll find your gym and ask to join as a trainer. Once the owner approves you and assigns clients, they appear on your dashboard.'}
      </p>
      <div className="space-y-4 mt-6">
        {!cloudEnabled ? (
          <Card className="text-[14px] text-dim">Gym and trainer accounts need online sign-in, which isn’t configured in this build.</Card>
        ) : !cloud.user ? (
          <Button variant="primary" size="lg" block onClick={() => signIn().catch(() => toast(cloud.error ?? 'Sign-in failed'))}>
            Continue with Google
          </Button>
        ) : (
          <>
            <Card className="!p-3 flex items-center gap-3">
              {cloud.user.photo && <img src={cloud.user.photo} className="w-9 h-9 rounded-full" alt="" referrerPolicy="no-referrer" />}
              <div className="text-[14px]">
                Signed in as <b>{cloud.user.name ?? cloud.user.email}</b>
              </div>
            </Card>
            <Field label={owner ? 'Your name' : 'Your name (shown to the gym and clients)'}>
              <input className={inputCls} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </Field>
          </>
        )}
      </div>
      <div className="flex-1" />
      <div className="pb-safe pb-6 pt-6">
        {cloud.user && (
          <Button variant="primary" size="lg" block disabled={busy || !name.trim()} onClick={async () => finish((await import('./Onboarding')).defaultProfile())}>
            Continue
          </Button>
        )}
      </div>
    </div>
  )
}
