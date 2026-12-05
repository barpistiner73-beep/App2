// Runs `node --check` on every project .js file (skips node_modules, .git, .agents, public/ mirrors).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SKIP = new Set(['node_modules', '.git', '.agents', '.firebase', 'public', 'data', 'lib', 'backend']);
const files = [];
(function walk(dir) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(d => {
    if (SKIP.has(d.name) && dir === ROOT) return;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) { if (!['node_modules', '.git'].includes(d.name)) walk(full); }
    else if (d.name.endsWith('.js')) files.push(full);
  });
})(ROOT);
files.push(path.join(ROOT, 'data', 'israeli_culinary_database', 'israeli_food_data.js'));

let failed = 0;
files.forEach(f => {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { failed++; console.error(`SYNTAX ERROR ${path.relative(ROOT, f)}\n${e.stderr}`); }
});
console.log(`${files.length - failed}/${files.length} files passed node --check.`);
process.exit(failed ? 1 : 0);
