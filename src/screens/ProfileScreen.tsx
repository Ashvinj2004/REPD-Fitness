import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Activity, Experience, Goal, MacroTargets, Profile, Program, Sex } from '../lib/db'
import { db, patch } from '../lib/db'
import { fmtDate } from '../lib/dates'
import { exportJson, importJson } from '../lib/backup'
import { cloudEnabled, sendFeedback, signIn, signOut, syncNow, useCloud, type FeedbackKind } from '../lib/cloud'
import { useScans, useTargets } from '../lib/hooks'
import { ACTIVITY, GOALS, creatineDose } from '../lib/nutrition'
import { Button, Card, Field, NumInput, Screen, SectionTitle, Segmented, Sheet, Toggle, cx, inputCls, toast } from '../ui/kit'
import { Logo } from './Onboarding'
import { ROLES } from './RoleSetup'
import { isAdmin, myGyms, type GymListing } from '../lib/gymhub'
import { RegisterGym } from './community/RegisterGym'

export function ProfileScreen({ profile: p, program }: { profile: Profile; program: Program }) {
  const cloud = useCloud()
  const scans = useScans()
  const t = useTargets(p, program, scans, true)
  const file = useRef<HTMLInputElement>(null)
  const [sources, setSources] = useState(false)
  const [wipe, setWipe] = useState(false)
  const [feedback, setFeedback] = useState(false)
  const up = (c: Partial<Profile>) => patch<Profile>('profile', 'me', c)
  const role = p.role ?? 'lifter'
  // Gym owners see the gym, not body/nutrition/training settings. Trainers only if they also track their own training.
  const showLifter = role === 'lifter' || (role === 'trainer' && p.lifterSetup !== false)
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    if (cloud.user) isAdmin().then(setAdmin)
  }, [cloud.user])

  return (
    <Screen kicker={p.name ? `Hey ${p.name}` : 'Settings'} title={role === 'owner' ? 'Account' : 'Profile'} right={<Logo small />}>
      <SectionTitle>Account</SectionTitle>
      <Card>
        {!cloudEnabled ? (
          <div className="text-[14px] text-dim">
            <b className="text-white">Local mode.</b> Data lives on this device only. Use Export below for backups. (Google sign-in turns on once Firebase is configured — see README.)
          </div>
        ) : cloud.user ? (
          <div className="flex items-center gap-3">
            {cloud.user.photo ? <img src={cloud.user.photo} className="w-11 h-11 rounded-full" alt="" referrerPolicy="no-referrer" /> : <div className="w-11 h-11 rounded-full bg-surface-2" />}
            <div className="flex-1 min-w-0">
              <div className="font-semibold truncate">{cloud.user.name ?? cloud.user.email}</div>
              <div className={cx('text-[12px]', cloud.status === 'error' ? 'text-bad' : 'text-dim')}>
                {cloud.status === 'syncing' ? 'Syncing…' : cloud.status === 'error' ? cloud.error : cloud.lastSync ? `Backed up ${new Date(cloud.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Signed in'}
              </div>
            </div>
            <Button size="sm" onClick={() => syncNow().then(() => toast('Synced ✓'))}>
              Sync
            </Button>
          </div>
        ) : (
          <div>
            <div className="text-[14px] text-dim mb-3">Sign in to back up everything and use REPD on multiple devices.</div>
            <Button variant="primary" block onClick={() => signIn().catch(() => toast(cloud.error ?? 'Sign-in failed'))}>
              Continue with Google
            </Button>
          </div>
        )}
        {cloud.user && (
          <>
            <Button variant="ghost" size="sm" className="mt-2 -ml-3" onClick={() => signOut()}>
              Sign out
            </Button>
            <div className="text-[11px] text-faint">Signing out removes your data from this device. It stays backed up to your account.</div>
          </>
        )}
      </Card>

      {role === 'owner' && <AboutGym />}
      {role === 'trainer' && <AboutTrainer p={p} />}

      {admin && (
        <>
          <SectionTitle>Admin · view the app as</SectionTitle>
          <RoleSwitch p={p} />
        </>
      )}

      {showLifter && (
        <>
      <SectionTitle>About you</SectionTitle>
      <Card className="space-y-3">
        <Segmented<Sex> value={p.sex} onChange={(v) => up({ sex: v })} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
        <div className="grid grid-cols-3 gap-3">
          <Field label="Age">
            <NumInput value={p.age} onChange={(v) => v && up({ age: v })} />
          </Field>
          <Field label="Height">
            <NumInput value={p.heightCm} onChange={(v) => v && up({ heightCm: v })} suffix="cm" />
          </Field>
          <Field label="Weight">
            <NumInput value={p.weightKg} onChange={(v) => v && up({ weightKg: v })} suffix="kg" />
          </Field>
        </div>
        <Field label="Activity outside the gym">
          <select className="w-full h-13 px-4 rounded-2xl bg-surface-2 border border-line text-[16px]" value={p.activity} onChange={(e) => up({ activity: e.target.value as Activity })}>
            {(Object.keys(ACTIVITY) as Activity[]).map((a) => (
              <option key={a} value={a}>
                {ACTIVITY[a].label} — {ACTIVITY[a].hint}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Goal" hint="Changing your goal updates calories now. To update rep ranges, use Workout → Edit plan → Regenerate.">
          <select className="w-full h-13 px-4 rounded-2xl bg-surface-2 border border-line text-[16px]" value={p.goal} onChange={(e) => up({ goal: e.target.value as Goal, kcalAdjust: 0 })}>
            {(Object.keys(GOALS) as Goal[]).map((g) => (
              <option key={g} value={g}>
                {GOALS[g].emoji} {GOALS[g].label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Experience">
          <Segmented<Experience> value={p.experience} onChange={(v) => up({ experience: v })} options={[{ value: 'beginner', label: '< 1 yr' }, { value: 'intermediate', label: '1–3 yrs' }, { value: 'advanced', label: '3+ yrs' }]} />
        </Field>
      </Card>

      <SectionTitle>Nutrition</SectionTitle>
      <Card className="space-y-3">
        {t && (
          <div className="text-[13px] text-dim">
            Calculated: training <b className="text-white num">{t.result.training.kcal}</b> · rest <b className="text-white num">{t.result.rest.kcal}</b> kcal · protein <b className="text-white num">{t.result.training.protein} g</b>
          </div>
        )}
        <Toggle
          on={!!p.overrideTraining}
          onChange={(v) => up(v && t ? { overrideTraining: t.result.training, overrideRest: t.result.rest } : { overrideTraining: null, overrideRest: null })}
          label="Use my own targets"
          hint="Turn off to go back to calculated targets"
        />
        {p.overrideTraining && p.overrideRest && (
          <>
            <TargetEditor label="Training day" value={p.overrideTraining} onChange={(v) => up({ overrideTraining: v })} />
            <TargetEditor label="Rest day" value={p.overrideRest} onChange={(v) => up({ overrideRest: v })} />
          </>
        )}
        {p.kcalAdjust !== 0 && (
          <div className="flex items-center justify-between text-[14px]">
            <span className="text-dim">
              Coach adjustments: <b className="text-white num">{p.kcalAdjust > 0 ? '+' : ''}{p.kcalAdjust} kcal</b>
            </span>
            <Button size="sm" variant="ghost" onClick={() => up({ kcalAdjust: 0 })}>
              Reset
            </Button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Weekly avg min" hint="Optional target band">
            <NumInput value={p.weightMin ?? null} onChange={(v) => up({ weightMin: v })} suffix="kg" placeholder="—" />
          </Field>
          <Field label="Weekly avg max">
            <NumInput value={p.weightMax ?? null} onChange={(v) => up({ weightMax: v })} suffix="kg" placeholder="—" />
          </Field>
        </div>
        <Field label="Custom water target" hint="Leave empty for the calculated target">
          <NumInput value={p.waterOverrideMl ?? null} onChange={(v) => up({ waterOverrideMl: v })} suffix="ml" placeholder="auto" />
        </Field>
        <Toggle on={p.creatine} onChange={(v) => up({ creatine: v, creatineG: p.creatineG || creatineDose(p.weightKg), creatineStart: v ? new Date().toISOString().slice(0, 10) : p.creatineStart })} label="I take creatine" hint="Adds a daily check-off and a glass of water to your target" />
        {p.creatine && (
          <Field label="Creatine dose">
            <NumInput value={p.creatineG} onChange={(v) => v && up({ creatineG: v })} suffix="g" />
          </Field>
        )}
      </Card>

      <SectionTitle>Training</SectionTitle>
      <Card className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Compound jump" hint="Bench, squat, rows…">
            <NumInput value={p.compoundIncrement} onChange={(v) => v && up({ compoundIncrement: v })} suffix="kg" />
          </Field>
          <Field label="Small jump" hint="Machines, DBs, isolation">
            <NumInput value={p.smallIncrement} onChange={(v) => v && up({ smallIncrement: v })} suffix="kg" />
          </Field>
          <Field label="Deload every" hint="6–8 is typical">
            <NumInput value={p.deloadEveryWeeks} onChange={(v) => v && up({ deloadEveryWeeks: Math.round(v) })} suffix="wks" />
          </Field>
          <Field label="Rescan every" hint="Body-comp scan">
            <NumInput value={p.rescanEveryWeeks} onChange={(v) => v && up({ rescanEveryWeeks: Math.round(v) })} suffix="wks" />
          </Field>
          <Field label="Daily cardio goal" hint="20–30 min easy">
            <NumInput value={p.cardioGoalMin ?? 25} onChange={(v) => v != null && up({ cardioGoalMin: Math.round(v) })} suffix="min" />
          </Field>
          <Field label="…or steps goal" hint="8–10k a day">
            <NumInput value={p.stepsGoal ?? 8000} onChange={(v) => v != null && up({ stepsGoal: Math.round(v) })} />
          </Field>
        </div>
        {p.deloadUntil && p.deloadUntil >= new Date().toISOString().slice(0, 10) && (
          <Button size="sm" onClick={() => up({ deloadUntil: null })}>
            End deload early (scheduled until {fmtDate(p.deloadUntil)})
          </Button>
        )}
        <Toggle on={p.vibrate} onChange={(v) => up({ vibrate: v })} label="Vibrate when you tick a set" />
      </Card>

        </>
      )}

      <SectionTitle>Help us improve</SectionTitle>
      <Card>
        <div className="text-[14px] text-dim mb-3">Found a bug or have an idea? Tell us. It goes straight to the REPD team.</div>
        <Button variant="primary" block onClick={() => setFeedback(true)}>
          💬 Send feedback
        </Button>
      </Card>
      {feedback && <FeedbackSheet signedIn={!!cloud.user} onClose={() => setFeedback(false)} />}

      <SectionTitle>Your data</SectionTitle>
      <Card className="space-y-2">
        <StorageUsed />
        <Button block onClick={() => exportJson()}>
          ⬇ Export backup (JSON)
        </Button>
        <Button block onClick={() => file.current?.click()}>
          ⬆ Import backup
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const n = await importJson(f)
              toast(`Imported ${n} items ✓`)
            } catch (err) {
              toast((err as Error).message)
            }
            e.target.value = ''
          }}
        />
        <Button block variant="ghost" onClick={() => up({ toursSeen: (p.toursSeen ?? []).filter((r) => r !== role) })}>
          👋 Show the app tour
        </Button>
        <Button block variant="ghost" className={cx(!showLifter && 'hidden')} onClick={() => setSources(true)}>
          📚 The science behind REPD
        </Button>
        <Button block variant="ghost" className="!text-bad" onClick={() => setWipe(true)}>
          Erase data on this device
        </Button>
      </Card>
      <p className="text-[11px] text-faint text-center px-4 pt-2">REPD gives general fitness guidance, not medical advice. Talk to a doctor or registered dietitian about medical conditions, pregnancy, or disordered eating.</p>

      <Sheet open={sources} onClose={() => setSources(false)} title="The science" full>
        <Sources />
      </Sheet>
      <Sheet open={wipe} onClose={() => setWipe(false)} title="Erase this device?">
        <p className="text-dim text-[14px]">{cloud.user ? 'Removes everything stored on this phone and signs you out. Your cloud backup stays, so signing in again restores it.' : 'This permanently deletes all workouts, food logs, scans and photos on this device. Export a backup first if you want to keep them. This can’t be undone.'}</p>
        <Button
          variant="danger"
          block
          className="mt-4"
          onClick={async () => {
            if (cloud.user) await signOut()
            await db.delete()
            localStorage.clear()
            location.reload()
          }}
        >
          Erase everything on this device
        </Button>
      </Sheet>
    </Screen>
  )
}

function TargetEditor({ label, value, onChange }: { label: string; value: MacroTargets; onChange: (v: MacroTargets) => void }) {
  const kcalFromMacros = Math.round(value.protein * 4 + value.carbs * 4 + value.fat * 9)
  return (
    <div className="rounded-2xl border border-line p-3">
      <div className="flex justify-between text-[13px] mb-2">
        <span className="font-semibold">{label}</span>
        <span className={cx('num', Math.abs(kcalFromMacros - value.kcal) > 50 ? 'text-warn' : 'text-dim')}>macros = {kcalFromMacros} kcal</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {(['kcal', 'protein', 'fat', 'carbs'] as const).map((k) => (
          <Field key={k} label={k === 'kcal' ? 'kcal' : k[0].toUpperCase() + k.slice(1, 4)}>
            <NumInput value={value[k]} onChange={(v) => onChange({ ...value, [k]: v ?? 0 })} />
          </Field>
        ))}
      </div>
    </div>
  )
}

function Ref({ children, href }: { children: ReactNode; href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="block text-[12px] text-cyan/80 underline underline-offset-2 mt-1">
      {children}
    </a>
  )
}

function Sources() {
  return (
    <div className="space-y-5 text-[14px] text-dim">
      <div>
        <b className="text-white">Calories.</b> Resting metabolic rate uses the Mifflin-St Jeor equation. A systematic review found it predicts within 10% of measured values for more people than any other common equation, and a later validation found it unbiased. If a scan gives your fat-free mass, we use the Ten-Haaf fat-free-mass equation instead, the most accurate in a 2023 meta-analysis of athletes.
        <Ref href="https://consensus.app/papers/details/w:faf37f19-ff80-45a8-aeca-8eace0acd4b5/">Frankenfield et al., J Am Diet Assoc 2005</Ref>
        <Ref href="https://consensus.app/papers/details/w:149293fa-ea51-4c57-81cd-8916d399f541/">Frankenfield, Clinical Nutrition 2013</Ref>
        <Ref href="https://consensus.app/papers/details/w:324961fd-9cdb-4d93-9455-630d5f4fcdf7/">O’Neill et al., Sports Medicine 2023</Ref>
      </div>
      <div>
        <b className="text-white">Deficit cap.</b> A meta-regression found that deficits of about 500 kcal/day stopped lean-mass gains during resistance training. REPD caps fat-loss deficits at 500.
        <Ref href="https://consensus.app/papers/details/w:257eeecb-53fd-42c1-b9dd-2462fcde1bf4/">Murphy et al., Scand J Med Sci Sports 2021</Ref>
      </div>
      <div>
        <b className="text-white">Protein.</b> Gains in fat-free mass levelled off at about 1.6 g/kg/day across 49 trials. Later reviews support 1.6–2.2 g/kg for trained lifters.
        <Ref href="https://consensus.app/papers/details/w:24cecb53-e0db-48ad-a4a8-7ce1b2c1829d/">Morton et al., Br J Sports Med 2018</Ref>
        <Ref href="https://consensus.app/papers/details/w:530c8f82-f7a0-479b-ac79-d38f5359643d/">Nunes et al., J Cachexia Sarcopenia Muscle 2022</Ref>
      </div>
      <div>
        <b className="text-white">Training volume.</b> More weekly sets mean more growth, with diminishing returns. About 10–20 hard sets per muscle per week is the practical sweet spot.
        <Ref href="https://consensus.app/papers/details/w:c73dcc90-141f-4290-b5bd-f5bbea2da032/">Schoenfeld et al., J Sports Sci 2016</Ref>
        <Ref href="https://consensus.app/papers/details/w:f0e0689c-48dc-406a-9981-db3dde06a44e/">Baz-Valle et al., J Hum Kinet 2022</Ref>
        <Ref href="https://consensus.app/papers/details/w:14a86e65-66d8-4c15-aaa4-e1bf86d3f85d/">Pelland et al., Sports Medicine 2025</Ref>
      </div>
      <div>
        <b className="text-white">Lifting while dieting.</b> Keeping training volume up during a deficit helps spare muscle.
        <Ref href="https://consensus.app/papers/details/w:4ac2316e-4cc6-474c-b56f-4e060ff7f3a1/">Roth et al., Eur J Appl Physiol 2022</Ref>
      </div>
      <div>
        <b className="text-white">Creatine.</b> 3–5 g/day is safe and effective for healthy people, and no loading phase is needed. Controlled studies show no dehydration or cramping. It does add 1–2 kg of water inside the muscle. If you have kidney disease or are pregnant, ask your doctor first.
        <Ref href="https://consensus.app/papers/details/w:ebe3ec7f-1a13-4580-bfaf-df7b4dbe4523/">Antonio et al., JISSN 2021</Ref>
        <Ref href="https://consensus.app/papers/details/w:e60cb0bd-3aa4-4c5b-ab1d-7ea5d9b1edbd/">Longobardi et al., Front Nutr 2025</Ref>
      </div>
      <div>
        <b className="text-white">Water.</b> EFSA’s adequate total water intake is 2.0 L/day for women and 2.5 L/day for men, and about 20% comes from food. Sweat losses vary a lot from person to person, so weigh yourself before and after a session to fine-tune.
        <Ref href="https://doi.org/10.2903/j.efsa.2010.1459">EFSA 2010, Dietary Reference Values for water</Ref>
        <Ref href="https://pubmed.ncbi.nlm.nih.gov/17277604/">ACSM Position Stand: Exercise and Fluid Replacement 2007</Ref>
      </div>
      <div>
        <b className="text-white">Estimated 1RM</b> uses the Epley formula: weight × (1 + reps / 30). It’s most accurate under about 10 reps.
      </div>
      <p className="text-[12px] text-faint">Equations estimate the average person. Your 7-day weight trend shows what’s actually happening, and the coach in Progress adjusts your targets from it.</p>
    </div>
  )
}

/** How much space REPD's data takes on this phone (IndexedDB + caches), as reported by the system. */
function StorageUsed() {
  const [mb, setMb] = useState<number | null>(null)
  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then((e) => setMb((e.usage ?? 0) / 1048576))
      .catch(() => {})
  }, [])
  if (mb == null) return null
  return (
    <div className="flex items-center justify-between text-[14px] px-1 pb-1">
      <span className="text-dim">Data stored on this phone</span>
      <span className="num font-semibold">{mb < 1 ? `${Math.max(0.1, Math.round(mb * 10) / 10)} MB` : `${Math.round(mb)} MB`}</span>
    </div>
  )
}

function FeedbackSheet({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [msg, setMsg] = useState('')
  const [device, setDevice] = useState(true)
  const [busy, setBusy] = useState(false)
  return (
    <Sheet open onClose={onClose} title="Send feedback">
      {!signedIn ? (
        <div className="space-y-3">
          <p className="text-dim text-[14px]">Sign in with Google (above) to send feedback, so we can follow up if needed.</p>
          <Button block onClick={onClose}>
            OK
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <Segmented<FeedbackKind> value={kind} onChange={setKind} options={[{ value: 'bug', label: '🐞 Bug' }, { value: 'idea', label: '💡 Idea' }, { value: 'other', label: 'Other' }]} />
          <textarea
            value={msg}
            onChange={(e) => setMsg(e.target.value.slice(0, 3000))}
            placeholder={kind === 'bug' ? 'What happened, and what did you expect? Which screen were you on?' : kind === 'idea' ? 'What would make REPD better for you?' : 'Tell us anything'}
            className="w-full min-h-36 rounded-2xl bg-surface-2 border border-line p-3.5 text-[15px] outline-none focus:border-acid/60"
          />
          <Toggle on={device} onChange={setDevice} label="Include phone details" hint="Phone model/browser, screen size, app version. Helps us reproduce bugs." />
          <Button
            variant="primary"
            size="lg"
            block
            disabled={busy || !msg.trim()}
            onClick={async () => {
              setBusy(true)
              try {
                await sendFeedback(kind, msg, device)
                toast('Thanks! Feedback sent 🙌')
                onClose()
              } catch (e) {
                toast(navigator.onLine ? (e as Error).message : 'You’re offline — try again when you’re connected.')
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </div>
      )}
    </Sheet>
  )
}

function RoleSwitch({ p }: { p: Profile }) {
  const role = p.role ?? 'lifter'
  return (
    <Card className="space-y-2">
      {ROLES.map((r) => (
        <button
          key={r.value}
          onClick={() => {
            if (r.value === role) return
            // Trainers/owners who never set up their own training go through the lifter setup first.
            if (r.value === 'lifter' && p.lifterSetup === false) patch<Profile>('profile', 'me', { role: 'lifter', onboarded: false, staffRole: role === 'lifter' ? undefined : role })
            else patch<Profile>('profile', 'me', { role: r.value })
            toast(`Switched to “${r.title}”`)
          }}
          className={cx('w-full flex items-center gap-3 px-4 py-3 rounded-2xl border text-left', r.value === role ? 'border-acid bg-acid/10' : 'border-line bg-surface-2')}
        >
          <span className="text-[22px]">{r.icon}</span>
          <span className="flex-1 font-medium">{r.title}</span>
          {r.value === role && <span className="text-acid">✓</span>}
        </button>
      ))}
      <p className="text-[12px] text-faint px-1">Only admin accounts can switch. Everyone else gets the home screen for what they are: owning a gym → gym dashboard, gym staff → clients.</p>
    </Card>
  )
}

function AboutGym() {
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const [edit, setEdit] = useState<GymListing | null>(null)
  const load = () => myGyms().then(setGyms).catch(() => setGyms([]))
  useEffect(() => {
    load()
  }, [])
  return (
    <>
      <SectionTitle>About the gym</SectionTitle>
      {gyms === null ? (
        <Card className="text-dim text-[14px]">Loading…</Card>
      ) : gyms.length === 0 ? (
        <Card className="text-dim text-[14px]">No gym yet. Register it in the My gym tab.</Card>
      ) : (
        gyms.map((g) => (
          <Card key={g.id} className="space-y-2">
            <div className="flex items-center gap-3">
              {g.cover ? <img src={g.cover} alt="" className="w-12 h-12 rounded-xl object-cover" /> : <div className="w-12 h-12 rounded-xl bg-surface-2 flex items-center justify-center text-xl">🏢</div>}
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{g.name}</div>
                <div className="text-[12px] text-dim truncate">{g.address || 'No address yet'}</div>
              </div>
              <span className={cx('text-[11px] font-bold', g.status === 'verified' ? 'text-acid' : 'text-warn')}>{g.status === 'verified' ? '✓ VERIFIED' : g.status === 'pending' ? 'VERIFYING' : 'REJECTED'}</span>
            </div>
            <div className="text-[13px] text-dim">
              {g.phone ? `📞 ${g.phone} · ` : ''}
              {g.plans.length} plan{g.plans.length === 1 ? '' : 's'} · {g.photoCount} photo{g.photoCount === 1 ? '' : 's'} · {g.facilities.length} facilities
            </div>
            <Button size="sm" block onClick={() => setEdit(g)}>
              ✏️ Edit gym details
            </Button>
          </Card>
        ))
      )}
      {edit && <RegisterGym edit={edit} onClose={() => setEdit(null)} onSaved={load} />}
    </>
  )
}

function AboutTrainer({ p }: { p: Profile }) {
  return (
    <>
      <SectionTitle>About you</SectionTitle>
      <Card className="space-y-3">
        <Field label="Name (shown to your gym and clients)">
          <input className={inputCls} defaultValue={p.name} maxLength={40} onBlur={(e) => e.target.value.trim() && patch<Profile>('profile', 'me', { name: e.target.value.trim() })} />
        </Field>
        <div className="text-[13px] text-dim">{p.trainerAt ? <>Trainer at <b className="text-white">{p.trainerAt.gymName}</b></> : 'Not linked to a gym yet. Find it in the Clients tab.'}</div>
      </Card>
    </>
  )
}
