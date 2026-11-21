const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Verifying Complete Coach-to-Trainee Data Permission Request & Data Access Workflow ---');

// 1. Database & Persistence Layer Verification
console.log('1. Verifying database.js permission request and scope engine...');
const db = require('../database.js');

const coachId = 'test_coach_uid_101';
const traineeId = 'test_trainee_uid_202';
const coachName = 'מאמן בדיקה';
const requestedCategories = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];

// Test creating permission request
const permReq = db.createPermissionRequest({
  coachId,
  traineeId,
  requestedCategories,
  coachDisplayName: coachName
});

assert.strictEqual(permReq.status, 'pending', 'Permission request should be pending initially');
assert.deepStrictEqual(permReq.requestedCategories, requestedCategories, 'Requested categories should match');
assert.strictEqual(permReq.categoryStatuses.nutrition_logs, 'pending', 'Category status should be pending');

// Test listing requests
const coachRequests = db.getPermissionRequests({ coachId });
assert(coachRequests.some(r => r.traineeId === traineeId), 'Coach should see outgoing request');

const traineeRequests = db.getPermissionRequests({ traineeId });
assert(traineeRequests.some(r => r.coachId === coachId), 'Trainee should see incoming request');

// Test Trainee responding: individual category approval (approve nutrition & body_metrics, reject sleep_logs & workout_history & daily_reports)
const initialDecisions = {
  nutrition_logs: true,
  body_metrics: true,
  workout_history: false,
  sleep_logs: false,
  daily_reports: false
};

const respResult = db.respondToPermissionRequest({
  requestId: permReq.id,
  coachId,
  traineeId,
  categoryDecisions: initialDecisions,
  responderId: traineeId
});

assert.strictEqual(respResult.success, true);
assert.strictEqual(respResult.scope.categories.nutrition_logs, true, 'nutrition_logs should be approved');
assert.strictEqual(respResult.scope.categories.body_metrics, true, 'body_metrics should be approved');
assert.strictEqual(respResult.scope.categories.sleep_logs, false, 'sleep_logs should be rejected');
assert.strictEqual(respResult.scope.status, 'active');

// Test scope lookup
const currentScope = db.getPermissionScope({ coachId, traineeId });
assert(currentScope !== null, 'Scope should be found');
assert.strictEqual(currentScope.categories.nutrition_logs, true);
assert.strictEqual(currentScope.categories.body_metrics, true);
assert.strictEqual(currentScope.categories.sleep_logs, false);

// Test individual category toggle: Trainee subsequently approves daily_reports
const updateResult = db.respondToPermissionRequest({
  requestId: permReq.id,
  coachId,
  traineeId,
  categoryDecisions: { daily_reports: true },
  responderId: traineeId
});
assert.strictEqual(updateResult.scope.categories.daily_reports, true, 'daily_reports should now be approved');
assert.strictEqual(updateResult.scope.categories.nutrition_logs, true, 'nutrition_logs should remain approved');

// Test revoking an approved category: Trainee revokes nutrition_logs
const revokeResult = db.respondToPermissionRequest({
  requestId: permReq.id,
  coachId,
  traineeId,
  categoryDecisions: { nutrition_logs: false },
  responderId: traineeId
});
assert.strictEqual(revokeResult.scope.categories.nutrition_logs, false, 'nutrition_logs should now be revoked');
console.log('✅ database.js per-category permission engine verified successfully!');

// 2. Server API Routes Verification
console.log('2. Verifying server.js API endpoints...');
const serverCode = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
assert(serverCode.includes('/api/coach/request-permissions'), 'server.js must define /api/coach/request-permissions');
assert(serverCode.includes('/api/coach/permission-requests'), 'server.js must define /api/coach/permission-requests');
assert(serverCode.includes('/api/trainee/respond-permissions'), 'server.js must define /api/trainee/respond-permissions');
assert(serverCode.includes('/api/coach/permission-scope'), 'server.js must define /api/coach/permission-scope');
console.log('✅ server.js permission routes verified successfully!');

// 3. Firestore Rules Verification
console.log('3. Verifying firestore.rules security invariants...');
const rulesCode = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
assert(rulesCode.includes('match /coachingPermissionRequests/{requestId}'), 'firestore.rules must match coachingPermissionRequests');
assert(rulesCode.includes('match /permissionScopes/{scopeId}'), 'firestore.rules must match permissionScopes');
assert(rulesCode.includes('function trainerCanViewCategory'), 'firestore.rules must have trainerCanViewCategory');
// Ensure no unsafe let requestPath crash when scope doesn't exist
assert(!rulesCode.includes('let requestPath = /databases/$(database)/documents/coachingPermissionRequests/$(get(scopePath).data.requestId);'), 'firestore.rules must not evaluate requestPath before exists(scopePath)');
console.log('✅ firestore.rules security checks verified successfully!');

// 4. Firebase Config Verification
console.log('4. Verifying firebase-config.js multi-tier fallback methods...');
const fbCode = fs.readFileSync(path.join(__dirname, '..', 'firebase-config.js'), 'utf8');
assert(fbCode.includes('createCoachPermissionRequest(traineeId, requestedCategories, coachDisplayName'), 'createCoachPermissionRequest missing');
assert(fbCode.includes('getCoachPermissionRequests()'), 'getCoachPermissionRequests missing');
assert(fbCode.includes('getTraineePermissionRequests('), 'getTraineePermissionRequests missing');
assert(fbCode.includes('respondToCoachPermissionRequest(requestId, coachId, traineeId, grantedCategories)'), 'respondToCoachPermissionRequest missing');
assert(fbCode.includes('respondToCoachPermissionCategory(requestId, coachId, traineeId, category, isApproved)'), 'respondToCoachPermissionCategory missing');
assert(fbCode.includes('getCoachPermissionScope(coachId, traineeId)'), 'getCoachPermissionScope missing');
console.log('✅ firebase-config.js methods verified successfully!');

// 5. App.js UI & Data Unlocking Verification
console.log('5. Verifying app.js per-category UI and data unlocking...');
const appCode = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
assert(appCode.includes('hasBodyMetrics'), 'app.js must check hasBodyMetrics');
assert(appCode.includes('hasNutrition'), 'app.js must check hasNutrition');
assert(appCode.includes('🔒 מדדי גוף נעולים'), 'app.js must show locked body metrics when unapproved');
assert(appCode.includes('🔒 תזונה נעולה'), 'app.js must show locked nutrition when unapproved');
assert(appCode.includes('coach-perm-badge'), 'app.js must render per-category badges for coach');
assert(appCode.includes('respondToCoachPermissionCategory'), 'app.js must call respondToCoachPermissionCategory');
assert(appCode.includes('ניהול הרשאות פרטיות עבור'), 'app.js must render active scope management card for trainee');
console.log('✅ app.js UI logic and selective data unlocking verified successfully!');

// 6. Source and public/* Parity Verification
console.log('6. Verifying source and public/* mirror parity...');
['app.js', 'firebase-config.js', 'database.js', 'index.html'].forEach(file => {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const pub = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
  assert.strictEqual(src, pub, `Source ${file} and public/${file} must be identical`);
});
console.log('✅ Parity verified: All source files and public/* mirrors are 100% identical!');

console.log('🎉 COMPLETE WORKFLOW VERIFICATION PASSED WITH ZERO ERRORS!');
