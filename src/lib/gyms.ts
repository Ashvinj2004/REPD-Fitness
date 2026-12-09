import { kvGet, kvSet } from './db'

/**
 * "Gyms near me" — free, no API key: OpenStreetMap data via the Overpass API.
 * Only rounded coordinates (~100 m) are sent to search; the location isn't stored on any server.
 * Data © OpenStreetMap contributors (ODbL) — attribution is shown in the UI.
 */

export interface Gym {
  id: string
  name: string
  lat: number
  lon: number
  distanceKm: number
  address?: string
  hours?: string
  phone?: string
  website?: string
}

export function getPosition(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('Location isn’t available on this device.'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? 'Location permission was denied. Allow it in your phone’s settings to find gyms near you.' : 'Couldn’t get your location. Try again outdoors or with Wi-Fi on.')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60_000 },
    )
  })
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371
  const dLat = ((b.lat - a.lat) * Math.PI) / 180
  const dLon = ((b.lon - a.lon) * Math.PI) / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

interface OsmElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

export function parseGyms(elements: OsmElement[], from: { lat: number; lon: number }): Gym[] {
  const out: Gym[] = []
  const seen = new Set<string>()
  for (const e of elements) {
    const lat = e.lat ?? e.center?.lat
    const lon = e.lon ?? e.center?.lon
    if (lat == null || lon == null) continue
    const t = e.tags ?? {}
    const name = t.name || t['name:en'] || t.brand || 'Unnamed gym'
    const key = `${name.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}`
    if (seen.has(key)) continue
    seen.add(key)
    const address = [t['addr:housenumber'], t['addr:street'], t['addr:suburb'] || t['addr:city']].filter(Boolean).join(', ') || undefined
    out.push({ id: `${e.type}/${e.id}`, name, lat, lon, distanceKm: Math.round(distanceKm(from, { lat, lon }) * 10) / 10, address, hours: t.opening_hours, phone: t.phone || t['contact:phone'], website: t.website || t['contact:website'] })
  }
  return out.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 40)
}

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']

export async function findGyms(radiusKm = 5, known?: { lat: number; lon: number }): Promise<{ gyms: Gym[]; at: { lat: number; lon: number } }> {
  const pos = known ?? (await getPosition())
  // Round to ~100 m before sending anywhere.
  const at = { lat: Math.round(pos.lat * 1000) / 1000, lon: Math.round(pos.lon * 1000) / 1000 }
  const r = Math.round(radiusKm * 1000)
  const q = `[out:json][timeout:25];(nwr["leisure"="fitness_centre"](around:${r},${at.lat},${at.lon});nwr["amenity"="gym"](around:${r},${at.lat},${at.lon});nwr["leisure"="sports_centre"]["sport"~"fitness|weightlifting|crossfit"](around:${r},${at.lat},${at.lon}););out center tags 80;`
  // Public Overpass servers are often slow/busy: ask two at once and use whichever answers first.
  const ask = async (url: string) => {
    const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    if (!Array.isArray(data.elements)) throw new Error('bad response')
    return data
  }
  let data: { elements: OsmElement[] }
  try {
    data = await Promise.any(OVERPASS.map(ask))
  } catch {
    throw new Error('The gym map service is busy or offline right now. Try again in a minute.')
  }
  const gyms = parseGyms(data.elements ?? [], at)
  await kvSet('gyms.cache', { gyms, at, savedAt: Date.now() })
  return { gyms, at }
}

export const cachedGyms = () => kvGet<{ gyms: Gym[]; at: { lat: number; lon: number }; savedAt: number }>('gyms.cache')

export const directionsUrl = (g: Gym) => `https://www.google.com/maps/dir/?api=1&destination=${g.lat},${g.lon}`
