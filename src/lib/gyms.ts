import { doc, getDoc, setDoc } from 'firebase/firestore'
import { geohashForLocation } from 'geofire-common'
import { cloudHandles } from './cloud'
import { kvGet, kvSet } from './db'

/**
 * "Gyms near me": free, no API key. OpenStreetMap data via Photon, Nominatim and Overpass (asked in parallel).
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

export interface OsmElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

export function parseGyms(elements: OsmElement[], from: { lat: number; lon: number }, max = 40): Gym[] {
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
  return out.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, max)
}

// ───────── sources (all free, no key; any of them can be down, so we ask them all at once) ─────────

const NOT_A_GYM_KEYS = new Set(['highway', 'place', 'railway', 'boundary', 'public_transport', 'landuse', 'natural', 'waterway'])
const GYM_VALUES = new Set(['fitness_centre', 'gym', 'sports_centre'])
const GYM_NAME = /\b(gym|gymnasium|fitness|fitnes|crossfit|workout|health ?club|body ?build|muscle|iron|power ?house|strength)\b/i

/** Keep real gyms: tagged as one, or a named place whose name says gym/fitness (many Indian gyms are mapped as plain buildings). */
export function looksLikeGym(name: string | undefined, key?: string, value?: string): boolean {
  if (!name || /gymkhana/i.test(name)) return false
  if (key && NOT_A_GYM_KEYS.has(key)) return false
  if (value === 'playground' || value === 'fitness_station') return false
  return (!!value && GYM_VALUES.has(value)) || GYM_NAME.test(name)
}

const OSM_TYPE: Record<string, string> = { N: 'node', W: 'way', R: 'relation', node: 'node', way: 'way', relation: 'relation' }

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: { name?: string; osm_type?: string; osm_id?: number; osm_key?: string; osm_value?: string; housenumber?: string; street?: string; district?: string; locality?: string; city?: string }
}
export function photonToElements(features: PhotonFeature[]): OsmElement[] {
  return features
    .filter((f) => looksLikeGym(f.properties.name, f.properties.osm_key, f.properties.osm_value))
    .map((f) => {
      const p = f.properties
      return { type: OSM_TYPE[p.osm_type ?? 'N'] ?? 'node', id: p.osm_id ?? 0, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], tags: { name: p.name!, 'addr:housenumber': p.housenumber ?? '', 'addr:street': p.street ?? '', 'addr:suburb': p.district || p.locality || p.city || '' } }
    })
}

interface NominatimPlace {
  lat: string
  lon: string
  name?: string
  category?: string
  type?: string
  osm_type?: string
  osm_id?: number
  address?: Record<string, string>
}
export function nominatimToElements(places: NominatimPlace[]): OsmElement[] {
  return places
    .filter((p) => looksLikeGym(p.name, p.category, p.type))
    .map((p) => ({ type: OSM_TYPE[p.osm_type ?? 'node'] ?? 'node', id: p.osm_id ?? 0, lat: +p.lat, lon: +p.lon, tags: { name: p.name!, 'addr:street': p.address?.road ?? '', 'addr:suburb': p.address?.suburb || p.address?.city || '' } }))
}

const json = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

function bbox(at: { lat: number; lon: number }, km: number) {
  const dLat = km / 111
  const dLon = km / (111 * Math.cos((at.lat * Math.PI) / 180))
  return { w: at.lon - dLon, s: at.lat - dLat, e: at.lon + dLon, n: at.lat + dLat }
}

async function fromPhoton(at: { lat: number; lon: number }, km: number): Promise<OsmElement[]> {
  const b = bbox(at, km)
  const box = `${b.w.toFixed(4)},${b.s.toFixed(4)},${b.e.toFixed(4)},${b.n.toFixed(4)}`
  const urls = [`q=fitness&bbox=${box}&limit=50`, `q=gym&bbox=${box}&limit=50&osm_tag=leisure:fitness_centre`, `q=gym&bbox=${box}&limit=50`].map((q) => `https://photon.komoot.io/api/?${q}`)
  const res = await Promise.allSettled(urls.map((u) => json(u)))
  const ok = res.filter((r): r is PromiseFulfilledResult<{ features: PhotonFeature[] }> => r.status === 'fulfilled')
  if (!ok.length) throw new Error('photon down')
  return ok.flatMap((r) => photonToElements(r.value.features ?? []))
}

/**
 * Nominatim matches words in names, and most Indian gyms are called "… Fitness" rather than "… Gym",
 * so search several words. Its usage policy allows ~1 request/second, so they run one after another.
 */
export const NOMINATIM_WORDS = ['fitness', 'gym', '[fitness_centre]', 'crossfit']
async function fromNominatim(at: { lat: number; lon: number }, km: number): Promise<OsmElement[]> {
  const b = bbox(at, km)
  const vb = `${b.w.toFixed(4)},${b.n.toFixed(4)},${b.e.toFixed(4)},${b.s.toFixed(4)}`
  const out: OsmElement[] = []
  let ok = 0
  for (const [i, q] of NOMINATIM_WORDS.entries()) {
    if (i) await new Promise((r) => setTimeout(r, 1050))
    try {
      const data = await json(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&addressdetails=1&limit=50&bounded=1&viewbox=${vb}`)
      out.push(...nominatimToElements(data as NominatimPlace[]))
      ok++
    } catch {
      /* try the next word */
    }
  }
  if (!ok) throw new Error('nominatim down')
  return out
}

async function fromOverpass(at: { lat: number; lon: number }, km: number): Promise<OsmElement[]> {
  const r = Math.round(km * 1000)
  const a = `(around:${r},${at.lat},${at.lon})`
  const q = `[out:json][timeout:10];(nwr["leisure"="fitness_centre"]${a};nwr["amenity"="gym"]${a};nwr["name"~"gym|fitness",i]["highway"!~"."]${a};);out center tags 100;`
  const data = await Promise.any(['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'].map((u) => json(u, { method: 'POST', body: new URLSearchParams({ data: q }) })))
  if (!Array.isArray(data.elements)) throw new Error('bad response')
  return (data.elements as OsmElement[]).filter((e) => looksLikeGym(e.tags?.name, undefined, e.tags?.leisure ?? e.tags?.amenity))
}

/** Same gym from two sources (or a node + building outline): same-ish name within ~150 m. */
export function mergeGyms(gyms: Gym[]): Gym[] {
  const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, '')
  const out: Gym[] = []
  for (const g of gyms) {
    const dup = out.find((o) => norm(o.name) === norm(g.name) && distanceKm(o, g) < 0.15)
    if (dup) {
      dup.address ||= g.address
      dup.hours ||= g.hours
      dup.phone ||= g.phone
    } else out.push({ ...g })
  }
  return out
}

// Shared cache: once anyone searched an area, everyone nearby gets it instantly (even if the map services are down).
const AREA_TTL = 14 * 86400_000

async function readArea(key: string): Promise<Gym[] | null> {
  const h = cloudHandles()
  if (!h) return null
  try {
    const s = await getDoc(doc(h.fs, 'gymAreas', key))
    const d = s.data() as { gyms: Gym[]; savedAt: number } | undefined
    return d && Date.now() - d.savedAt < AREA_TTL ? d.gyms : null
  } catch {
    return null
  }
}
function writeArea(key: string, gyms: Gym[]) {
  const h = cloudHandles()
  if (!h || !gyms.length) return
  setDoc(doc(h.fs, 'gymAreas', key), { gyms: gyms.slice(0, 60).map(({ distanceKm: _d, ...g }) => ({ ...g, address: g.address ?? null, hours: g.hours ?? null, phone: g.phone ?? null, website: g.website ?? null })), savedAt: Date.now() }).catch(() => {})
}

export async function findGyms(radiusKm = 5, known?: { lat: number; lon: number }, opts: { fresh?: boolean } = {}): Promise<{ gyms: Gym[]; at: { lat: number; lon: number }; partial: boolean }> {
  const pos = known ?? (await getPosition())
  // Round to ~100 m before sending anywhere.
  const at = { lat: Math.round(pos.lat * 1000) / 1000, lon: Math.round(pos.lon * 1000) / 1000 }
  const key = `v2_${geohashForLocation([at.lat, at.lon], 5)}_${radiusKm}`
  const withDist = (gs: Gym[]) => gs.map((g) => ({ ...g, distanceKm: Math.round(distanceKm(at, g) * 10) / 10 })).filter((g) => g.distanceKm <= radiusKm + 2).sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 50)

  if (!opts.fresh) {
    const cached = await readArea(key)
    if (cached?.length) {
      const gyms = withDist(cached)
      await kvSet('gyms.cache.v2', { gyms, at, savedAt: Date.now() })
      return { gyms, at, partial: false }
    }
  }
  // Nominatim is the dependable one (searches several words, ~3–5 s). Photon/Overpass are faster when they're up but
  // are often unreachable or overloaded: after Nominatim answers, give them at most 1.5 s more instead of their full timeout.
  const got: OsmElement[][] = []
  let failed = 0
  const track = (p: Promise<OsmElement[]>) =>
    p.then(
      (r) => void got.push(r),
      () => void failed++,
    )
  const others = [fromPhoton(at, radiusKm), fromOverpass(at, radiusKm)]
  const othersDone = Promise.all(others.map(track))
  await track(fromNominatim(at, radiusKm))
  // Have something already → short grace for the others; have nothing → wait for them fully.
  if (got.length) await Promise.race([othersDone, new Promise((r) => setTimeout(r, 1500))])
  else await othersDone
  const sources = [...others, null]
  if (!got.length) throw new Error('The free map services aren’t answering right now. Try again in a minute. REPD gyms above still work.')
  const gyms = withDist(mergeGyms(parseGyms(got.flat(), at, 200)))
  await kvSet('gyms.cache.v2', { gyms, at, savedAt: Date.now() })
  writeArea(key, gyms)
  return { gyms, at, partial: got.length < sources.length }
}

export const cachedGyms = () => kvGet<{ gyms: Gym[]; at: { lat: number; lon: number }; savedAt: number }>('gyms.cache.v2')

export const directionsUrl = (g: Gym) => `https://www.google.com/maps/dir/?api=1&destination=${g.lat},${g.lon}`
