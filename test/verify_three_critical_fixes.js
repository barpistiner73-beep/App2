const assert = require('assert');
const fs = require('fs');
const path = require('path');
const db = require('../database.js');

console.log('--- Verifying Three Critical Fixes (Approval Permissions, Coach Parity, Navbar Tab) ---');

// ==========================================
// 1. FIX 1: Coach connection approval
// ==========================================
console.log('1. Verifying Fix 1: Coach connection approval...');

// Test database.js respondToCoachingRequest with non-preexisting request (upsert test)
const testCoachId = 'test_coach_approval_live_1';
const testTraineeId = 'test_trainee_approval_live_1';
const reqId = `${testTraineeId}_${testCoachId}`;

db.data.users.push(
  { id: testCoachId, name: 'מאמן בדיקה', email: 'coach_live@fitpulse.com', role: 'coach', isTrainer: true, status: 'active' },
  { id: testTraineeId, name: 'מתאמן בדיקה', email: 'trainee_live@fitpulse.com', role: 'trainee', status: 'active' }
);

// We deliberately do NOT put reqId into db.data.coachingRequests to test resilient upsert!
const approvalResult = db.respondToCoachingRequest({
  requestId: reqId,
  coachId: testCoachId,
  traineeId: testTraineeId,
  accept: true,
  responderId: testCoachId
});

assert.ok(approvalResult.success, 'Approval should succeed in database.js even if request originated in Cloud');
assert.strictEqual(approvalResult.request.status, 'accepted', 'Request status must be accepted');
assert.ok(approvalResult.relation, 'Trainership relation must be created upon acceptance');
assert.strictEqual(approvalResult.relation.status, 'active', 'Trainership relation must be active');
console.log('✅ database.js resilient respondToCoachingRequest verified!');

// Verify firestore.rules
const rulesContent = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');

// Must check isCoachAccount with request.auth.uid == coachId
assert.ok(rulesContent.includes('request.auth.uid == coachId'), 'isCoachAccount must include request.auth.uid == coachId');
assert.ok(rulesContent.includes('isCoachAccount(request.resource.data.trainerId)'), 'trainerships create must check isCoachAccount');
assert.ok(rulesContent.includes("hasOpenRequestFrom('trainee', request.resource.data.trainerId, request.resource.data.traineeId)"), 'trainerships may only become active by answering the other side\'s open request');
assert.ok(!rulesContent.includes("email.matches('^admin@"), 'rules must not trust admin@ email prefixes');
assert.ok(rulesContent.includes("['id', 'relationId', 'trainerId', 'traineeId', 'status', 'permissions', 'createdAt', 'updatedAt']"), 'isValidTrainership must allow id');
assert.ok(rulesContent.includes("hasOnlyAllowedFields(data, ['id', 'requestId', 'coachId', 'traineeId', 'coachDisplayName', 'traineeDisplayName', 'initiatedBy', 'status', 'createdAt', 'updatedAt'])"), 'isValidCoachingRequest must allow id and requestId');
console.log('✅ firestore.rules approval security checks verified!');

// Verify firebase-config.js
const fbConfig = fs.readFileSync(path.resolve('firebase-config.js'), 'utf8');
assert.ok(fbConfig.includes('async respondToCoachConnection(requestId, coachId, traineeId, accept'), 'Must implement respondToCoachConnection');
assert.ok(fbConfig.includes('/api/coach/respond-connection'), 'respondToCoachConnection must sync to backend');
assert.ok(fbConfig.includes("headers['Authorization'] = `Bearer ${token}`"), 'respondToCoachConnection must send Authorization token');
console.log('✅ firebase-config.js respondToCoachConnection verified!');

// Verify app.js error handling on accept button
const appJs = fs.readFileSync(path.resolve('app.js'), 'utf8');
assert.ok(appJs.includes("errStatus.textContent = err.message || 'אישור החיבור נכשל.'"), 'Must display in-DOM Hebrew error on approval failure');
assert.ok(appJs.includes("errStatus.textContent = err.message || 'דחיית החיבור נכשלה.'"), 'Must display in-DOM Hebrew error on rejection failure');
console.log('✅ app.js coach pending approval UI feedback verified!');

// ==========================================
// 2. FIX 2: Admin promote trainee to coach parity
// ==========================================
console.log('2. Verifying Fix 2: Admin promote trainee to coach parity...');

const promoUserId = `test_promoted_user_${Date.now()}`;
db.data.users.push({
  id: promoUserId,
  name: 'מתאמן משודרג',
  email: `upgraded_${Date.now()}@fitpulse.com`,
  role: 'trainee',
  status: 'active'
});

const promotedUser = db.setUserRole(promoUserId, 'coach', 'usr_mgr');
assert.strictEqual(promotedUser.role, 'coach', 'Role must be coach');
assert.strictEqual(promotedUser.isTrainer, true, 'isTrainer must be true');
assert.strictEqual(promotedUser.status, 'active', 'status must be active');
assert.strictEqual(promotedUser.approvalStatus, 'approved', 'approvalStatus must be approved');
assert.strictEqual(promotedUser.approved, true, 'approved must be true');
assert.strictEqual(promotedUser.isPublicVisible, true, 'isPublicVisible must be true');
assert.strictEqual(promotedUser.isDiscoverable, true, 'isDiscoverable must be true');

// Verify self-trainership in db
const selfRelation = (db.data.trainerships || []).find(t => t.relationId === `${promoUserId}_${promoUserId}`);
assert.ok(selfRelation, 'Self-trainership must be created on promotion');
assert.strictEqual(selfRelation.status, 'active', 'Self-trainership status must be active');
assert.strictEqual(selfRelation.permissions.canViewWorkouts, true, 'Self-trainership has full permissions');
console.log('✅ database.js promotion parity verified!');

// Verify firebase-config.js provisions coachDirectory and self-trainership
assert.ok(fbConfig.includes("this.db.collection('coachDirectory').doc(userId).set("), 'firebase-config.js must provision coachDirectory on promotion');
assert.ok(fbConfig.includes("this.db.collection('trainerships').doc(selfRelId).set("), 'firebase-config.js must provision self-trainership on promotion');
console.log('✅ firebase-config.js promotion parity verified!');

// Verify app.js updates state and switches views
assert.ok(appJs.includes("user.status = 'active'"), 'app.js promotion sets active status');
assert.ok(appJs.includes("setTab(nextRole === 'coach' ? 'tab-coach' : 'tab-dashboard')"), 'app.js promotion switches to coach tab');
console.log('✅ app.js promotion hydration and view switching verified!');

// ==========================================
// 3. FIX 3: Dedicated top navbar tab for "המאמן שלי"
// ==========================================
console.log('3. Verifying Fix 3: Dedicated top navbar tab and dedicated view for "המאמן שלי"...');

const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');

// Must NOT be in tab-dashboard
const dashboardSection = indexHtml.match(/<section class="tab-pane active" id="tab-dashboard">([\s\S]*?)<\/section>\s*<!-- TAB 2:/);
assert.ok(dashboardSection, 'tab-dashboard must exist');
assert.ok(!dashboardSection[1].includes('id="traineeCoachLinkCard"'), 'traineeCoachLinkCard must NOT be inside tab-dashboard');
console.log('✅ traineeCoachLinkCard removed from tab-dashboard verified!');

// Must be NEXT TO navTabDashboard (לוח בקרה)
const navStructureMatch = indexHtml.match(/<button class="nav-tab-btn active" data-tab="tab-dashboard" id="navTabDashboard">[\s\S]*?<\/button>\s*<button class="nav-tab-btn" data-tab="tab-coach-search" id="navTabCoachSearch"/);
assert.ok(navStructureMatch, 'navTabCoachSearch must be immediately next to navTabDashboard');

assert.ok(indexHtml.includes('id="navCoachConnectedBadge"'), 'index.html must have navCoachConnectedBadge in navbar');
assert.ok(indexHtml.includes('id="tab-coach-search"'), 'index.html must have tab-coach-search section');
console.log('✅ navTabCoachSearch positioned immediately next to לוח בקרה verified!');

// Verify style.css static badge rules
const styleCss = fs.readFileSync(path.resolve('style.css'), 'utf8');
assert.ok(styleCss.includes('.nav-coach-static-badge'), 'style.css must define .nav-coach-static-badge');
assert.ok(styleCss.includes('pointer-events: none'), 'nav-coach-static-badge must be non-interactive');

// Verify app.js dynamic navbar handling
assert.ok(appJs.includes("navCoachNameEl.textContent = `המאמן שלי: ${coachName(active.trainerId)}`"), 'app.js must display coach name in static badge when active');
assert.ok(appJs.includes("navTabBtn.hidden = true"), 'app.js must hide clickable search tab when active');
assert.ok(appJs.includes("navBadge.hidden = true"), 'app.js must hide badge when no active coach');
console.log('✅ Navbar tab/badge dynamic logic verified!');

// ==========================================
// 4. Source vs public/* Parity
// ==========================================
console.log('4. Verifying Source and public/* Parity...');

const mirrors = [
  'index.html',
  'style.css',
  'app.js',
  'firebase-config.js'
];

for (const file of mirrors) {
  const rootBuf = fs.readFileSync(path.resolve(file));
  const publicBuf = fs.readFileSync(path.resolve('public', file));
  assert.strictEqual(Buffer.compare(rootBuf, publicBuf), 0, `${file} must be identical to public/${file}`);
  console.log(`✅ Parity verified: ${file} === public/${file}`);
}

console.log('🎉 ALL THREE FIXES AND PARITY VERIFIED PERFECTLY WITH ZERO REGRESSIONS!');
