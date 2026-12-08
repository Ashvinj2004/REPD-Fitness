import { useLiveQuery } from 'dexie-react-hooks'
import { useRef, useState } from 'react'
import type { Photo } from '../../lib/db'
import { alive, db, remove, save } from '../../lib/db'
import { fmtDate, ymd } from '../../lib/dates'
import { compressImage } from '../../lib/media'
import { Button, Card, Chip, Empty, Sheet, cx, toast } from '../../ui/kit'

const POSES: Photo['pose'][] = ['front', 'side', 'back', 'other']

export function PhotosTab() {
  const photos = useLiveQuery(async () => alive(await db.photos.orderBy('date').reverse().toArray()), [], []) ?? []
  const file = useRef<HTMLInputElement>(null)
  const [pose, setPose] = useState<Photo['pose']>('front')
  const [filter, setFilter] = useState<Photo['pose'] | 'all'>('all')
  const [view, setView] = useState<Photo | null>(null)
  const [compare, setCompare] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const shown = photos.filter((p) => filter === 'all' || p.pose === filter)
  const pair = compare.map((id) => photos.find((p) => p.id === id)).filter(Boolean) as Photo[]

  return (
    <>
      <Card>
        <div className="font-semibold">Progress photos</div>
        <div className="text-[13px] text-dim mt-1">Optional. Same spot, same light, same time of day. Photos stay private to your account.</div>
        <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar">
          {POSES.map((p) => (
            <Chip key={p} active={pose === p} onClick={() => setPose(p)} className="capitalize">
              {p}
            </Chip>
          ))}
        </div>
        <Button variant="primary" block className="mt-3" disabled={busy} onClick={() => file.current?.click()}>
          {busy ? 'Saving…' : '📸 Add photo'}
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            setBusy(true)
            try {
              const dataUrl = await compressImage(f, 960, 200_000)
              await save<Photo>('photos', { date: ymd(), pose, dataUrl })
              toast('Photo saved ✓')
            } catch {
              toast('Couldn’t read that image')
            } finally {
              setBusy(false)
              e.target.value = ''
            }
          }}
        />
      </Card>

      {photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4">
          {(['all', ...POSES] as const).map((p) => (
            <Chip key={p} active={filter === p} onClick={() => setFilter(p)} className="capitalize">
              {p}
            </Chip>
          ))}
        </div>
      )}

      {compare.length > 0 && (
        <div className="flex items-center justify-between rounded-2xl bg-surface border border-line px-4 py-2 text-[13px]">
          <span className="text-dim">{compare.length === 1 ? 'Pick one more to compare' : 'Ready'}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setCompare([])}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {shown.length ? (
        <div className="grid grid-cols-3 gap-2">
          {shown.map((p) => (
            <button
              key={p.id}
              onClick={() => (compare.length ? setCompare((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id].slice(-2))) : setView(p))}
              className={cx('relative aspect-[3/4] rounded-2xl overflow-hidden border', compare.includes(p.id) ? 'border-acid ring-2 ring-acid' : 'border-line')}
            >
              <img src={p.dataUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
              <div className="absolute bottom-0 inset-x-0 p-1.5 bg-gradient-to-t from-black/80 to-transparent text-[10px] font-semibold text-left">
                {fmtDate(p.date)} · <span className="capitalize">{p.pose}</span>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <Card>
          <Empty icon="📸" title="No photos yet">
            The mirror lies less than the scale. A photo every 2–4 weeks shows changes you can’t see day to day.
          </Empty>
        </Card>
      )}
      {photos.length >= 2 && compare.length === 0 && (
        <Button block onClick={() => setCompare([photos[photos.length - 1].id])}>
          ↔ Compare two photos
        </Button>
      )}

      <Sheet open={pair.length === 2} onClose={() => setCompare([])} title="Before / after" full>
        {pair.length === 2 && (
          <div className="grid grid-cols-2 gap-2">
            {[...pair].sort((a, b) => a.date.localeCompare(b.date)).map((p) => (
              <div key={p.id}>
                <img src={p.dataUrl} alt="" className="w-full rounded-2xl" />
                <div className="text-center text-[13px] text-dim mt-1">{fmtDate(p.date, { day: 'numeric', month: 'short', year: '2-digit' })}</div>
              </div>
            ))}
          </div>
        )}
      </Sheet>

      <Sheet open={!!view} onClose={() => setView(null)} title={view ? fmtDate(view.date, { day: 'numeric', month: 'long', year: 'numeric' }) : ''} full>
        {view && (
          <div className="space-y-3">
            <img src={view.dataUrl} alt="" className="w-full rounded-2xl" />
            <Button
              variant="danger"
              block
              onClick={async () => {
                await remove('photos', view.id)
                setView(null)
              }}
            >
              Delete photo
            </Button>
          </div>
        )}
      </Sheet>
    </>
  )
}
