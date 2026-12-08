import { useEffect, useRef, useState } from 'react'

/**
 * Camera barcode scanner. Uses the browser's built-in BarcodeDetector when available (Chrome/Android),
 * otherwise ZXing (works in Safari / iOS and inside the native app's web view).
 */
export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)

  useEffect(() => {
    let stop = () => {}
    let cancelled = false
    const hit = (code: string) => {
      if (done.current) return
      done.current = true
      if ('vibrate' in navigator) navigator.vibrate(40)
      onCode(code)
    }

    ;(async () => {
      try {
        const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } }).BarcodeDetector
        if (Detector) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
          if (cancelled) return stream.getTracks().forEach((t) => t.stop())
          video.current!.srcObject = stream
          await video.current!.play()
          const det = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] })
          let raf = 0
          const loop = async () => {
            if (cancelled || done.current) return
            try {
              const r = await det.detect(video.current!)
              if (r[0]?.rawValue) return hit(r[0].rawValue)
            } catch {
              /* frame not ready */
            }
            raf = requestAnimationFrame(loop)
          }
          loop()
          stop = () => {
            cancelAnimationFrame(raf)
            stream.getTracks().forEach((t) => t.stop())
          }
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const reader = new BrowserMultiFormatReader()
          const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (res) => res && hit(res.getText()))
          if (cancelled) controls.stop()
          stop = () => controls.stop()
        }
      } catch (e) {
        const name = (e as Error).name
        setError(name === 'NotAllowedError' ? 'Camera permission was denied. Allow camera access in your phone’s settings, or type the barcode number below.' : 'Couldn’t start the camera. You can type the barcode number below.')
      }
    })()

    return () => {
      cancelled = true
      stop()
    }
  }, [onCode])

  return (
    <div className="space-y-3">
      <div className="relative aspect-[3/4] rounded-3xl overflow-hidden bg-black border border-line">
        <video ref={video} className="w-full h-full object-cover" playsInline muted />
        {!error && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[78%] h-32 rounded-2xl border-2 border-acid/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]" />
          </div>
        )}
        {error && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[14px] text-dim">{error}</div>}
      </div>
      <p className="text-[12px] text-faint text-center">Point at the barcode on the pack. It scans automatically.</p>
      <ManualCode onCode={onCode} />
      <button onClick={onClose} className="w-full text-dim text-[14px] py-2">
        Cancel
      </button>
    </div>
  )
}

function ManualCode({ onCode }: { onCode: (c: string) => void }) {
  const [v, setV] = useState('')
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (v.trim().length >= 6) onCode(v.trim())
      }}
    >
      <input inputMode="numeric" value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} placeholder="Or type the barcode number" className="flex-1 h-12 px-4 rounded-2xl bg-surface-2 border border-line text-[16px] outline-none focus:border-acid/60" />
      <button className="h-12 px-4 rounded-2xl bg-surface-2 border border-line font-semibold whitespace-nowrap disabled:opacity-40" disabled={v.length < 6}>
        Look up
      </button>
    </form>
  )
}
