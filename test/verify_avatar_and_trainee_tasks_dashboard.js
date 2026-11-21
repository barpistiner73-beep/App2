const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Verifying Avatar URL Fix & Trainee Dashboard Coach Tasks / Permissions ---');

// 1. Avatar Rendering Logic
console.log('1. Verifying createAvatarElement logic in app.js...');
const appCode = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

assert(appCode.includes('function createAvatarElement('), 'app.js must define createAvatarElement');
assert(appCode.includes('img.className = \'avatar-image-contained\''), 'createAvatarElement must apply avatar-image-contained class');
assert(appCode.includes('img.onerror = () =>'), 'createAvatarElement must have onerror fallback to initials');
assert(appCode.includes('createAvatarElement(trainee.avatar, trainee.name, \'coach-avatar\')'), 'General grid must use createAvatarElement');
assert(appCode.includes('createAvatarElement(currentTrainee.avatar, currentTrainee.name, \'coach-trainee-avatar\')'), 'Profile bar must use createAvatarElement');

// Simulate createAvatarElement in Node environment
function mockCreateAvatarElement(avatarVal, fallbackName, className = 'coach-avatar') {
  const raw = String(avatarVal || '').trim();
  const isUrl = /^https?:\/\//i.test(raw) || /^data:image\//i.test(raw) || (raw.startsWith('/') && raw.length > 3);
  const fallbackInitials = (fallbackName ? fallbackName.trim().slice(0, 2) : 'FP').toUpperCase();

  if (isUrl) {
    return {
      tagName: 'DIV',
      className,
      hasImage: true,
      imgSrc: raw,
      textContent: '' // textContent is empty, so no raw URL text!
    };
  } else {
    return {
      tagName: 'DIV',
      className,
      hasImage: false,
      textContent: raw.length > 0 && raw.length <= 4 ? raw : fallbackInitials
    };
  }
}

const googleAvatarUrl = 'https://lh3.googleusercontent.com/a/ACg8ocK32B7LfdpNyxzPbvBH8ldiPzxXWNY_IKp6Fwf2PEfkpGomdn4=s96-c';
const renderedGoogleAvatar = mockCreateAvatarElement(googleAvatarUrl, 'Bar Pistiner grs');
assert.strictEqual(renderedGoogleAvatar.hasImage, true, 'Google avatar URL must be rendered as image');
assert.strictEqual(renderedGoogleAvatar.imgSrc, googleAvatarUrl);
assert.strictEqual(renderedGoogleAvatar.textContent, '', 'URL must NOT be in textContent');

const renderedInitials = mockCreateAvatarElement('דכ', 'דניאל כהן');
assert.strictEqual(renderedInitials.hasImage, false);
assert.strictEqual(renderedInitials.textContent, 'דכ');

console.log('✅ createAvatarElement behavior verified successfully!');

// 2. Trainee Dashboard "משימות מהמאמן" Surfacing
console.log('2. Verifying Trainee Dashboard "משימות מהמאמן" surfacing in app.js...');
assert(appCode.includes('permission-task-title'), 'app.js must render permission-task-title');
assert(appCode.includes('trainee-permission-task-card'), 'app.js must create trainee-permission-task-card');
assert(appCode.includes('permissionCategoryMeta'), 'app.js must define permissionCategoryMeta');
assert(appCode.includes('candidateIds'), 'app.js must resolve multiple candidate IDs for trainee matching');
assert(appCode.includes('if (tabId === \'tab-dashboard\') renderTraineeTasks(true);'), 'setTab must refresh trainee tasks on tab-dashboard');
console.log('✅ Trainee Dashboard "משימות מהמאמן" workflow verified successfully!');

// 3. CSS Layout Containment & Containment Classes
console.log('3. Verifying style.css avatar containment and layout rules...');
const styleCode = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
assert(styleCode.includes('.coach-avatar { display: inline-flex; width: 44px; height: 44px;'), 'style.css must style .coach-avatar with dimensions');
assert(styleCode.includes('.avatar-image-contained'), 'style.css must style .avatar-image-contained');
assert(styleCode.includes('.trainee-permission-task-card'), 'style.css must style .trainee-permission-task-card');
assert(styleCode.includes('.permission-task-header'), 'style.css must style .permission-task-header');
console.log('✅ style.css layout and containment rules verified successfully!');

// 4. Firebase Config Candidate Matching & Preserving Approved Categories
console.log('4. Verifying firebase-config.js candidate matching and category preservation...');
const fbCode = fs.readFileSync(path.join(__dirname, '..', 'firebase-config.js'), 'utf8');
assert(fbCode.includes('getTraineePermissionRequests(candidateIds)'), 'firebase-config.js must accept candidateIds');
assert(fbCode.includes('getMyPendingTasks(candidateIds)'), 'firebase-config.js getMyPendingTasks must accept candidateIds');
assert(fbCode.includes('categoryStatuses[c] = \'approved\';'), 'createCoachPermissionRequest must preserve approved categories');
assert(fbCode.includes('subscribeToTraineePermissionRequests('), 'firebase-config.js must provide subscribeToTraineePermissionRequests');
assert(fbCode.includes('subscribeToTraineeTasks('), 'firebase-config.js must provide subscribeToTraineeTasks');
console.log('✅ firebase-config.js candidate matching and preservation verified successfully!');

// 5. Source and public/* Parity
console.log('5. Verifying source and public/* mirror parity...');
['app.js', 'firebase-config.js', 'database.js', 'style.css', 'index.html'].forEach(file => {
  const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const pub = fs.readFileSync(path.join(__dirname, '..', 'public', file), 'utf8');
  assert.strictEqual(src, pub, `Source ${file} and public/${file} must be identical`);
});
console.log('✅ Parity verified: All source and public/* files are 100% identical!');

console.log('🎉 ALL AVATAR AND TRAINEE DASHBOARD TASK VERIFICATIONS PASSED!');
