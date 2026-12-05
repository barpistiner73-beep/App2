// Single source of truth: food catalog, trainee write path, root <-> public/ parity, .gitignore.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// 1. One canonical 99+ item food catalog, used by API and browser
const catalog = JSON.parse(read('data/israeli_culinary_database/foods_catalog.json'));
assert(catalog.length >= 99, `canonical catalog must hold the full catalog (got ${catalog.length})`);
assert.strictEqual(new Set(catalog.map(f => f.id)).size, catalog.length, 'food ids must be unique');
global.window = undefined;
const clientFoods = require(path.join(ROOT, 'data/israeli_culinary_database/israeli_food_data.js'));
assert.deepStrictEqual(clientFoods.map(f => f.id), catalog.map(f => f.id), 'browser food module must match foods_catalog.json');
assert.strictEqual(JSON.parse(read('data/israeli_culinary_database/index.json')).totalItems, catalog.length);
assert(read('server.js').includes("path.join(__dirname, 'data', 'israeli_culinary_database', 'foods_catalog.json')"), 'API must read the canonical catalog');

// 2. One trainee write path: data/trainees/<id>/current_stats.json
for (const rel of ['database.js', 'organize-trainees-data.js']) {
  const code = read(rel);
  assert(!code.includes("'current stats.json'"), `${rel} must not write "current stats.json"`);
  assert(!/path\.join\(__dirname, 'data', (id|traineeId)\b/.test(code), `${rel} must not write data/<id>/ mirrors`);
}
const db = require(path.join(ROOT, 'database.js'));
assert.strictEqual(db.getTraineeStats('../../package'), null, 'path traversal ids must not read files');

// 3. Root <-> public/ parity for every frontend/PWA file, no backend code in public/
const { checkParity, syncedFiles } = require(path.join(ROOT, 'scripts/sync-public.js'));
assert.deepStrictEqual(checkParity(), [], 'public/ must match root (run npm run sync)');
for (const rel of ['index.html', 'app.js', 'data.js', 'firebase-config.js', 'style.css', 'manifest.json', 'sw.js', 'src/index.js', 'icons/icon-192.png', 'data/israeli_culinary_database/israeli_food_data.js']) {
  assert(syncedFiles().includes(rel), `${rel} must be part of the root/public sync`);
}
for (const rel of ['server.js', 'database.js', 'data/fitpulse_db.json', 'data/trainees']) {
  assert(!fs.existsSync(path.join(ROOT, 'public', rel)), `public/${rel} must not exist`);
}

// 4. .gitignore keeps private data and secrets out, food DB in
const gi = read('.gitignore');
for (const line of ['/data/*', '!/data/israeli_culinary_database/', '.env', '.env.*', 'node_modules/', '/public/server.js']) {
  assert(gi.split(/\r?\n/).includes(line), `.gitignore must contain ${line}`);
}
for (const forbidden of ['package.json', 'package-lock.json', 'server.js', 'firebase.json', 'firestore.rules', 'firestore.indexes.json']) {
  assert(!gi.split(/\r?\n/).includes(forbidden), `.gitignore must not ignore ${forbidden}`);
}

// 5. package.json is Render-ready
const pkg = JSON.parse(read('package.json'));
assert.strictEqual(pkg.main, 'server.js');
assert.strictEqual(pkg.scripts.start, 'node server.js');
assert(pkg.dependencies && pkg.dependencies['firebase-admin'], 'firebase-admin dependency required for token verification');
assert(read('server.js').includes('Number(process.env.PORT) || 3000'), 'server.js must use process.env.PORT || 3000');

console.log('✅ Single source of truth, trainee write path, root/public parity, .gitignore and package.json verified.');
