// API authorization + CORS checks against server.js with a stubbed firebase-admin
// (signature checking itself is firebase-admin's job; here we test what the server
// does with verified / rejected tokens). Read-only routes only: nothing is written.
const assert = require('assert');
const http = require('http');
const Module = require('module');
const path = require('path');

const TOKENS = {
  trainee: { uid: 'usr_c1', email: 'daniel@fitpulse.com', email_verified: true },
  ownerVerified: { uid: 'owner_uid_test', email: 'liorworkout7@gmail.com', email_verified: true },
  ownerUnverified: { uid: 'owner_uid_test2', email: 'liorworkout7@gmail.com', email_verified: false },
  adminPrefix: { uid: 'admin_prefix_test', email: 'admin@evil.example', email_verified: true },
  claimAdmin: { uid: 'claim_admin_test', email: 'x@example.com', email_verified: true, admin: true }
};
const fakeAdmin = {
  apps: [],
  initializeApp() { this.apps.push(1); },
  auth: () => ({
    verifyIdToken: async (t) => {
      if (TOKENS[t]) return TOKENS[t];
      const e = new Error('bad'); e.code = 'auth/argument-error'; throw e;
    }
  })
};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'firebase-admin') return fakeAdmin;
  return origLoad.call(this, req, ...rest);
};

const { server } = require(path.join(__dirname, '..', 'server.js'));
const PORT = 3988;

function call(method, p, { token, origin } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (origin) headers.Origin = origin;
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

server.listen(PORT, '127.0.0.1', async () => {
  try {
    const forged = 'x.' + Buffer.from(JSON.stringify({ sub: 'usr_mgr', aud: 'fitnessnutritionapp-ab381', exp: 9999999999 })).toString('base64url') + '.sig';

    assert.strictEqual((await call('GET', '/api/health')).status, 200, 'health is public');
    assert.strictEqual((await call('GET', '/api/foods')).status, 200, 'food catalog is public');
    assert.strictEqual((await call('GET', '/api/users')).status, 401, 'no token -> 401');
    assert.strictEqual((await call('GET', '/api/users', { token: forged })).status, 401, 'forged token -> 401');
    assert.strictEqual((await call('GET', '/api/users', { token: 'trainee' })).status, 403, 'trainee is not manager');
    assert.strictEqual((await call('GET', '/api/users', { token: 'adminPrefix' })).status, 403, 'admin@ email is not manager');
    assert.strictEqual((await call('GET', '/api/users', { token: 'ownerUnverified' })).status, 403, 'unverified manager email is not manager');
    assert.strictEqual((await call('GET', '/api/users', { token: 'ownerVerified' })).status, 200, 'verified manager email is manager');
    assert.strictEqual((await call('GET', '/api/users', { token: 'claimAdmin' })).status, 200, 'admin custom claim is manager');
    assert.strictEqual((await call('GET', '/api/system/status')).status, 401, 'system status needs login');
    assert.strictEqual((await call('GET', '/api/reports?traineeId=client_1&days=3', { token: 'trainee' })).status, 200, 'own reports');
    assert.strictEqual((await call('GET', '/api/reports?traineeId=client_2&days=3', { token: 'trainee' })).status, 403, 'other trainee reports blocked');
    assert.strictEqual((await call('GET', '/api/reports?traineeId=client_2&days=3')).status, 401, 'reports need login');
    assert.strictEqual((await call('GET', '/api/trainee/tasks?traineeId=client_2', { token: 'trainee' })).status, 403, 'other trainee tasks blocked');
    assert.strictEqual((await call('GET', '/api/trainees', { token: 'trainee' })).status, 403, 'trainee list needs coach');

    const good = await call('OPTIONS', '/api/users', { origin: 'https://fitnessnutritionapp-ab381.web.app' });
    assert.strictEqual(good.status, 204);
    assert.strictEqual(good.headers['access-control-allow-origin'], 'https://fitnessnutritionapp-ab381.web.app');
    const fa = await call('GET', '/api/health', { origin: 'https://fitnessnutritionapp-ab381.firebaseapp.com' });
    assert.strictEqual(fa.headers['access-control-allow-origin'], 'https://fitnessnutritionapp-ab381.firebaseapp.com');
    const local = await call('GET', '/api/health', { origin: 'http://127.0.0.1:5000' });
    assert.strictEqual(local.headers['access-control-allow-origin'], 'http://127.0.0.1:5000');
    const bad = await call('OPTIONS', '/api/users', { origin: 'https://evil.example' });
    assert.strictEqual(bad.status, 403, 'unknown origin preflight rejected');
    assert.strictEqual(bad.headers['access-control-allow-origin'], undefined);
    const badGet = await call('GET', '/api/health', { origin: 'https://evil.example' });
    assert.strictEqual(badGet.headers['access-control-allow-origin'], undefined, 'no CORS header for unknown origin');

    for (const p of ['/server.js', '/database.js', '/data/fitpulse_db.json', '/data/trainees/client_1/current_stats.json', '/package.json', '/firestore.rules', '/..%2fserver.js']) {
      const r = await call('GET', p);
      assert.ok(r.status === 403 || r.status === 404, `${p} must not be served (got ${r.status})`);
    }
    assert.strictEqual((await call('GET', '/data/israeli_culinary_database/israeli_food_data.js')).status, 200);

    console.log('✅ API auth, role checks, CORS allowlist and private-file blocking verified.');
    server.close();
    process.exit(0);
  } catch (err) {
    console.error('❌', err.message);
    process.exit(1);
  }
});
