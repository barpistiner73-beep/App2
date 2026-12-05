/**
 * Free external nutrition sources, queried from the API server only:
 *   1. Open Food Facts (primary; global DB incl. Israeli products)  - no key needed
 *   2. USDA FoodData Central, Branded foods by GTIN/UPC             - USDA_API_KEY (DEMO_KEY fallback)
 * Results are normalized to the shared food record (src/foodRecord.js), per 100 g.
 */
const { normalizeBarcode, validateFoodRecord, toNumber } = require('../src/foodRecord');

const OFF_BASE = process.env.OFF_BASE_URL || 'https://world.openfoodfacts.org';
const USDA_BASE = process.env.USDA_BASE_URL || 'https://api.nal.usda.gov/fdc/v1';
const USDA_API_KEY = process.env.USDA_API_KEY || 'DEMO_KEY';
const TIMEOUT_MS = Number(process.env.EXTERNAL_FOOD_TIMEOUT_MS) || 6000;
// Open Food Facts asks API clients to identify themselves.
const USER_AGENT = 'FitPulse/1.0 (fitness nutrition PWA; barcode lookup)';

let fetchImpl = (...args) => globalThis.fetch(...args);
function _setFetchForTests(fn) { fetchImpl = fn; }

// --- small in-memory cache (per server instance) ---------------------------
const CACHE_MAX = 500;
const FOUND_TTL_MS = 24 * 3600 * 1000;
const MISS_TTL_MS = 6 * 3600 * 1000;
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) { cache.delete(key); return null; }
  return hit.value;
}
function cacheSet(key, value, ttl) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expires: Date.now() + ttl });
}
function _clearCache() { cache.clear(); }

async function fetchJson(url, headers = {}) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { 'Accept': 'application/json', 'User-Agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    const timeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const e = new Error(timeout ? `timed out after ${TIMEOUT_MS} ms` : `network error: ${err.message}`);
    e.kind = timeout ? 'timeout' : 'network';
    throw e;
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.status, ok: res.ok, json };
}

function round1(n) { return Math.round(n * 10) / 10; }

// ---------------------------------------------------------------------------
// Open Food Facts
// ---------------------------------------------------------------------------
const OFF_FIELDS = [
  'code', 'product_name', 'product_name_he', 'product_name_en', 'generic_name', 'brands',
  'serving_size', 'serving_quantity', 'serving_quantity_unit', 'nutrition_data_per',
  'nutriments', 'image_front_small_url', 'image_small_url'
].join(',');

function normalizeOffProduct(code, product) {
  const n = product.nutriments || {};
  const servingQty = toNumber(product.serving_quantity);
  const servingUnit = String(product.serving_quantity_unit || 'g').toLowerCase();
  const per100 = (key) => {
    const direct = toNumber(n[`${key}_100g`]);
    if (direct !== null && direct >= 0) return direct;
    // Some products only carry per-serving values.
    const serving = toNumber(n[`${key}_serving`]);
    if (serving !== null && serving >= 0 && servingQty && servingQty > 0 && servingUnit === 'g') {
      return serving * 100 / servingQty;
    }
    return null;
  };
  let calories = per100('energy-kcal');
  if (calories === null) {
    const kj = per100('energy-kj') ?? per100('energy');
    if (kj !== null) calories = kj / 4.184;
  }
  const g2mg = v => (v === null ? null : v * 1000);
  let sodium = g2mg(per100('sodium'));
  if (sodium === null) {
    const salt = per100('salt');
    if (salt !== null) sodium = salt * 393.4;
  }
  const name = String(product.product_name_he || product.product_name || product.product_name_en || product.generic_name || '').trim();
  const brand = String(product.brands || '').split(',')[0].trim();
  return {
    barcode: code,
    name,
    brand,
    servingSize: String(product.serving_size || '').trim().slice(0, 50),
    servingGrams: servingQty && servingQty > 0 && servingUnit === 'g' ? round1(servingQty) : null,
    macrosPer100g: {
      calories: calories === null ? null : round1(calories),
      protein: per100('proteins'),
      carbs: per100('carbohydrates'),
      fats: per100('fat'),
      saturatedFats: per100('saturated-fat') ?? 0,
      transFats: per100('trans-fat') ?? 0
    },
    micronutrients: {
      sodium: sodium ?? 0,
      potassium: g2mg(per100('potassium')) ?? 0,
      calcium: g2mg(per100('calcium')) ?? 0,
      iron: g2mg(per100('iron')) ?? 0,
      vitaminC: g2mg(per100('vitamin-c')) ?? 0
    },
    fattyAcids: {
      omega3: per100('omega-3-fat') ?? 0,
      omega6: per100('omega-6-fat') ?? 0
    },
    fiber: per100('fiber'),
    sugar: per100('sugars'),
    source: 'openfoodfacts',
    sourceId: String(product.code || code),
    sourceUrl: `https://world.openfoodfacts.org/product/${encodeURIComponent(code)}`,
    imageUrl: product.image_front_small_url || product.image_small_url || ''
  };
}

async function lookupOpenFoodFacts(gtin) {
  const codes = [gtin];
  if (gtin.length === 13 && gtin.startsWith('0')) codes.push(gtin.slice(1));
  for (const code of codes) {
    const { status, ok, json } = await fetchJson(`${OFF_BASE}/api/v2/product/${encodeURIComponent(code)}?fields=${OFF_FIELDS}`);
    if (status === 404 || (json && json.status === 0)) continue;
    if (!ok || !json) {
      const e = new Error(`HTTP ${status}`); e.kind = 'http'; throw e;
    }
    if (json.product) return normalizeOffProduct(gtin, json.product);
  }
  return null;
}

// ---------------------------------------------------------------------------
// USDA FoodData Central (Branded)
// ---------------------------------------------------------------------------
const USDA_NUTRIENTS = {
  calories: { ids: [1008, 2047, 2048], numbers: ['208', '957', '958'] },
  protein: { ids: [1003], numbers: ['203'] },
  carbs: { ids: [1005], numbers: ['205'] },
  fats: { ids: [1004], numbers: ['204'] },
  saturatedFats: { ids: [1258], numbers: ['606'] },
  transFats: { ids: [1257], numbers: ['605'] },
  sugar: { ids: [2000, 1063], numbers: ['269'] },
  fiber: { ids: [1079], numbers: ['291'] },
  sodium: { ids: [1093], numbers: ['307'] },
  potassium: { ids: [1092], numbers: ['306'] },
  calcium: { ids: [1087], numbers: ['301'] },
  iron: { ids: [1089], numbers: ['303'] },
  vitaminC: { ids: [1162], numbers: ['401'] }
};

function usdaValue(nutrients, key) {
  const spec = USDA_NUTRIENTS[key];
  const hit = nutrients.find(x => spec.ids.includes(Number(x.nutrientId)) || spec.numbers.includes(String(x.nutrientNumber)));
  if (!hit) return null;
  let v = toNumber(hit.value);
  if (v === null || v < 0) return null;
  const unit = String(hit.unitName || '').toLowerCase();
  if (key === 'calories' && unit === 'kj') v = v / 4.184;
  if (['sodium', 'potassium', 'calcium', 'iron', 'vitaminC'].includes(key)) {
    if (unit === 'g') v *= 1000;
    if (unit === 'ug' || unit === 'µg') v /= 1000;
  }
  return v;
}

function normalizeUsdaFood(gtin, f) {
  // Search results for Branded foods carry nutrient values per 100 g / 100 ml.
  const nutrients = Array.isArray(f.foodNutrients) ? f.foodNutrients : [];
  const v = key => usdaValue(nutrients, key);
  const unit = String(f.servingSizeUnit || '').toLowerCase();
  const servingGrams = ['g', 'grm', 'gram', 'grams'].includes(unit) ? toNumber(f.servingSize) : null;
  const servingLabel = f.householdServingFullText
    ? `${f.householdServingFullText}${servingGrams ? ` (${round1(servingGrams)} g)` : ''}`
    : (f.servingSize ? `${f.servingSize} ${f.servingSizeUnit || ''}`.trim() : '');
  const calories = v('calories');
  return {
    barcode: gtin,
    name: String(f.description || '').trim(),
    brand: String(f.brandName || f.brandOwner || '').trim(),
    servingSize: servingLabel.slice(0, 50),
    servingGrams: servingGrams && servingGrams > 0 ? round1(servingGrams) : null,
    macrosPer100g: {
      calories: calories === null ? null : round1(calories),
      protein: v('protein'),
      carbs: v('carbs'),
      fats: v('fats'),
      saturatedFats: v('saturatedFats') ?? 0,
      transFats: v('transFats') ?? 0
    },
    micronutrients: {
      sodium: v('sodium') ?? 0,
      potassium: v('potassium') ?? 0,
      calcium: v('calcium') ?? 0,
      iron: v('iron') ?? 0,
      vitaminC: v('vitaminC') ?? 0
    },
    fattyAcids: { omega3: 0, omega6: 0 },
    fiber: v('fiber'),
    sugar: v('sugar'),
    source: 'usda',
    sourceId: String(f.fdcId || ''),
    sourceUrl: f.fdcId ? `https://fdc.nal.usda.gov/food-details/${f.fdcId}/nutrients` : '',
    imageUrl: ''
  };
}

async function lookupUsda(gtin) {
  const query = gtin.length === 13 && gtin.startsWith('0') ? gtin.slice(1) : gtin;
  const params = new URLSearchParams({ query, dataType: 'Branded', pageSize: '10', api_key: USDA_API_KEY });
  const { status, ok, json } = await fetchJson(`${USDA_BASE}/foods/search?${params}`);
  if (!ok || !json) {
    const e = new Error(status === 429 ? 'rate limited (set USDA_API_KEY)' : `HTTP ${status}`); e.kind = 'http'; throw e;
  }
  const match = (json.foods || []).find(f => {
    const bc = normalizeBarcode(String(f.gtinUpc || ''));
    return bc.ok && bc.gtin === gtin;
  });
  return match ? normalizeUsdaFood(gtin, match) : null;
}

// ---------------------------------------------------------------------------
// Combined lookup
// ---------------------------------------------------------------------------
/**
 * Returns {
 *   status: 'found' | 'not_found',
 *   source, food (valid record) | null, draft (raw normalized values for the manual form),
 *   complete: boolean, warnings: [], errors: [{ source, kind, message }]
 * }
 * Never throws for external failures: they are reported in `errors` so the client can
 * fall back to manual entry.
 */
async function lookupExternal(gtin) {
  const cached = cacheGet(gtin);
  if (cached) return { ...cached, cached: true };

  const errors = [];
  const providers = [['openfoodfacts', lookupOpenFoodFacts], ['usda', lookupUsda]];
  let incomplete = null;
  for (const [source, fn] of providers) {
    try {
      const draft = await fn(gtin);
      if (!draft) continue;
      const checked = validateFoodRecord(draft);
      if (checked.ok && draft.name) {
        const result = { status: 'found', source, food: checked.food, draft, complete: true, warnings: checked.warnings, errors };
        cacheSet(gtin, result, FOUND_TTL_MS);
        return result;
      }
      // Found, but missing/invalid values: keep looking, remember the first partial hit.
      if (!incomplete) incomplete = { source, draft, error: checked.ok ? 'missing name' : checked.error };
    } catch (err) {
      errors.push({ source, kind: err.kind || 'error', message: err.message });
    }
  }
  if (incomplete) {
    return {
      status: 'found', source: incomplete.source, food: null, draft: incomplete.draft, complete: false,
      warnings: [`הנתונים מ־${incomplete.source} חלקיים (${incomplete.error}). השלימו ידנית.`], errors
    };
  }
  const result = { status: 'not_found', source: null, food: null, draft: null, complete: false, warnings: [], errors };
  // Only cache a clean miss; a timeout/outage should be retried next time.
  if (!errors.length) cacheSet(gtin, result, MISS_TTL_MS);
  return result;
}

module.exports = {
  lookupExternal,
  lookupOpenFoodFacts,
  lookupUsda,
  normalizeOffProduct,
  normalizeUsdaFood,
  _setFetchForTests,
  _clearCache
};
