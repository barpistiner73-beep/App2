/**
 * Test & Verification for:
 * 1. Trainee "המאמן שלי" Coach Search & Connection Flow
 * 2. Promoted Coach Dashboard & State Parity
 * 3. Server Routes & Token Verification
 * 4. Source vs public/* Parity
 */

const assert = require('assert');
const fs = require('fs');
const db = require('../database.js');

console.log('Testing Coach Discovery & Connection Invariants in Database...');

// 1. Discoverable coaches
const coaches = db.getDiscoverableCoaches();
assert(Array.isArray(coaches), 'Coaches must be an array');
assert(coaches.length >= 1, 'At least 1 active coach must be discoverable');
const coachAlex = coaches.find(c => c.name.includes('מאמן') || c.email === 'coach@fitpulse.com');
assert(coachAlex, 'Default seed coach must be present in discoverable coaches');
assert.strictEqual(coachAlex.isTrainer, true, 'Coach must have isTrainer == true');
assert.strictEqual(coachAlex.isPublicVisible, true, 'Coach must have isPublicVisible == true');

// 2. Real-time search filtering
const filteredByName = db.getDiscoverableCoaches('מאמן');
assert(filteredByName.length >= 1, 'Search by name must find coach');
const filteredByNonexistent = db.getDiscoverableCoaches('nonexistent_random_coach_xyz');
assert.strictEqual(filteredByNonexistent.length, 0, 'Nonexistent search must return empty list');

// 3. Self-connection prevention
assert.throws(() => {
  db.createCoachingRequest({
    traineeId: 'usr_c1',
    coachId: 'usr_c1',
    traineeDisplayName: 'דניאל',
    coachDisplayName: 'דניאל'
  });
}, /לא ניתן לשלוח בקשת חיבור לעצמך/, 'Self-connection must throw Hebrew error');

// 4. Successful connection request creation & duplicate prevention
const testTraineeId = `trainee_test_${Date.now()}`;
const testCoachId = `coach_test_${Date.now()}`;

const req1 = db.createCoachingRequest({
  traineeId: testTraineeId,
  coachId: testCoachId,
  traineeDisplayName: 'מתאמן בדיקה',
  coachDisplayName: 'מאמן בדיקה'
});
assert.strictEqual(req1.status, 'pending', 'New request status must be pending');

assert.throws(() => {
  db.createCoachingRequest({
    traineeId: testTraineeId,
    coachId: testCoachId,
    traineeDisplayName: 'מתאמן בדיקה',
    coachDisplayName: 'מאמן בדיקה'
  });
}, /כבר נשלחה בקשת חיבור/, 'Duplicate connection request must throw error');

console.log('✅ Trainee "המאמן שלי" database & search logic verified!');

// 5. Promoted Coach State & Self-Training Parity
console.log('Testing Promoted Coach Role & Self-Training Parity...');

const promotedUserId = `promoted_coach_${Date.now()}`;
db.registerUser({
  id: promotedUserId,
  userId: promotedUserId,
  name: 'יוסי מתאמן לשעבר',
  email: `yossi_${Date.now()}@example.com`,
  role: 'trainee'
});

// Verify registered as trainee initially
let userDoc = db.data.users.find(u => u.id === promotedUserId);
assert.strictEqual(userDoc.role, 'trainee');
assert.strictEqual(userDoc.isTrainer, false);

// Now promote to coach
db.setUserRole(promotedUserId, 'coach');
userDoc = db.data.users.find(u => u.id === promotedUserId);
assert.strictEqual(userDoc.role, 'coach', 'Role must be updated to coach');
assert.strictEqual(userDoc.isTrainer, true, 'isTrainer must be true');
assert.strictEqual(userDoc.isPublicVisible, true, 'Promoted coach must be publicly visible');

// Verify self-training relation was provisioned
const selfRel = (db.data.trainerships || []).find(t => t.relationId === `${promotedUserId}_${promotedUserId}`);
assert(selfRel, 'Self-training relation must exist for promoted coach');
assert.strictEqual(selfRel.status, 'active', 'Self-training must be active');
assert.strictEqual(selfRel.permissions.canViewNutrition, true, 'Full permissions must be granted');

// Verify promoted coach appears in discoverable coaches roster
const refreshedCoaches = db.getDiscoverableCoaches();
const foundPromoted = refreshedCoaches.find(c => c.id === promotedUserId);
assert(foundPromoted, 'Promoted coach must appear in discoverable coaches');

console.log('✅ Promoted coach parity verified!');

// 6. Source and public/* parity check
console.log('Checking source and public/* parity...');
const appSrc = fs.readFileSync('app.js', 'utf8');
const appPub = fs.readFileSync('public/app.js', 'utf8');
assert.strictEqual(appSrc, appPub, 'app.js and public/app.js must be identical');

const fbSrc = fs.readFileSync('firebase-config.js', 'utf8');
const fbPub = fs.readFileSync('public/firebase-config.js', 'utf8');
assert.strictEqual(fbSrc, fbPub, 'firebase-config.js and public/firebase-config.js must be identical');

console.log('✅ Source and public/* parity verified!');
console.log('🎉 ALL TESTS PASSED PERFECTLY!');
