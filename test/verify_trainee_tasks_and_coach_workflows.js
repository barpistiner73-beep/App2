const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- Verifying Trainee Tasks Lifecycle, Coach Trainee Search, & Coach Target Editing Workflows ---');

// 1. Verify Trainee Dashboard "משימות מהמאמן" Lifecycle
console.log('1. Verifying Trainee Dashboard "משימות מהמאמן" Lifecycle...');
const appCode = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

// A. Approved/handled items must not linger in pending tasks
assert(appCode.includes('// Filter only categories that are still pending'), 'app.js must filter to only pending categories');
assert(appCode.includes('if (req.status === \'accepted\' || req.status === \'rejected\' || pendingCategories.length === 0)'), 'app.js must skip fully handled permission requests');
assert(appCode.includes('pendingCategories.forEach(catKey => {'), 'app.js must only iterate over pending categories');
assert(appCode.includes('showToast('), 'app.js must trigger feedback toast upon action');

// B. Weigh-in and non-weight tasks lifecycle in app.js
assert(appCode.includes('מעבר לשקילה ⚖️'), 'app.js must provide direct action to weigh-in task');
assert(appCode.includes('completeNonWeightTask'), 'app.js must complete non-weight tasks');

// C. Multi-tier task completion and creation in firebase-config.js
const fbCode = fs.readFileSync(path.join(__dirname, '..', 'firebase-config.js'), 'utf8');
assert(fbCode.includes('createCoachTask(traineeId, type, title)'), 'firebase-config.js must define createCoachTask');
assert(fbCode.includes('completeWeightCheckTask(weightKg)'), 'firebase-config.js must define completeWeightCheckTask');
assert(fbCode.includes('completeNonWeightTask(taskId)'), 'firebase-config.js must define completeNonWeightTask');
assert(fbCode.includes('fitpulse_pending_tasks'), 'firebase-config.js must support local task persistence');

// D. Database & Server task support
const db = require('../database.js');
const testTaskId = 'test_task_' + Date.now();
const createdTask = db.createCoachTask({
  coachId: 'coach_test_1',
  traineeId: 'trainee_test_1',
  type: 'weight_check',
  title: 'שקילה שבועית'
});
assert.strictEqual(createdTask.status, 'pending');
assert.strictEqual(createdTask.type, 'weight_check');

const pendingTasks = db.getPendingTasks({ traineeId: 'trainee_test_1' });
assert(pendingTasks.some(t => t.id === createdTask.id), 'Trainee must see pending weigh-in task');

const completedTask = db.completeTask({ taskId: createdTask.id, traineeId: 'trainee_test_1' });
assert.strictEqual(completedTask.status, 'completed', 'Task must be completed');

const pendingAfter = db.getPendingTasks({ traineeId: 'trainee_test_1' });
assert(!pendingAfter.some(t => t.id === createdTask.id), 'Completed task must disappear from pending list');
console.log('✅ Worker 1 Trainee tasks lifecycle verified successfully!');

// 2. Verify Coach Trainee Search, Selection & Autocomplete
console.log('2. Verifying Coach Trainee Search & Selection...');
const indexCode = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert(indexCode.includes('id="coachTraineeSearchResults"'), 'index.html must have coachTraineeSearchResults dropdown container');
assert(indexCode.includes('class="coach-search-results-dropdown"'), 'index.html must style search results dropdown');

const styleCode = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
assert(styleCode.includes('.coach-search-results-dropdown'), 'style.css must define .coach-search-results-dropdown');
assert(styleCode.includes('.coach-search-result-item'), 'style.css must define .coach-search-result-item');
assert(styleCode.includes('.coach-search-result-badge'), 'style.css must define .coach-search-result-badge');

assert(appCode.includes('coachTraineeSearchResults'), 'app.js must populate coachTraineeSearchResults');
assert(appCode.includes('candidateMatches'), 'app.js must calculate candidateMatches');
assert(appCode.includes('chooseTrainee'), 'app.js must support instant selection from search');
assert(appCode.includes('coachSearchInputEl?.addEventListener(\'keydown\''), 'app.js must support Enter key selection');
console.log('✅ Worker 2 Coach trainee search and selection verified successfully!');

// 3. Verify Coach Editing Nutrition Targets & Workout Plans
console.log('3. Verifying Coach Editing Targets/Plans & Permission Verification...');
// A. Firestore rules match blocks
const rulesCode = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
assert(rulesCode.includes('match /workoutTemplates/{templateId}'), 'firestore.rules must have workoutTemplates match block');
assert(rulesCode.includes('match /exercises/{exerciseId}'), 'firestore.rules must have exercises subcollection match block');
assert(rulesCode.includes('match /nutritionGoals/{goalId}'), 'firestore.rules must have nutritionGoals match block');
assert(rulesCode.includes('match /workoutLogs/{logId}'), 'firestore.rules must have workoutLogs match block');

// B. Multi-tier nutrition and workout methods in firebase-config.js
assert(fbCode.includes('getCoachNutritionGoal(traineeId)'), 'firebase-config.js must have getCoachNutritionGoal');
assert(fbCode.includes('saveCoachNutritionGoal(traineeId, targets)'), 'firebase-config.js must have saveCoachNutritionGoal');
assert(fbCode.includes('getCoachWeeklyPlan(traineeId)'), 'firebase-config.js must have getCoachWeeklyPlan');
assert(fbCode.includes('saveCoachWorkoutPlan(traineeId, plan)'), 'firebase-config.js must have saveCoachWorkoutPlan');

// C. database.js nutrition and workout plan support
const savedGoal = db.saveNutritionGoal({
  coachId: 'coach_test_1',
  traineeId: 'trainee_test_1',
  targets: { targetCalories: 2450, targetProteinGrams: 180, targetCarbsGrams: 260, targetFatsGrams: 75 }
});
assert.strictEqual(savedGoal.targetCalories, 2450);
assert.strictEqual(savedGoal.targetProteinGrams, 180);

const retrievedGoal = db.getNutritionGoal({ coachId: 'coach_test_1', traineeId: 'trainee_test_1' });
assert.strictEqual(retrievedGoal.targetCalories, 2450);

const savedPlan = db.saveWeeklyPlan({
  coachId: 'coach_test_1',
  traineeId: 'trainee_test_1',
  plan: {
    name: 'אימון כוח A',
    scheduledDay: 1,
    exercises: [{ exerciseName: 'סקוואט', sets: 4, reps: '8-10', weight: 100 }]
  }
});
assert.strictEqual(savedPlan.name, 'אימון כוח A');

const retrievedPlans = db.getWeeklyPlan({ coachId: 'coach_test_1', traineeId: 'trainee_test_1' });
assert(retrievedPlans.some(p => p.name === 'אימון כוח A'), 'Weekly plan must be retrieved');

// D. server.js routes for nutrition and weekly plan
const serverCode = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
assert(serverCode.includes('/api/coach/nutrition-goal'), 'server.js must define /api/coach/nutrition-goal');
assert(serverCode.includes('/api/coach/weekly-plan'), 'server.js must define /api/coach/weekly-plan');

// E. app.js graceful decoupled loading and profile bar update
assert(appCode.includes('renderCoachPlanPages'), 'app.js must define renderCoachPlanPages');
assert(appCode.includes('הרשאת תזונה פעילה · ניתן לצפות ולערוך את יעדי המתאמן.'), 'app.js must provide positive target status');
assert(appCode.includes('יעדי התזונה נשמרו בהצלחה ועודכנו בכרטיס המתאמן ✅'), 'app.js must confirm target save');
console.log('✅ Worker 3 Coach editing targets and plans verified successfully!');

// 4. Parity Verification between root and public/*
console.log('4. Verifying 100% Mirror Parity across all root and public/* files...');
// server.js / database.js are backend-only and must not be mirrored into public/
const filesToVerify = ['app.js', 'firebase-config.js', 'index.html', 'style.css'];
filesToVerify.forEach(filename => {
  const rootFile = fs.readFileSync(path.join(__dirname, '..', filename), 'utf8');
  const pubFile = fs.readFileSync(path.join(__dirname, '..', 'public', filename), 'utf8');
  assert.strictEqual(rootFile, pubFile, `Parity check failed for ${filename}: root and public/${filename} differ!`);
});
console.log('✅ 100% Parity verified across all root and public/* files!');

console.log('🎉 ALL THREE CORE WORKFLOWS AND AUDIT CHECKS PASSED FLAWLESSLY!');
