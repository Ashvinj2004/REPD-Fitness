/**
 * Built-in foods, values per 100 g (cooked where noted). Sources: USDA FoodData Central and the
 * Indian Food Composition Tables (IFCT 2017). Values are typical averages — brands and recipes vary.
 * Online search uses Open Food Facts (open database, no key needed).
 */

export interface FoodItem {
  name: string
  per100: { kcal: number; protein: number; fat: number; carbs: number }
  /** typical serving in grams */
  serving?: number
  servingLabel?: string
  source: 'builtin' | 'off' | 'mine'
  brand?: string
  barcode?: string
  image?: string
}

const F = (name: string, kcal: number, protein: number, fat: number, carbs: number, serving?: number, servingLabel?: string): FoodItem => ({ name, per100: { kcal, protein, fat, carbs }, serving, servingLabel, source: 'builtin' })

export const BUILTIN_FOODS: FoodItem[] = [
  // Protein
  F('Chicken breast, cooked', 165, 31, 3.6, 0, 150),
  F('Chicken thigh, cooked', 209, 26, 10.9, 0, 120),
  F('Egg, whole', 143, 12.6, 9.5, 0.7, 50, '1 large egg'),
  F('Egg white', 52, 10.9, 0.2, 0.7, 33, '1 white'),
  F('Paneer', 265, 18.3, 20.8, 1.2, 100),
  F('Tofu, firm', 144, 15.8, 8.7, 2.8, 100),
  F('Greek yogurt, plain nonfat', 59, 10.2, 0.4, 3.6, 170),
  F('Curd / dahi (whole milk)', 61, 3.5, 3.3, 4.7, 150),
  F('Milk, whole', 61, 3.2, 3.3, 4.8, 250, '1 glass'),
  F('Milk, toned', 58, 3.1, 3, 4.7, 250, '1 glass'),
  F('Whey protein powder', 400, 80, 6, 8, 30, '1 scoop'),
  F('Tuna, canned in water', 116, 25.5, 0.8, 0, 100),
  F('Salmon, cooked', 206, 22, 12.4, 0, 120),
  F('Fish, rohu/white, cooked', 128, 22, 4, 0, 120),
  F('Mutton, cooked', 258, 25.6, 16.5, 0, 120),
  F('Lean beef mince, cooked', 250, 26, 15, 0, 120),
  F('Soya chunks, dry', 345, 52, 0.5, 33, 30),
  // Carbs
  F('White rice, cooked', 130, 2.7, 0.3, 28.2, 150, '1 cup'),
  F('Brown rice, cooked', 123, 2.7, 1, 25.6, 150, '1 cup'),
  F('Roti / chapati', 297, 9.8, 7.5, 46.4, 40, '1 roti'),
  F('Oats, dry', 379, 13.2, 6.5, 67.7, 40),
  F('Bread, whole wheat', 252, 12.5, 3.5, 42.7, 30, '1 slice'),
  F('Potato, boiled', 87, 1.9, 0.1, 20.1, 150),
  F('Sweet potato, baked', 90, 2, 0.2, 20.7, 150),
  F('Pasta, cooked', 158, 5.8, 0.9, 30.9, 180),
  F('Poha, cooked', 130, 2.5, 3, 23, 150),
  F('Idli', 140, 4.5, 0.6, 29, 40, '1 idli'),
  F('Dosa, plain', 168, 3.9, 3.7, 29, 80, '1 dosa'),
  F('Banana', 89, 1.1, 0.3, 22.8, 118, '1 medium'),
  F('Apple', 52, 0.3, 0.2, 13.8, 180, '1 medium'),
  F('Dates, dried', 282, 2.5, 0.4, 75, 24, '3 dates'),
  // Legumes
  F('Dal (lentils), cooked', 116, 9, 0.4, 20.1, 200, '1 bowl'),
  F('Rajma (kidney beans), cooked', 127, 8.7, 0.5, 22.8, 180, '1 bowl'),
  F('Chole (chickpeas), cooked', 164, 8.9, 2.6, 27.4, 180, '1 bowl'),
  // Fats
  F('Peanut butter', 588, 25, 50, 20, 32, '2 tbsp'),
  F('Almonds', 579, 21.2, 49.9, 21.6, 28, 'handful'),
  F('Peanuts, roasted', 585, 23.7, 49.7, 21.5, 30),
  F('Olive oil', 884, 0, 100, 0, 10, '1 tbsp'),
  F('Ghee', 900, 0, 100, 0, 5, '1 tsp'),
  F('Butter', 717, 0.9, 81, 0.1, 10),
  F('Cheese, cheddar', 403, 24.9, 33.1, 1.3, 30),
  F('Avocado', 160, 2, 14.7, 8.5, 100),
  // Veg
  F('Broccoli', 34, 2.8, 0.4, 6.6, 100),
  F('Spinach / palak', 23, 2.9, 0.4, 3.6, 100),
  F('Mixed salad', 20, 1.2, 0.2, 3.5, 100),
]

export function scale(f: FoodItem, grams: number) {
  const k = grams / 100
  return { kcal: Math.round(f.per100.kcal * k), protein: r1(f.per100.protein * k), fat: r1(f.per100.fat * k), carbs: r1(f.per100.carbs * k) }
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function searchBuiltin(q: string): FoodItem[] {
  const s = q.trim().toLowerCase()
  if (!s) return BUILTIN_FOODS.slice(0, 12)
  return BUILTIN_FOODS.filter((f) => f.name.toLowerCase().includes(s))
}

interface OffProduct {
  code?: string
  product_name?: string
  brands?: string | string[]
  nutriments?: Record<string, number>
  serving_quantity?: number | string
  serving_size?: string
  image_small_url?: string
}

const cleanBrand = (b: OffProduct['brands']) => {
  const first = Array.isArray(b) ? b[0] : b?.split(',')[0]
  return first?.replace(/^[a-z]{2}:/, '').trim() || undefined
}

function fromOff(p: OffProduct): FoodItem | null {
  const n = p.nutriments ?? {}
  const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] ? n['energy_100g'] / 4.184 : null)
  if (!p.product_name || kcal == null) return null
  return {
    name: p.product_name,
    brand: cleanBrand(p.brands),
    per100: { kcal: Math.round(kcal), protein: r1(n.proteins_100g ?? 0), fat: r1(n.fat_100g ?? 0), carbs: r1(n.carbohydrates_100g ?? 0) },
    serving: Number(p.serving_quantity) || undefined,
    servingLabel: p.serving_size ? `1 serving (${p.serving_size.trim()})` : undefined,
    barcode: p.code,
    image: p.image_small_url,
    source: 'off',
  }
}

const OFF_FIELDS = 'code,product_name,brands,nutriments,serving_quantity,serving_size,image_small_url'

/**
 * Open Food Facts — the largest open food database (3M+ products, crowd-sourced, includes many Indian brands).
 * Uses the fast search service, falling back to the classic API. Only the search text is sent.
 */
export async function searchOpenFoodFacts(q: string, signal?: AbortSignal): Promise<FoodItem[]> {
  try {
    const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=25&fields=${OFF_FIELDS}`, { signal })
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    return (data.hits as OffProduct[]).map(fromOff).filter((x): x is FoodItem => !!x)
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=20&fields=${OFF_FIELDS}`, { signal })
    if (!res.ok) throw new Error('Food search failed')
    const data = await res.json()
    return (data.products as OffProduct[]).map(fromOff).filter((x): x is FoodItem => !!x)
  }
}

export type BarcodeResult = { status: 'found'; item: FoodItem } | { status: 'no-nutrition'; name?: string } | { status: 'unknown' }

export async function lookupBarcode(code: string): Promise<BarcodeResult> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`)
  if (!res.ok) return { status: 'unknown' }
  const data = await res.json()
  if (!data.product) return { status: 'unknown' }
  const item = fromOff({ ...data.product, code })
  return item ? { status: 'found', item } : { status: 'no-nutrition', name: data.product.product_name }
}
