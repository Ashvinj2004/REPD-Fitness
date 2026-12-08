import { useRef, useState } from 'react'
import { aiAvailable, askRepd, rescale, type AiEstimate, type AiItem } from '../../lib/ai'
import { compressImage } from '../../lib/media'
import { Badge, Button, NumInput, cx, toast } from '../../ui/kit'

type Add = (e: { label: string; grams: number | null; kcal: number; protein: number; fat: number; carbs: number }) => Promise<void>

export function AskRepd({ onAddAll }: { onAddAll: (items: Parameters<Add>[0][]) => Promise<void> }) {
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<AiEstimate | null>(null)
  const [items, setItems] = useState<AiItem[]>([])
  const file = useRef<HTMLInputElement>(null)

  if (!aiAvailable)
    return (
      <div className="text-center py-10 px-4 text-dim text-[14px]">
        <div className="text-3xl mb-2">✨</div>
        Ask REPD turns on once the app is connected to Firebase (it uses Gemini’s free tier through it). Until then, use Search, Scan or Quick add.
      </div>
    )

  async function ask() {
    setBusy(true)
    setRes(null)
    try {
      const r = await askRepd({ text, imageDataUrl: photo })
      setRes(r)
      setItems(r.items)
      if (!r.items.length) toast(r.note || 'No food found — try describing it.')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const total = items.reduce((a, i) => ({ kcal: a.kcal + i.kcal, p: a.p + i.protein, c: a.c + i.carbs, f: a.f + i.fat }), { kcal: 0, p: 0, c: 0, f: 0 })

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-dim">Describe what you ate or snap the plate. Add grams if you weighed it, which makes it much more accurate.</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={'e.g. 2 rotis, 1 katori paneer butter masala, 150 g curd\nor: Yogabar chocolate protein oats 50 g with 200 ml milk'}
        className="w-full min-h-24 rounded-2xl bg-surface-2 border border-line p-3.5 text-[15px] outline-none focus:border-acid/60"
      />
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (f) setPhoto(await compressImage(f, 1024, 400_000))
          e.target.value = ''
        }}
      />
      {photo ? (
        <div className="relative">
          <img src={photo} alt="Meal" className="w-full max-h-56 object-cover rounded-2xl" />
          <button onClick={() => setPhoto(null)} className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white" aria-label="Remove photo">
            ✕
          </button>
        </div>
      ) : (
        <Button block onClick={() => file.current?.click()}>
          📷 Add a meal photo
        </Button>
      )}
      <Button variant="primary" size="lg" block disabled={busy || (!text.trim() && !photo)} onClick={ask}>
        {busy ? 'Thinking…' : '✨ Estimate calories'}
      </Button>

      {res && items.length > 0 && (
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim">Estimate</div>
            <Badge tone={res.confidence === 'high' ? 'acid' : res.confidence === 'medium' ? 'cyan' : 'warn'}>{res.confidence} confidence</Badge>
          </div>
          {items.map((it, i) => (
            <div key={i} className="rounded-2xl bg-surface border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium min-w-0 truncate">{it.name}</div>
                <button className="text-faint w-8 h-8" aria-label="Remove item" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>
                  ✕
                </button>
              </div>
              <div className="flex items-center gap-3 mt-1">
                <NumInput className="w-28" value={it.grams} suffix="g" onChange={(g) => g && setItems((xs) => xs.map((x, j) => (j === i ? rescale(x, g) : x)))} />
                <div className="text-[13px] text-dim num">
                  <b className="text-white">{it.kcal}</b> kcal · P {Math.round(it.protein)} · C {Math.round(it.carbs)} · F {Math.round(it.fat)}
                </div>
              </div>
            </div>
          ))}
          {res.note && <p className="text-[12px] text-faint px-1">{res.note}</p>}
          <Button
            variant="primary"
            size="lg"
            block
            onClick={() => onAddAll(items.map((it) => ({ label: `✨ ${it.name}`, grams: it.grams || null, kcal: it.kcal, protein: it.protein, fat: it.fat, carbs: it.carbs })))}
          >
            Add {items.length > 1 ? `all ${items.length} · ` : ''}
            {Math.round(total.kcal)} kcal
          </Button>
        </div>
      )}
      <p className={cx('text-[11px] text-faint px-1', res && 'pt-1')}>
        AI estimates can be off by 20–30%, especially oil and portion size, so weigh when you can. Uses Google Gemini’s free tier: your text or photo is sent to Google, which may use free-tier requests to improve its models. Don’t include anything personal.
      </p>
    </div>
  )
}
