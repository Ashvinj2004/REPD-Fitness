import { useEffect, useRef, useState } from 'react'
import type { Scan } from '../../lib/db'
import { ymd } from '../../lib/dates'
import { readScanFile, type ScanStage } from '../../lib/media'
import { Button, Field, NumInput, inputCls, toast } from '../../ui/kit'

export type ScanDraft = Omit<Scan, 'id' | 'updatedAt'>

export const emptyScan = (weightKg?: number): ScanDraft => ({ date: ymd(), weightKg: weightKg ?? 0, bodyFatPct: null, fatMassKg: null, smmKg: null, visceral: null, bmr: null })

export function ScanForm({ value, onChange, autoUpload }: { value: ScanDraft; onChange: (s: ScanDraft) => void; autoUpload?: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<{ p: number; stage: ScanStage } | null>(null)
  const up = (c: Partial<ScanDraft>) => onChange({ ...value, ...c })

  useEffect(() => {
    if (autoUpload) file.current?.click()
  }, [autoUpload])

  async function handle(f: File) {
    const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    if (!pdf && !f.type.startsWith('image/')) return toast('Use a photo, screenshot or PDF of your report.')
    setProgress({ p: 0, stage: pdf ? 'pdf' : 'ocr' })
    try {
      const { fields, method } = await readScanFile(f, (p, stage) => setProgress({ p, stage }))
      const found = Object.entries(fields).filter(([, v]) => v != null)
      const src = method === 'pdf-text' ? 'PDF' : method === 'pdf-ocr' ? 'scanned PDF' : 'photo'
      if (!found.length) toast(`Couldn’t find numbers in that ${src} — enter them below.`)
      else toast(`Read ${found.length} values from your ${src} — double-check them ✓`)
      const next = { ...value }
      if (fields.weightKg) next.weightKg = fields.weightKg
      if (fields.bodyFatPct) next.bodyFatPct = fields.bodyFatPct
      if (fields.fatMassKg) next.fatMassKg = fields.fatMassKg
      if (fields.smmKg) next.smmKg = fields.smmKg
      if (fields.visceral) next.visceral = fields.visceral
      if (fields.bmr) next.bmr = fields.bmr
      if (fields.date && fields.date <= ymd()) next.date = fields.date
      // Fill in whichever of fat mass / % is missing
      if (next.weightKg && next.fatMassKg && !next.bodyFatPct) next.bodyFatPct = Math.round((next.fatMassKg / next.weightKg) * 1000) / 10
      if (next.weightKg && next.bodyFatPct && !next.fatMassKg) next.fatMassKg = Math.round(next.weightKg * next.bodyFatPct) / 100
      onChange(next)
    } catch (err) {
      console.error(err)
      toast(pdf ? 'Couldn’t open that PDF. Try a screenshot of it, or enter the numbers manually.' : 'Photo reading needs a connection the first time. Enter the numbers manually.')
    } finally {
      setProgress(null)
    }
  }

  return (
    <div className="space-y-3">
      <input ref={file} type="file" accept="image/*,application/pdf,.pdf" hidden onChange={(e) => {
        if (e.target.files?.[0]) handle(e.target.files[0])
        e.target.value = ''
      }} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => {
        if (e.target.files?.[0]) handle(e.target.files[0])
        e.target.value = ''
      }} />
      {progress ? (
        <Button block disabled>
          {progress.stage === 'pdf' ? 'Reading PDF…' : `Reading report… ${Math.round(progress.p * 100)}%`}
        </Button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => file.current?.click()}>📄 Upload file</Button>
          <Button onClick={() => camera.current?.click()}>📷 Take photo</Button>
        </div>
      )}
      <p className="text-[12px] text-faint px-1">Upload the PDF from your scan (InBody, ActiveX, smart-scale apps), a screenshot, or a photo of the printout. Reading happens on your phone — nothing is uploaded or stored. For photos, lay the sheet flat in good light.</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <input type="date" className={inputCls} value={value.date} onChange={(e) => up({ date: e.target.value })} />
        </Field>
        <Field label="Weight">
          <NumInput value={value.weightKg || null} onChange={(v) => up({ weightKg: v ?? 0 })} suffix="kg" />
        </Field>
        <Field label="Body fat">
          <NumInput value={value.bodyFatPct} onChange={(v) => up({ bodyFatPct: v, fatMassKg: v != null && value.weightKg ? Math.round(value.weightKg * v) / 100 : value.fatMassKg })} suffix="%" />
        </Field>
        <Field label="Fat mass">
          <NumInput value={value.fatMassKg} onChange={(v) => up({ fatMassKg: v })} suffix="kg" />
        </Field>
        <Field label="Skeletal muscle">
          <NumInput value={value.smmKg} onChange={(v) => up({ smmKg: v })} suffix="kg" />
        </Field>
        <Field label="Visceral fat">
          <NumInput value={value.visceral} onChange={(v) => up({ visceral: v })} suffix="lvl" />
        </Field>
        <Field label="BMR (if shown)">
          <NumInput value={value.bmr} onChange={(v) => up({ bmr: v })} suffix="kcal" />
        </Field>
      </div>
    </div>
  )
}
