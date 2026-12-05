/**
 * FitPulse food database + root -> public/ sync.
 *
 * Canonical source:  data/israeli_culinary_database/foods_catalog.json (root)
 * Generated from it: data/israeli_culinary_database/israeli_food_data.js + index.json
 * Mirrored to:       public/data/israeli_culinary_database/ (what Firebase Hosting serves)
 *
 * Root is where you edit frontend files; public/ is the deployable copy.
 * Run `npm run sync` after editing frontend files, before `firebase deploy`.
 *
 *   node scripts/sync-public.js          -> rebuild food module + sync everything
 *   node scripts/sync-public.js --check  -> exit 1 if public/ differs from root
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const FOOD_DIR_REL = path.join('data', 'israeli_culinary_database');
const FOOD_DIR = path.join(ROOT, FOOD_DIR_REL);
const CATALOG_FILE = path.join(FOOD_DIR, 'foods_catalog.json');

// Frontend / PWA files that must be identical in root and public/.
// Server-only files (server.js, database.js, data/fitpulse_db.json, data/trainees/) are NOT here.
const FRONTEND_FILES = [
  'index.html', 'app.js', 'data.js', 'firebase-config.js', 'style.css', 'manifest.json', 'sw.js'
];
const FRONTEND_DIRS = ['icons', 'src', FOOD_DIR_REL];
// Runtime telemetry written by the food worker: gitignored, never synced.
const SKIP_FILES = new Set([path.join(FOOD_DIR_REL, 'worker_status.json')]);

function listFiles(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .filter(d => d.isFile())
    .map(d => path.join(rel, d.name))
    .filter(f => !SKIP_FILES.has(f));
}

function syncedFiles() {
  return [...FRONTEND_FILES, ...FRONTEND_DIRS.flatMap(listFiles)];
}

function renderFoodModule(catalog) {
  return `/**
 * FitPulse Israeli Culinary & Food Database (Client Ingestion Module)
 * Total Verified Items: ${catalog.length}
 */
(function() {
  const ISRAELI_FOODS = ${JSON.stringify(catalog, null, 2)};
  
  if (typeof window !== 'undefined') {
    window.ISRAELI_FOODS_CATALOG = ISRAELI_FOODS;
    if (window.FIT_DATA && Array.isArray(window.FIT_DATA.foodsDatabase)) {
      const existingIds = new Set(window.FIT_DATA.foodsDatabase.map(f => f.id));
      ISRAELI_FOODS.forEach(food => {
        if (!existingIds.has(food.id)) {
          window.FIT_DATA.foodsDatabase.push({
            id: food.id,
            name: food.name,
            nameEn: food.nameEn,
            brand: food.brand,
            category: food.category === 'dairy_protein' ? 'dairy' : (food.category === 'hummus_falafel' || food.category === 'shawarma_meat' ? 'chains' : (food.category === 'sweets_desserts' ? 'fats' : food.category)),
            categoryName: food.categoryName,
            unitName: food.unitName,
            defaultGrams: food.defaultGrams,
            calories: food.calories,
            protein: food.protein,
            carbs: food.carbs,
            fat: food.fat,
            fiber: food.fiber || 0,
            sodium: food.sodium || 0,
            sugar: food.sugar || 0,
            tags: food.dietaryTags || [],
            icon: food.category === 'dairy_protein' ? '🥛' : (food.category === 'hummus_falafel' ? '🧆' : (food.category === 'shawarma_meat' ? '🥩' : (food.category === 'bakery_pastry' ? '🥐' : (food.category === 'sweets_desserts' ? '🍦' : '🍽️')))),
            source: 'FitPulse Israeli Culinary & Food Database'
          });
          existingIds.add(food.id);
        }
      });
      console.log('[FitPulse] Israeli Culinary Database merged ' + ISRAELI_FOODS.length + ' verified items into foodsDatabase.');
    }
  }
  
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ISRAELI_FOODS;
  }
})();
`;
}

function buildFoodDatabase() {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
  if (!Array.isArray(catalog)) throw new Error('foods_catalog.json must be an array');
  const ids = new Set();
  catalog.forEach(f => {
    if (!f || !f.id) throw new Error('Every food needs an id');
    if (ids.has(f.id)) throw new Error(`Duplicate food id: ${f.id}`);
    ids.add(f.id);
  });
  fs.writeFileSync(path.join(FOOD_DIR, 'israeli_food_data.js'), renderFoodModule(catalog), 'utf8');

  const indexFile = path.join(FOOD_DIR, 'index.json');
  let index = {};
  try { index = JSON.parse(fs.readFileSync(indexFile, 'utf8')); } catch (e) {}
  if (index.totalItems !== catalog.length) {
    index = { title: 'FitPulse Israeli Culinary & Food Database', version: '2.1.0', ...index, totalItems: catalog.length };
    fs.writeFileSync(indexFile, JSON.stringify(index, null, 2), 'utf8');
  }
  return catalog.length;
}

function syncPublic() {
  const copied = [];
  syncedFiles().forEach(rel => {
    const src = path.join(ROOT, rel);
    const dest = path.join(PUBLIC, rel);
    const srcBuf = fs.readFileSync(src);
    if (fs.existsSync(dest) && fs.readFileSync(dest).equals(srcBuf)) return;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, srcBuf);
    copied.push(rel);
  });
  return copied;
}

function checkParity() {
  return syncedFiles().filter(rel => {
    const dest = path.join(PUBLIC, rel);
    return !fs.existsSync(dest) || !fs.readFileSync(dest).equals(fs.readFileSync(path.join(ROOT, rel)));
  });
}

module.exports = { buildFoodDatabase, syncPublic, checkParity, syncedFiles, FRONTEND_FILES, FRONTEND_DIRS };

if (require.main === module) {
  if (process.argv.includes('--check')) {
    const diffs = checkParity();
    if (diffs.length) {
      console.error('public/ is out of sync with root for:\n  ' + diffs.join('\n  ') + '\nRun: npm run sync');
      process.exit(1);
    }
    console.log(`public/ matches root (${syncedFiles().length} files).`);
  } else {
    const count = buildFoodDatabase();
    const copied = syncPublic();
    console.log(`Food database: ${count} items. Synced ${copied.length} file(s) to public/.`);
    copied.forEach(f => console.log('  ' + f));
  }
}
