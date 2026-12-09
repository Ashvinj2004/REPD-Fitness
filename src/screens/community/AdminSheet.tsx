import { useEffect, useState } from 'react'
import { fmtDate } from '../../lib/dates'
import { getContact, gymsByStatus, mapsUrl, reviewGym, type GymContact, type GymListing, type GymStatus } from '../../lib/gymhub'
import { Badge, Button, Card, Empty, Segmented, Sheet, inputCls, toast } from '../../ui/kit'

/** Admin: call the owner, then verify or reject the gym page. Only accounts listed in admins/{uid} can open this. */
export function AdminSheet({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<GymStatus>('pending')
  const [gyms, setGyms] = useState<GymListing[] | null>(null)
  const load = () => {
    setGyms(null)
    gymsByStatus(tab)
      .then((g) => setGyms(g.sort((a, b) => ts(b.createdAt) - ts(a.createdAt))))
      .catch((e) => {
        toast((e as Error).message)
        setGyms([])
      })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [tab])

  return (
    <Sheet open onClose={onClose} title="Verify gyms" full>
      <div className="space-y-3">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'pending', label: 'To call' }, { value: 'verified', label: 'Verified' }, { value: 'rejected', label: 'Rejected' }]} />
        {gyms === null && <div className="text-center text-dim py-8">Loading…</div>}
        {gyms?.length === 0 && (
          <Card>
            <Empty icon="✅" title={tab === 'pending' ? 'Nothing to verify' : 'None'} />
          </Card>
        )}
        {gyms?.map((g) => <AdminGym key={g.id} g={g} onDone={load} />)}
      </div>
    </Sheet>
  )
}

const ts = (t: unknown) => (t && typeof t === 'object' && 'toMillis' in t ? (t as { toMillis(): number }).toMillis() : 0)

function AdminGym({ g, onDone }: { g: GymListing; onDone: () => void }) {
  const [c, setC] = useState<GymContact | null>(null)
  const [note, setNote] = useState(g.reviewNote ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    getContact(g.id).then(setC).catch(() => {})
  }, [g.id])
  const act = async (status: GymStatus, msg: string) => {
    setBusy(true)
    try {
      await reviewGym(g.id, status, note)
      toast(msg)
      onDone()
    } catch (e) {
      toast((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Card className="space-y-3">
      <div className="flex gap-3">
        {g.cover && <img src={g.cover} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0" />}
        <div className="min-w-0">
          <div className="font-semibold">{g.name}</div>
          <div className="text-[12px] text-dim">{g.address || 'No address'}</div>
          <div className="text-[12px] text-faint">
            Submitted {ts(g.createdAt) ? fmtDate(ts(g.createdAt)) : '—'} · {g.photoCount} photos · {g.plans.length} plans
            {g.osmId && ' · claimed from map'}
          </div>
        </div>
      </div>
      <div className="rounded-xl bg-surface-2 px-3 py-2 text-[13px] space-y-1">
        <div>
          Owner: <b>{c?.ownerName ?? '…'}</b>
        </div>
        <div>
          Owner phone: <b className="num">{c?.ownerPhone ?? '…'}</b>
        </div>
        {g.phone && (
          <div>
            Gym phone (public): <span className="num">{g.phone}</span>
          </div>
        )}
        <a className="text-cyan" href={mapsUrl(g)} target="_blank" rel="noreferrer">
          Check location on the map ›
        </a>
      </div>
      <p className="text-[12px] text-faint">Tip: also call the gym’s own number from Google Maps or a signboard, not only the number they typed, so you know you’re talking to the real gym.</p>
      <div className="flex gap-2">
        {c && (
          <a href={`tel:${c.ownerPhone}`} className="flex-1">
            <Button block size="sm">
              📞 Call owner
            </Button>
          </a>
        )}
        {g.phone && (
          <a href={`tel:${g.phone}`} className="flex-1">
            <Button block size="sm">
              📞 Call gym
            </Button>
          </a>
        )}
      </div>
      <input className={inputCls} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={g.status === 'pending' ? 'Note (shown to owner if rejected)' : 'Note'} />
      <div className="flex gap-2">
        {g.status !== 'verified' && (
          <Button variant="primary" className="flex-1" size="sm" disabled={busy} onClick={() => act('verified', `${g.name} is live ✓`)}>
            ✓ Verify
          </Button>
        )}
        {g.status !== 'rejected' && (
          <Button variant="danger" className="flex-1" size="sm" disabled={busy} onClick={() => act('rejected', 'Rejected')}>
            Reject
          </Button>
        )}
        {g.status !== 'pending' && (
          <Button className="flex-1" size="sm" disabled={busy} onClick={() => act('pending', 'Moved back to “To call”')}>
            Back to pending
          </Button>
        )}
      </div>
      {g.status === 'verified' && <Badge>Live</Badge>}
    </Card>
  )
}
