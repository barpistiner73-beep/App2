const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('--- Testing Coach Visibility Toggle & Trainee "My Coach" UI Adaptations ---');

// 1. Verify Firestore Rules Structure
console.log('1. Verifying firestore.rules security invariants...');
const firestoreRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');

// Check owner safe visibility toggle rule
assert.ok(
  firestoreRules.includes("request.resource.data.diff(resource.data).affectedKeys().hasOnly(['isPublicVisible', 'isDiscoverable'])"),
  'firestore.rules must allow owner safe visibility toggle restricted to isPublicVisible & isDiscoverable'
);
assert.ok(
  firestoreRules.includes("(!('isPublicVisible' in request.resource.data) || request.resource.data.isPublicVisible is bool)"),
  'firestore.rules must validate boolean type for isPublicVisible'
);

// Check isCoachAccount in firestore.rules
assert.ok(
  firestoreRules.includes("('role' in request.auth.token && request.auth.token.role in ['coach', 'manager', 'trainer'])"),
  'isCoachAccount must check role in auth token'
);
assert.ok(
  firestoreRules.includes("get(/databases/$(database)/documents/users/$(coachId)).data.status in ['active', 'approved', 'pending_approval']"),
  'isCoachAccount must allow coaches with active/approved/pending_approval status'
);

// Check coachDirectory match rules
assert.ok(
  firestoreRules.includes("match /coachDirectory/{coachId}"),
  'firestore.rules must contain coachDirectory match'
);
assert.ok(
  firestoreRules.includes("allow update: if isOwner(coachId) &&"),
  'coachDirectory must allow owner update'
);
assert.ok(
  firestoreRules.includes("hasOnly(['displayName', 'name', 'email', 'specialty', 'isDiscoverable', 'isPublicVisible', 'updatedAt'])"),
  'isValidCoachDirectoryUpdate must allow standard directory fields'
);
console.log('✅ firestore.rules security checks passed!');

// 2. Verify Database setCoachVisibility and getDiscoverableCoaches
console.log('2. Verifying database.js coach visibility behavior...');
const db = require('../database.js');

// Create test coach
const testCoachId = 'test_coach_' + Date.now();
if (!db.data.users) db.data.users = [];
db.data.users.push({
  id: testCoachId,
  userId: testCoachId,
  name: 'מאמן בדיקה ייחודי',
  fullName: 'מאמן בדיקה ייחודי',
  role: 'coach',
  isTrainer: true,
  status: 'active',
  approvalStatus: 'approved',
  isPublicVisible: true
});

let discoverable = db.getDiscoverableCoaches('ייחודי');
assert.strictEqual(discoverable.length, 1, 'New coach should be discoverable by default');
assert.strictEqual(discoverable[0].id, testCoachId);

// Toggle visibility to false
db.setCoachVisibility(testCoachId, false);
discoverable = db.getDiscoverableCoaches('ייחודי');
assert.strictEqual(discoverable.length, 0, 'Coach should NOT be discoverable when isPublicVisible is false');

// Toggle visibility back to true
db.setCoachVisibility(testCoachId, true);
discoverable = db.getDiscoverableCoaches('ייחודי');
assert.strictEqual(discoverable.length, 1, 'Coach should be discoverable again when isPublicVisible is true');
console.log('✅ database.js coach visibility toggle verified!');

// 3. Verify HTML & CSS Structure
console.log('3. Verifying index.html and style.css for "המאמן שלי" and coach directory toggle...');
const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
const publicIndexHtml = fs.readFileSync(path.resolve('public/index.html'), 'utf8');
const styleCss = fs.readFileSync(path.resolve('style.css'), 'utf8');
const publicStyleCss = fs.readFileSync(path.resolve('public/style.css'), 'utf8');

assert.strictEqual(indexHtml, publicIndexHtml, 'index.html and public/index.html must be identical');
assert.strictEqual(styleCss, publicStyleCss, 'style.css and public/style.css must be identical');

// Check trainee coach link card elements
assert.ok(indexHtml.includes('id="traineeCoachLinkCard"'), 'Must have traineeCoachLinkCard');
assert.ok(indexHtml.includes('id="traineeCoachActiveBox"'), 'Must have traineeCoachActiveBox');
assert.ok(indexHtml.includes('id="traineeCoachLinkForm"'), 'Must have traineeCoachLinkForm');
assert.ok(indexHtml.includes('id="traineeCoachSearchInput"'), 'Must have traineeCoachSearchInput inside card');
assert.ok(indexHtml.includes('id="traineeCoachSelect"'), 'Must have traineeCoachSelect inside card');
assert.ok(indexHtml.includes('id="traineeCoachLinkBtn"'), 'Must have traineeCoachLinkBtn inside card');

// Check coach directory toggle elements
assert.ok(indexHtml.includes('id="coachDirectoryOptIn"'), 'Must have coachDirectoryOptIn checkbox');
assert.ok(indexHtml.includes('id="coachDirectoryStatus"'), 'Must have coachDirectoryStatus polite message container');

// Check CSS rules
assert.ok(styleCss.includes('.trainee-connected-coach-badge'), 'style.css must style trainee-connected-coach-badge');
assert.ok(styleCss.includes('pointer-events: none'), 'trainee-connected-coach-badge must be non-interactive');
assert.ok(styleCss.includes('.coach-link-form[hidden], .coach-link-active[hidden]'), 'style.css must enforce display: none for hidden coach-link elements');
console.log('✅ Markup and CSS styling verified!');

// 4. Verify app.js logic
console.log('4. Verifying app.js and public/app.js logic...');
const appJs = fs.readFileSync(path.resolve('app.js'), 'utf8');
const publicAppJs = fs.readFileSync(path.resolve('public/app.js'), 'utf8');
assert.strictEqual(appJs, publicAppJs, 'app.js and public/app.js must be identical');

// Check connected coach badge rendering in renderTraineeCoachLinkCard
assert.ok(appJs.includes("createElement('div', 'trainee-connected-coach-badge')"), 'Must create trainee-connected-coach-badge');
assert.ok(appJs.includes("form.hidden = true;"), 'Form must be hidden when coach is connected');
assert.ok(appJs.includes("form.style.display = 'none';"), 'Form display must be none when coach is connected');
assert.ok(appJs.includes("activeBox.hidden = false;"), 'Active box must be visible when coach is connected');
assert.ok(appJs.includes("activeBox.style.display = '';"), 'Active box display must be cleared when coach is connected');

// Check disconnected coach rendering
assert.ok(appJs.includes("activeBox.hidden = true;"), 'Active box must be hidden when no coach is connected');
assert.ok(appJs.includes("activeBox.style.display = 'none';"), 'Active box display must be none when no coach is connected');
assert.ok(appJs.includes("activeBox.replaceChildren();"), 'Active box must be emptied when no coach is connected');

// Check coach directory opt in handler in app.js
assert.ok(appJs.includes("byId('coachDirectoryOptIn')?.addEventListener('change'"), 'Must have coachDirectoryOptIn change listener');
assert.ok(appJs.includes("setCoachDirectoryListing"), 'Opt-in listener must invoke setCoachDirectoryListing');
assert.ok(appJs.includes("חשיפה למתאמנים חדשים: פעיל (מופיע במדריך הציבורי)"), 'Must display Hebrew confirmation on active visibility');
assert.ok(appJs.includes("חשיפה למתאמנים חדשים: כבוי (מוסתר מהמדריך הציבורי)"), 'Must display Hebrew confirmation on inactive visibility');
assert.ok(appJs.includes("checkbox.checked = !targetChecked"), 'Must revert checkbox on error');
console.log('✅ app.js logic verified!');

// 5. Verify firebase-config.js logic
console.log('5. Verifying firebase-config.js and public/firebase-config.js...');
const fbJs = fs.readFileSync(path.resolve('firebase-config.js'), 'utf8');
const publicFbJs = fs.readFileSync(path.resolve('public/firebase-config.js'), 'utf8');
assert.strictEqual(fbJs, publicFbJs, 'firebase-config.js and public/firebase-config.js must be identical');

assert.ok(fbJs.includes("async setCoachDirectoryListing(isDiscoverable, displayName)"), 'Must have setCoachDirectoryListing method');
assert.ok(fbJs.includes("this.db.collection('users').doc(uid).update({"), 'Must update users collection isPublicVisible');
assert.ok(fbJs.includes("this.db.collection('coachDirectory').doc(uid).set({"), 'Must update coachDirectory collection');
assert.ok(fbJs.includes("שגיאת הרשאה: לא ניתן לעדכן את החשיפה הציבורית"), 'Must provide polite Hebrew error message for permission failures');
console.log('✅ firebase-config.js verified!');

console.log('🎉 ALL COACH VISIBILITY & TRAINEE UI ADAPTATION CHECKS PASSED PERFECTLY!');
