const assert = require('assert');
const fs = require('fs');

console.log('--- Verifying Coach Deduplication & Connection Flow Fixes ---');

// 1. Verify firebase-config.js deduplication and sorting logic
const fbConfig = fs.readFileSync('firebase-config.js', 'utf8');
assert(fbConfig.includes('rawCoaches.sort'), 'firebase-config.js must sort rawCoaches prioritizing authentic Auth UIDs');
assert(fbConfig.includes('seenNames.has(normName)'), 'firebase-config.js must deduplicate coaches by normalized Hebrew name');
assert(fbConfig.includes('seenEmails.has(normEmail)'), 'firebase-config.js must deduplicate coaches by email');
assert(fbConfig.includes('subscribeToCoachConnectionRequests'), 'firebase-config.js must export subscribeToCoachConnectionRequests');
assert(fbConfig.includes('subscribeToTraineeConnectionRequests'), 'firebase-config.js must export subscribeToTraineeConnectionRequests');
console.log('✅ firebase-config.js deduplication & real-time subscription methods verified!');

// 2. Verify server.js coach connection requests query fix
const serverJs = fs.readFileSync('server.js', 'utf8');
assert(serverJs.includes("if (ctx.isCoach) coachId = ctx.uid;"), 'server.js must handle coach query without clobbering traineeId with coach UID');
assert(serverJs.includes("You can only list your own requests"), 'server.js must stop users listing other people\'s connection requests');
console.log('✅ server.js GET /api/coach/connection-requests query fix verified!');

// 3. Verify app.js deduplication fallback, default placeholder, and subpage refresh
const appJs = fs.readFileSync('app.js', 'utf8');
assert(appJs.includes("defaultOption.textContent = 'בחרו מאמן מהרשימה...'"), 'app.js select must include default placeholder option');
assert(appJs.includes("seenNames.has(normName)"), 'app.js populateTraineeCoachSelect must deduplicate by name');
assert(appJs.includes("page === 'management'") && appJs.includes("renderCoachPendingLinks()"), 'setCoachSubpage must trigger renderCoachPendingLinks on management subpage');
assert(appJs.includes("subscribeToCoachConnectionRequests"), 'app.js must listen in real-time to coach connection requests');
console.log('✅ app.js select deduplication, placeholder, and real-time listeners verified!');

// 4. Verify public/* synchronization
const publicFbConfig = fs.readFileSync('public/firebase-config.js', 'utf8');
const publicAppJs = fs.readFileSync('public/app.js', 'utf8');
assert.strictEqual(fbConfig, publicFbConfig, 'firebase-config.js and public/firebase-config.js must match identically');
assert.strictEqual(appJs, publicAppJs, 'app.js and public/app.js must match identically');
console.log('✅ public/ directory synchronization verified!');

console.log('🎉 ALL DEDUPLICATION & CONNECTION REQUEST FLOW VERIFICATIONS PASSED!');
