import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import type { FoodEntry, Meal, SavedFood } from '../../lib/db'
import { alive, db, patch, remove, save } from '../../lib/db'
import { BUILTIN_FOODS, lookupBarcode, scale, searchOpenFoodFacts, type FoodItem } from '../../lib/foods'
import { Scanner } from './Scanner'
import { AskRepd } from './AskRepd'
import { Button, Field, NumInput, Segmented, Sheet, cx, inputCls, toast } from '../../ui/kit'

type Tab = 'search' | 'ask' | 'mine' | 'quick'

export function AddFoodSheet({ meal, date, onClose }: { meal: Meal; date: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('search')
  const [picked, setPicked] = useState<FoodItem | null>(null)
  const [scanning, setScanning] = useState(false)
  const [looking, setLooking] = useState(false)
  const [labelFor, setLabelFor] = useState<{ barcode: string | null; name?: string } | null>(null)
  const mine = useLiveQuery(async () => alive(await db.savedFoods.toArray()).sort((a, b) => b.uses - a.uses), [], []) ?? []

  async function add(e: Omit<FoodEntry, 'id' | 'updatedAt' | 'date' | 'meal' | 'at'>) {
    await save<FoodEntry>('foods', { ...e, date, meal, at: Date.now() })
    toast(`Added ${e.label} ✓`)
    onClose()
  }

  async function addSaved(f: SavedFood) {
    await patch<SavedFood>('savedFoods', f.id, { uses: f.uses + 1 })
    await add({ label: f.label, grams: f.servingG, kcal: f.kcal, protein: f.protein, fat: f.fat, carbs: f.carbs })
  }

  async function onBarcode(code: string) {
    setScanning(false)
    setLooking(true)
    try {
      const own = mine.find((f) => f.barcode === code)
      if (own) return setPicked(savedToItem(own))
      const r = await lookupBarcode(code)
      if (r.status === 'found') setPicked(r.item)
      else {
        toast(r.status === 'no-nutrition' ? 'Found the product, but it has no nutrition info yet' : 'Not in the database yet')
        setLabelFor({ barcode: code, name: r.status === 'no-nutrition' ? r.name : undefined })
      }
    } catch {
      toast('No connection — add it from the label instead')
      setLabelFor({ barcode: code })
    } finally {
      setLooking(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={scanning ? 'Scan barcode' : labelFor ? 'Add from label' : 'Add food'} full>
      {scanning ? (
        <Scanner onCode={onBarcode} onClose={() => setScanning(false)} />
      ) : looking ? (
        <div className="py-16 text-center text-dim">Looking up barcode…</div>
      ) : labelFor ? (
        <LabelForm
          barcode={labelFor.barcode}
          initialName={labelFor.name}
          onBack={() => setLabelFor(null)}
          onSaved={(f) => {
            setLabelFor(null)
            setPicked(savedToItem(f))
          }}
        />
      ) : picked ? (
        <PortionPicker item={picked} onBack={() => setPicked(null)} onAdd={add} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 mb-3">
            <Button variant="primary" onClick={() => setScanning(true)}>
              ▥ Scan barcode
            </Button>
            <Button onClick={() => setLabelFor({ barcode: null })}>+ From label</Button>
          </div>
          <Segmented value={tab} onChange={setTab} options={[{ value: 'search', label: 'Search' }, { value: 'ask', label: '✨ Ask' }, { value: 'mine', label: 'Mine' }, { value: 'quick', label: 'Quick' }]} />
          <div className="mt-4">
            {tab === 'search' && <SearchTab onPick={setPicked} mine={mine} onPickSaved={addSaved} onMissing={(name) => setLabelFor({ barcode: null, name })} />}
            {tab === 'ask' && (
              <AskRepd
                onAddAll={async (items) => {
                  const at = Date.now()
                  for (const [i, it] of items.entries()) await save<FoodEntry>('foods', { ...it, date, meal, at: at + i })
                  toast(`Added ${items.length} item${items.length === 1 ? '' : 's'} ✓`)
                  onClose()
                }}
              />
            )}
            {tab === 'mine' && <MineTab mine={mine} onPick={addSaved} />}
            {tab === 'quick' && <QuickTab onAdd={add} />}
          </div>
        </>
      )}
    </Sheet>
  )
}

function SearchTab({ onPick, mine, onPickSaved, onMissing }: { onPick: (f: FoodItem) => void; mine: SavedFood[]; onPickSaved: (f: SavedFood) => void; onMissing: (name: string) => void }) {
  const [q, setQ] = useState('')
  const [online, setOnline] = useState<FoodItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  const s = q.trim().toLowerCase()
  const local = s ? BUILTIN_FOODS.filter((f) => f.name.toLowerCase().includes(s)) : BUILTIN_FOODS.slice(0, 14)
  const saved = s ? mine.filter((f) => f.label.toLowerCase().includes(s)) : []

  useEffect(() => {
    setOnline(null)
    if (s.length < 3 || !navigator.onLine) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      setLoading(true)
      searchOpenFoodFacts(s, ctrl.signal)
        .then(setOnline)
        .catch(() => {})
        .finally(() => setLoading(false))
    }, 450)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [s])

  return (
    <div className="space-y-4">
      <input autoFocus className={inputCls} placeholder="Search foods — e.g. chicken, roti, whey" value={q} onChange={(e) => setQ(e.target.value)} />
      {saved.length > 0 && (
        <List title="My foods">
          {saved.map((f) => (
            <Row key={f.id} title={f.label} sub={`${f.kcal} kcal · P ${Math.round(f.protein)}${f.servingG ? ` / ${f.servingG} g` : ''}`} onClick={() => onPickSaved(f)} />
          ))}
        </List>
      )}
      <List title={s ? 'Common foods' : 'Popular'}>
        {local.map((f) => (
          <Row key={f.name} title={f.name} sub={`${f.per100.kcal} kcal · P ${f.per100.protein} / 100 g`} onClick={() => onPick(f)} />
        ))}
        {!local.length && <div className="px-4 py-3 text-dim text-[14px]">No matches in the built-in list.</div>}
      </List>
      {s.length >= 3 && (
        <List title={loading ? 'Searching Open Food Facts…' : 'Packaged foods (Open Food Facts)'}>
          {!navigator.onLine && <div className="px-4 py-3 text-dim text-[14px]">Offline — use Quick add or My foods.</div>}
          {online?.map((f, i) => <Row key={i} title={f.name} image={f.image} sub={`${f.brand ? f.brand + ' · ' : ''}${f.per100.kcal} kcal · P ${f.per100.protein} / 100 g`} onClick={() => onPick(f)} />)}
          {online && !online.length && <div className="px-4 py-3 text-dim text-[14px]">Nothing found.</div>}
          {online && (
            <button onClick={() => onMissing(q.trim())} className="w-full text-left px-4 py-3 text-acid text-[14px] font-medium">
              Can’t find it? Add “{q.trim()}” from the label →
            </button>
          )}
        </List>
      )}
    </div>
  )
}

function PortionPicker({ item, onBack, onAdd }: { item: FoodItem; onBack: () => void; onAdd: (e: Omit<FoodEntry, 'id' | 'updatedAt' | 'date' | 'meal' | 'at'>) => void }) {
  const [g, setG] = useState<number | null>(item.serving ?? 100)
  const [saveIt, setSaveIt] = useState(false)
  const v = scale(item, g ?? 0)
  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-dim text-[14px]">
        ← Back
      </button>
      <div>
        <div className="font-display text-[22px] font-bold">{item.name}</div>
        {item.brand && <div className="text-dim text-[13px]">{item.brand}</div>}
      </div>
      <Field label="Amount" hint={item.servingLabel ? (item.servingLabel.includes(`${item.serving}`) ? item.servingLabel : `${item.servingLabel} ≈ ${item.serving} g`) : undefined}>
        <NumInput value={g} onChange={setG} suffix="g" autoFocus />
      </Field>
      <div className="flex gap-2 flex-wrap">
        {[item.serving, 50, 100, 150, 200].filter((x, i, a): x is number => !!x && a.indexOf(x) === i).map((x) => (
          <button key={x} onClick={() => setG(x)} className={cx('h-10 px-4 rounded-full border text-[14px]', g === x ? 'bg-white text-black' : 'border-line text-dim')}>
            {x} g
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ['kcal', v.kcal],
          ['Protein', v.protein],
          ['Carbs', v.carbs],
          ['Fat', v.fat],
        ].map(([l, n]) => (
          <div key={l} className="rounded-2xl bg-surface-2 py-3">
            <div className="num text-[20px] font-bold">{Math.round(n as number)}</div>
            <div className="text-[11px] text-dim">{l}</div>
          </div>
        ))}
      </div>
      <label className="flex items-center gap-3 text-[14px] text-dim">
        <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="w-5 h-5 accent-[#c8ff3e]" />
        Save this portion to My foods
      </label>
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!g}
        onClick={async () => {
          if (saveIt) await save<SavedFood>('savedFoods', { label: `${item.name} (${g} g)`, servingG: g, ...v, uses: 1 })
          onAdd({ label: item.name, grams: g, ...v })
        }}
      >
        Add {v.kcal} kcal
      </Button>
    </div>
  )
}

function QuickTab({ onAdd }: { onAdd: (e: Omit<FoodEntry, 'id' | 'updatedAt' | 'date' | 'meal' | 'at'>) => void }) {
  const [label, setLabel] = useState('')
  const [kcal, setKcal] = useState<number | null>(null)
  const [p, setP] = useState<number | null>(null)
  const [f, setF] = useState<number | null>(null)
  const [c, setC] = useState<number | null>(null)
  const [saveIt, setSaveIt] = useState(true)
  const estKcal = Math.round((p ?? 0) * 4 + (c ?? 0) * 4 + (f ?? 0) * 9)
  const finalKcal = kcal ?? estKcal
  return (
    <div className="space-y-3">
      <Field label="Label (optional)">
        <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Mess lunch, protein bar" />
      </Field>
      <Field label="Calories" hint={kcal == null && estKcal ? `Calculated from macros: ${estKcal} kcal` : undefined}>
        <NumInput value={kcal} onChange={setKcal} suffix="kcal" placeholder={estKcal ? String(estKcal) : '0'} />
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Protein">
          <NumInput value={p} onChange={setP} suffix="g" />
        </Field>
        <Field label="Carbs">
          <NumInput value={c} onChange={setC} suffix="g" />
        </Field>
        <Field label="Fat">
          <NumInput value={f} onChange={setF} suffix="g" />
        </Field>
      </div>
      <label className="flex items-center gap-3 text-[14px] text-dim">
        <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="w-5 h-5 accent-[#c8ff3e]" />
        Save as a quick-add food
      </label>
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!finalKcal}
        onClick={async () => {
          const row = { label: label.trim() || 'Quick add', kcal: finalKcal, protein: p ?? 0, fat: f ?? 0, carbs: c ?? 0 }
          if (saveIt && label.trim()) await save<SavedFood>('savedFoods', { ...row, servingG: null, uses: 1 })
          onAdd({ ...row, grams: null })
        }}
      >
        Add
      </Button>
    </div>
  )
}

function MineTab({ mine, onPick }: { mine: SavedFood[]; onPick: (f: SavedFood) => void }) {
  if (!mine.length) return <p className="text-dim text-[14px] text-center py-8">Foods you save from Search or Quick add show up here for one-tap logging.</p>
  return (
    <List title="Tap to add · ✕ to delete">
      {mine.map((f) => (
        <div key={f.id} className="flex items-center border-b border-line last:border-0">
          <button className="flex-1 text-left px-4 py-3 active:bg-surface-2" onClick={() => onPick(f)}>
            <div className="font-medium">{f.label}</div>
            <div className="text-[12px] text-dim num">
              {f.kcal} kcal · P {f.protein} · C {f.carbs} · F {f.fat}
            </div>
          </button>
          <button className="w-12 h-12 text-faint" onClick={() => remove('savedFoods', f.id)} aria-label="Delete saved food">
            ✕
          </button>
        </div>
      ))}
    </List>
  )
}

function List({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-dim mb-1.5 px-1">{title}</div>
      <div className="rounded-2xl border border-line bg-surface overflow-hidden">{children}</div>
    </div>
  )
}

function Row({ title, sub, onClick, image }: { title: string; sub: string; onClick: () => void; image?: string }) {
  return (
    <button onClick={onClick} className="w-full text-left px-4 py-3 border-b border-line last:border-0 active:bg-surface-2 flex items-center gap-3">
      {image && <img src={image} alt="" loading="lazy" className="w-10 h-10 rounded-xl object-cover bg-white shrink-0" />}
      <div className="min-w-0">
        <div className="font-medium truncate">{title}</div>
        <div className="text-[12px] text-dim num truncate">{sub}</div>
      </div>
    </button>
  )
}

/** A saved food as a per-100 g item so you can weigh any amount (food scale friendly). */
function savedToItem(f: SavedFood): FoodItem {
  const g = f.servingG ?? 100
  const k = 100 / g
  return {
    name: f.label,
    per100: { kcal: Math.round(f.kcal * k), protein: Math.round(f.protein * k * 10) / 10, fat: Math.round(f.fat * k * 10) / 10, carbs: Math.round(f.carbs * k * 10) / 10 },
    serving: f.servingG ?? undefined,
    servingLabel: f.servingG ? `1 serving` : undefined,
    barcode: f.barcode ?? undefined,
    source: 'mine',
  }
}

/** Packaged food that isn't in the database: copy the nutrition table from the pack (per 100 g). */
function LabelForm({ barcode, initialName, onBack, onSaved }: { barcode: string | null; initialName?: string; onBack: () => void; onSaved: (f: SavedFood) => void }) {
  const [name, setName] = useState(initialName ?? '')
  const [kcal, setKcal] = useState<number | null>(null)
  const [p, setP] = useState<number | null>(null)
  const [c, setC] = useState<number | null>(null)
  const [f, setF] = useState<number | null>(null)
  const [serving, setServing] = useState<number | null>(null)
  const est = Math.round((p ?? 0) * 4 + (c ?? 0) * 4 + (f ?? 0) * 9)
  return (
    <div className="space-y-3">
      <button onClick={onBack} className="text-dim text-[14px]">
        ← Back
      </button>
      <p className="text-[13px] text-dim">Copy the <b className="text-white">“per 100 g”</b> column from the nutrition table on the pack.{barcode ? ' Next time you scan this barcode, it’ll come straight up.' : ''}</p>
      <Field label="Name & brand">
        <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Yogabar Chocolate Protein Oats" autoFocus={!initialName} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Energy per 100 g" hint={kcal == null && est ? `From macros: ${est}` : undefined}>
          <NumInput value={kcal} onChange={setKcal} suffix="kcal" />
        </Field>
        <Field label="Serving size (optional)">
          <NumInput value={serving} onChange={setServing} suffix="g" />
        </Field>
        <Field label="Protein /100 g">
          <NumInput value={p} onChange={setP} suffix="g" />
        </Field>
        <Field label="Carbs /100 g">
          <NumInput value={c} onChange={setC} suffix="g" />
        </Field>
        <Field label="Fat /100 g">
          <NumInput value={f} onChange={setF} suffix="g" />
        </Field>
      </div>
      {barcode && <div className="text-[12px] text-faint num">Barcode {barcode}</div>}
      <Button
        variant="primary"
        size="lg"
        block
        disabled={!name.trim() || !(kcal ?? est)}
        onClick={async () => {
          const per100 = { kcal: kcal ?? est, protein: p ?? 0, fat: f ?? 0, carbs: c ?? 0 }
          const row = await save<SavedFood>('savedFoods', { label: name.trim(), uses: 0, barcode, ...(serving ? scaleRow(per100, serving) : { servingG: 100, ...per100 }) })
          toast('Saved to My foods ✓')
          onSaved(row)
        }}
      >
        Save & choose amount
      </Button>
    </div>
  )
}

const r1 = (n: number) => Math.round(n * 10) / 10
const scaleRow = (r: { kcal: number; protein: number; fat: number; carbs: number }, g: number) => {
  const k = g / 100
  return { servingG: g, kcal: Math.round(r.kcal * k), protein: r1(r.protein * k), fat: r1(r.fat * k), carbs: r1(r.carbs * k) }
}
