/**
 * FitPulse food record helpers, shared by the browser (window.FitPulseFoodRecord)
 * and the Node API (require('./src/foodRecord')).
 *
 * One normalized shape is used for:
 *   users/{uid}/personalFoods/{id}   (private library)
 *   foodRequests/{id}.product         (approval queue)
 *   foods/{barcode}                   (central catalog, admin-approved items)
 * The rules validator isValidFoodRecordCore() in firestore.rules mirrors validateFoodRecord().
 *
 * All nutrition values are per 100 g. Sodium/potassium/calcium/iron/vitamin C are mg,
 * everything else is grams (calories in kcal).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FitPulseFoodRecord = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null), function () {
  const SOURCES = ['openfoodfacts', 'usda', 'manual', 'scraped'];
  const MACRO_KEYS = ['calories', 'protein', 'carbs', 'fats', 'saturatedFats', 'transFats'];
  const MICRO_KEYS = ['sodium', 'potassium', 'calcium', 'iron', 'vitaminC'];
  const FATTY_KEYS = ['omega3', 'omega6'];
  const MACRO_LIMITS = { calories: 1500, protein: 100, carbs: 100, fats: 100, saturatedFats: 100, transFats: 100 };
  const MICRO_LIMITS = { sodium: 50000, potassium: 50000, calcium: 10000, iron: 1000, vitaminC: 10000 };
  const FATTY_LIMITS = { omega3: 100, omega6: 100 };
  // p + c + f may round slightly above 100 g on real labels.
  const MAX_MACRO_SUM = 101;

  // ---------------------------------------------------------------------------
  // Barcodes (GTIN-8 / UPC-A / EAN-13 / GTIN-14)
  // ---------------------------------------------------------------------------
  function gs1CheckDigitOk(digits) {
    const body = digits.slice(0, -1);
    let sum = 0;
    for (let i = 0; i < body.length; i++) {
      const n = Number(body[body.length - 1 - i]);
      sum += i % 2 === 0 ? n * 3 : n;
    }
    return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
  }

  /**
   * Returns { ok, gtin, candidates, error }.
   * gtin is canonical: 8 digits (EAN-8), 13 digits (UPC-A gets a leading 0), or 14 digits
   * (GTIN-14 without a leading 0). candidates also holds the other spellings that older
   * documents may have been stored under (e.g. the 12-digit UPC).
   */
  function normalizeBarcode(raw) {
    const text = String(raw == null ? '' : raw).trim().replace(/[\s-]/g, '');
    if (!text) return { ok: false, error: 'חסר ברקוד.' };
    if (!/^\d+$/.test(text)) return { ok: false, error: 'ברקוד יכול להכיל ספרות בלבד.' };
    if (![8, 12, 13, 14].includes(text.length)) {
      return { ok: false, error: 'ברקוד חייב להכיל 8, 12, 13 או 14 ספרות.' };
    }
    if (!gs1CheckDigitOk(text)) return { ok: false, error: 'ספרת הביקורת של הברקוד שגויה. בדקו את המספר.' };
    let gtin = text;
    if (text.length === 12) gtin = '0' + text;
    if (text.length === 14 && text.startsWith('0')) gtin = text.slice(1);
    const candidates = [gtin, text];
    if (gtin.length === 13 && gtin.startsWith('0')) candidates.push(gtin.slice(1));
    if (gtin.length === 13) candidates.push('0' + gtin);
    return { ok: true, gtin, candidates: [...new Set(candidates)] };
  }

  // ---------------------------------------------------------------------------
  // Numbers
  // ---------------------------------------------------------------------------
  function toNumber(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const text = String(value).trim().replace(',', '.');
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  const round1 = n => Math.round(n * 10) / 10;
  const round2 = n => Math.round(n * 100) / 100;

  function str(value, max) {
    return String(value == null ? '' : value).trim().slice(0, max);
  }

  function httpsOrEmpty(value, max) {
    const text = String(value || '').trim();
    return /^https:\/\/\S+$/i.test(text) && text.length <= max ? text : '';
  }

  // ---------------------------------------------------------------------------
  // Validation / normalization
  // ---------------------------------------------------------------------------
  /**
   * Accepts either the nested shape (macrosPer100g / micronutrients / fattyAcids) or a
   * flat one (calories, protein, carbs, fat|fats, sodium, ...). Returns
   * { ok: true, food, warnings } or { ok: false, error, field }.
   */
  function validateFoodRecord(input) {
    const src = input && typeof input === 'object' ? input : {};
    const macrosIn = src.macrosPer100g || {};
    const microsIn = src.micronutrients || {};
    const fattyIn = src.fattyAcids || {};
    const warnings = [];

    const name = str(src.name, 400);
    if (!name || name.length > 200) return { ok: false, field: 'name', error: 'יש להזין שם מוצר (עד 200 תווים).' };
    const brand = str(src.brand, 400);
    if (brand.length > 100) return { ok: false, field: 'brand', error: 'שם המותג ארוך מדי (עד 100 תווים).' };

    let barcode = null;
    if (src.barcode !== null && src.barcode !== undefined && String(src.barcode).trim() !== '') {
      const bc = normalizeBarcode(src.barcode);
      if (!bc.ok) return { ok: false, field: 'barcode', error: bc.error };
      barcode = bc.gtin;
    }

    const macrosPer100g = {};
    for (const key of MACRO_KEYS) {
      const flatKey = key === 'fats' ? 'fat' : key;
      let raw = macrosIn[key];
      if (raw === undefined) raw = src[key];
      if (raw === undefined) raw = src[flatKey];
      if ((raw === undefined || raw === null || raw === '') && (key === 'saturatedFats' || key === 'transFats')) raw = 0;
      const n = toNumber(raw);
      if (n === null || n < 0 || n > MACRO_LIMITS[key]) {
        return { ok: false, field: key, error: `ערך לא תקין בשדה ${key}: נדרש מספר בין 0 ל־${MACRO_LIMITS[key]}.` };
      }
      macrosPer100g[key] = round1(n);
    }
    if (macrosPer100g.protein + macrosPer100g.carbs + macrosPer100g.fats > MAX_MACRO_SUM) {
      return { ok: false, field: 'macros', error: 'סך החלבון, הפחמימות והשומן ל־100 גרם אינו יכול לעלות על 100 גרם.' };
    }
    if (macrosPer100g.saturatedFats + macrosPer100g.transFats > macrosPer100g.fats) {
      return { ok: false, field: 'saturatedFats', error: 'שומן רווי + טראנס אינם יכולים לעלות על סך השומן.' };
    }
    const expected = macrosPer100g.protein * 4 + macrosPer100g.carbs * 4 + macrosPer100g.fats * 9;
    if (Math.abs(macrosPer100g.calories - expected) > Math.max(40, expected * 0.2)) {
      warnings.push(`הקלוריות (${macrosPer100g.calories}) אינן תואמות לחישוב מהמאקרו (~${Math.round(expected)}). בדקו את התווית.`);
    }

    const readMap = (inMap, keys, limits, label) => {
      const out = {};
      for (const key of keys) {
        let raw = inMap[key];
        if (raw === undefined) raw = src[key];
        if (raw === undefined || raw === null || raw === '') raw = 0;
        const n = toNumber(raw);
        if (n === null || n < 0 || n > limits[key]) {
          return { error: `ערך לא תקין בשדה ${label} (${key}).`, field: key };
        }
        out[key] = round1(n);
      }
      return { values: out };
    };
    const micros = readMap(microsIn, MICRO_KEYS, MICRO_LIMITS, 'מיקרו-נוטריינטים');
    if (micros.error) return { ok: false, field: micros.field, error: micros.error };
    const fatty = readMap(fattyIn, FATTY_KEYS, FATTY_LIMITS, 'חומצות שומן');
    if (fatty.error) return { ok: false, field: fatty.field, error: fatty.error };
    if (fatty.values.omega3 + fatty.values.omega6 > 100) {
      return { ok: false, field: 'omega3', error: 'סך אומגה 3 ו־6 אינו יכול לעלות על 100 גרם.' };
    }

    const optional100 = (key) => {
      const raw = src[key];
      if (raw === undefined || raw === null || String(raw).trim() === '') return { value: null };
      const n = toNumber(raw);
      if (n === null || n < 0 || n > 100) return { error: `ערך לא תקין בשדה ${key}.` };
      return { value: round1(n) };
    };
    const fiber = optional100('fiber');
    if (fiber.error) return { ok: false, field: 'fiber', error: fiber.error };
    const sugar = optional100('sugar');
    if (sugar.error) return { ok: false, field: 'sugar', error: sugar.error };

    let servingGrams = null;
    if (src.servingGrams !== undefined && src.servingGrams !== null && String(src.servingGrams).trim() !== '') {
      const n = toNumber(src.servingGrams);
      if (n === null || n <= 0 || n > 5000) return { ok: false, field: 'servingGrams', error: 'גודל מנה בגרמים חייב להיות בין 0 ל־5000.' };
      servingGrams = round1(n);
    }
    const servingSize = str(src.servingSize, 50) || (servingGrams ? `${servingGrams} g` : '100 g');

    const source = SOURCES.includes(src.source) ? src.source : 'manual';

    return {
      ok: true,
      warnings,
      food: {
        barcode,
        name,
        brand,
        servingSize,
        servingGrams,
        macrosPer100g,
        micronutrients: micros.values,
        fattyAcids: fatty.values,
        fiber: fiber.value,
        sugar: sugar.value,
        source,
        sourceId: str(src.sourceId, 100),
        sourceUrl: httpsOrEmpty(src.sourceUrl, 500),
        imageUrl: httpsOrEmpty(src.imageUrl, 500)
      }
    };
  }

  /** Macros for one serving, or null when the serving weight is unknown. */
  function perServing(food) {
    const grams = toNumber(food && food.servingGrams);
    if (!grams || !food.macrosPer100g) return null;
    const f = grams / 100;
    const m = food.macrosPer100g;
    return {
      grams,
      calories: round1(m.calories * f),
      protein: round2(m.protein * f),
      carbs: round2(m.carbs * f),
      fats: round2(m.fats * f)
    };
  }

  /** Converts a normalized record into the flat shape the diary (addFoodToLog) uses. */
  function toDiaryFood(food, extra) {
    const m = food.macrosPer100g || {};
    const mi = food.micronutrients || {};
    const fa = food.fattyAcids || {};
    return Object.assign({
      barcode: food.barcode || null,
      name: food.name,
      brand: food.brand || '',
      category: 'scanned',
      defaultGrams: food.servingGrams || 100,
      servingGrams: food.servingGrams || null,
      unitName: food.servingSize || '100 g',
      calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fats,
      saturatedFats: m.saturatedFats || 0, transFats: m.transFats || 0,
      fiber: food.fiber, sugar: food.sugar,
      sodium: mi.sodium || 0, potassium: mi.potassium || 0, calcium: mi.calcium || 0,
      iron: mi.iron || 0, vitaminC: mi.vitaminC || 0,
      omega3: fa.omega3 || 0, omega6: fa.omega6 || 0,
      icon: '📦'
    }, extra || {});
  }

  return {
    SOURCES,
    MACRO_KEYS,
    MICRO_KEYS,
    FATTY_KEYS,
    gs1CheckDigitOk,
    normalizeBarcode,
    validateFoodRecord,
    perServing,
    toDiaryFood,
    toNumber
  };
});
