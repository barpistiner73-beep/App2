/**
 * Imports exercise NAMES + muscle group + equipment from the open
 * hasaneyldrm/exercises-dataset (MIT, data/exercises.json) into
 * src/exerciseDatasetCatalog.js. No media, instructions, image or GIF URLs are
 * copied (the dataset's images/ and videos/ are not covered by its licence).
 *
 * Rules:
 *  - Only records whose body part maps to an app muscle group and whose equipment
 *    maps to one of the app's existing equipment types are imported.
 *  - Names are cleaned (version suffixes "v. 2", "(male)/(female)", "(side pov)"
 *    removed, common typos fixed, Title Case).
 *  - A record is skipped when its normalized name matches an exercise already in
 *    data.js or one imported earlier in the same run (no duplicates).
 *
 * Usage (from the repo root, with a local clone of the dataset):
 *   git clone --depth 1 https://github.com/hasaneyldrm/exercises-dataset ../exercises-dataset
 *   node scripts/import-exercise-dataset.js ../exercises-dataset/data/exercises.json
 *   npm run sync
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'src', 'exerciseDatasetCatalog.js');

const MUSCLE_BY_BODY_PART = {
  chest: 'chest',
  back: 'back',
  'upper legs': 'legs',
  'lower legs': 'legs',
  shoulders: 'shoulders',
  'upper arms': 'arms',
  'lower arms': 'arms',
  waist: 'core',
  cardio: 'cardio'
};
const CATEGORY_BY_MUSCLE = {
  chest: 'Chest', back: 'Back', legs: 'Legs & Glutes', shoulders: 'Shoulders',
  arms: 'Arms', core: 'Core', cardio: 'Cardio'
};
// Only the equipment types the app already offers in its filters.
const EQUIPMENT_MAP = {
  barbell: 'Barbell', 'ez barbell': 'Barbell', 'olympic barbell': 'Barbell', 'trap bar': 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  'leverage machine': 'Machine', 'sled machine': 'Machine',
  'body weight': 'Bodyweight',
  'smith machine': 'Smith Machine',
  band: 'Resistance Band', 'resistance band': 'Resistance Band'
};
const DEFAULTS_BY_MUSCLE = {
  core: { sets: 3, reps: 15 },
  cardio: { sets: 3, reps: 20 }
};

const TYPO_FIXES = [
  [/\brevers\b/g, 'reverse'],
  [/\bsitted\b/g, 'seated'],
  [/\bside bent\b/g, 'side bend'],
  [/\bstraigth\b/g, 'straight'],
  [/\bbicep curl\b/g, 'biceps curl']
];
const UPPER_WORDS = new Set(['ez', 'sz', 'jm', 'rdl', 'ohp', 'hiit', 'v', 't', 'w', 'y', 'x']);

function cleanName(raw) {
  let name = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  name = name.replace(/\s*\((male|female|back pov|side pov|front pov)\)/g, '');
  name = name.replace(/\s+v\.\s*\d+$/, '');
  name = name.replace(/(\d+)\s*(?:\u0432?\u00b0|degrees?\b)/g, '$1-degree');
  name = name.replace(/\s+-\s*$/, '').replace(/\s+-\s+\(/g, ' (');
  for (const [re, to] of TYPO_FIXES) name = name.replace(re, to);
  return name.replace(/\s+/g, ' ').trim();
}

function titleCase(name) {
  return name.replace(/[a-z0-9]+/g, (word, offset, whole) => {
    if (UPPER_WORDS.has(word) && (whole[offset + word.length] === '-' || word.length > 1)) return word.toUpperCase();
    return word[0].toUpperCase() + word.slice(1);
  });
}

const PHRASES = [
  [/push[- ]?ups?\b/g, ' pushup '], [/pull[- ]?ups?\b/g, ' pullup '], [/chin[- ]?ups?\b/g, ' chinup '],
  [/sit[- ]?ups?\b/g, ' situp '], [/step[- ]?ups?\b/g, ' stepup '], [/t[- ]bar\b/g, ' tbar '], [/v[- ]bar\b/g, ' vbar '],
  [/\b(ez|sz)[- ]?(bar|barbell)\b/g, ' ezbar '], [/skull ?crushers?/g, ' skullcrusher '],
  [/body ?weight/g, ' '], [/smith machine/g, ' smith '], [/\blever(age)?\b/g, ' machine '],
  [/\brdl\b/g, ' romanian deadlift '], [/\bohp\b/g, ' overhead press '], [/\bdb\b/g, ' dumbbell '],
  [/\bmilitary press\b/g, ' overhead press '], [/\bcalf press\b/g, ' calf raise '],
  [/\bone[- ](arm|leg)\b/g, ' single $1 '], [/\bresistance band\b/g, ' band ']
];
// Parentheses that only name an attachment or prop do not make a different exercise.
const PROP_WORDS = new Set(['with', 'rope', 'attachment', 'vbar', 'v', 'bar', 'on', 'a', 'box', 'step', 'staircase']);

// App exercises named with alternatives ("A / B") and the names they stand for.
const APP_ALIASES = {
  ex_decline_crunch: ['decline sit-up', 'decline crunch'],
  ex_chinups: ['chin-up', 'underhand grip chin-up'],
  ex_captains_chair: ["captain's chair knee raise", "captain's chair leg raise"],
  ex_jump_rope: ['jump rope', 'double unders'],
  ex_assault_bike: ['air bike sprints', 'assault bike sprints'],
  ex_stair_climber: ['stairmaster', 'stair climber'],
  ex_sled_push: ['sled push', 'prowler push'],
  ex_hex_press: ['dumbbell squeeze press', 'dumbbell hex press']
};
// Checked by hand: dataset records that are the same movement as an app exercise
// under a different wording, so they are not imported. datasetId -> app id.
const KNOWN_DUPLICATES = {
  '0599': 'ex_seated_leg_curl', '0586': 'ex_hamstring_curl', '0598': 'ex_hip_adduction',
  '0597': 'ex_hip_abduction', '1253': 'ex_donkey_calf_raise', '0605': 'ex_calf_raise',
  '1391': 'ex_leg_press_calf', '0085': 'ex_rdl', '0032': 'ex_deadlift', '0117': 'ex_sumo_deadlift',
  '0033': 'ex_decline_press', '1545': 'ex_zercher_squat', '0091': 'ex_seated_bb_press',
  '0031': 'ex_barbell_curl', '0378': 'ex_db_rear_delt', '0180': 'ex_seated_cable_row',
  '2188': 'ex_overhead_db_triceps', '1722': 'ex_overhead_cable_triceps', '0475': 'ex_hanging_leg_raise',
  '0860': 'ex_glute_kickback', '0766': 'ex_smith_overhead_press', '0774': 'ex_smith_ohp',
  '0374': 'ex_spider_curl', '0164': 'ex_cable_front_raise', '0277': 'ex_decline_crunch',
  '0003': 'ex_bicycle_crunches', // the dataset's "air bike" is the bicycle crunch
  '0739': 'ex_leg_press', '1463': 'ex_leg_press', '1464': 'ex_leg_press', '1425': 'ex_single_leg_press',
  '0738': 'ex_leg_press_calf', '0743': 'ex_hack_squat'
};
const STOP = new Set(['with', 'the', 'a', 'an', 'on', 'of', 'to', 'in', 'and', 'for', 'using', 'attachment', 'flat', 'exercise']);
const SINGULAR = { biceps: 'bicep', triceps: 'tricep', flye: 'fly', flyes: 'fly', flys: 'fly', flies: 'fly', crunches: 'crunch', presses: 'press' };

function tokens(name) {
  let s = ' ' + String(name).toLowerCase().replace(/[()\/,.'&+]/g, ' ') + ' ';
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  let list = s.split(/[^a-z0-9]+/).filter(Boolean)
    .map(t => SINGULAR[t] || (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t))
    .filter(t => !STOP.has(t));
  // "Incline Dumbbell Press" == "Dumbbell Incline Bench Press"
  if (list.includes('bench') && (list.includes('press') || list.includes('fly'))) list = list.filter(t => t !== 'bench');
  // "Cable Curl" == "Cable Biceps Curl"
  if (list.includes('curl')) list = list.filter(t => t !== 'bicep');
  return [...new Set(list)].sort();
}
function key(name) { return tokens(name).join(' '); }

// Dataset name key; parentheses that only name an attachment/prop are ignored.
function datasetKey(name) {
  const stripped = name.replace(/\(([^)]*)\)/g, (all, inner) => (tokens(inner).every(t => PROP_WORDS.has(t)) ? ' ' : all));
  return key(stripped);
}

// Keys of an app exercise: full name, name without parentheses, and hand-written aliases.
function appKeys(exercise) {
  const keys = new Set([key(exercise.name), key(exercise.name.replace(/\([^)]*\)/g, ' '))]);
  (APP_ALIASES[exercise.id] || []).forEach(alias => keys.add(key(alias)));
  keys.delete('');
  return keys;
}

function loadAppExercises() {
  const sandbox = { console: { warn() {}, log() {} } };
  sandbox.window = sandbox;
  const vm = require('vm');
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data.js'), 'utf8') + '\n;window.__FD = FIT_DATA;', sandbox);
  return sandbox.__FD.exercises.filter(ex => ex.source !== 'exercises-dataset');
}

function buildCatalog(records, appExercises) {
  const taken = new Map();
  appExercises.forEach(ex => appKeys(ex).forEach(k => taken.set(k, `app:${ex.id}`)));
  const appIds = new Set(appExercises.map(ex => ex.id));
  const out = [];
  const skipped = { duplicateOfApp: [], duplicateInDataset: [], unsupportedEquipment: {}, unsupportedBodyPart: {} };
  const sorted = [...records].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const rec of sorted) {
    const muscle = MUSCLE_BY_BODY_PART[rec.body_part];
    const equipment = EQUIPMENT_MAP[rec.equipment];
    if (!muscle) { skipped.unsupportedBodyPart[rec.body_part] = (skipped.unsupportedBodyPart[rec.body_part] || 0) + 1; continue; }
    if (!equipment) { skipped.unsupportedEquipment[rec.equipment] = (skipped.unsupportedEquipment[rec.equipment] || 0) + 1; continue; }
    const name = cleanName(rec.name);
    if (!/^[a-z0-9]/.test(name) || name.length < 3) continue;
    const k = datasetKey(name);
    const known = KNOWN_DUPLICATES[String(rec.id)];
    if (known && appIds.has(known)) { skipped.duplicateOfApp.push(`${rec.id} ${rec.name} -> app:${known} (curated)`); continue; }
    if (taken.has(k)) {
      const by = taken.get(k);
      (by.startsWith('app:') ? skipped.duplicateOfApp : skipped.duplicateInDataset).push(`${rec.id} ${rec.name} -> ${by}`);
      continue;
    }
    const id = `ex_ds_${String(rec.id).replace(/[^0-9a-z]/gi, '')}`;
    taken.set(k, id);
    const defaults = DEFAULTS_BY_MUSCLE[muscle] || { sets: 3, reps: 10 };
    out.push({
      id,
      name: titleCase(name),
      muscle,
      category: CATEGORY_BY_MUSCLE[muscle],
      equipment,
      unilateral: /\b(one|single)[ -](arm|leg)\b/.test(name),
      defaultSets: defaults.sets,
      defaultReps: defaults.reps,
      defaultWeight: 0,
      source: 'exercises-dataset',
      sourceId: String(rec.id)
    });
  }
  return { exercises: out, skipped };
}

// Compact rows keep the file small; the loader below expands them into the
// same shape as the exercises in data.js (data.js adds activation ranks).
function render(exercises) {
  const rows = exercises.map(ex => '    ' + JSON.stringify([ex.sourceId, ex.name, ex.muscle, ex.equipment, ex.unilateral ? 1 : 0])).join(',\r\n');
  return [
    '/**',
    ' * FitPulse - extra exercise catalog (GENERATED by scripts/import-exercise-dataset.js; do not edit by hand).',
    ' * Names, muscle group and equipment only - no media, images, GIFs or instructions.',
    ' * Source: hasaneyldrm/exercises-dataset (data/exercises.json), MIT License,',
    ' * Copyright (c) 2026 Hasan Emir Yildirim. Exercises already in data.js are not repeated.',
    ` * Items: ${exercises.length}`,
    ' */',
    '(function (root) {',
    `  var CATEGORY = ${JSON.stringify(CATEGORY_BY_MUSCLE)};`,
    `  var DEFAULTS = ${JSON.stringify(DEFAULTS_BY_MUSCLE)};`,
    '  // [datasetId, name, muscle, equipment, unilateral]',
    '  var ROWS = [',
    rows,
    '  ];',
    '  root.FITPULSE_DATASET_EXERCISES = ROWS.map(function (row) {',
    '    var defaults = DEFAULTS[row[2]] || { sets: 3, reps: 10 };',
    '    return {',
    "      id: 'ex_ds_' + row[0], name: row[1], muscle: row[2], category: CATEGORY[row[2]], equipment: row[3],",
    '      unilateral: row[4] === 1, defaultSets: defaults.sets, defaultReps: defaults.reps, defaultWeight: 0,',
    "      source: 'exercises-dataset', sourceId: row[0]",
    '    };',
    '  });',
    "})(typeof window !== 'undefined' ? window : globalThis);",
    ''
  ].join('\r\n');
}

if (require.main === module) {
  const input = process.argv[2];
  if (!input) { console.error('Usage: node scripts/import-exercise-dataset.js <path to data/exercises.json>'); process.exit(2); }
  const records = JSON.parse(fs.readFileSync(input, 'utf8'));
  const { exercises, skipped } = buildCatalog(records, loadAppExercises());
  fs.writeFileSync(OUT_FILE, render(exercises));
  console.log(`Imported ${exercises.length} of ${records.length} records -> ${path.relative(ROOT, OUT_FILE)}`);
  console.log(`Skipped: ${skipped.duplicateOfApp.length} already in the app, ${skipped.duplicateInDataset.length} duplicates inside the dataset`);
  console.log('Skipped body parts:', JSON.stringify(skipped.unsupportedBodyPart));
  console.log('Skipped equipment:', JSON.stringify(skipped.unsupportedEquipment));
  if (process.argv.includes('--verbose')) console.log(skipped.duplicateOfApp.join('\n'));
}

module.exports = { cleanName, titleCase, key, datasetKey, appKeys, buildCatalog, KNOWN_DUPLICATES };
