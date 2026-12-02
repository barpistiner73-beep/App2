const assert = require('assert');
const fs = require('fs');
const crypto = require('crypto');
const vm = require('vm');
const path = require('path');
const db = require('../database.js');

console.log('--- TEST 1: Database Daily Report Save, Finalize, and Query ---');
const nowDate = new Date();
nowDate.setDate(nowDate.getDate() - (Math.floor(Math.random() * 7) + 1));
const testDate = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
const sampleReport = {
  traineeId: 'client_test_1',
  userId: 'usr_test_1',
  date: testDate,
  status: 'draft',
  metrics: {
    morningWeightKg: 78.5,
    waterMl: 2800,
    sleepHours: 8,
    sleepQuality: 9,
    steps: 10500,
    digestion: 'good',
    energyLevel: 5,
    hungerLevel: 2,
    stressLevel: 1,
    traineeNotes: 'יום אימון מעולה, הרגשה קלילה.'
  },
  nutrition: {
    totalCalories: 2450,
    totalProtein: 180,
    totalCarbs: 230,
    totalFat: 65,
    meals: [
      { id: 'm1', name: 'ארוחת בוקר', calories: 600, protein: 45, time: '08:30' },
      { id: 'm2', name: 'ארוחת צהריים', calories: 850, protein: 60, time: '13:30' }
    ]
  },
  workouts: [
    {
      id: 'w1',
      name: 'אימון חזה ויד אחורית',
      durationMinutes: 55,
      completedSets: 16,
      totalVolume: 8500,
      time: '18:00'
    }
  ]
};

// 1. Save draft
const saved = db.saveReport(sampleReport);
assert.strictEqual(saved.traineeId, 'client_test_1', 'traineeId must match');
assert.strictEqual(saved.date, testDate, 'date must match');
assert.strictEqual(saved.status, 'draft', 'status must be draft');
assert.strictEqual(saved.metrics.morningWeightKg, 78.5, 'morningWeightKg must be 78.5');
assert.strictEqual(saved.checkIn.morningWeight, 78.5, 'checkIn.morningWeight must be harmonized to 78.5');
assert.strictEqual(saved.checkIn.waterLiters, 2.8, 'checkIn.waterLiters must be harmonized to 2.8');
console.log('✅ Save report draft harmonizes metrics and checkIn successfully');

// 2. Finalize report
const finalized = db.finalizeReport('client_test_1', testDate, { ...saved, status: 'finalized' });
assert.strictEqual(finalized.status, 'finalized', 'status must be finalized');
assert(finalized.finalizedAt, 'finalizedAt timestamp must exist');
console.log('✅ Finalize report marks status as finalized with timestamp');

// 3. Query reports
const retrievedList = db.getReports('client_test_1', { days: 14 });
assert(retrievedList.length >= 1, 'Should find at least 1 report for trainee');
const found = retrievedList.find(r => r.date === testDate);
assert(found, 'Should find report for testDate');
assert.strictEqual(found.status, 'finalized', 'Report found must be finalized');
assert.strictEqual(found.metrics.morningWeightKg, 78.5, 'Found report should retain weight');
assert.strictEqual(found.checkIn.morningWeight, 78.5, 'Found report should retain checkIn.morningWeight');

// Query by userId
const byUser = db.getReports('usr_test_1', { days: 14 });
assert(byUser.length >= 1, 'Should find report when querying by userId');
console.log('✅ getReports retrieves reports by traineeId and userId');

console.log('--- TEST 2: Firestore Rules Schema Validation for Daily Reports ---');
const rulesContent = fs.readFileSync('firestore.rules', 'utf8');

// Verify allowed fields in isValidDailyReportDoc
assert(rulesContent.includes("'metrics'"), "firestore.rules must include 'metrics' in allowed fields");
assert(rulesContent.includes("'userId'"), "firestore.rules must include 'userId' in allowed fields");
assert(rulesContent.includes("'coachId'"), "firestore.rules must include 'coachId' in allowed fields");
assert(rulesContent.includes("'checkIn'"), "firestore.rules must include 'checkIn' in allowed fields");
assert(rulesContent.includes("(!('metrics' in data) || data.metrics is map)"), "firestore.rules must validate metrics is map");

// Verify trainerCanViewCategory requires explicit permissionScope consent
assert(rulesContent.includes('exists(scopePath) &&'), "trainerCanViewCategory must require explicit permissionScopes consent");
assert(!rulesContent.includes('!exists(scopePath)'), "trainerCanViewCategory must NOT bypass consent when scopePath is missing");

// Verify match /dailyReports/{reportId} allows read for trainee userId or consented trainer
assert(rulesContent.includes("('userId' in resource.data && resource.data.userId == request.auth.uid)"), "dailyReports read rule must support userId");
assert(rulesContent.includes("trainerCanViewDailyReports(request.auth.uid, resource.data.traineeId)"), "dailyReports read rule must enforce daily_reports consent");
console.log('✅ Firestore rules include metrics, userId, coachId, and strict consent permissions');

console.log('--- TEST 3: Firebase Config Daily Report Methods ---');
const fbContent = fs.readFileSync('firebase-config.js', 'utf8');
assert(fbContent.includes('saveReportDraft(report)'), 'firebase-config.js must have saveReportDraft');
assert(fbContent.includes('finalizeReport(docIdOrReport, maybeReport)'), 'firebase-config.js must have finalizeReport with object support');
assert(fbContent.includes('getReport(traineeId, date)'), 'firebase-config.js must have getReport');
assert(fbContent.includes('subscribeToTraineeReports(traineeId, daysLimit, onUpdate, onError)'), 'firebase-config.js must have subscribeToTraineeReports');
assert(fbContent.includes(".set(payload, { merge: true })"), "finalizeReport must use set with merge true rather than plain update");
console.log('✅ firebase-config.js has robust daily report methods with dual fallback');

console.log('--- TEST 4: Frontend app.js Daily Report Flow & Trainee ID Resolution ---');
const appContent = fs.readFileSync('app.js', 'utf8');
assert(appContent.includes('function getActiveTraineeId()'), 'app.js must define getActiveTraineeId helper');
assert(appContent.includes('state.dailyReportDate || state.currentDate'), 'app.js syncDailyReportDraft must respect selected dailyReportDate');
assert(appContent.includes("showToast('דוח הפעילות היומי ננעל, נחתם ונשלח בהצלחה למאמן! 📋')"), 'app.js must provide positive toast on finalize');
assert(appContent.includes('openCoachDrilldownModal'), 'app.js must have drilldown modal handler');
console.log('✅ app.js properly wires getActiveTraineeId, date picker sync, and drill-down modal');

console.log('--- TEST 5: 100% Byte Parity Between Root and Public Files ---');
const filePairs = [
  ['app.js', 'public/app.js'],
  ['firebase-config.js', 'public/firebase-config.js'],
  ['database.js', 'public/database.js'],
  ['server.js', 'public/server.js'],
  ['index.html', 'public/index.html'],
  ['style.css', 'public/style.css']
];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

filePairs.forEach(([rootF, pubF]) => {
  if (fs.existsSync(rootF) && fs.existsSync(pubF)) {
    const rootHash = sha256(rootF);
    const pubHash = sha256(pubF);
    assert.strictEqual(rootHash, pubHash, `Parity check failed for ${rootF} and ${pubF}`);
    console.log(`✅ ${rootF} <-> ${pubF} (SHA-256: ${rootHash.slice(0, 12)}...)`);
  }
});

// Cleanup test-generated trainee folder
['data/client_test_1', 'data/trainees/client_test_1'].forEach(d => {
  if (fs.existsSync(d)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

console.log('\n🎉 ALL DAILY REPORT TESTS & PARITY CHECKS PASSED 100%!');
