// Firestore rules security test (not part of `npm test`: needs Java + the emulator).
// Run from the repo root:
//   npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
//   npx firebase emulators:exec --project demo-check --only firestore "node test/firestore-rules/rules.test.mjs firestore.rules"
// Expected: every "(should be allowed)" case ALLOWED, every other case denied.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDocs, collection, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';
const env = await initializeTestEnvironment({ projectId: 'demo-check', firestore: { rules: fs.readFileSync(process.argv[2], 'utf8'), host: '127.0.0.1', port: 8089 } });
await env.withSecurityRulesDisabled(async c => {
  await setDoc(doc(c.firestore(), 'users/victim'), { userId: 'victim', email: 'v@x.com', name: 'V', isTrainer: false, role: 'trainee', status: 'active' });
  await setDoc(doc(c.firestore(), 'users/coach1'), { userId: 'coach1', email: 'c@x.com', name: 'C', isTrainer: true, role: 'coach', status: 'active' });
});
const res = {};
async function t(name, fn) { try { await fn(); res[name] = 'ALLOWED'; } catch (e) { res[name] = 'denied'; } }
const adminish = env.authenticatedContext('evil', { email: 'admin@evil.com', email_verified: false }).firestore();
await t('admin@ email lists all users', () => getDocs(collection(adminish, 'users')));
const rando = env.authenticatedContext('rando', { email: 'r@x.com' }).firestore();
await t('random user creates ACTIVE trainership over victim', () => setDoc(doc(rando, 'trainerships/rando_victim'), { trainerId: 'rando', traineeId: 'victim', status: 'active', permissions: {} }));
await t('random user self-registers as active approved coach', () => setDoc(doc(rando, 'users/rando'), { userId: 'rando', email: 'r@x.com', name: 'R', isTrainer: true, role: 'coach', status: 'active', approvalStatus: 'approved', createdAt: 'now' }));
await t('new user registers pending (should be allowed)', () => setDoc(doc(env.authenticatedContext('newbie', {}).firestore(), 'users/newbie'), { userId: 'newbie', email: 'n@x.com', name: 'N', isTrainer: false, role: 'trainee', createdAt: 'now' }));
const coach = env.authenticatedContext('coach1', {}).firestore();
await t('approved coach creates PENDING trainership (should be allowed)', () => setDoc(doc(coach, 'trainerships/coach1_victim'), { trainerId: 'coach1', traineeId: 'victim', status: 'pending', permissions: {} }));
await t('approved coach creates ACTIVE trainership without trainee', () => setDoc(doc(coach, 'trainerships/coach1_victim2'), { trainerId: 'coach1', traineeId: 'victim2', status: 'active', permissions: {} }));
const victim = env.authenticatedContext('victim', {}).firestore();
await t('coach activates own pending trainership', () => setDoc(doc(coach, 'trainerships/coach1_victim'), { trainerId: 'coach1', traineeId: 'victim', status: 'active', permissions: {} }));
await t('trainee accepts pending trainership (should be allowed)', () => setDoc(doc(victim, 'trainerships/coach1_victim'), { trainerId: 'coach1', traineeId: 'victim', status: 'active', permissions: {} }));
await t('trainee grants permission scope (should be allowed)', () => setDoc(doc(victim, 'permissionScopes/coach1_victim'), { coachId: 'coach1', traineeId: 'victim', requestId: 'r1', status: 'active', updatedAt: new Date(), categories: { nutrition_logs: true, workout_history: false, body_metrics: false, sleep_logs: false, daily_reports: false } }));
await t('coach writes permission scope for trainee', () => setDoc(doc(coach, 'permissionScopes/coach1_victim'), { coachId: 'coach1', traineeId: 'victim', requestId: 'r1', status: 'active', updatedAt: new Date(), categories: { nutrition_logs: true, workout_history: true, body_metrics: true, sleep_logs: true, daily_reports: true } }));
const mgr = env.authenticatedContext('m1', { admin: true }).firestore();
await t('manager via custom claim lists users (should be allowed)', () => getDocs(collection(mgr, 'users')));
const t2 = env.authenticatedContext('trainee2', {}).firestore();
await t('trainee2 requests coach1 (should be allowed)', () => setDoc(doc(t2, 'coachingRequests/trainee2_coach1'), { coachId: 'coach1', traineeId: 'trainee2', status: 'pending', initiatedBy: 'trainee' }));
await t('coach1 accepts trainee2 request -> active trainership (should be allowed)', () => setDoc(doc(coach, 'trainerships/coach1_trainee2'), { trainerId: 'coach1', traineeId: 'trainee2', status: 'active', permissions: { canViewSleep: false } }));
await t('coach1 invites trainee3 and self-accepts the request', async () => { await setDoc(doc(coach, 'coachingRequests/trainee3_coach1'), { coachId: 'coach1', traineeId: 'trainee3', status: 'pending', initiatedBy: 'coach' }); await setDoc(doc(coach, 'coachingRequests/trainee3_coach1'), { coachId: 'coach1', traineeId: 'trainee3', status: 'accepted', initiatedBy: 'coach' }); });
await t('coach1 activates trainership off own invitation', () => setDoc(doc(coach, 'trainerships/coach1_trainee3'), { trainerId: 'coach1', traineeId: 'trainee3', status: 'active', permissions: {} }));
await t('trainee3 accepts coach invitation -> active (should be allowed)', () => setDoc(doc(env.authenticatedContext('trainee3', {}).firestore(), 'trainerships/coach1_trainee3'), { trainerId: 'coach1', traineeId: 'trainee3', status: 'active', permissions: {} }));
const ownerV = env.authenticatedContext('ownerv', { email: 'liorworkout7@gmail.com', email_verified: true }).firestore();
await t('owner verified email lists users (should be allowed)', () => getDocs(collection(ownerV, 'users')));
const ownerU = env.authenticatedContext('owneru', { email: 'liorworkout7@gmail.com', email_verified: false }).firestore();
await t('owner email UNVERIFIED lists users', () => getDocs(collection(ownerU, 'users')));
const mgrPrefix = env.authenticatedContext('mp', { email: 'manager@evil.com', email_verified: true }).firestore();
await t('manager@ prefix lists users', () => getDocs(collection(mgrPrefix, 'users')));
console.log(JSON.stringify(res, null, 1));
await env.cleanup();
