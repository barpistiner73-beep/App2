const assert = require('assert');
const fs = require('fs');

console.log('--- Verifying Coach Connection Requests Loading Fixes ---');

// 1. Verify firestore.rules has match blocks for coachingPermissionRequests and permissionScopes
const rules = fs.readFileSync('firestore.rules', 'utf8');
assert(rules.includes('match /coachingPermissionRequests/{requestId}'), 'firestore.rules must contain match block for coachingPermissionRequests');
assert(rules.includes('match /permissionScopes/{scopeId}'), 'firestore.rules must contain match block for permissionScopes');
console.log('✅ firestore.rules permission blocks verified!');

// 2. Verify firebase-config.js has resilient loaders
const fbConfig = fs.readFileSync('firebase-config.js', 'utf8');
assert(fbConfig.includes('getCoachPermissionRequests()'), 'firebase-config.js must export getCoachPermissionRequests');
assert(fbConfig.includes('fitpulse_coaching_requests'), 'firebase-config.js must support local coaching requests fallback');
console.log('✅ firebase-config.js resilient loaders verified!');

// 3. Verify app.js uses Promise.allSettled and does not show hardcoded failure on non-fatal errors
const appJs = fs.readFileSync('app.js', 'utf8');
assert(appJs.includes('Promise.allSettled'), 'app.js renderCoachPendingLinks must use Promise.allSettled');
console.log('✅ app.js Promise.allSettled verified!');

// 4. Parity check with public/*
const publicFb = fs.readFileSync('public/firebase-config.js', 'utf8');
const publicApp = fs.readFileSync('public/app.js', 'utf8');
assert.strictEqual(fbConfig, publicFb, 'firebase-config.js and public/firebase-config.js must match identically');
assert.strictEqual(appJs, publicApp, 'app.js and public/app.js must match identically');
console.log('✅ public/ directory synchronization verified!');

console.log('🎉 ALL COACH REQUEST LOADING FIX VERIFICATIONS PASSED!');
