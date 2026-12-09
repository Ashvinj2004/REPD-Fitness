/** Resize + compress an image to a JPEG data URL small enough to sync (Firestore docs max 1 MB). */
export async function compressImage(file: File, maxSide = 960, maxBytes = 200_000): Promise<string> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h)
  let q = 0.8
  let url = canvas.toDataURL('image/jpeg', q)
  while (url.length * 0.75 > maxBytes && q > 0.35) {
    q -= 0.1
    url = canvas.toDataURL('image/jpeg', q)
  }
  return url
}

export interface ScanFields {
  weightKg?: number
  bodyFatPct?: number
  fatMassKg?: number
  smmKg?: number
  visceral?: number
  bmr?: number
  /** report date, YYYY-MM-DD */
  date?: string
}

export type ScanStage = 'pdf' | 'ocr'

export interface ScanReadResult {
  fields: ScanFields
  text: string
  method: 'pdf-text' | 'pdf-ocr' | 'image-ocr'
}

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

/**
 * Read a body-composition report from a photo/screenshot OR a PDF (e.g. the InBody app / gym email export).
 * - PDFs with a text layer: text is extracted directly with pdf.js — fast, exact, works offline.
 * - Scanned PDFs (no text layer): page 1 is rendered and OCR'd like a photo.
 * - Images: on-device OCR with tesseract.js (language data downloads once, ~10 MB).
 * Nothing is uploaded. Values are always shown to the user to confirm before saving.
 */
export async function readScanFile(file: File, onProgress?: (p: number, stage: ScanStage) => void): Promise<ScanReadResult> {
  if (isPdf(file)) {
    onProgress?.(0, 'pdf')
    const pdf = await openPdf(file)
    try {
      const text = await pdf.text()
      const fields = parseScanText(text)
      if (Object.values(fields).filter((v) => v != null).length >= 2) return { fields, text, method: 'pdf-text' }
      // No usable text layer (scanned PDF) → OCR the rendered first page
      const ocrText = await ocr(await pdf.renderFirstPage(), (p) => onProgress?.(p, 'ocr'))
      return { fields: parseScanText(ocrText), text: ocrText, method: 'pdf-ocr' }
    } finally {
      await pdf.destroy()
    }
  }
  const text = await ocr(file, (p) => onProgress?.(p, 'ocr'))
  return { fields: parseScanText(text), text, method: 'image-ocr' }
}

async function ocr(image: Blob, onProgress?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js')
  // cacheMethod 'none': scans happen every 6–8 weeks, so re-download the ~10 MB language data
  // when needed instead of keeping it on the phone permanently.
  const worker = await createWorker('eng', 1, { cacheMethod: 'none', logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && onProgress?.(m.progress) })
  try {
    const { data } = await worker.recognize(image)
    return data.text
  } finally {
    await worker.terminate()
  }
}

/** Opens a PDF with pdf.js (lazy-loaded). Text is rebuilt into lines from item positions so "Label  value" stays together. */
async function openPdf(file: File) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  return {
    async text(): Promise<string> {
      const lines: string[] = []
      for (let i = 1; i <= Math.min(3, doc.numPages); i++) {
        const content = await (await doc.getPage(i)).getTextContent()
        const items = (content.items as { str?: string; transform: number[] }[]).filter((it) => it.str?.trim())
        items.sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4])
        let cur: typeof items = []
        const flush = () => {
          if (cur.length) lines.push(cur.sort((a, b) => a.transform[4] - b.transform[4]).map((x) => x.str!.trim()).join(' '))
          cur = []
        }
        for (const it of items) {
          if (cur.length && Math.abs(cur[0].transform[5] - it.transform[5]) > 3) flush()
          cur.push(it)
        }
        flush()
      }
      return lines.join('\n')
    },
    async renderFirstPage(): Promise<Blob> {
      const page = await doc.getPage(1)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise
      return new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'))
    },
    destroy: () => task.destroy(),
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Pulls body-composition values out of report text (PDF text layer or OCR).
 * Tested against InBody-style sheets and ActiveX/BodyPro "Body Composition Analysis Report" layouts.
 * Two-column reports interleave text when read, so we:
 *  - match many label variants (Skeletal Muscle [Mass], [Body] Fat Mass, PBF / Body Fat Rate / Percent Body Fat…)
 *  - take the FIRST occurrence (the summary table comes before the charts)
 *  - read visceral fat as the first standalone whole number after its label
 *  - prefer body-fat % computed from fat mass ÷ weight, and reject a label match that disagrees with it
 */
export function parseScanText(raw: string): ScanFields {
  const text = raw.replace(/[|]/g, ' ').replace(/(\d),(\d)(?!\d{2})/g, '$1.$2')
  const grab = (res: RegExp[], min: number, max: number): number | undefined => {
    for (const re of res) {
      const m = text.match(re)
      if (m) {
        const v = parseFloat(m[1])
        if (v >= min && v <= max) return v
      }
    }
    return undefined
  }
  const R = String.raw
  const dec = R`(\d{1,3}\.\d{1,2})`
  const int4 = R`(\d{3,4})`
  // label, then up to `gap` non-digit chars on the same line, then the number
  const re = (label: string, gap = 40, num = dec) => new RegExp(label + R`[^\d\n]{0,` + gap + '}' + num, 'i')

  // Body weight only — not "Recommended/Target/Ideal Weight", "Weight Control", "Water Weight",
  // "Fat-free body weight" etc., which some reports (ActiveX) print near the real value.
  const weightKg = grab([re(R`(?<!(?:target|recommended|ideal|standard|goal|water|lean|free|body)\s*)\bweight\b(?!\s*(?:control|\(kg\)\s*\())`, 30)], 25, 250)
  const smmKg = grab([re(R`skeletal\s*muscle(?:\s*mass)?`), re(R`\bSMM\b`, 20)], 10, 70)
  const fatMassKg = grab([re(R`(?:body\s*)?fat\s*mass`), re(R`\bBFM\b`, 20)], 1, 150)
  const bmr = grab([re(R`basal\s*metabolic\s*rate`, 30, int4), re(R`\bBMR\b`, 20, int4)], 800, 4000)

  let bodyFatPct = grab([re(R`percent\s*body\s*fat`), re(R`\bPBF\b`, 30), re(R`body\s*fat\s*(?:%|percentage|rate)`, 20)], 2, 70)
  if (weightKg && fatMassKg) {
    const computed = Math.round((fatMassKg / weightKg) * 1000) / 10
    if (bodyFatPct == null || Math.abs(bodyFatPct - computed) > 1.5) bodyFatPct = computed
  }

  let visceral: number | undefined
  const vm = text.match(/visceral\s*fat\s*(?:level|area|grade|rating)?/i)
  if (vm) {
    const after = text.slice(vm.index! + vm[0].length, vm.index! + vm[0].length + 90)
    const tok = after.match(/(?<![\d.\-(~])\b(\d{1,2})\b(?![\d.\-)~%])/)
    if (tok && +tok[1] >= 1 && +tok[1] <= 30) visceral = +tok[1]
  }

  return { weightKg, smmKg, fatMassKg, bodyFatPct, visceral, bmr, date: parseReportDate(text) }
}

function parseReportDate(text: string): string | undefined {
  const pad = (n: number) => String(n).padStart(2, '0')
  const ok = (y: number, m: number, d: number) => y > 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31
  let m = text.match(/date[^a-z0-9]{0,5}([a-z]{3,9})\.?\s*(\d{1,2}),?\s*(\d{4})/i)
  if (m) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1
    if (mo && ok(+m[3], mo, +m[2])) return `${m[3]}-${pad(mo)}-${pad(+m[2])}`
  }
  m = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m && ok(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`
  m = text.match(/date[^0-9]{0,5}(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/i) // dd/mm/yyyy (common outside the US)
  if (m && ok(+m[3], +m[2], +m[1])) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`
  return undefined
}
