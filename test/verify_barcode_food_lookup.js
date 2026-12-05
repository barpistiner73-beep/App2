// Barcode normalization, food record validation, Open Food Facts / USDA normalization,
// external-lookup fallbacks, and the auth gates on the food routes (no Firestore needed).
// The full flow against the Firestore emulator is test/firestore-rules/food-api.e2e.js.
const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

const FR = require('../src/foodRecord');
const ext = require('../api/externalFoods');

(async () => {
  // --- barcodes ---
  assert.deepStrictEqual(FR.normalizeBarcode('7290000066318').gtin, '7290000066318');
  assert.strictEqual(FR.normalizeBarcode('041631000564').gtin, '0041631000564', 'UPC-A gets a leading zero');
  assert.ok(FR.normalizeBarcode('041631000564').candidates.includes('041631000564'), '12-digit spelling is a candidate');
  assert.strictEqual(FR.normalizeBarcode('00041631000564').gtin, '0041631000564', 'GTIN-14 with leading 0');
  assert.strictEqual(FR.normalizeBarcode(' 7290-0000-66318 ').gtin, '7290000066318', 'spaces/dashes stripped');
  assert.strictEqual(FR.normalizeBarcode('40000008').gtin, '40000008');
  assert.strictEqual(FR.normalizeBarcode('7290000066319').ok, false, 'bad check digit');
  assert.strictEqual(FR.normalizeBarcode('12345').ok, false, 'bad length');
  assert.strictEqual(FR.normalizeBarcode('72900000663a8').ok, false, 'letters');

  // --- record validation ---
  let v = FR.validateFoodRecord({ name: 'X', calories: '120', protein: '7,5', carbs: 6, fat: 8, servingGrams: 250 });
  assert.ok(v.ok, v.error);
  assert.strictEqual(v.food.macrosPer100g.protein, 7.5, 'comma decimals');
  assert.strictEqual(v.food.barcode, null);
  assert.strictEqual(v.food.servingSize, '250 g');
  assert.strictEqual(v.food.source, 'manual');
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', calories: 'abc', protein: 1, carbs: 1, fat: 1 }).ok, false);
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', calories: 100, protein: -1, carbs: 1, fat: 1 }).ok, false);
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', calories: 100, protein: 60, carbs: 60, fat: 1 }).ok, false, 'macro sum > 100 g');
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', calories: 100, protein: 1, carbs: 1, fat: 1, saturatedFats: 2 }).ok, false, 'sat > fat');
  assert.strictEqual(FR.validateFoodRecord({ name: '', calories: 100, protein: 1, carbs: 1, fat: 1 }).ok, false, 'name required');
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', barcode: '123', calories: 100, protein: 1, carbs: 1, fat: 1 }).ok, false, 'bad barcode');
  v = FR.validateFoodRecord({ name: 'X', calories: 900, protein: 1, carbs: 1, fat: 1 });
  assert.ok(v.ok && v.warnings.length === 1, 'calorie mismatch is a warning, not an error');
  assert.strictEqual(FR.validateFoodRecord({ name: 'X', calories: 100, protein: 1, carbs: 1, fat: 1, sourceUrl: 'javascript:alert(1)' }).food.sourceUrl, '');
  assert.deepStrictEqual(FR.perServing({ servingGrams: 50, macrosPer100g: { calories: 250, protein: 8, carbs: 14, fats: 18 } }),
    { grams: 50, calories: 125, protein: 4, carbs: 7, fats: 9 });

  // --- Open Food Facts normalization ---
  const off = ext.normalizeOffProduct('7290000066318', {
    code: '7290000066318', product_name: 'Hummus', product_name_he: 'חומוס', brands: 'Brand A, B',
    serving_size: '30 g', serving_quantity: 30,
    nutriments: { 'energy_100g': 1046, proteins_100g: 8, carbohydrates_100g: 14, fat_100g: 18, salt_100g: 1.2, calcium_100g: 0.05 }
  });
  assert.strictEqual(off.name, 'חומוס', 'Hebrew name preferred');
  assert.strictEqual(off.brand, 'Brand A');
  assert.strictEqual(off.macrosPer100g.calories, 250, 'kJ converted to kcal');
  assert.strictEqual(Math.round(off.micronutrients.sodium), 472, 'salt -> sodium mg');
  assert.strictEqual(off.micronutrients.calcium, 50, 'g -> mg');
  assert.strictEqual(off.servingGrams, 30);
  const offServingOnly = ext.normalizeOffProduct('7290000066318', {
    product_name: 'Bar', serving_quantity: 40,
    nutriments: { 'energy-kcal_serving': 200, proteins_serving: 4, carbohydrates_serving: 24, fat_serving: 10 }
  });
  assert.strictEqual(offServingOnly.macrosPer100g.calories, 500, 'per-serving values scaled to 100 g');
  assert.strictEqual(offServingOnly.macrosPer100g.protein, 10);

  // --- USDA normalization ---
  const usda = ext.normalizeUsdaFood('0041631000564', {
    fdcId: 123, description: 'PEANUT BUTTER', brandOwner: 'Acme', gtinUpc: '041631000564',
    servingSize: 32, servingSizeUnit: 'g', householdServingFullText: '2 Tbsp',
    foodNutrients: [
      { nutrientId: 1008, value: 594, unitName: 'KCAL' }, { nutrientId: 1003, value: 22, unitName: 'G' },
      { nutrientId: 1005, value: 22, unitName: 'G' }, { nutrientId: 1004, value: 50, unitName: 'G' },
      { nutrientId: 1093, value: 450, unitName: 'MG' }, { nutrientId: 1079, value: 6, unitName: 'G' }
    ]
  });
  assert.strictEqual(usda.macrosPer100g.calories, 594);
  assert.strictEqual(usda.micronutrients.sodium, 450);
  assert.strictEqual(usda.servingGrams, 32);
  assert.strictEqual(usda.servingSize, '2 Tbsp (32 g)');
  assert.ok(FR.validateFoodRecord(usda).ok);

  // --- lookupExternal: fallbacks and error handling ---
  const res = (status, json) => ({ status, ok: status < 400, text: async () => JSON.stringify(json) });
  ext._clearCache();
  ext._setFetchForTests(async url => {
    if (url.includes('openfoodfacts')) { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; }
    return res(200, { foods: [{ fdcId: 1, description: 'PB', gtinUpc: '041631000564', foodNutrients: [
      { nutrientId: 1008, value: 594 }, { nutrientId: 1003, value: 22 }, { nutrientId: 1005, value: 22 }, { nutrientId: 1004, value: 50 }] }] });
  });
  let r = await ext.lookupExternal('0041631000564');
  assert.strictEqual(r.status, 'found');
  assert.strictEqual(r.source, 'usda', 'falls back to USDA when OFF times out');
  assert.strictEqual(r.errors[0].kind, 'timeout');

  ext._clearCache();
  ext._setFetchForTests(async () => { throw new Error('ECONNRESET'); });
  r = await ext.lookupExternal('7290000066318');
  assert.strictEqual(r.status, 'not_found');
  assert.strictEqual(r.errors.length, 2, 'both outages reported, no throw');

  ext._clearCache();
  ext._setFetchForTests(async url => url.includes('openfoodfacts')
    ? res(200, { status: 1, product: { product_name: 'No nutrition', nutriments: {} } })
    : res(200, { foods: [] }));
  r = await ext.lookupExternal('7290000066318');
  assert.strictEqual(r.status, 'found');
  assert.strictEqual(r.complete, false, 'partial data -> manual completion');
  assert.strictEqual(r.draft.name, 'No nutrition');

  // --- route auth gates (stubbed firebase-admin; no Firestore calls are reached) ---
  const TOKENS = {
    trainee: { uid: 'usr_c1', email: 'daniel@fitpulse.com', email_verified: true },
    owner: { uid: 'owner_uid_test', email: 'liorworkout7@gmail.com', email_verified: true }
  };
  const fakeAdmin = {
    apps: [], initializeApp() { this.apps.push(1); },
    auth: () => ({ verifyIdToken: async t => { if (TOKENS[t]) return TOKENS[t]; const e = new Error('bad'); e.code = 'auth/argument-error'; throw e; } })
  };
  const origLoad = Module._load;
  Module._load = function (req, ...rest) { return req === 'firebase-admin' ? fakeAdmin : origLoad.call(this, req, ...rest); };
  const { server } = require(path.join(__dirname, '..', 'server.js'));
  const PORT = 3989;
  const call = (method, p, token, body) => new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, resp => {
      let text = ''; resp.on('data', c => { text += c; });
      resp.on('end', () => resolve({ status: resp.statusCode, json: (() => { try { return JSON.parse(text); } catch (e) { return null; } })() }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
  await new Promise(r2 => server.listen(PORT, '127.0.0.1', r2));
  try {
    assert.strictEqual((await call('GET', '/api/foods/barcode/7290000066318')).status, 401, 'lookup needs login');
    assert.strictEqual((await call('GET', '/api/foods/barcode/123', 'trainee')).status, 400, 'invalid barcode');
    assert.strictEqual((await call('POST', '/api/foods/personal', 'trainee', { food: { name: 'X', calories: 'x' } })).status, 400, 'server validates numbers');
    assert.strictEqual((await call('POST', '/api/foods/personal', null, { food: {} })).status, 401);
    assert.strictEqual((await call('GET', '/api/food-requests?status=pending', 'trainee')).status, 403, 'queue is manager-only');
    assert.strictEqual((await call('POST', '/api/food-requests/abc_u/approve', 'trainee', {})).status, 403, 'approve is manager-only');
    assert.strictEqual((await call('POST', '/api/food-requests/abc_u/reject', 'trainee', {})).status, 403, 'reject is manager-only');
    assert.strictEqual((await call('GET', '/api/food-requests?status=bogus', 'owner')).status, 400);
    assert.strictEqual((await call('POST', '/api/food-requests/abc_u/resubmit', null, { product: {} })).status, 401, 'resubmit needs login');
    assert.strictEqual((await call('POST', '/api/food-requests/abc_someoneelse/resubmit', 'trainee', { product: {} })).status, 404, 'cannot resubmit another user request');
    assert.strictEqual((await call('POST', '/api/foods', 'trainee', { name: 'X', calories: 1 })).status, 403, 'central JSON catalog write is manager-only');
  } finally {
    server.close();
  }
  console.log('barcode food lookup checks passed');
})().catch(err => { console.error(err); process.exit(1); });
