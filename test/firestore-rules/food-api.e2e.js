// End-to-end test: server.js food routes -> Firestore REST (as the caller) -> emulator rules.
// External APIs (Open Food Facts / USDA) are stubbed. Not part of `npm test`. From the repo root:
//   npm i --no-save firebase-tools
//   npx firebase emulators:exec --project demo-check --only firestore "node test/firestore-rules/food-api.e2e.js"
process.env.FIREBASE_PROJECT_ID = 'demo-check';
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8089';
process.env.FITPULSE_DATA_DIR = process.env.FITPULSE_DATA_DIR || require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'fp-e2e-'));

const assert = require('assert');
const http = require('http');
const path = require('path');
const Module = require('module');

// Unsigned emulator tokens; the stubbed verifyIdToken just decodes them.
function token(claims) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: 'https://securetoken.google.com/demo-check', aud: 'demo-check', iat: now, exp: now + 3600, auth_time: now, sub: claims.uid, user_id: claims.uid, firebase: { sign_in_provider: 'password', identities: {} }, ...claims })}.`;
}
const fakeAdmin = {
  apps: [],
  initializeApp() { this.apps.push(1); },
  auth: () => ({
    verifyIdToken: async (t) => {
      const payload = JSON.parse(Buffer.from(String(t).split('.')[1] || '', 'base64url').toString());
      return { ...payload, uid: payload.uid || payload.sub };
    }
  })
};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'firebase-admin') return fakeAdmin;
  return origLoad.call(this, req, ...rest);
};

const external = require(path.join(__dirname, '..', '..', 'api', 'externalFoods.js'));
const OFF_HUMMUS = {
  status: 1,
  product: {
    code: '7290000066318', product_name_he: 'חומוס', brands: 'Brand A,Other', serving_size: '50 g', serving_quantity: 50,
    nutriments: { 'energy-kcal_100g': 250, proteins_100g: 8, carbohydrates_100g: 14, fat_100g: 18, 'saturated-fat_100g': 2.5, sugars_100g: 1, fiber_100g: 6, salt_100g: 1 }
  }
};
let offCalls = 0;
external._setFetchForTests(async (url) => {
  offCalls++;
  const body = (status, json) => ({ status, ok: status < 400, text: async () => JSON.stringify(json) });
  if (url.includes('openfoodfacts') && url.includes('7290000066318')) return body(200, OFF_HUMMUS);
  if (url.includes('openfoodfacts')) return body(404, { status: 0 });
  if (url.includes('nal.usda.gov')) return body(200, { foods: [] });
  throw new Error('unexpected ' + url);
});

const { server } = require(path.join(__dirname, '..', '..', 'server.js'));
const PORT = 3991;
const USER = token({ uid: 'u1', email: 'u1@x.com', email_verified: true, name: 'User One' });
const USER2 = token({ uid: 'u2', email: 'u2@x.com', email_verified: true });
const MANAGER = token({ uid: 'mgr', email: 'liorworkout7@gmail.com', email_verified: true });

function call(method, p, tok, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (tok) headers.Authorization = 'Bearer ' + tok;
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch (e) {} resolve({ status: res.statusCode, json }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function clearEmulator() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/demo-check/databases/(default)/documents`, { method: 'DELETE' });
}

server.listen(PORT, '127.0.0.1', async () => {
  let step = '';
  try {
    await clearEmulator();
    const BAR = '7290000066318';

    step = 'invalid barcode';
    let r = await call('GET', '/api/foods/barcode/7290000066319', USER);
    assert.strictEqual(r.status, 400, JSON.stringify(r.json));

    step = 'external lookup (OFF)';
    r = await call('GET', `/api/foods/barcode/${BAR}`, USER);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.status, 'external');
    assert.strictEqual(r.json.source, 'openfoodfacts');
    assert.strictEqual(r.json.food.name, 'חומוס');
    assert.strictEqual(r.json.food.brand, 'Brand A');
    assert.strictEqual(r.json.food.micronutrients.sodium, 393.4);
    assert.strictEqual(r.json.food.perServing.calories, 125);
    const offFood = r.json.food;

    step = 'not found anywhere -> manual entry';
    r = await call('GET', '/api/foods/barcode/40000008', USER);
    assert.strictEqual(r.json.status, 'not_found');
    assert.strictEqual(r.json.manualEntry, true);

    step = 'save to personal + create request';
    r = await call('POST', '/api/foods/personal', USER, { food: offFood });
    assert.strictEqual(r.status, 201, JSON.stringify(r.json));
    assert.strictEqual(r.json.request.id, `${BAR}_u1`);
    assert.strictEqual(r.json.request.status, 'pending');

    step = 'second save is a conflict';
    r = await call('POST', '/api/foods/personal', USER, { food: offFood });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.json.code, 'already_saved');

    step = 'lookup now hits personal library (no external call)';
    const before = offCalls;
    r = await call('GET', `/api/foods/barcode/${BAR}`, USER);
    assert.strictEqual(r.json.status, 'personal', JSON.stringify(r.json));
    assert.strictEqual(r.json.food.requestStatus, 'pending');
    assert.strictEqual(offCalls, before);

    step = 'u2 does not see u1 personal food';
    r = await call('GET', `/api/foods/barcode/${BAR}`, USER2);
    assert.strictEqual(r.json.status, 'external');

    step = 'manual entry without barcode';
    r = await call('POST', '/api/foods/personal', USER2, { food: { name: 'Homemade shakshuka', calories: 120, protein: 7, carbs: 6, fat: 8, servingGrams: 250 } });
    assert.strictEqual(r.status, 201, JSON.stringify(r.json));
    const manualRequestId = r.json.request.id;
    assert.ok(/^m_[0-9a-f]{20}_u2$/.test(manualRequestId), manualRequestId);

    step = 'validation: bad numbers rejected by server';
    r = await call('POST', '/api/foods/personal', USER2, { food: { name: 'Bad', calories: 'abc', protein: 1, carbs: 1, fat: 1 } });
    assert.strictEqual(r.status, 400);

    step = 'personal list';
    r = await call('GET', '/api/foods/personal', USER);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.count, 1);

    step = 'mine';
    r = await call('GET', '/api/food-requests/mine', USER);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.count, 1);

    step = 'non-manager cannot list queue / approve';
    assert.strictEqual((await call('GET', '/api/food-requests?status=pending', USER)).status, 403);
    assert.strictEqual((await call('POST', `/api/food-requests/${BAR}_u1/approve`, USER, {})).status, 403);

    step = 'manager lists queue';
    r = await call('GET', '/api/food-requests?status=pending', MANAGER);
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.count, 2);

    step = 'manager approves with an edit';
    r = await call('POST', `/api/food-requests/${BAR}_u1/approve`, MANAGER, { product: { name: 'חומוס קלאסי', macrosPer100g: { ...offFood.macrosPer100g, calories: 252 } }, note: 'checked label' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.foodId, BAR);
    assert.strictEqual(r.json.personalFoodLinked, true);

    step = 'approving twice is a conflict';
    r = await call('POST', `/api/food-requests/${BAR}_u1/approve`, MANAGER, {});
    assert.strictEqual(r.status, 409);

    step = 'everyone now gets it from the catalog';
    r = await call('GET', `/api/foods/barcode/${BAR}`, USER2);
    assert.strictEqual(r.json.status, 'catalog', JSON.stringify(r.json));
    assert.strictEqual(r.json.food.name, 'חומוס קלאסי');
    assert.strictEqual(r.json.food.macrosPer100g.calories, 252);

    step = 'requester personal copy linked';
    r = await call('GET', '/api/foods/personal', USER);
    assert.strictEqual(r.json.foods[0].requestStatus, 'approved');
    assert.strictEqual(r.json.foods[0].catalogFoodId, BAR);

    step = 'saving a catalog product to personal is refused';
    r = await call('POST', '/api/foods/personal', USER2, { food: offFood });
    assert.strictEqual(r.status, 409);
    assert.strictEqual(r.json.code, 'in_catalog');

    step = 'manager rejects manual item';
    r = await call('POST', `/api/food-requests/${manualRequestId}/reject`, MANAGER, { note: 'Please add a label photo' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.personalFoodLinked, true);
    r = await call('GET', '/api/foods/personal', USER2);
    assert.strictEqual(r.json.foods[0].requestStatus, 'rejected');
    assert.strictEqual(r.json.foods[0].reviewNote, 'Please add a label photo');
    r = await call('GET', '/api/food-requests?status=rejected', MANAGER);
    assert.strictEqual(r.json.count, 1);

    step = 'another user cannot resubmit it';
    r = await call('POST', `/api/food-requests/${manualRequestId}/resubmit`, USER, { product: { name: 'x' } });
    assert.strictEqual(r.status, 404, JSON.stringify(r.json));

    step = 'requester cannot resubmit an approved request';
    r = await call('POST', `/api/food-requests/${BAR}_u1/resubmit`, USER, { product: { name: 'x' } });
    assert.strictEqual(r.status, 409, JSON.stringify(r.json));

    step = 'resubmit cannot add a barcode';
    r = await call('POST', `/api/food-requests/${manualRequestId}/resubmit`, USER2, { product: { barcode: '40000008' } });
    assert.strictEqual(r.status, 400, JSON.stringify(r.json));
    assert.strictEqual(r.json.code, 'barcode_locked');

    step = 'resubmit with invalid numbers is refused';
    r = await call('POST', `/api/food-requests/${manualRequestId}/resubmit`, USER2, { product: { macrosPer100g: { calories: -5, protein: 1, carbs: 1, fats: 1 } } });
    assert.strictEqual(r.status, 400, JSON.stringify(r.json));

    step = 'requester edits and resubmits the rejected item';
    r = await call('POST', `/api/food-requests/${manualRequestId}/resubmit`, USER2, { product: { name: 'Homemade shakshuka (label added)' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));
    assert.strictEqual(r.json.status, 'pending');
    assert.strictEqual(r.json.resubmitCount, 1);
    assert.strictEqual(r.json.personalFoodUpdated, true);
    r = await call('GET', '/api/food-requests/mine', USER2);
    assert.strictEqual(r.json.requests[0].status, 'pending', JSON.stringify(r.json));
    assert.strictEqual(r.json.requests[0].product.name, 'Homemade shakshuka (label added)');
    assert.strictEqual(r.json.requests[0].previousReviewNote, 'Please add a label photo');
    r = await call('GET', '/api/foods/personal', USER2);
    assert.strictEqual(r.json.foods[0].requestStatus, 'pending');
    assert.strictEqual(r.json.foods[0].reviewNote, '');
    assert.strictEqual(r.json.foods[0].name, 'Homemade shakshuka (label added)');

    step = 'resubmitting a pending request is a conflict';
    r = await call('POST', `/api/food-requests/${manualRequestId}/resubmit`, USER2, { product: { name: 'again' } });
    assert.strictEqual(r.status, 409, JSON.stringify(r.json));

    step = 'manager sees it back in the queue and approves';
    r = await call('GET', '/api/food-requests?status=pending', MANAGER);
    assert.ok(r.json.requests.some(q => q.id === manualRequestId), JSON.stringify(r.json));
    r = await call('POST', `/api/food-requests/${manualRequestId}/approve`, MANAGER, {});
    assert.strictEqual(r.status, 200, JSON.stringify(r.json));

    console.log('food API end-to-end: all checks passed');
    server.close();
    process.exit(0);
  } catch (err) {
    console.error(`FAILED at step "${step}":`, err.message);
    server.close();
    process.exit(1);
  }
});
