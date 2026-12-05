const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const crypto = require('crypto');

const db = require('../database.js');
const { server } = require('../server.js');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function invokeServer(urlPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.url = urlPath;
    req.method = method;
    req.headers = { host: 'localhost' };

    const chunks = [];
    let statusCode = 200;
    let headers = {};
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve({ status: statusCode, headers, body: Buffer.concat(chunks).toString('utf8') });
    };

    const res = new EventEmitter();
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headers = { ...headers, ...hdrs };
      return res;
    };
    res.setHeader = (k, v) => { headers[k.toLowerCase()] = v; };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      finish();
    };
    res.on('error', reject);

    server.emit('request', req, res);
    process.nextTick(() => req.emit('end'));
  });
}

(async () => {
  console.log('=== FULL-SYSTEM AUDIT, COACH DIRECTORY, SECURITY & PWA VERIFICATION ===');

  // 1. Auth & Manager Lockdown + Security Rules Audit
  const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert(rules.includes("'liorworkout7@gmail.com'"), 'firestore.rules must grant manager access to liorworkout7@gmail.com');
  assert(rules.includes('exists(scopePath) &&'), 'trainerCanViewCategory must require existing permissionScopes doc');
  assert(!rules.includes('!exists(scopePath)'), 'trainerCanViewCategory must NOT bypass missing permissionScopes');
  assert(rules.includes('request.resource.data.traineeId == resource.data.traineeId'), 'dailyReports update must keep traineeId immutable');
  assert(!rules.includes("('coachId' in resource.data && resource.data.coachId == request.auth.uid)"), 'dailyReports read must require explicit daily_reports consent, not bare coachId');
  console.log('✅ 1. Manager lockdown & Firestore rules security invariants verified.');

  // 2. Firebase Config & App.js Regression Guard + Cloud Hydration
  const fb = fs.readFileSync(path.resolve('firebase-config.js'), 'utf8');
  const app = fs.readFileSync(path.resolve('app.js'), 'utf8');

  assert(fb.includes("'liorworkout7@gmail.com'"), 'firebase-config.js must recognize liorworkout7@gmail.com as manager');
  assert(app.includes("'liorworkout7@gmail.com'"), 'app.js must recognize liorworkout7@gmail.com as manager');
  assert(!fb.includes("const trainershipSnap = await this.db.collection('trainerships').doc(`${coachId}_${tId}`).get();"), 'getCoachPermissionScope must NOT auto-grant all categories from trainerships');
  assert(fb.includes('scope = scopeSnapshot.exists ? scopeSnapshot.data() : null;'), 'subscribeToCoachAccess must set scope to null when missing');
  assert(!app.includes('getSignedInUid'), 'app.js must NOT call nonexistent getSignedInUid');
  assert(!app.includes('const selectedT = trainees.find('), 'renderCoachPendingLinks must NOT reference undefined trainees variable');
  assert(app.includes('hydrateUserCloudData'), 'app.js must wire cross-device cloud hydration');
  assert(fb.includes('getPersonalFoodLogs(') && fb.includes('addWorkoutLog(') && fb.includes('getMyDailyReports('), 'firebase-config.js must support cross-device food, workout, and report hydration');
  console.log('✅ 2. Regressions repaired & cross-device cloud hydration verified.');

  // 3. Coach Directory Filtering (ONLY Verified Active Coaches)
  const suffix = Date.now();
  const seedBackup = [...db.data.users];
  try {
    db.data.users.push(
      { id: `coach_ok_${suffix}`, userId: `coach_ok_${suffix}`, name: `מאמן מאושר ${suffix}`, role: 'coach', isTrainer: true, status: 'active', approvalStatus: 'approved', isPublicVisible: true },
      { id: `coach_pending_${suffix}`, userId: `coach_pending_${suffix}`, name: `מאמן ממתין ${suffix}`, role: 'coach', isTrainer: true, status: 'pending_approval', approvalStatus: 'pending', isPublicVisible: true },
      { id: `coach_unapproved_${suffix}`, userId: `coach_unapproved_${suffix}`, name: `מאמן לא מאושר ${suffix}`, role: 'coach', isTrainer: true, status: 'active', approved: false, isPublicVisible: true },
      { id: `coach_hidden_${suffix}`, userId: `coach_hidden_${suffix}`, name: `מאמן מוסתר ${suffix}`, role: 'coach', isTrainer: true, status: 'active', approvalStatus: 'approved', isPublicVisible: false },
      { id: `trainee_leak_${suffix}`, userId: `trainee_leak_${suffix}`, name: `מתאמן רגיל ${suffix}`, role: 'trainee', isTrainer: false, status: 'active', approvalStatus: 'approved', isPublicVisible: true },
      { id: `mgr_leak_${suffix}`, userId: `mgr_leak_${suffix}`, name: `מנהל מערכת ${suffix}`, role: 'manager', isTrainer: true, status: 'active', approvalStatus: 'approved', isPublicVisible: true }
    );
    const found = db.getDiscoverableCoaches(String(suffix));
    assert.strictEqual(found.length, 1, `Expected strictly 1 verified active coach, got ${found.length}: ${JSON.stringify(found)}`);
    assert.strictEqual(found[0].id, `coach_ok_${suffix}`);
    assert(fb.includes(".where('role', '==', 'coach')") && fb.includes(".where('status', '==', 'active')"), 'firebase-config.js listCoaches must query active coaches only');
    assert(app.includes('isVerifiedActiveCoachRecord'), 'app.js must strictly filter verified active coaches');
  } finally {
    db.data.users = seedBackup;
  }
  console.log('✅ 3. Strict verified-active-coach directory filter verified.');

  // 4. Firebase Hosting Rewrites & Cloud Run / Static Security Boundaries
  const firebaseJson = JSON.parse(fs.readFileSync(path.resolve('firebase.json'), 'utf8'));
  const rewrites = firebaseJson.hosting?.rewrites || [];
  // API runs on Render (no Cloud Run / billing): Hosting keeps only the SPA rewrite.
  assert(!rewrites.some(r => r.run), 'firebase.json must NOT contain a Cloud Run rewrite');
  assert.strictEqual(rewrites.length, 1, 'firebase.json must have exactly the SPA rewrite');
  assert.strictEqual(rewrites[0].source, '**');
  assert.strictEqual(rewrites[0].destination, '/index.html');
  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert(indexHtml.includes('<meta name="fitpulse-api-base-url" content="https://fitpulse-api-oq3f.onrender.com">'), 'index.html must point the API base URL at Render');
  assert(indexHtml.includes('window.FITPULSE_API_BASE_URL'), 'index.html must set window.FITPULSE_API_BASE_URL (local dev override)');

  const healthRes = await invokeServer('/api/health');
  assert.strictEqual(healthRes.status, 200);
  assert.strictEqual(JSON.parse(healthRes.body).success, true);

  const coachesRes = await invokeServer('/api/coaches');
  assert.strictEqual(coachesRes.status, 401, '/api/coaches requires a signed-in user');
  assert(db.getDiscoverableCoaches('').every(c => db.isVerifiedActiveCoach(c)), 'coach directory returns only verified active coaches');

  const manifestRes = await invokeServer('/manifest.json');
  assert.strictEqual(manifestRes.status, 200);
  const manifestJson = JSON.parse(manifestRes.body);
  assert.strictEqual(manifestJson.dir, 'rtl');
  assert.strictEqual(manifestJson.lang, 'he');
  assert.strictEqual(manifestJson.display, 'standalone');
  assert.strictEqual(manifestJson.start_url, '/');

  const indexRes = await invokeServer('/');
  assert.strictEqual(indexRes.status, 200);
  assert(indexRes.body.includes('rel="manifest"'));
  assert(indexRes.body.includes('apple-mobile-web-app-capable'));

  for (const blockedPath of ['/server.js', '/database.js', '/data/fitpulse_db.json', '/firebase.json', '/.firebaserc', '/../package.json']) {
    const blockedRes = await invokeServer(blockedPath);
    assert.strictEqual(blockedRes.status, 403, `Expected 403 Forbidden for ${blockedPath}, got ${blockedRes.status}`);
  }
  console.log('✅ 4. Hosting rewrites, Render API wiring, and static security boundaries verified.');

  // 5. PWA Icons, Service Worker & 100% Root <-> public/* Byte Parity
  for (const iconName of ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
    const buf = fs.readFileSync(path.resolve('public', 'icons', iconName));
    assert(buf.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), `${iconName} must be a valid PNG`);
  }
  const swCode = fs.readFileSync(path.resolve('public', 'sw.js'), 'utf8');
  assert(swCode.includes("url.pathname.startsWith('/api/')"), 'sw.js must never cache /api/ requests');
  assert(swCode.includes('url.origin !== self.location.origin'), 'sw.js must never intercept cross-origin Firebase/Auth requests');
  assert(app.includes("navigator.serviceWorker.register('/sw.js')"), 'app.js must register /sw.js');

  const parityFiles = [
    'app.js',
    'firebase-config.js',
    'index.html',
    'style.css',
    'src/domainSchema.js',
    'manifest.json',
    'sw.js',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/apple-touch-icon.png',
    'icons/icon.svg'
  ];
  for (const rel of parityFiles) {
    assert.strictEqual(sha256(rel), sha256(path.join('public', rel)), `Parity mismatch for ${rel}`);
  }
  for (const serverOnly of ['server.js', 'database.js']) {
    assert(!fs.existsSync(path.join('public', serverOnly)), `public/${serverOnly} must not exist (backend code stays in root)`);
  }
  console.log(`✅ 5. PWA shell & 100% SHA-256 byte parity verified across ${parityFiles.length} file pairs.`);
  console.log('\n🎉 ALL FULL-SYSTEM AUDIT, COACH DIRECTORY, SECURITY & PWA CHECKS PASSED!');
})();
