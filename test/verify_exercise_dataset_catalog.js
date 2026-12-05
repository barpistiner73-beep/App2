// Extra exercise catalog from hasaneyldrm/exercises-dataset: names + muscle + equipment only,
// no media, no duplicates of built-in exercises, loaded before data.js in the PWA.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/^﻿/, '');
const { key, datasetKey, appKeys, KNOWN_DUPLICATES } = require(path.join(ROOT, 'scripts/import-exercise-dataset.js'));

function load(withExtras) {
  const sandbox = { console: { warn() {}, log() {} } };
  sandbox.window = sandbox;
  const code = (withExtras ? read('src/exerciseDatasetCatalog.js') + '\n' : '') + read('data.js') + '\n;window.__FD = FIT_DATA;';
  vm.runInNewContext(code, sandbox);
  return { extras: sandbox.FITPULSE_DATASET_EXERCISES || [], data: sandbox.__FD };
}

const base = load(false).data;
const { extras, data } = load(true);
const builtIn = base.exercises;
assert(builtIn.length >= 200, 'built-in catalog still loads without the extra file');
assert(extras.length >= 500, `expected a substantial imported catalog (got ${extras.length})`);

// 1. Clean, text-only records
const muscles = new Set(data.muscleGroups.map(group => group.id).filter(id => id !== 'all'));
const equipmentOptions = new Set([...read('index.html').match(/<select id="exerciseEquipmentFilter">([\s\S]*?)<\/select>/)[1]
  .matchAll(/<option>([^<]+)<\/option>/g)].map(m => m[1]));
const raw = read('src/exerciseDatasetCatalog.js');
assert(!/https?:|\.gif|\.png|\.jpe?g|\.webp|\.mp4|gymvisual|instructions|media_id/i.test(raw.replace(/^\/\*\*[\s\S]*?\*\//, '')), 'no media, URLs or instruction text in the generated catalog');
for (const ex of extras) {
  assert(/^ex_ds_[0-9]+$/.test(ex.id), `bad id ${ex.id}`);
  assert(ex.name && ex.name.length <= 100 && /^[\x20-\x7E°]+$/.test(ex.name), `name must be clean English: ${ex.name}`);
  assert(!/\bv\.\s*\d|\((male|female)\)/i.test(ex.name), `version/gender markers must be removed: ${ex.name}`);
  assert(muscles.has(ex.muscle), `unknown muscle ${ex.muscle} for ${ex.name}`);
  assert(equipmentOptions.has(ex.equipment), `equipment ${ex.equipment} must be one the app already offers`);
  assert.deepStrictEqual(Object.keys(ex).sort(), ['category', 'defaultReps', 'defaultSets', 'defaultWeight', 'equipment', 'id', 'muscle', 'name', 'source', 'sourceId', 'unilateral']);
}

// 2. No duplicates: ids, names, normalized names, and curated same-movement pairs
assert.strictEqual(data.exercises.length, builtIn.length + extras.length, 'every extra exercise is merged once');
assert.strictEqual(JSON.stringify(data.exercises.slice(0, builtIn.length).map(ex => ex.id)), JSON.stringify(builtIn.map(ex => ex.id)), 'built-in exercises keep their order and come first');
assert.strictEqual(new Set(data.exercises.map(ex => ex.id)).size, data.exercises.length, 'exercise ids are unique');
assert.strictEqual(new Set(data.exercises.map(ex => ex.name.toLowerCase())).size, data.exercises.length, 'exercise names are unique');
const builtInKeys = new Set(builtIn.flatMap(ex => [...appKeys(ex)]));
const extraKeys = new Set();
for (const ex of extras) {
  const k = datasetKey(ex.name);
  assert(!builtInKeys.has(k), `${ex.name} duplicates a built-in exercise`);
  assert(!extraKeys.has(k), `${ex.name} is imported twice`);
  extraKeys.add(k);
  assert(!KNOWN_DUPLICATES[ex.sourceId], `${ex.name} is a known duplicate of ${KNOWN_DUPLICATES[ex.sourceId]}`);
}
for (const appId of Object.values(KNOWN_DUPLICATES)) assert(builtIn.some(ex => ex.id === appId), `curated duplicate points at missing ${appId}`);
assert.strictEqual(key('Dumbbell Incline Bench Press'), key('Incline Dumbbell Press'));
assert.strictEqual(key('Cable One Arm Lateral Raise'), key('Single-Arm Cable Lateral Raise'));

// 3. Merged items get the same derived fields as built-ins
const sample = data.exercises.find(ex => ex.source === 'exercises-dataset');
assert(Array.isArray(sample.activationRanks) && sample.activationRanks.length >= 1, 'imported exercises get activation ranks');
assert(Array.isArray(sample.secondaryMuscles));

// 4. Wired into the PWA in the right order and cached; mirrored to public/
const html = read('index.html');
const extraTag = html.indexOf('<script src="src/exerciseDatasetCatalog.js"></script>');
assert(extraTag > 0 && extraTag < html.indexOf('<script src="data.js"></script>'), 'catalog must load before data.js');
assert(read('sw.js').includes("'/src/exerciseDatasetCatalog.js'"), 'service worker precaches the catalog');
assert.strictEqual(read('public/src/exerciseDatasetCatalog.js'), raw, 'public/ copy matches root (run npm run sync)');

console.log(`exercise dataset catalog checks passed (${builtIn.length} built-in + ${extras.length} imported)`);
