// Runs every test/verify_*.js script and reports pass/fail.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// Tests run against a temporary copy of the private data so they never modify data/.
const os = require('os');
const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpulse-test-data-'));
for (const rel of ['fitpulse_db.json', 'trainees']) {
  const src = path.join(ROOT, 'data', rel);
  if (fs.existsSync(src)) fs.cpSync(src, path.join(tmpData, rel), { recursive: true });
}
const env = { ...process.env, FITPULSE_DATA_DIR: tmpData };

const tests = fs.readdirSync(path.join(ROOT, 'test')).filter(f => f.endsWith('.js')).sort();
const failed = [];
tests.forEach(t => {
  const r = spawnSync(process.execPath, [path.join('test', t)], { cwd: ROOT, env, encoding: 'utf8', timeout: 120000 });
  if (r.status === 0) console.log(`PASS ${t}`);
  else { failed.push(t); console.log(`FAIL ${t}\n${(r.stdout || '').slice(-1500)}${(r.stderr || '').slice(-1500)}`); }
});
fs.rmSync(tmpData, { recursive: true, force: true });
console.log(`\n${tests.length - failed.length}/${tests.length} test files passed.`);
process.exit(failed.length ? 1 : 0);
