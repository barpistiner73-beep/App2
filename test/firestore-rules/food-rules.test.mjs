// Firestore rules test for the food catalog / personal library / approval queue.
// Not part of `npm test` (needs Java + the emulator). From the repo root:
//   npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
//   npx firebase emulators:exec --project demo-check --only firestore "node test/firestore-rules/food-rules.test.mjs firestore.rules"
// Exits 1 if any case does not match its expectation.
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, writeBatch, serverTimestamp } from 'firebase/firestore';
import fs from 'fs';

const env = await initializeTestEnvironment({
  projectId: 'demo-check',
  firestore: { rules: fs.readFileSync(process.argv[2] || 'firestore.rules', 'utf8'), host: '127.0.0.1', port: 8089 }
});

const BAR = '7290000066318';
const product = (over = {}) => ({
  barcode: BAR, name: 'Hummus', brand: 'Brand', servingSize: '50 g', servingGrams: 50,
  macrosPer100g: { calories: 250, protein: 8, carbs: 14, fats: 18, saturatedFats: 2.5, transFats: 0 },
  micronutrients: { sodium: 400, potassium: 0, calcium: 0, iron: 0, vitaminC: 0 },
  fattyAcids: { omega3: 0, omega6: 0 },
  fiber: 6, sugar: null, source: 'openfoodfacts', sourceId: BAR,
  sourceUrl: `https://world.openfoodfacts.org/product/${BAR}`, imageUrl: '',
  ...over
});
const personal = (uid, over = {}) => ({
  ...product(), userId: uid, requestId: `${BAR}_${uid}`, requestStatus: 'pending', catalogFoodId: null,
  reviewNote: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});
const requestDoc = (uid, over = {}) => ({
  status: 'pending', requestedBy: uid, requesterName: 'U', requesterEmail: 'u@x.com', barcode: BAR,
  personalFoodId: BAR, product: product(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});

await env.withSecurityRulesDisabled(async c => {
  await setDoc(doc(c.firestore(), 'users/u1'), { userId: 'u1', email: 'u@x.com', name: 'U', role: 'trainee', status: 'active' });
  await setDoc(doc(c.firestore(), 'users/coach1'), { userId: 'coach1', email: 'c@x.com', name: 'C', isTrainer: true, role: 'coach', status: 'active' });
  await setDoc(doc(c.firestore(), 'users/blocked'), { userId: 'blocked', email: 'b@x.com', name: 'B', role: 'trainee', status: 'suspended' });
  await setDoc(doc(c.firestore(), 'foods/il_1'), { name: 'Pita', category: 'bakery', calories: 250, protein: 9, carbs: 50, fat: 1 });
});

const u1 = env.authenticatedContext('u1', { email: 'u@x.com', email_verified: true }).firestore();
const u2 = env.authenticatedContext('u2', { email: 'v@x.com', email_verified: true }).firestore();
const coach = env.authenticatedContext('coach1', { email: 'c@x.com' }).firestore();
const blocked = env.authenticatedContext('blocked', {}).firestore();
const mgr = env.authenticatedContext('mgr', { email: 'liorworkout7@gmail.com', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();

const results = [];
async function expect(name, shouldAllow, fn) {
  let allowed;
  try { await fn(); allowed = true; } catch (e) { allowed = false; if (!/PERMISSION_DENIED|permission/i.test(String(e.code || e.message))) console.log('  (non-permission error)', name, e.message); }
  results.push({ name, ok: allowed === shouldAllow, allowed });
}

// --- central catalog ---
await expect('signed-in user reads catalog', true, () => getDoc(doc(u1, 'foods/il_1')));
await expect('anonymous reads catalog', false, () => getDoc(doc(anon, 'foods/il_1')));
await expect('user writes catalog item', false, () => setDoc(doc(u1, 'foods/il_2'), { name: 'X', category: 'c', calories: 1, protein: 0, carbs: 0, fat: 0 }));
await expect('user writes legacy crowdsourced barcode doc', false, () => setDoc(doc(u1, `foods/${BAR}`), { barcode: BAR, name: 'X', servingSize: '100g', macrosPer100g: { calories: 0, protein: 0, carbs: 0, fats: 0, saturatedFats: 0, transFats: 0 }, micronutrients: { sodium: 0, potassium: 0, calcium: 0, iron: 0, vitaminC: 0 }, fattyAcids: { omega3: 0, omega6: 0 }, source: 'manual', createdAt: serverTimestamp(), createdBy: 'u1' }));
await expect('coach writes catalog item', false, () => setDoc(doc(coach, 'foods/il_3'), { name: 'X', category: 'c', calories: 1, protein: 0, carbs: 0, fat: 0 }));
await expect('coach deletes catalog item', false, () => deleteDoc(doc(coach, 'foods/il_1')));
await expect('manager writes flat catalog item', true, () => setDoc(doc(mgr, 'foods/il_4'), { name: 'X', category: 'c', calories: 1, protein: 0, carbs: 0, fat: 0 }));

// --- personal library ---
await expect('user saves own personal food', true, () => setDoc(doc(u1, `users/u1/personalFoods/${BAR}`), personal('u1')));
await expect('user reads own personal food', true, () => getDoc(doc(u1, `users/u1/personalFoods/${BAR}`)));
await expect('other user reads it', false, () => getDoc(doc(u2, `users/u1/personalFoods/${BAR}`)));
await expect('coach reads trainee personal food', false, () => getDoc(doc(coach, `users/u1/personalFoods/${BAR}`)));
await expect('other user writes into u1 library', false, () => setDoc(doc(u2, `users/u1/personalFoods/${BAR}`), personal('u1')));
await expect('personal food under wrong id', false, () => setDoc(doc(u1, 'users/u1/personalFoods/123'), personal('u1')));
await expect('personal food claiming approved catalog link', false, () => setDoc(doc(u1, 'users/u1/personalFoods/40000001'), personal('u1', { barcode: '40000001', requestId: '40000001_u1', catalogFoodId: 'x' })));
await expect('personal food with negative protein', false, () => setDoc(doc(u1, 'users/u1/personalFoods/40000001'), personal('u1', { barcode: '40000001', requestId: '40000001_u1', macrosPer100g: { calories: 10, protein: -1, carbs: 0, fats: 0, saturatedFats: 0, transFats: 0 } })));
await expect('personal food with string calories', false, () => setDoc(doc(u1, 'users/u1/personalFoods/40000001'), personal('u1', { barcode: '40000001', requestId: '40000001_u1', macrosPer100g: { calories: '10', protein: 1, carbs: 0, fats: 0, saturatedFats: 0, transFats: 0 } })));
await expect('manual personal food without barcode (m_ id)', true, () => setDoc(doc(u1, 'users/u1/personalFoods/m_0123456789abcdef0123'), personal('u1', { barcode: null, requestId: null, requestStatus: 'none' })));
await expect('owner edits nutrition of own personal food', true, () => updateDoc(doc(u1, `users/u1/personalFoods/${BAR}`), { name: 'Hummus 2', updatedAt: serverTimestamp() }));
await expect('owner marks own personal food approved', false, () => updateDoc(doc(u1, `users/u1/personalFoods/${BAR}`), { requestStatus: 'approved' }));
await expect('suspended user saves personal food', false, () => setDoc(doc(blocked, `users/blocked/personalFoods/${BAR}`), personal('blocked')));

// --- approval queue ---
await expect('user creates pending request as self', true, () => setDoc(doc(u1, `foodRequests/${BAR}_u1`), requestDoc('u1')));
await expect('user creates request as someone else', false, () => setDoc(doc(u2, `foodRequests/${BAR}_u1`), requestDoc('u1')));
await expect('user creates already-approved request', false, () => setDoc(doc(u2, `foodRequests/${BAR}_u2`), requestDoc('u2', { status: 'approved', requesterEmail: 'v@x.com' })));
await expect('user creates request with spoofed email', false, () => setDoc(doc(u2, `foodRequests/${BAR}_u2`), requestDoc('u2', { requesterEmail: 'liorworkout7@gmail.com' })));
await expect('user creates request with bad nutrition', false, () => setDoc(doc(u2, `foodRequests/${BAR}_u2`), requestDoc('u2', { requesterEmail: 'v@x.com', product: product({ macrosPer100g: { calories: 5000, protein: 0, carbs: 0, fats: 0, saturatedFats: 0, transFats: 0 } }) })));
await expect('user creates request with mismatched id', false, () => setDoc(doc(u2, 'foodRequests/whatever'), requestDoc('u2', { requesterEmail: 'v@x.com' })));
await expect('user checks a not-yet-existing request under own id', true, () => getDoc(doc(u2, `foodRequests/${BAR}_u2`)));
await expect('user probes a missing request under another uid', false, () => getDoc(doc(u2, `foodRequests/40000008_u1`)));
await expect('requester reads own request', true, () => getDoc(doc(u1, `foodRequests/${BAR}_u1`)));
await expect('requester lists own requests', true, () => getDocs(query(collection(u1, 'foodRequests'), where('requestedBy', '==', 'u1'))));
await expect('other user reads request', false, () => getDoc(doc(u2, `foodRequests/${BAR}_u1`)));
await expect('user lists whole queue', false, () => getDocs(collection(u1, 'foodRequests')));
await expect('requester approves own request', false, () => updateDoc(doc(u1, `foodRequests/${BAR}_u1`), { status: 'approved', reviewedBy: 'u1', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: '', approvedFoodId: BAR }));
await expect('manager lists queue', true, () => getDocs(query(collection(mgr, 'foodRequests'), where('status', '==', 'pending'))));
await expect('manager approves without creating catalog item', false, () => updateDoc(doc(mgr, `foodRequests/${BAR}_u1`), { status: 'approved', reviewedBy: 'mgr', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: '', approvedFoodId: BAR }));

const approvedFood = { ...product(), category: 'scanned', categoryName: 'מוצר מאושר', verified: true, status: 'approved', requestId: `${BAR}_u1`, approvedBy: 'mgr', createdBy: 'u1', approvedAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
await expect('user writes approved-shape catalog doc', false, () => setDoc(doc(u1, `foods/${BAR}`), { ...approvedFood, approvedBy: 'u1' }));
await expect('manager approved doc under wrong id', false, () => setDoc(doc(mgr, 'foods/99999997'), approvedFood));
await expect('manager approves (catalog + request in one batch)', true, async () => {
  const b = writeBatch(mgr);
  b.set(doc(mgr, `foods/${BAR}`), approvedFood);
  b.update(doc(mgr, `foodRequests/${BAR}_u1`), { status: 'approved', product: product({ name: 'Hummus (edited)' }), reviewedBy: 'mgr', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: 'ok', approvedFoodId: BAR });
  await b.commit();
});
await expect('manager re-decides an approved request', false, () => updateDoc(doc(mgr, `foodRequests/${BAR}_u1`), { status: 'rejected', reviewedBy: 'mgr', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: '' }));
await expect('manager stamps outcome on personal food', true, () => updateDoc(doc(mgr, `users/u1/personalFoods/${BAR}`), { requestStatus: 'approved', catalogFoodId: BAR, reviewNote: 'ok', updatedAt: serverTimestamp() }));
await expect('manager rewrites personal nutrition', false, () => updateDoc(doc(mgr, `users/u1/personalFoods/${BAR}`), { name: 'hacked' }));
await expect('user reads approved catalog item', true, () => getDoc(doc(u2, `foods/${BAR}`)));

// reject path
await expect('u2 creates pending request (manual, no barcode)', true, () => setDoc(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), requestDoc('u2', { requesterEmail: 'v@x.com', barcode: null, personalFoodId: 'm_aaaaaaaaaaaaaaaaaaaa', product: product({ barcode: null }) })));
await expect('coach rejects request', false, () => updateDoc(doc(coach, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), { status: 'rejected', reviewedBy: 'coach1', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: 'no' }));
await expect('manager rejects with note', true, () => updateDoc(doc(mgr, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), { status: 'rejected', reviewedBy: 'mgr', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: 'Label unclear' }));
await expect('rejected request cannot reach catalog', false, () => setDoc(doc(u2, 'foods/req_m_aaaaaaaaaaaaaaaaaaaa_u2'), { ...approvedFood, barcode: null, approvedBy: 'u2' }));

// resubmit path (requester edits a rejected item and sends it back)
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'users/u2/personalFoods/m_aaaaaaaaaaaaaaaaaaaa'), { ...product({ barcode: null }), userId: 'u2', requestId: 'm_aaaaaaaaaaaaaaaaaaaa_u2', requestStatus: 'rejected', catalogFoodId: null, reviewNote: 'Label unclear', createdAt: new Date(), updatedAt: new Date() }));
const resubmitFields = (over = {}) => ({ status: 'pending', product: product({ barcode: null, name: 'Hummus (fixed)' }), reviewNote: '', previousReviewNote: 'Label unclear', resubmitCount: 1, resubmittedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over });
await expect('other user resubmits u2 request', false, () => updateDoc(doc(u1, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields()));
await expect('requester resubmit skips the counter', false, () => updateDoc(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields({ resubmitCount: 3 })));
await expect('requester resubmit changes barcode', false, () => updateDoc(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields({ product: product({ barcode: '40000008' }) })));
await expect('requester resubmit self-approves', false, () => updateDoc(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields({ status: 'approved' })));
await expect('owner flips personal food to pending alone', false, () => updateDoc(doc(u2, 'users/u2/personalFoods/m_aaaaaaaaaaaaaaaaaaaa'), { requestStatus: 'pending', reviewNote: '', updatedAt: serverTimestamp() }));
await expect('requester resubmits (request + personal in one batch)', true, async () => {
  const b = writeBatch(u2);
  b.update(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields());
  b.update(doc(u2, 'users/u2/personalFoods/m_aaaaaaaaaaaaaaaaaaaa'), { name: 'Hummus (fixed)', requestStatus: 'pending', reviewNote: '', updatedAt: serverTimestamp() });
  await b.commit();
});
await expect('requester resubmits a pending request again', false, () => updateDoc(doc(u2, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), resubmitFields({ resubmitCount: 2 })));
await expect('manager rejects the resubmitted request again', true, () => updateDoc(doc(mgr, 'foodRequests/m_aaaaaaaaaaaaaaaaaaaa_u2'), { status: 'rejected', reviewedBy: 'mgr', reviewedAt: serverTimestamp(), updatedAt: serverTimestamp(), reviewNote: 'Still unclear' }));
await expect('requester resubmits an approved request', false, () => updateDoc(doc(u1, `foodRequests/${BAR}_u1`), resubmitFields({ product: product(), resubmitCount: 1 })));

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.allowed ? 'ALLOWED' : 'denied '}  ${r.name}`);
}
console.log(`\n${results.length - failed}/${results.length} rule cases behaved as expected.`);
await env.cleanup();
process.exit(failed ? 1 : 0);
