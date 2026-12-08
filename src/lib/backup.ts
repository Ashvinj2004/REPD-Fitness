import { db, pushRow, SYNCED_TABLES, type Synced } from './db'
import { ymd } from './dates'

/** JSON backup of every synced table (photos included). */
export async function exportJson(): Promise<void> {
  const data: Record<string, unknown[]> = {}
  for (const t of SYNCED_TABLES) data[t] = await db[t].toArray()
  const blob = new Blob([JSON.stringify({ app: 'repd', version: 1, exportedAt: new Date().toISOString(), data }, null, 1)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `repd-backup-${ymd()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Merge a backup in: newer rows (by updatedAt) win. Returns number of rows written. */
export async function importJson(file: File): Promise<number> {
  const parsed = JSON.parse(await file.text())
  if (parsed?.app !== 'repd' || !parsed.data) throw new Error('That doesn’t look like a REPD backup file.')
  let n = 0
  for (const t of SYNCED_TABLES) {
    const rows = (parsed.data[t] ?? []) as Synced[]
    const table = db[t] as unknown as import('dexie').Table<Synced, string>
    for (const r of rows) {
      if (!r?.id) continue
      const cur = await table.get(r.id)
      if (!cur || (r.updatedAt ?? 0) >= cur.updatedAt) {
        const row = { ...r, updatedAt: Date.now() }
        await table.put(row)
        pushRow(t, row)
        n++
      }
    }
  }
  return n
}
