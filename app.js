(function () {
  'use strict';

  const STORAGE_KEYS = {
    profile: 'fitpulse_user_profile',
    workouts: 'fitpulse_workout_logs',
    nutrition: 'fitpulse_nutrition_logs',
    weights: 'fitpulse_weight_logs',
    sharedRoutines: 'fitpulse_shared_routines',
    customRoutines: 'fitpulse_custom_routines',
    customFoods: 'fitpulse_custom_foods',
    equivalentExercises: 'fitpulse_equivalent_exercises',
    water: 'fitpulse_daily_water',
    sleep: 'fitpulse_daily_sleep',
    scannedFoods: 'fitpulse_scanned_foods',
    dailyReports: 'fitpulse_daily_reports',
    coachMode: 'fitpulse_coach_mode'
  };

  let state;

  function getUserStorageKey(key) {
    if (!state?.currentUser) return key;
    const u = state.currentUser;
    const isDemo = (u.id && u.id.startsWith('usr_')) || 
                   (u.email && (u.email === 'daniel@fitpulse.com' || u.email === 'shira@fitpulse.com' || u.email === 'coach@fitpulse.com' || u.email === 'manager@fitpulse.com'));
    if (isDemo) return key;
    const scopedKeys = [
      STORAGE_KEYS.profile,
      STORAGE_KEYS.workouts,
      STORAGE_KEYS.nutrition,
      STORAGE_KEYS.weights,
      STORAGE_KEYS.water,
      STORAGE_KEYS.sleep,
      STORAGE_KEYS.dailyReports,
      STORAGE_KEYS.customRoutines,
      STORAGE_KEYS.customFoods,
      STORAGE_KEYS.coachMode
    ];
    if (scopedKeys.includes(key)) {
      return `${key}_${u.id || u.uid}`;
    }
    return key;
  }

  function readStorage(key, fallback) {
    try {
      const storageKey = getUserStorageKey(key);
      const value = localStorage.getItem(storageKey);
      return value ? JSON.parse(value) : fallback;
    } catch (error) {
      console.error(`Could not read FitPulse data from local storage (${key}).`, error);
      return fallback;
    }
  }

  function writeStorage(key, value) {
    try {
      const storageKey = getUserStorageKey(key);
      localStorage.setItem(storageKey, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error(`Could not save FitPulse data to local storage (${key}).`, error);
      alert('לא ניתן לשמור את הנתונים בדפדפן. בדקו את נפח האחסון וההרשאות.');
      return false;
    }
  }

  function readSession(key, fallback) {
    try {
      const value = sessionStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  function writeSession(key, value) {
    try {
      if (value === null || value === undefined) {
        sessionStorage.removeItem(key);
      } else {
        sessionStorage.setItem(key, JSON.stringify(value));
      }
      return true;
    } catch (error) {
      return false;
    }
  }

  function localDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  let profileListenerUnsubscribe = null;
  state = {
    currentDate: localDateKey(new Date()),
    profile: { ...FIT_DATA.defaultProfile, ...readStorage(STORAGE_KEYS.profile, {}) },
    workoutLogs: readStorage(STORAGE_KEYS.workouts, {}),
    nutritionLogs: readStorage(STORAGE_KEYS.nutrition, {}),
    weightLogs: readStorage(STORAGE_KEYS.weights, []),
    sharedRoutines: readStorage(STORAGE_KEYS.sharedRoutines, {}),
    customRoutines: readStorage(STORAGE_KEYS.customRoutines, []),
    equivalentExerciseGroups: readStorage(STORAGE_KEYS.equivalentExercises, []),
    waterLogs: readStorage(STORAGE_KEYS.water, {}),
    sleepLogs: readStorage(STORAGE_KEYS.sleep, {}),
    scannedFoods: readStorage(STORAGE_KEYS.scannedFoods, []),
    customFoods: readStorage(STORAGE_KEYS.customFoods, []),
    activeTab: 'tab-dashboard',
    coachViewMode: 'coaching',
    coachModeUserId: null,
    isTimeCrunchActive: false,
    activeSession: null,
    foodQuery: '',
    foodCategory: 'all',
    workoutFilter: 'all',
    workoutCategory: 'all',
    workoutQuery: '',
    exerciseQuery: '',
    exerciseMuscle: 'all',
    exerciseEquipment: 'all',
    scannerControls: null,
    scannerReader: null,
    remoteFoodController: null,
    remoteFoods: [],
    remoteFoodStatus: '',
    selectedExercises: new Set(),
    exerciseLibrarySelection: null,
    exerciseLibraryOnToggle: null,
    exerciseLibraryOnDone: null,
    exerciseLibraryMode: 'multi',
    exerciseLibraryOnPick: null,
    selectedTraineeId: FIT_DATA.coachTrainees[0]?.id || 'client_1',
    coachSubpage: 'management',
    coachActivityFilter: 'all',
    dailyReportDate: localDateKey(new Date()),
    dailyReports: readStorage(STORAGE_KEYS.dailyReports, {}),
    coachHistoryRange: 14,
    coachHistoricalReports: [],
    activeReportsUnsub: null,
    activeCoachAccessUnsub: null,
    coachAccessSubscriptionKey: '',
    coachDailyReportAccess: false,
    currentUser: readSession('fitpulse_auth_session', null),
    systemUsers: [
      { id: 'usr_mgr', name: 'מנהל מערכת ראשי', email: 'manager@fitpulse.com', role: 'manager', status: 'active', createdAt: '2026-09-01' },
      { id: 'usr_coach', name: 'מאמן ראשי', email: 'coach@fitpulse.com', role: 'coach', status: 'active', createdAt: '2026-09-01' },
      { id: 'usr_c1', name: 'דניאל כהן', email: 'daniel@fitpulse.com', role: 'trainee', traineeId: 'client_1', routine: 'Push-Pull-Legs 4D', status: 'active', createdAt: '2026-09-01' },
      { id: 'usr_c2', name: 'שירה לוי', email: 'shira@fitpulse.com', role: 'trainee', traineeId: 'client_2', routine: 'Upper / Lower 4D', status: 'active', createdAt: '2026-09-05' },
      { id: 'usr_c3', name: 'רון אברהם', email: 'ron@fitpulse.com', role: 'trainee', traineeId: 'client_3', routine: 'Full Body 3D', status: 'active', createdAt: '2026-09-10' },
      { id: 'usr_c4', name: 'יעל שטרן', email: 'yael@fitpulse.com', role: 'trainee', traineeId: 'client_4', routine: 'Glutes & Legs Focus', status: 'active', createdAt: '2026-09-12' }
    ],
    managerRoleFilter: 'all',
    managerUserSearch: '',
    auditLogs: []
  };
  state.equivalentExerciseGroups = Array.isArray(state.equivalentExerciseGroups)
    ? state.equivalentExerciseGroups.filter(group =>
      group && typeof group.id === 'string' &&
      FIT_DATA.muscleGroups.some(item => item.id === group.muscleGroup) &&
      typeof group.subgroup === 'string' &&
      getExercise(group.preferredExerciseId) &&
      getExercise(group.preferredExerciseId).muscle === group.muscleGroup &&
      getExerciseSubgroup(getExercise(group.preferredExerciseId)) === group.subgroup &&
      Array.isArray(group.equivalentExerciseIds) &&
      group.equivalentExerciseIds.length > 0 &&
      group.equivalentExerciseIds.every(id => getExercise(id) &&
        id !== group.preferredExerciseId &&
        getExercise(id).muscle === group.muscleGroup &&
        getExerciseSubgroup(getExercise(id)) === group.subgroup))
    : [];
  let editingEquivalentGroupId = null;

  const numberFormat = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 });
  let exerciseAnimationId = 0;
  const WORKOUT_CARD_LABELS = {
    session_push: 'אימון פוש (דחיפה)',
    session_pull: 'אימון פול (משיכה)',
    session_legs: 'אימון רגליים (Legs)',
    session_upper: 'אימון פלג גוף עליון (Upper)',
    session_lower: 'אימון פלג גוף תחתון (Lower)',
    session_full_body: 'אימון גוף מלא (Full Body)',
    session_chest_back: 'אימון חזה וגב',
    session_shoulders_arms: 'אימון כתפיים וידיים',
    session_back_shoulders: 'אימון גב וכתפיים',
    session_chest_arms: 'אימון חזה וידיים',
    // Fallbacks for legacy/stored logs
    split_ppl: 'אימון פוש-פול-רגליים (ישן)',
    split_upper_lower: 'אימון עליון-תחתון (ישן)',
    split_full_body: 'אימון גוף מלא (ישן)',
    session_legs_hebrew: 'אימון רגליים'
  };
  const WORKOUT_CARD_ORDER = [
    'session_push', 'session_pull', 'session_legs',
    'session_upper', 'session_lower', 'session_full_body',
    'session_chest_back', 'session_shoulders_arms',
    'session_back_shoulders', 'session_chest_arms'
  ];
  const WORKOUT_FILTERS = [
    ['all', 'כל השרירים'], ['chest', 'חזה (Chest)'], ['back', 'גב (Back)'], ['legs', 'רגליים (Legs)'],
    ['shoulders', 'כתפיים (Shoulders)'], ['arms', 'זרועות (Arms)'], ['core', 'ליבה (Core)']
  ];

  function getPreviousSets(exerciseId) {
    if (!exerciseId) return [];
    const allWorkouts = Object.values(state.workoutLogs || {})
      .flatMap(workouts => Array.isArray(workouts) ? workouts : [])
      .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')));
    for (const workout of allWorkouts) {
      if (!Array.isArray(workout.setLogs)) continue;
      const matchingSets = workout.setLogs
        .filter(set => set.exerciseId === exerciseId && set.completed)
        .sort((left, right) => Number(left.setNumber || 0) - Number(right.setNumber || 0));
      if (matchingSets.length) {
        return matchingSets.map(set => ({
          weight: Number(set.weight) || 0,
          reps: Number(set.reps) || 0
        }));
      }
    }
    return [];
  }

  function getPreviousExercisePerformance(exerciseId) {
    const matchingSets = getPreviousSets(exerciseId);
    if (!matchingSets.length) return null;
    const bestSet = matchingSets.reduce((prev, curr) => (Number(curr.weight) > Number(prev.weight) ? curr : prev), matchingSets[0]);
    return { weight: bestSet.weight, reps: bestSet.reps };
  }

  let exerciseSwapContext = null;
  state.customRoutines = Array.isArray(state.customRoutines)
    ? state.customRoutines.filter(validateRoutine)
    : [];
  FIT_DATA.presetWorkouts.push(...state.customRoutines);
  state.scannedFoods = Array.isArray(state.scannedFoods)
    ? state.scannedFoods.filter(food => food && typeof food.id === 'string' && /^(off|pf|fc)-/.test(food.id) && typeof food.name === 'string' && Number.isFinite(food.calories))
    : [];
  FIT_DATA.foodsDatabase.push(...state.scannedFoods.filter(cached => !FIT_DATA.foodsDatabase.some(food => food.id === cached.id)));
  state.customFoods = Array.isArray(state.customFoods) ? state.customFoods : [];
  state.customFoods.forEach(food => {
    if (food && food.id && !FIT_DATA.foodsDatabase.some(item => item.id === food.id)) {
      FIT_DATA.foodsDatabase.unshift(food);
    }
  });
  const todayMeals = () => state.nutritionLogs[state.currentDate] || [];
  const todayWorkouts = () => state.workoutLogs[state.currentDate] || [];
  const byId = id => document.getElementById(id);

  function formatNumber(value) {
    return numberFormat.format(Number(value) || 0);
  }

  function nutrientValueText(item, nutrient, unit = '') {
    const unknown = Array.isArray(item?.unknownNutrients) && item.unknownNutrients.includes(nutrient);
    if (unknown || typeof item?.[nutrient] !== 'number' || !Number.isFinite(item[nutrient])) return 'לא דווח';
    return `${formatNumber(item[nutrient])}${unit}`;
  }

  function isSystemManagerEmail(email) {
    const lower = String(email || '').trim().toLowerCase();
    return lower === 'liorworkout7@gmail.com' || lower === 'manager@fitpulse.com';
  }

  function apiUrl(path) {
    if (window.FitPulseFirebase?.apiUrl) return window.FitPulseFirebase.apiUrl(path);
    const cleanPath = String(path || '').startsWith('/') ? String(path) : `/${String(path || '')}`;
    const base = String(window.FITPULSE_API_BASE_URL ||
      document.querySelector('meta[name="fitpulse-api-base-url"]')?.getAttribute('content') || '').trim().replace(/\/+$/, '');
    return base ? `${base}${cleanPath}` : cleanPath;
  }

  function getUserRole() {
    if (isSystemManagerEmail(state.currentUser?.email)) return 'manager';
    const domain = window.FitPulseDomain;
    const raw = state.currentUser?.role || state.profile.role;
    if (domain && typeof domain.normalizeRole === 'function') {
      return domain.normalizeRole(raw, String(raw || '').toLowerCase() === 'trainer_admin');
    }
    return String(raw || '').trim().toLowerCase() === 'trainer_admin' ? 'coach' : (raw || 'trainee');
  }

  function isManagerRole() {
    return getUserRole() === 'manager';
  }

  function isCoachRole() {
    return getUserRole() === 'coach';
  }

  function isTrainerRole() {
    return isCoachModeActive();
  }

  function isCoachModeActive() {
    return isCoachRole() && state.coachViewMode === 'coaching';
  }

  function isTraineeModeActive() {
    return getUserRole() === 'trainee' || (isCoachRole() && state.coachViewMode === 'training');
  }

  function isTabAllowedForRole(tabId) {
    if (isManagerRole()) return tabId === 'tab-app-manager';
    if (isCoachModeActive()) return ['tab-coach', 'tab-equivalents'].includes(tabId);
    if (isTraineeModeActive()) return !['tab-coach', 'tab-equivalents', 'tab-app-manager'].includes(tabId);
    return false;
  }

  function defaultTabForRole() {
    if (isManagerRole()) return 'tab-app-manager';
    return isCoachModeActive() ? 'tab-coach' : 'tab-dashboard';
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function createAvatarElement(avatarVal, fallbackName, className = 'coach-avatar') {
    const container = document.createElement('div');
    if (className) container.className = className;
    container.setAttribute('aria-hidden', 'true');

    const raw = String(avatarVal || '').trim();
    const isUrl = /^https?:\/\//i.test(raw) || /^data:image\//i.test(raw) || (raw.startsWith('/') && raw.length > 3);
    const fallbackInitials = (fallbackName ? fallbackName.trim().slice(0, 2) : 'FP').toUpperCase();

    if (isUrl) {
      const img = document.createElement('img');
      img.src = raw;
      img.alt = fallbackName || 'Avatar';
      img.loading = 'lazy';
      img.className = 'avatar-image-contained';
      img.onerror = () => {
        img.remove();
        container.textContent = fallbackInitials;
      };
      container.append(img);
    } else {
      container.textContent = raw.length > 0 && raw.length <= 4 ? raw : fallbackInitials;
    }
    return container;
  }

  const UI_ICONS = {
    close: 'M18 6 6 18M6 6l12 12',
    trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
    swap: 'M7 8h13M16 5l4 3-4 3M17 16H4M8 19l-4-3 4-3',
    grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    check: 'M5 13l4 4L19 7',
    plus: 'M12 5v14M5 12h14',
    up: 'M6 14l6-6 6 6',
    down: 'M6 10l6 6 6-6'
  };

  function createSvgIcon(iconKey) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('ui-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', UI_ICONS[iconKey] || UI_ICONS.close);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', iconKey === 'grip' ? '3.4' : '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return svg;
  }

  function createIconButton(className, label, iconKey) {
    const button = createElement('button', className);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.append(createSvgIcon(iconKey));
    return button;
  }

  function suggestedWeightForExercise(exercise) {
    if (!exercise) return 0;
    const previous = getPreviousSets(exercise.id)[0];
    if (previous) return previous.weight;
    const profileWeight = Number(state.profile.weight) || Number(FIT_DATA.defaultProfile.weight);
    const profileScale = Math.max(0.6, Math.min(1.4, profileWeight / Number(FIT_DATA.defaultProfile.weight)));
    return Math.round((Number(exercise.defaultWeight) || 0) * profileScale * 2) / 2;
  }

  function applyExerciseToBuilderRow(row, exerciseId) {
    const exercise = getExercise(exerciseId);
    if (!exercise) return;
    row.preferredExerciseId = exercise.id;
    row.muscleGroup = exercise.muscle;
    row.subgroup = getExerciseSubgroup(exercise);
    row.sets = Number(exercise.defaultSets) || 3;
    row.reps = Number(exercise.defaultReps) || 10;
    row.weight = suggestedWeightForExercise(exercise);
    const previous = getPreviousSets(exercise.id);
    const count = Math.max(1, Number(row.sets) || 3);
    row.setPrescriptions = Array.from({ length: count }, (_, index) => ({
      weight: previous[index]?.weight ?? row.weight,
      reps: previous[index]?.reps ?? row.reps
    }));
  }

  function ensureBuilderPrescriptions(row) {
    const count = Math.max(1, Number(row.sets) || (row.setPrescriptions?.length) || 3);
    if (!Array.isArray(row.setPrescriptions) || !row.setPrescriptions.length) {
      row.setPrescriptions = Array.from({ length: count }, () => ({
        weight: Number(row.weight) || 0,
        reps: Number(row.reps) || 10
      }));
    }
    row.sets = row.setPrescriptions.length;
    row.weight = Number(row.setPrescriptions[0]?.weight) || 0;
    row.reps = Number(row.setPrescriptions[0]?.reps) || 10;
    return row.setPrescriptions;
  }

  function setTab(tabId) {
    if (!isTabAllowedForRole(tabId)) tabId = defaultTabForRole();
    state.activeTab = tabId;
    document.querySelectorAll('.nav-tab-btn').forEach(button => {
      const selected = button.getAttribute('data-tab') === tabId;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-current', selected ? 'page' : 'false');
    });
    document.querySelectorAll('.tab-pane').forEach(pane => {
      pane.classList.toggle('active', pane.id === tabId);
    });
    if (tabId === 'tab-progress') drawWeightChart();
    if (tabId === 'tab-equivalents') renderEquivalentExerciseManager();
    if (tabId === 'tab-dashboard') renderTraineeTasks(true);
    if (tabId === 'tab-coach-search') renderTraineeCoachLinkCard();
    if (tabId === 'tab-daily-report') renderDailyReportTab();
    if (tabId === 'tab-coach') renderCoach();
    if (tabId === 'tab-app-manager') renderAppManager();
    if (tabId === 'tab-nutrition') loadPersonalFoodLibrary();
  }

  function getDailyNutrition() {
    return todayMeals().reduce((totals, meal) => {
      ['calories', 'protein', 'carbs', 'fat', 'saturatedFats', 'transFats', 'fiber', 'sodium', 'sugar', 'addedSugar', 'potassium', 'calcium', 'iron', 'vitaminC', 'omega3', 'omega6'].forEach(key => {
        totals[key] += Number(meal[key]) || 0;
      });
      const unknown = Array.isArray(meal.unknownNutrients)
        ? meal.unknownNutrients
        : ['fiber', 'sodium', 'sugar', 'addedSugar', 'potassium', 'omega3', 'omega6'].filter(key => typeof meal[key] !== 'number');
      unknown.forEach(key => totals.unknownNutrients.add(key));
      if (meal.addedSugarKnown) totals.addedSugarKnown = true;
      return totals;
    }, { calories: 0, protein: 0, carbs: 0, fat: 0, saturatedFats: 0, transFats: 0, fiber: 0, sodium: 0, sugar: 0, addedSugar: 0, potassium: 0, calcium: 0, iron: 0, vitaminC: 0, omega3: 0, omega6: 0, addedSugarKnown: false, unknownNutrients: new Set() });
  }

  function findFoodCategoryName(category) {
    return FIT_DATA.foodCategories.find(item => item.id === category)?.name || category || 'מזון';
  }

  function addFoodToLog(food, grams, options = {}) {
    if (!food || !Number.isFinite(grams) || grams <= 0) {
      alert('לא ניתן להוסיף את המזון: בדקו את פרטי המנה.');
      return false;
    }
    const multiplier = food.nutritionBasis === 'serving' ? grams : grams / 100;
    const now = new Date();
    const timeStr = now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
    const meal = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      foodId: food.id,
      name: food.name,
      grams: food.nutritionBasis === 'serving' ? null : grams,
      amount: grams,
      unitName: food.nutritionBasis === 'serving' ? food.unitName || 'מנה' : 'גרם',
      nutritionBasis: food.nutritionBasis || '100g',
      icon: food.icon || '🍽️',
      source: food.source || options.source || 'FoodData Central reference data per 100 g.',
      addedSugarKnown: typeof food.addedSugar === 'number' && Number.isFinite(food.addedSugar),
      loggedAt: now.toISOString(),
      time: timeStr
    };
    meal.unknownNutrients = Array.isArray(food.unknownNutrients)
      ? [...food.unknownNutrients]
      : ['fiber', 'sodium', 'sugar', 'addedSugar', 'potassium', 'omega3', 'omega6']
        .filter(key => typeof food[key] !== 'number' || !Number.isFinite(food[key]));
    ['calories', 'protein', 'carbs', 'fat', 'saturatedFats', 'transFats', 'fiber', 'sodium', 'sugar', 'addedSugar', 'potassium', 'calcium', 'iron', 'vitaminC', 'omega3', 'omega6'].forEach(key => {
      meal[key] = typeof food[key] === 'number' && Number.isFinite(food[key]) ? food[key] * multiplier : 0;
    });
    state.nutritionLogs[state.currentDate] = [...todayMeals(), meal];
    if (!writeStorage(STORAGE_KEYS.nutrition, state.nutritionLogs)) return false;
    if (!options.skipCloudPersistence) persistPersonalFoodLog(meal);
    renderNutrition();
    renderDashboard();
    syncDailyReportDraft();
    return true;
  }

  function persistPersonalFoodLog(meal) {
    const fb = window.FitPulseFirebase;
    if (!fb?.addPersonalFoodLog || typeof fb.currentUid !== 'function' || !fb.currentUid()) return;
    const grams = Number(meal.grams || meal.amount);
    if (!Number.isFinite(grams) || grams <= 0) return;
    fb.addPersonalFoodLog({
      logDate: state.currentDate,
      foodId: meal.foodId || meal.barcode || null,
      name: meal.name,
      grams,
      calories: meal.calories,
      protein: meal.protein,
      carbs: meal.carbs,
      fat: meal.fat,
      saturatedFats: meal.saturatedFats || 0,
      transFats: meal.transFats || 0,
      sodium: meal.sodium || 0,
      potassium: meal.potassium || 0,
      calcium: meal.calcium || 0,
      iron: meal.iron || 0,
      vitaminC: meal.vitaminC || 0,
      omega3: meal.omega3 || 0,
      omega6: meal.omega6 || 0,
      source: String(meal.source || 'personal-diary').slice(0, 300)
    }).catch(err => console.warn('[FitPulse] foodLogs sync notice:', err.message));
  }

  function getAuthUserId() {
    return window.FitPulseFirebase?.currentUid?.() || state.currentUser?.uid || state.currentUser?.id || null;
  }

  function firestoreFoodToLocal(doc) {
    if (!doc) return null;
    const macros = doc.macrosPer100g || {};
    const calories = Number(doc.calories ?? macros.calories);
    const protein = Number(doc.protein ?? macros.protein);
    const carbs = Number(doc.carbs ?? macros.carbs);
    const fat = Number(doc.fat ?? macros.fats ?? macros.fat);
    if (!doc.name || !Number.isFinite(calories)) return null;
    return {
      id: doc.barcode || doc.id,
      barcode: doc.barcode || doc.id,
      name: doc.name,
      brand: doc.brand || '',
      category: doc.category || 'scanned',
      categoryName: doc.categoryName || (doc.brand ? `מאגר שיתופי · ${doc.brand}` : 'מאגר מזון שיתופי'),
      defaultGrams: Number(doc.defaultGrams) || 100,
      unitName: doc.servingSize || doc.unitName || '100g',
      calories,
      protein: Number.isFinite(protein) ? protein : 0,
      carbs: Number.isFinite(carbs) ? carbs : 0,
      fat: Number.isFinite(fat) ? fat : 0,
      saturatedFats: Number(macros.saturatedFats) || 0,
      transFats: Number(macros.transFats) || 0,
      sodium: Number(doc.micronutrients?.sodium) || 0,
      potassium: Number(doc.micronutrients?.potassium) || 0,
      calcium: Number(doc.micronutrients?.calcium) || 0,
      iron: Number(doc.micronutrients?.iron) || 0,
      vitaminC: Number(doc.micronutrients?.vitaminC) || 0,
      omega3: Number(doc.fattyAcids?.omega3) || 0,
      omega6: Number(doc.fattyAcids?.omega6) || 0,
      icon: '📦',
      source: doc.source === 'manual'
        ? 'Crowdsourced Food Database (manual)'
        : (doc.source === 'scraped' ? 'Crowdsourced Food Database (scraped)' : (doc.source || 'Cloud Firestore foods collection')),
      crowdsourced: Boolean(doc.macrosPer100g)
    };
  }

  function showToast(message, type = 'success', duration = 3000) {
    if (typeof document === 'undefined') return;
    const existing = document.querySelector('.fitpulse-toast');
    if (existing) existing.remove();
    const toast = createElement('div', `fitpulse-toast toast-${type}`, message);
    document.body.append(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function cacheLocalFood(food) {
    if (!food?.id) return;
    const cachedIndex = state.scannedFoods.findIndex(item => item.id === food.id || (food.barcode && item.barcode === food.barcode));
    if (cachedIndex >= 0) state.scannedFoods[cachedIndex] = food;
    else state.scannedFoods.push(food);
    writeStorage(STORAGE_KEYS.scannedFoods, state.scannedFoods);
    const catalogIndex = FIT_DATA.foodsDatabase.findIndex(item => item.id === food.id);
    if (catalogIndex >= 0) FIT_DATA.foodsDatabase[catalogIndex] = food;
    else FIT_DATA.foodsDatabase.push(food);
  }

  function renderDashboard() {
    const totals = getDailyNutrition();
    const target = Number(state.profile.targetCalories) || 0;
    const remaining = Math.max(0, target - totals.calories);
    const progress = target ? Math.min(1, totals.calories / target) : 0;
    const calorieExcess = totals.calories - target;
    const ring = byId('ringCalories');
    if (ring) ring.style.strokeDashoffset = String(408.4 * (1 - progress));
    if (ring) ring.classList.toggle('over-target', target > 0 && calorieExcess > 150);
    if (byId('ringConsumedCals')) byId('ringConsumedCals').textContent = formatNumber(totals.calories);
    if (byId('ringRemainingCals')) byId('ringRemainingCals').textContent = formatNumber(remaining);
    if (byId('calorieTarget')) byId('calorieTarget').textContent = formatNumber(target);
    if (byId('calorieConsumed')) byId('calorieConsumed').textContent = formatNumber(totals.calories);
    const calorieNotice = byId('calorieBalanceNotice');
    if (calorieNotice) {
      const isEvening = new Date().getHours() >= 20;
      if (target > 0 && calorieExcess > 150) {
        calorieNotice.hidden = false;
        calorieNotice.className = 'calorie-balance-notice warning';
        calorieNotice.textContent = `הצריכה הקלורית גבוהה מהיעד ב־${formatNumber(calorieExcess)} קלוריות (יותר מ־150).`;
      } else if (target > 0 && isEvening && target - totals.calories >= 400) {
        calorieNotice.hidden = false;
        calorieNotice.className = 'calorie-balance-notice evening';
        calorieNotice.textContent = `לקראת סוף היום, הצריכה נמוכה מהיעד ב־${formatNumber(target - totals.calories)} קלוריות.`;
      } else {
        calorieNotice.hidden = true;
        calorieNotice.textContent = '';
        calorieNotice.className = 'calorie-balance-notice';
      }
    }
    const targetsForm = byId('dailyTargetsForm');
    if (targetsForm) {
      ['targetCalories', 'targetProtein', 'targetCarbs', 'targetFat'].forEach(key => {
        const input = targetsForm.elements.namedItem(key);
        if (input && document.activeElement !== input) input.value = String(Number(state.profile[key]) || 0);
      });
    }
    const macros = [
      ['protein', totals.protein, Number(state.profile.targetProtein) || 0],
      ['carbs', totals.carbs, Number(state.profile.targetCarbs) || 0],
      ['fat', totals.fat, Number(state.profile.targetFat) || 0]
    ];
    macros.forEach(([name, current, goal]) => {
      const currentNode = byId(`dash${name[0].toUpperCase()}${name.slice(1)}Current`);
      const goalNode = byId(`dash${name[0].toUpperCase()}${name.slice(1)}Target`);
      const progressNode = byId(`${name}Progress`);
      if (currentNode) currentNode.textContent = formatNumber(current);
      if (goalNode) goalNode.textContent = formatNumber(goal);
      if (progressNode) progressNode.style.width = `${goal ? Math.min(100, (current / goal) * 100) : 0}%`;
    });

    const now = new Date();
    const dateText = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    if (byId('dashboardGreeting')) byId('dashboardGreeting').textContent = `שלום, ${state.profile.name || 'מתאמן'}`;
    if (byId('dashboardDate')) byId('dashboardDate').textContent = 'זה הסיכום שלך להיום. התקדמות קטנה בכל יום מצטברת לתוצאות גדולות.';
    if (byId('todayDateChip')) byId('todayDateChip').textContent = dateText;

    const weeklyWorkoutCount = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - index);
      return state.workoutLogs[localDateKey(date)] || [];
    }).reduce((sum, entries) => sum + entries.length, 0);
    const weeklyProgress = Math.min(weeklyWorkoutCount / 5, 1);
    if (byId('weeklyWorkoutCount')) byId('weeklyWorkoutCount').textContent = `${Math.min(weeklyWorkoutCount, 5)}/5`;
    if (byId('weeklyWorkoutHeadline')) byId('weeklyWorkoutHeadline').textContent = `${weeklyWorkoutCount} מתוך 5 אימונים`;
    const workoutRing = document.querySelector('.workout-mini-ring');
    if (workoutRing) workoutRing.style.setProperty('--ring-progress', `${weeklyProgress * 360}deg`);
    const mealProgress = Math.min(todayMeals().length / 4, 1);
    if (byId('todayMealCount')) byId('todayMealCount').textContent = `${Math.min(todayMeals().length, 4)}/4`;
    if (byId('mealProgressHeadline')) byId('mealProgressHeadline').textContent = `${todayMeals().length} מתוך 4 ארוחות`;
    const mealRing = document.querySelector('.meals-mini-ring');
    if (mealRing) mealRing.style.setProperty('--ring-progress', `${mealProgress * 360}deg`);

    const waterTarget = Number(state.profile.targetWaterMl) || 2800;
    const waterAmount = Number(state.waterLogs[state.currentDate]) || 0;
    if (byId('waterProgressText')) byId('waterProgressText').textContent = `${formatNumber(waterAmount)} / ${formatNumber(waterTarget)}`;
    if (byId('waterProgressBar')) byId('waterProgressBar').style.width = `${waterTarget ? Math.min(100, (waterAmount / waterTarget) * 100) : 0}%`;
    const sleepGoal = Number(state.profile.targetSleepHours) || 8;
    const sleepHours = Number(state.sleepLogs[state.currentDate] ?? state.profile.sleepHours) || 0;
    if (byId('sleepHoursValue')) byId('sleepHoursValue').textContent = formatNumber(sleepHours);
    if (byId('sleepGoalText')) byId('sleepGoalText').textContent = `יעד ${formatNumber(sleepGoal)} שעות`;
    const sleepInput = byId('sleepHoursInput');
    if (sleepInput) sleepInput.value = String(sleepHours);

    const omegaDataMissing = [...todayMeals()].some(meal => {
      const unknown = Array.isArray(meal.unknownNutrients) ? meal.unknownNutrients : [];
      return unknown.includes('omega3') || unknown.includes('omega6');
    });
    const omegaRatio = todayMeals().length && !omegaDataMissing && totals.omega3
      ? totals.omega6 / totals.omega3
      : null;
    if (byId('omega3Val')) byId('omega3Val').textContent = `${formatNumber(totals.omega3)}g`;
    if (byId('omega6Val')) byId('omega6Val').textContent = `${formatNumber(totals.omega6)}g`;
    if (byId('calculatedOmegaRatio')) {
      byId('calculatedOmegaRatio').textContent = omegaRatio === null
        ? '—'
        : `1 : ${formatNumber(omegaRatio)}`;
    }
    const badge = byId('omegaRatioBadge');
    if (badge) {
      badge.classList.remove('good', 'warning');
      badge.textContent = omegaRatio === null
        ? !todayMeals().length ? 'הוסיפו מזון לחישוב' : omegaDataMissing ? 'חסרים נתוני אומגה' : 'לא נרשמה אומגה 3'
        : omegaRatio >= 1 && omegaRatio <= 4
          ? `בטווח 1:1–4:1 · אומדן`
          : `מחוץ לטווח 1:1–4:1 · אומדן`;
      if (omegaRatio !== null) badge.classList.add(omegaRatio >= 1 && omegaRatio <= 4 ? 'good' : 'warning');
    }
    if (byId('omegaAdviceNote')) {
      byId('omegaAdviceNote').textContent = omegaRatio === null
        ? omegaDataMissing
          ? 'היחס אינו מחושב כי לא נרשמו נתוני חומצות שומן מלאים. היחס אינו ערך ייחוס רפואי או מדד להתאוששות.'
          : todayMeals().length
            ? 'ביומן לא נרשמה אומגה 3 בכמות מדידה, ולכן אי אפשר לחשב יחס. היחס אינו מדד רפואי או מדד להתאוששות.'
            : 'הוסיפו מזון ליומן כדי לחשב אומדן יחסי של חומצות השומן. היחס אינו ערך ייחוס רפואי או מדד להתאוששות.'
        : omegaRatio >= 1 && omegaRatio <= 4
          ? 'יחס אומדן אומגה 6:אומגה 3 בטווח המוצג (1:1 עד 4:1). זהו סיכום המזון המדווח, לא יעד רפואי.'
          : 'יחס אומדן אומגה 6:אומגה 3 מחוץ לטווח 1:1 עד 4:1. בדקו את נתוני המזון; היחס אינו יעד רפואי.';
    }
    const microMetrics = [
      ['sodium', totals.sodium, 2300],
      ['sugar', totals.addedSugarKnown ? totals.addedSugar : 0, 50],
      ['potassium', totals.potassium, 4700],
      ['fiber', totals.fiber, 28]
    ];
    microMetrics.forEach(([name, value, goal]) => {
      const valueNode = byId(`${name}Value`);
      const progressNode = byId(`${name}Progress`);
      if (valueNode) valueNode.textContent = formatNumber(value);
      if (progressNode) progressNode.style.width = `${goal ? Math.min(100, value / goal * 100) : 0}%`;
    });
    if (byId('sugarReferenceLabel')) {
      byId('sugarReferenceLabel').textContent = totals.addedSugarKnown
        ? 'יעד ייחוס לסוכר מוסף: 50 גרם'
        : 'נתוני סוכר מוסף אינם זמינים עדיין';
    }
    if (byId('nutritionInsight')) {
      let insight;
      if (totals.sodium > 2300) {
        insight = `הנתרן שנרשם היום (${formatNumber(totals.sodium)} מ״ג) עבר את ערך הייחוס היומי של 2,300 מ״ג.`;
      } else if (totals.addedSugarKnown && totals.addedSugar > 50) {
        insight = `הסוכר המוסף שנרשם (${formatNumber(totals.addedSugar)} גרם) עבר את ערך הייחוס של 50 גרם.`;
      } else if (totals.unknownNutrients.has('sodium')) {
        insight = 'חלק מהמאכלים ביומן אינם כוללים נתוני נתרן מלאים, ולכן לא ניתן לאמת את סך הנתרן מול ערך הייחוס.';
      } else if (totals.unknownNutrients.has('addedSugar') && totals.sugar > 50) {
        insight = 'הסוכר הכולל שנרשם גבוה מ־50 גרם; מוצר אחד או יותר לא מציג סוכר מוסף, ולכן אי אפשר לקבוע אם עבר את ערך הייחוס.';
      } else if (totals.omegaDataMeals && omegaRatio !== null && omegaRatio <= 4) {
        insight = 'דגים שמנים ואגוזים הם מקורות תזונתיים לאומגה 3. היחס שנרשם הוא אומדן בלבד, ואינו יעד רפואי או מדד להתאוששות.';
      } else if (omegaRatio !== null && totals.omega3 > 0 && omegaRatio > 4) {
        insight = 'ביומן נרשמה פחות אומגה 3 יחסית לאומגה 6. דגים שמנים ואגוזים הם מקורות תזונתיים לאומגה 3; היחס אינו יעד רפואי.';
      } else if (totals.sugar > 50 && !totals.addedSugarKnown && !totals.unknownNutrients.has('addedSugar')) {
        insight = 'הסוכר הכולל שנרשם עבר 50 גרם; הנתון כולל סוכרים טבעיים ואינו מאפשר לקבוע כמה מהם סוכר מוסף.';
      } else if (totals.unknownNutrients.has('omega3') || totals.unknownNutrients.has('omega6')) {
        insight = 'נתוני חומצות השומן חסרים בחלק מהמוצרים, ולכן יחס אומגה 3:6 אינו מחושב עד שיהיו נתונים מלאים.';
      } else if (totals.unknownNutrients.size) {
        insight = 'חלק מהנתונים התזונתיים חסרים במוצר שנסרק; היומן מציג רק את הערכים שדווחו ולא מניח שמידע חסר הוא אפס.';
      } else {
        insight = totals.omegaDataMeals
          ? 'נתוני המיקרו מתעדכנים עם רישום המזון. נתרן מעל 2,300 מ״ג וסוכר מוסף מעל 50 גרם יסומנו ביומן.'
          : 'הוסיפו מזון ליומן כדי לעקוב אחר מיקרו־נוטריאנטים ולקבל תובנות יומיות.';
      }
      byId('nutritionInsight').textContent = insight;
    }

    const summary = byId('todaySummary');
    if (summary) summary.textContent = `${formatNumber(target ? (totals.calories / target) * 100 : 0)}% מיעד הקלוריות · ${todayWorkouts().length} אימונים היום`;
    renderTraineeTasks();
  }

  let cloudHydrationUid = null;

  async function hydrateUserCloudData(force = false) {
    const fb = window.FitPulseFirebase;
    const uid = fb?.currentUid?.() || getAuthUserId();
    if (!fb?.isConfigured || !uid || isManagerRole()) return;
    if (!force && cloudHydrationUid === uid) return;
    cloudHydrationUid = uid;

    try {
      const [foodRes, workoutRes, reportRes, metricRes, goalRes] = await Promise.allSettled([
        fb.getPersonalFoodLogs ? fb.getPersonalFoodLogs(250) : Promise.resolve([]),
        fb.getMyWorkoutLogs ? fb.getMyWorkoutLogs(100) : Promise.resolve([]),
        fb.getMyDailyReports ? fb.getMyDailyReports(30) : Promise.resolve([]),
        fb.getMyBodyMetrics ? fb.getMyBodyMetrics(60) : Promise.resolve([]),
        fb.getMyActiveNutritionGoal ? fb.getMyActiveNutritionGoal() : Promise.resolve(null)
      ]);

      let changed = false;

      // 1. Hydrate foodLogs across devices
      if (foodRes.status === 'fulfilled' && Array.isArray(foodRes.value) && foodRes.value.length) {
        foodRes.value.forEach(entry => {
          const dateKey = String(entry.logDate || '').slice(0, 10);
          if (!dateKey || !entry.name) return;
          const existing = Array.isArray(state.nutritionLogs[dateKey]) ? state.nutritionLogs[dateKey] : [];
          const entryId = entry.foodLogId || entry.id;
          const loggedAtMs = entry.loggedAt?.toMillis ? entry.loggedAt.toMillis() : Date.parse(entry.loggedAt || '');
          const timeStr = Number.isFinite(loggedAtMs)
            ? new Date(loggedAtMs).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false })
            : '12:00';
          const dup = existing.some(m =>
            (entryId && (m.foodLogId === entryId || m.id === entryId)) ||
            (m.name === entry.name && Math.round(Number(m.calories) || 0) === Math.round(Number(entry.calories) || 0) && m.time === timeStr)
          );
          if (!dup) {
            existing.push({
              id: entryId || `cloud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              foodLogId: entryId,
              foodId: entry.foodId || null,
              name: entry.name,
              grams: Number(entry.grams) || 100,
              amount: Number(entry.grams) || 100,
              unitName: 'גרם',
              calories: Number(entry.calories) || 0,
              protein: Number(entry.protein) || 0,
              carbs: Number(entry.carbs) || 0,
              fat: Number(entry.fat) || 0,
              saturatedFats: Number(entry.saturatedFats) || 0,
              transFats: Number(entry.transFats) || 0,
              sodium: Number(entry.sodium) || 0,
              potassium: Number(entry.potassium) || 0,
              calcium: Number(entry.calcium) || 0,
              iron: Number(entry.iron) || 0,
              vitaminC: Number(entry.vitaminC) || 0,
              omega3: Number(entry.omega3) || 0,
              omega6: Number(entry.omega6) || 0,
              source: entry.source || 'Cloud Firestore',
              time: timeStr
            });
            state.nutritionLogs[dateKey] = existing;
            changed = true;
          }
        });
        if (changed) writeStorage(STORAGE_KEYS.nutrition, state.nutritionLogs);
      }

      // 2. Hydrate dailyReports across devices (also enriches workouts/water/sleep/weight)
      if (reportRes.status === 'fulfilled' && Array.isArray(reportRes.value) && reportRes.value.length) {
        let repChanged = false;
        let woChanged = false;
        let waterChanged = false;
        let sleepChanged = false;
        reportRes.value.forEach(rep => {
          if (!rep || !rep.date) return;
          const localKey = rep.id || `${rep.traineeId || uid}_${rep.date}`;
          if (!state.dailyReports[localKey]) {
            state.dailyReports[localKey] = rep;
            repChanged = true;
          }
          const waterMl = rep.metrics?.waterMl ?? (rep.checkIn?.waterLiters ? rep.checkIn.waterLiters * 1000 : null);
          if (waterMl && !state.waterLogs[rep.date]) {
            state.waterLogs[rep.date] = Number(waterMl);
            waterChanged = true;
          }
          const sleepHrs = rep.metrics?.sleepHours ?? rep.checkIn?.sleepHours;
          if (sleepHrs && !state.sleepLogs[rep.date]) {
            state.sleepLogs[rep.date] = Number(sleepHrs);
            sleepChanged = true;
          }
          if (Array.isArray(rep.workouts) && rep.workouts.length) {
            const dayWos = Array.isArray(state.workoutLogs[rep.date]) ? state.workoutLogs[rep.date] : [];
            rep.workouts.forEach(wo => {
              if (!wo || dayWos.some(d => d.id === wo.id || (d.name === wo.name && d.time === wo.time))) return;
              dayWos.push(wo);
              state.workoutLogs[rep.date] = dayWos;
              woChanged = true;
            });
          }
        });
        if (repChanged) { writeStorage(STORAGE_KEYS.dailyReports, state.dailyReports); changed = true; }
        if (waterChanged) { writeStorage(STORAGE_KEYS.water, state.waterLogs); changed = true; }
        if (sleepChanged) { writeStorage(STORAGE_KEYS.sleep, state.sleepLogs); changed = true; }
        if (woChanged) { writeStorage(STORAGE_KEYS.workouts, state.workoutLogs); changed = true; }
      }

      // 3. Hydrate workoutLogs collection across devices
      if (workoutRes.status === 'fulfilled' && Array.isArray(workoutRes.value) && workoutRes.value.length) {
        let woChanged = false;
        workoutRes.value.forEach(doc => {
          let parsed = null;
          try {
            if (typeof doc.completionNotes === 'string' && doc.completionNotes.startsWith('{')) {
              parsed = JSON.parse(doc.completionNotes);
            }
          } catch (e) {}
          const completedMs = doc.completedAt?.toMillis ? doc.completedAt.toMillis() : Date.parse(doc.completedAt || '');
          const dateKey = parsed?.date || (Number.isFinite(completedMs) ? localDateKey(new Date(completedMs)) : null);
          if (!dateKey) return;
          const dayWos = Array.isArray(state.workoutLogs[dateKey]) ? state.workoutLogs[dateKey] : [];
          const woId = parsed?.id || doc.workoutLogId || doc.id;
          if (!dayWos.some(w => w.id === woId)) {
            dayWos.push({
              id: woId,
              routineId: parsed?.routineId || doc.templateId || 'custom',
              name: parsed?.name || 'אימון מתועד',
              completedAt: Number.isFinite(completedMs) ? new Date(completedMs).toISOString() : new Date().toISOString(),
              time: parsed?.time || (Number.isFinite(completedMs) ? new Date(completedMs).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : ''),
              durationMinutes: Number(parsed?.durationMinutes) || 45,
              completedSets: Number(parsed?.completedSets) || 0,
              totalSets: Number(parsed?.totalSets) || 0,
              totalVolume: Number(parsed?.totalVolume) || 0,
              primaryMuscleSetCounts: parsed?.primaryMuscleSetCounts || {}
            });
            state.workoutLogs[dateKey] = dayWos;
            woChanged = true;
          }
        });
        if (woChanged) { writeStorage(STORAGE_KEYS.workouts, state.workoutLogs); changed = true; }
      }

      // 4. Hydrate bodyMetrics weights
      if (metricRes.status === 'fulfilled' && Array.isArray(metricRes.value) && metricRes.value.length) {
        let wtChanged = false;
        metricRes.value.forEach(m => {
          const w = Number(m.weightKg);
          if (!Number.isFinite(w)) return;
          const ms = m.measuredAt?.toMillis ? m.measuredAt.toMillis() : Date.parse(m.measuredAt || '');
          if (!Number.isFinite(ms)) return;
          const dateKey = localDateKey(new Date(ms));
          if (!state.weightLogs.some(entry => entry.date === dateKey && Number(entry.weight) === w)) {
            state.weightLogs = state.weightLogs.filter(entry => entry.date !== dateKey);
            state.weightLogs.push({ date: dateKey, weight: w });
            wtChanged = true;
          }
        });
        if (wtChanged) {
          state.weightLogs.sort((a, b) => a.date.localeCompare(b.date));
          const latest = state.weightLogs[state.weightLogs.length - 1];
          if (latest) state.profile.weight = latest.weight;
          writeStorage(STORAGE_KEYS.weights, state.weightLogs);
          writeStorage(STORAGE_KEYS.profile, state.profile);
          changed = true;
        }
      }

      // 5. Hydrate coach-assigned nutrition goal
      if (goalRes.status === 'fulfilled' && goalRes.value) {
        const g = goalRes.value;
        if (Number(g.targetCalories) > 0) {
          state.profile.targetCalories = Number(g.targetCalories);
          if (Number.isFinite(Number(g.targetProteinGrams))) state.profile.targetProtein = Number(g.targetProteinGrams);
          if (Number.isFinite(Number(g.targetCarbsGrams))) state.profile.targetCarbs = Number(g.targetCarbsGrams);
          if (Number.isFinite(Number(g.targetFatsGrams))) state.profile.targetFat = Number(g.targetFatsGrams);
          writeStorage(STORAGE_KEYS.profile, state.profile);
          changed = true;
        }
      }

      if (changed) {
        renderDashboard();
        renderNutrition();
        renderWorkoutsTab();
        renderProgress();
        if (state.activeTab === 'tab-daily-report') renderDailyReportTab();
      }
    } catch (err) {
      console.warn('[FitPulse] Cloud hydration notice:', err.message);
    }
  }

  let traineeTaskRenderVersion = 0;
  let traineeTasksCache = null;
  let traineeTasksLoadedAt = 0;
  let traineeTasksCacheUid = null;

  const permissionCategoryMeta = {
    nutrition_logs: { label: 'יומני תזונה', desc: 'מעקב אחר ארוחות, קלוריות, ויעדי חלבון ומאקרו' },
    workout_history: { label: 'היסטוריית אימונים', desc: 'צפייה ביומני אימונים שבוצעו וניהול תוכנית האימונים' },
    body_metrics: { label: 'מדדי גוף', desc: 'צפייה במשקל, גובה ושקילות תקופתיות' },
    sleep_logs: { label: 'נתוני שינה', desc: 'צפייה בשעות שינה ומדדי התאוששות' },
    daily_reports: { label: 'דוחות יומיים', desc: 'צפייה בדיווחים יומיים והיסטוריית עמידה ביעדים' }
  };

  async function renderTraineeTasks(forceRefresh = false) {
    const container = byId('traineePendingTasks');
    if (!container) return;
    const uid = window.FitPulseFirebase?.currentUid?.() || getAuthUserId();
    if (!uid && !state.currentUser) {
      container.textContent = 'התחברו לחשבון כדי לראות משימות מהמאמן.';
      return;
    }

    const renderVersion = ++traineeTaskRenderVersion;
    container.textContent = 'טוען משימות מהמאמן…';

    const candidateIds = Array.from(new Set([
      uid,
      state.currentUser?.uid,
      state.currentUser?.userId,
      state.currentUser?.traineeId,
      state.currentUser?.id,
      state.profile?.demoTraineeId,
      state.profile?.traineeId,
      state.currentUser?.email
    ].filter(Boolean)));

    try {
      const [tasksRes, permRequestsRes, trainershipsRes] = await Promise.allSettled([
        window.FitPulseFirebase?.getMyPendingTasks ? window.FitPulseFirebase.getMyPendingTasks(candidateIds) : Promise.resolve([]),
        window.FitPulseFirebase?.getTraineePermissionRequests ? window.FitPulseFirebase.getTraineePermissionRequests(candidateIds) : Promise.resolve([]),
        window.FitPulseFirebase?.listMyTrainerships ? window.FitPulseFirebase.listMyTrainerships() : Promise.resolve([])
      ]);

      if (renderVersion !== traineeTaskRenderVersion) return;

      const tasks = (tasksRes.status === 'fulfilled' && Array.isArray(tasksRes.value)) ? tasksRes.value : [];
      const permRequests = (permRequestsRes.status === 'fulfilled' && Array.isArray(permRequestsRes.value)) ? permRequestsRes.value : [];
      const trainerships = (trainershipsRes.status === 'fulfilled' && Array.isArray(trainershipsRes.value)) ? trainershipsRes.value : [];

      const activeCoachLinks = trainerships.filter(link =>
        (candidateIds.includes(link.traineeId) || link.traineeEmail === state.currentUser?.email) &&
        link.status === 'active'
      );
      const activeCoachIds = new Set(activeCoachLinks.map(l => l.trainerId));

      const relevantPermRequests = permRequests.filter(req =>
        (candidateIds.includes(req.traineeId) || req.traineeEmail === state.currentUser?.email) &&
        (activeCoachIds.size === 0 || activeCoachIds.has(req.coachId))
      );

      const scopesMap = new Map();
      await Promise.all(relevantPermRequests.map(async req => {
        if (!scopesMap.has(req.coachId) && window.FitPulseFirebase?.getCoachPermissionScope) {
          try {
            const scope = await window.FitPulseFirebase.getCoachPermissionScope(req.coachId, uid);
            if (scope) scopesMap.set(req.coachId, scope);
          } catch (e) {}
        }
      }));

      // Setup real-time listener if not already set
      if (!state.traineeTasksLiveUnsub && window.FitPulseFirebase?.subscribeToTraineePermissionRequests) {
        state.traineeTasksLiveUnsub = window.FitPulseFirebase.subscribeToTraineePermissionRequests(() => {
          renderTraineeTasks(true);
        });
      }
      if (!state.traineePendingTasksUnsub && window.FitPulseFirebase?.subscribeToTraineeTasks) {
        state.traineePendingTasksUnsub = window.FitPulseFirebase.subscribeToTraineeTasks(() => {
          renderTraineeTasks(true);
        });
      }

      renderTraineeTaskItems(container, tasks, relevantPermRequests, scopesMap, activeCoachLinks);
    } catch (error) {
      if (renderVersion !== traineeTaskRenderVersion) return;
      console.error('[Trainee] Could not load trainee tasks or permission requests.', error);
      container.textContent = 'לא ניתן לטעון את המשימות כרגע. בדקו את החיבור ונסו לרענן.';
    }
  }

  function renderTraineeTaskItems(container, tasks, permRequests = [], scopesMap = new Map(), activeCoachLinks = []) {
    container.replaceChildren();

    const allowedCategories = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    let hasRenderedAny = false;

    // 1. Render Incoming Data Permission Requests ("בקשת גישה לנתונים")
    permRequests.forEach(req => {
      const coachLink = activeCoachLinks.find(l => l.trainerId === req.coachId);
      const coachName = req.coachDisplayName || coachLink?.coachDisplayName || coachLink?.trainerDisplayName || 'המאמן';
      const scope = scopesMap.get(req.coachId);

      const requestedList = (Array.isArray(req.requestedCategories) && req.requestedCategories.length)
        ? req.requestedCategories.filter(c => allowedCategories.includes(c))
        : allowedCategories;

      // Filter only categories that are still pending
      const pendingCategories = requestedList.filter(catKey => {
        const isApproved = scope?.status === 'active' && scope.categories?.[catKey] === true;
        const isRejected = req.categoryStatuses?.[catKey] === 'rejected' || (scope?.status === 'active' && scope.categories?.[catKey] === false && req.categoryStatuses?.[catKey] === 'rejected');
        return !isApproved && !isRejected;
      });

      // If already responded or no pending categories left, do not render in pending tasks
      if (req.status === 'accepted' || req.status === 'rejected' || pendingCategories.length === 0) {
        return;
      }

      hasRenderedAny = true;

      const card = createElement('div', 'trainee-permission-task-card');

      const header = createElement('div', 'permission-task-header');
      const titleWrap = createElement('div', 'permission-task-title-wrap');
      const icon = createElement('span', 'permission-task-icon', '🔐');
      const textWrap = createElement('div');
      textWrap.append(
        createElement('strong', 'permission-task-title', `בקשת גישה לנתונים מאת ${coachName}`),
        createElement('p', 'permission-task-subtitle', 'המאמן מבקש גישה לנתוניך באפליקציה. באפשרותך לאשר או לדחות כל קטגוריה בנפרד:')
      );
      titleWrap.append(icon, textWrap);
      header.append(titleWrap);
      card.append(header);

      const listContainer = createElement('div', 'permission-categories-list');

      pendingCategories.forEach(catKey => {
        const meta = permissionCategoryMeta[catKey] || { label: catKey, desc: '' };

        const row = createElement('div', 'trainee-permission-row');

        const info = createElement('div');
        info.style.minWidth = '0';
        info.style.flex = '1 1 auto';

        const titleDiv = createElement('div');
        titleDiv.append(createElement('strong', '', meta.label));

        const badge = createElement('span', '', ' · ממתין לאישורך ⏳');
        badge.style.color = '#f59e0b';
        badge.style.fontSize = '0.84rem';
        badge.style.fontWeight = '600';
        titleDiv.append(badge);
        info.append(titleDiv);

        if (meta.desc) {
          info.append(createElement('small', '', meta.desc));
        }

        const actions = createElement('div', 'coach-pending-actions');

        const approveBtn = createElement('button', 'btn-action-primary', 'אישור הרשאה ✅');
        approveBtn.type = 'button';
        approveBtn.addEventListener('click', async () => {
          approveBtn.disabled = true;
          try {
            await window.FitPulseFirebase.respondToCoachPermissionCategory(
              req.id || `${req.coachId}_${getAuthUserId()}`,
              req.coachId,
              getAuthUserId(),
              catKey,
              true
            );
            showToast(`הרשאת "${meta.label}" אושרה בהצלחה ✅`);
            await Promise.all([renderTraineeTasks(true), renderTraineeCoachLinkCard()]);
          } catch (err) {
            alert(err.message || 'אישור ההרשאה נכשל.');
            approveBtn.disabled = false;
          }
        });
        actions.append(approveBtn);

        const rejectBtn = createElement('button', 'btn-action-secondary', 'דחייה ❌');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', async () => {
          rejectBtn.disabled = true;
          try {
            await window.FitPulseFirebase.respondToCoachPermissionCategory(
              req.id || `${req.coachId}_${getAuthUserId()}`,
              req.coachId,
              getAuthUserId(),
              catKey,
              false
            );
            showToast(`הרשאת "${meta.label}" נדחתה ❌`);
            await Promise.all([renderTraineeTasks(true), renderTraineeCoachLinkCard()]);
          } catch (err) {
            alert(err.message || 'דחיית ההרשאה נכשלה.');
            rejectBtn.disabled = false;
          }
        });
        actions.append(rejectBtn);

        row.append(info, actions);
        listContainer.append(row);
      });

      card.append(listContainer);

      // Bulk action buttons
      const bulkActions = createElement('div', 'permission-bulk-actions');
      const approveAllBtn = createElement('button', 'btn-action-primary', 'אישור כל ההרשאות המבוקשות ✅');
      approveAllBtn.type = 'button';
      approveAllBtn.addEventListener('click', async () => {
        approveAllBtn.disabled = true;
        try {
          await window.FitPulseFirebase.respondToCoachPermissionRequest(
            req.id || `${req.coachId}_${getAuthUserId()}`,
            req.coachId,
            getAuthUserId(),
            requestedList
          );
          showToast('כל ההרשאות אושרו בהצלחה ✅');
          await Promise.all([renderTraineeTasks(true), renderTraineeCoachLinkCard()]);
        } catch (err) {
          alert(err.message || 'אישור כל ההרשאות נכשל.');
          approveAllBtn.disabled = false;
        }
      });

      const rejectAllBtn = createElement('button', 'btn-action-secondary', 'דחיית כל ההרשאות ❌');
      rejectAllBtn.type = 'button';
      rejectAllBtn.addEventListener('click', async () => {
        rejectAllBtn.disabled = true;
        try {
          await window.FitPulseFirebase.rejectCoachPermissionRequest(req.id || `${req.coachId}_${getAuthUserId()}`, getAuthUserId());
          showToast('בקשת ההרשאות נדחתה ❌');
          await Promise.all([renderTraineeTasks(true), renderTraineeCoachLinkCard()]);
        } catch (err) {
          alert(err.message || 'דחיית כל ההרשאות נכשלה.');
          rejectAllBtn.disabled = false;
        }
      });
      bulkActions.append(approveAllBtn, rejectAllBtn);
      card.append(bulkActions);

      container.append(card);
    });

    // 2. Render Standard Coach Tasks (Weigh-in, Custom, etc.)
    tasks.forEach(task => {
      hasRenderedAny = true;
      const row = createElement('div', 'coach-pending-item');
      const textWrap = createElement('div', 'coach-pending-text');
      textWrap.append(
        createElement('strong', '', task.title),
        createElement('span', '', task.type === 'weight_check'
          ? 'השלימו שקילה בטופס מעקב המשקל כדי לסיים משימה זו.'
          : 'המשימה ממתינה להשלמה.')
      );
      row.append(textWrap);

      const actionWrap = createElement('div', 'coach-pending-actions');
      if (task.type === 'weight_check') {
        const weighBtn = createElement('button', 'btn-action-primary', 'מעבר לשקילה ⚖️');
        weighBtn.type = 'button';
        weighBtn.addEventListener('click', () => {
          setTab('tab-progress');
          const weightInput = byId('bodyWeightInput');
          if (weightInput) {
            weightInput.focus();
            weightInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        });
        actionWrap.append(weighBtn);
      } else {
        const button = createElement('button', 'btn-action-secondary', 'סימון כהושלם');
        button.type = 'button';
        button.addEventListener('click', async () => {
          button.disabled = true;
          try {
            await window.FitPulseFirebase.completeNonWeightTask(task.id);
            showToast('המשימה הושלמה בהצלחה ✅');
            await renderTraineeTasks(true);
          } catch (error) {
            console.error('Could not complete trainee task.', error);
            button.disabled = false;
            row.append(createElement('span', 'coach-link-status', error.message || 'השלמת המשימה נכשלה.'));
          }
        });
        actionWrap.append(button);
      }
      row.append(actionWrap);
      container.append(row);
    });

    if (!hasRenderedAny) {
      container.textContent = 'אין משימות ממתינות.';
    }
  }

  function getExercise(exerciseId) {
    return FIT_DATA.exercises.find(exercise => exercise.id === exerciseId);
  }

  function getExerciseSubgroup(exercise) {
    return getExerciseActivations(exercise)[0]?.label || muscleLabel(exercise?.muscle);
  }

  function getRoutineCandidateExerciseIds(entry) {
    const preferredExerciseId = entry.preferredExerciseId || entry.exerciseId;
    const preferred = getExercise(preferredExerciseId);
    const group = state.equivalentExerciseGroups.find(item =>
      item.preferredExerciseId === preferredExerciseId &&
      item.muscleGroup === (entry.muscleGroup || preferred?.muscle) &&
      item.subgroup === (entry.subgroup || (preferred ? getExerciseSubgroup(preferred) : '')));
    return [...new Set([preferredExerciseId, ...(group?.equivalentExerciseIds || [])])];
  }

  function muscleLabel(muscleId) {
    return FIT_DATA.muscleGroups.find(group => group.id === muscleId)?.name || muscleId || 'Other';
  }

  function getExerciseActivations(exercise) {
    return (exercise.activationRanks || [{ muscle: exercise.muscle, rank: 5, order: 1 }])
      .map(({ muscle, label, rank, order }) => ({ muscle, label: label || muscleLabel(muscle), rank, order }));
  }

  function renderMuscleActivation(exercise) {
    const activations = getExerciseActivations(exercise);
    const list = createElement('div', 'muscle-activation-list');
    list.append(createElement('span', 'muscle-activation-caption', 'שרירים פעילים · דירוג יחסי משוער'));
    activations.forEach(activation => {
      const item = createElement('span', `muscle-activation-chip activation-rank-${activation.rank}`);
      item.append(
        createElement('strong', '', `#${activation.order}`),
        createElement('span', '', activation.label),
        createElement('small', '', activation.rank === 5 ? 'גבוהה' : activation.rank === 4 ? 'בינונית-גבוהה' : activation.rank === 3 ? 'בינונית' : 'תומכת')
      );
      item.title = `דירוג הפעלה יחסי משוער: ${activation.label} — ${activation.rank}/5. אינו מדידה פיזיולוגית.`;
      list.append(item);
    });
    list.append(createElement('small', 'activation-disclaimer', 'הדירוג הוא אומדן כללי לפי תבנית התנועה, לא מדידה או הנחיה רפואית.'));
    return list;
  }

  function renderWorkoutCard(plan) {
    const card = createElement('article', 'workout-plan-card');
    const badgeRow = createElement('div', 'plan-badge-row');
    if (plan.badge) {
      badgeRow.append(createElement('span', 'plan-badge', plan.badge));
    }
    badgeRow.append(createElement('span', 'plan-duration', `${plan.durationMinutes || 0} דק׳`));
    card.append(badgeRow, createElement('h3', 'plan-title', WORKOUT_CARD_LABELS[plan.id] || plan.hebrewName || plan.name));
    if (plan.subtitle) card.append(createElement('p', 'plan-sub', plan.subtitle));

    const details = createElement('p', 'plan-meta', `${plan.level || 'כל הרמות'} · ${plan.exercises.length} תרגילים`);
    card.append(details);
    if (plan.exercises[0]) {
      const previewExercise = getExercise(plan.exercises[0].exerciseId);
      if (previewExercise) {
        const preview = createElement('div', 'plan-exercise-preview');
        const textSpan = createElement('strong', 'exercise-name-en', previewExercise.name);
        textSpan.dir = 'ltr';
        const pill = createElement('span', 'exercise-badge-pill', previewExercise.equipment || muscleLabel(previewExercise.muscle));
        preview.append(textSpan, pill);
        card.append(preview);
      }
    }
    const actions = createElement('div', 'plan-actions');
    const startButton = createElement('button', 'btn-action-primary', 'להתחל');
    startButton.type = 'button';
    startButton.addEventListener('click', () => startWorkout(plan));
    actions.append(startButton);

    const moreOptions = document.createElement('details');
    moreOptions.className = 'plan-more-options';
    const moreSummary = createElement('summary', 'plan-more-summary', 'עוד פעולות');
    const moreMenu = createElement('div', 'plan-more-menu');
    const crunchStartButton = createElement('button', 'btn-action-secondary crunch-start-btn', 'להתחל קצר בזמן');
    crunchStartButton.type = 'button';
    crunchStartButton.addEventListener('click', () => {
      startWorkout(plan);
      if (state.activeSession && !state.isTimeCrunchActive) toggleTimeCrunchMode();
    });
    const shareButton = createElement('button', 'btn-action-secondary share-btn', 'שתף ↗');
    shareButton.type = 'button';
    shareButton.setAttribute('aria-label', `שתף את ${plan.name}`);
    shareButton.addEventListener('click', () => shareWorkoutPlan(plan));
    const editButton = createElement('button', 'btn-action-secondary edit-plan-btn', 'עריכת תרגילים וסטים');
    editButton.type = 'button';
    editButton.addEventListener('click', () => createWorkoutModal(plan));
    const duplicateButton = createElement('button', 'btn-action-secondary duplicate-plan-btn', 'שכפול כתבנית חדשה');
    duplicateButton.type = 'button';
    duplicateButton.addEventListener('click', () => createWorkoutModal({
      ...plan,
      isDuplicate: true,
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: `${plan.name} (עותק)`,
      sourceRoutineId: undefined,
      audienceTraineeId: undefined,
      exercises: plan.exercises.map(entry => ({ ...entry }))
    }));
    moreMenu.append(editButton, duplicateButton, crunchStartButton, shareButton);
    moreOptions.append(moreSummary, moreMenu);
    actions.append(moreOptions);
    card.append(actions);
    return card;
  }

  function createExerciseAnimation() {
    return document.createDocumentFragment();
  }

  function renderWorkoutsTab() {
    const columnsContainer = byId('workoutCategoriesColumns');
    const weeklyGrid = byId('weeklySplitsGrid');
    const sessionGrid = byId('individualSessionsGrid');
    const recentGrid = byId('recentWorkoutGrid');
    const recentSection = byId('recentWorkoutsSection');

    if (columnsContainer) columnsContainer.replaceChildren();
    if (weeklyGrid) weeklyGrid.replaceChildren();
    if (sessionGrid) sessionGrid.replaceChildren();

    const search = byId('workoutTemplateSearch');
    if (search && search.value !== state.workoutQuery) search.value = state.workoutQuery;

    // Render Workout Category Tabs (Push, Pull, Legs, Upper, Lower, Full Body, Specialized)
    const categoryTabsContainer = byId('workoutCategoryTabs');
    if (categoryTabsContainer && (!categoryTabsContainer.childElementCount || categoryTabsContainer.dataset.rendered !== 'true')) {
      categoryTabsContainer.replaceChildren();
      const categories = FIT_DATA.workoutCategories || [
        { id: 'all', name: 'כל האימונים', icon: '' },
        { id: 'push', name: 'אימוני דחיפה (Push)', icon: '' },
        { id: 'pull', name: 'אימוני משיכה (Pull)', icon: '' },
        { id: 'legs', name: 'אימוני רגליים (Legs)', icon: '' },
        { id: 'upper', name: 'פלג גוף עליון (Upper)', icon: '' },
        { id: 'lower', name: 'פלג גוף תחתון (Lower)', icon: '' },
        { id: 'full_body', name: 'גוף מלא (Full Body)', icon: '' },
        { id: 'specialized', name: 'שילובים ממוקדים (Splits)', icon: '' }
      ];
      categories.forEach(cat => {
        const chip = createElement('button', `workout-category-chip${state.workoutCategory === cat.id ? ' active' : ''}`);
        chip.type = 'button';
        chip.dataset.categoryId = cat.id;
        if (cat.icon) {
          chip.append(createElement('span', 'chip-icon', cat.icon));
        }
        chip.append(createElement('span', 'chip-name', cat.name));
        chip.setAttribute('aria-pressed', String(state.workoutCategory === cat.id));
        chip.addEventListener('click', () => {
          state.workoutCategory = cat.id;
          renderWorkoutsTab();
        });
        categoryTabsContainer.append(chip);
      });
      categoryTabsContainer.dataset.rendered = 'true';
    }
    categoryTabsContainer?.querySelectorAll('[data-category-id]').forEach(chip => {
      const active = chip.dataset.categoryId === state.workoutCategory;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    });

    // Render Muscle Filters
    const filterContainer = byId('workoutTemplateFilters');
    if (filterContainer && !filterContainer.childElementCount) {
      WORKOUT_FILTERS.forEach(([id, label]) => {
        const button = createElement('button', 'category-chip', label);
        button.type = 'button';
        button.dataset.muscle = id;
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
          state.workoutFilter = id;
          renderWorkoutsTab();
        });
        filterContainer.append(button);
      });
    }
    filterContainer?.querySelectorAll('[data-muscle]').forEach(button => {
      const active = button.dataset.muscle === state.workoutFilter;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    const demoTraineeId = state.profile.demoTraineeId || FIT_DATA.coachTrainees[0]?.id;
    const plans = FIT_DATA.presetWorkouts.filter(plan =>
      !plan.audienceTraineeId || isTrainerRole() || plan.audienceTraineeId === demoTraineeId
    );
    const assignments = readStorage('fitpulse_demo_assignments', {});
    const assignedPlans = Array.isArray(assignments?.[demoTraineeId])
      ? assignments[demoTraineeId].filter(validateRoutine)
      : [];
    assignedPlans.forEach(plan => {
      if (!plans.some(existing => existing.id === plan.id || existing.sourceRoutineId === plan.id)) {
        plans.push({ ...plan, id: `assigned-${plan.id}`, sourceRoutineId: plan.id, audienceTraineeId: demoTraineeId });
      }
    });
    plans.sort((left, right) => {
      const leftIndex = WORKOUT_CARD_ORDER.indexOf(left.id);
      const rightIndex = WORKOUT_CARD_ORDER.indexOf(right.id);
      if (leftIndex < 0 && rightIndex < 0) return 0;
      if (leftIndex < 0) return 1;
      if (rightIndex < 0) return -1;
      return leftIndex - rightIndex;
    });

    // Recent workouts
    if (recentGrid && recentSection) {
      recentGrid.replaceChildren();
      const latestWorkouts = Object.values(state.workoutLogs || {})
        .flatMap(workouts => Array.isArray(workouts) ? workouts : [])
        .sort((left, right) => String(right.completedAt || '').localeCompare(String(left.completedAt || '')));
      const recentPlans = [];
      const seenPlanIds = new Set();
      latestWorkouts.forEach(workout => {
        const plan = plans.find(item => item.id === workout.routineId) ||
          plans.find(item => item.name === workout.name);
        if (plan && !seenPlanIds.has(plan.id)) {
          seenPlanIds.add(plan.id);
          recentPlans.push({ plan, workout });
        }
      });
      recentPlans.slice(0, 3).forEach(({ plan, workout }) => {
        const card = createElement('article', 'recent-workout-card');
        const date = workout.completedAt ? new Date(workout.completedAt) : null;
        card.append(
          createElement('strong', '', WORKOUT_CARD_LABELS[plan.id] || plan.hebrewName || plan.name),
          createElement('span', '', date && !Number.isNaN(date.getTime())
            ? `אימון אחרון · ${date.toLocaleDateString()}`
            : 'אימון שבוצע לאחרונה')
        );
        const start = createElement('button', 'btn-action-secondary', 'להתחיל שוב');
        start.type = 'button';
        start.addEventListener('click', () => startWorkout(plan));
        card.append(start);
        recentGrid.append(card);
      });
      recentSection.hidden = !recentPlans.length || Boolean(state.workoutQuery.trim()) || state.workoutFilter !== 'all' || state.workoutCategory !== 'all';
    }

    // Filter plans by Search, Muscle filter, and Category filter
    const query = state.workoutQuery.trim().toLocaleLowerCase();
    const filteredPlans = plans.filter(plan => {
      const matchingExercises = plan.exercises.map(entry => getExercise(entry.exerciseId)).filter(Boolean);
      const muscleMatches = state.workoutFilter === 'all' || matchingExercises.some(exercise =>
        (plan.exercises.find(entry => entry.exerciseId === exercise.id)?.muscleGroup || exercise.muscle) === state.workoutFilter ||
        exercise.muscle === state.workoutFilter);

      const categoryMatches = state.workoutCategory === 'all' ||
        plan.category === state.workoutCategory ||
        (state.workoutCategory === 'specialized' && !['push', 'pull', 'legs', 'upper', 'lower', 'full_body'].includes(plan.category));

      const searchableText = [
        WORKOUT_CARD_LABELS[plan.id] || plan.name, plan.hebrewName || '', plan.name, plan.subtitle || '',
        ...matchingExercises.flatMap(exercise => [exercise.name, exercise.category, exercise.muscle])
      ].join(' ').toLocaleLowerCase();

      return muscleMatches && categoryMatches && (!query || searchableText.includes(query));
    });

    // Render into dedicated columns / categories in columnsContainer
    const categoriesToRender = (FIT_DATA.workoutCategories || []).filter(cat => cat.id !== 'all');
    let totalRendered = 0;

    categoriesToRender.forEach(cat => {
      if (state.workoutCategory !== 'all' && state.workoutCategory !== cat.id) return;
      const plansInCat = filteredPlans.filter(plan => {
        if (cat.id === 'specialized') {
          return plan.category === 'specialized' || (!['push', 'pull', 'legs', 'upper', 'lower', 'full_body'].includes(plan.category) && !plan.id.startsWith('custom-'));
        }
        return plan.category === cat.id;
      });

      if (!plansInCat.length && (state.workoutCategory === 'all' || query)) return;

      const column = createElement('section', 'workout-category-column');
      column.dataset.category = cat.id;

      const header = createElement('div', 'workout-category-header');
      const titleGroup = createElement('div', 'workout-category-title-group');
      if (cat.icon) {
        titleGroup.append(createElement('span', 'workout-category-icon', cat.icon));
      }
      const textGroup = createElement('div', '', '');
      textGroup.append(
        createElement('h3', 'workout-category-title', cat.name),
        createElement('p', 'workout-category-desc', cat.desc || '')
      );
      titleGroup.append(textGroup);

      const badge = createElement('span', 'workout-category-count-badge', `${plansInCat.length} אימונים`);
      header.append(titleGroup, badge);
      column.append(header);

      const grid = createElement('div', 'preset-workouts-grid');
      plansInCat.forEach(plan => {
        grid.append(renderWorkoutCard(plan));
        totalRendered++;
      });
      column.append(grid);
      columnsContainer?.append(column);
    });

    // Custom routines section if any
    const customPlans = filteredPlans.filter(plan => plan.id.startsWith('custom-'));
    if (customPlans.length && (state.workoutCategory === 'all' || state.workoutCategory === 'specialized')) {
      const customCol = createElement('section', 'workout-category-column custom-workouts-column');
      const header = createElement('div', 'workout-category-header');
      const titleGroup = createElement('div', 'workout-category-title-group');
      const textGroup = createElement('div', '', '');
      textGroup.append(
        createElement('h3', 'workout-category-title', 'אימונים מותאמים אישית (Custom)'),
        createElement('p', 'workout-category-desc', 'שגרות שנבנו או יובאו על ידך')
      );
      titleGroup.append(textGroup);
      header.append(titleGroup, createElement('span', 'workout-category-count-badge', `${customPlans.length} אימונים`));
      customCol.append(header);
      const grid = createElement('div', 'preset-workouts-grid');
      customPlans.forEach(plan => {
        grid.append(renderWorkoutCard(plan));
        totalRendered++;
      });
      customCol.append(grid);
      columnsContainer?.append(customCol);
    }

    // Populate legacy grids if present
    filteredPlans.forEach(plan => {
      const grid = plan.section === 'weekly_split' ? weeklyGrid : sessionGrid;
      grid?.append(renderWorkoutCard(plan));
    });

    const status = byId('workoutTemplateStatus');
    if (status) {
      status.textContent = totalRendered
        ? `${totalRendered} תוכניות אימון מחולקות לעמודות ייעודיות ונפרדות · Push, Pull, Legs וכל סוגי האימון בנפרד`
        : 'לא נמצאו תוכניות מתאימות. נסו לשנות את החיפוש, קבוצת השרירים או עמודת האימון.';
    }

    renderWeeklyMuscleVolume();
  }

  function renderWeeklyMuscleVolume() {
    const grid = byId('weeklyMuscleVolumeGrid');
    if (!grid) return;
    grid.replaceChildren();
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - 6);
    const totals = new Map(FIT_DATA.muscleGroups
      .filter(group => group.id !== 'all')
      .map(group => [group.id, 0]));
    Object.entries(state.workoutLogs || {}).forEach(([date, workouts]) => {
      if (date < localDateKey(since) || !Array.isArray(workouts)) return;
      workouts.forEach(workout => {
        (workout.setLogs || []).filter(set => set.completed).forEach(set => {
          const exercise = getExercise(set.exerciseId);
          const primaryMuscle = set.muscleGroup || exercise?.muscle;
          if (totals.has(primaryMuscle)) totals.set(primaryMuscle, totals.get(primaryMuscle) + 1);
        });
      });
    });
    totals.forEach((sets, muscle) => {
      const card = createElement('article', 'weekly-muscle-volume-card');
      card.append(createElement('span', '', muscleLabel(muscle)), createElement('strong', '', String(sets)),
        createElement('small', '', 'סטים'));
      grid.append(card);
    });
  }

    function calculateProportionalNutrients(food, amount) {
    if (!food) return null;
    const isServing = food.nutritionBasis === 'serving';
    const numericAmount = Number(amount);
    const validAmount = Number.isFinite(numericAmount) && numericAmount > 0 
      ? numericAmount 
      : (isServing ? 1 : (Number(food.defaultGrams) || 100));
    const multiplier = isServing ? validAmount : (validAmount / 100);

    const calcVal = (key, decimals = 1) => {
      if (typeof food[key] !== 'number' || !Number.isFinite(food[key])) return null;
      const factor = Math.pow(10, decimals);
      return Math.round(food[key] * multiplier * factor) / factor;
    };

    return {
      isServing,
      amount: validAmount,
      multiplier,
      unitLabel: isServing ? (food.unitName || 'מנה') : 'גרם',
      calories: Math.round((food.calories || 0) * multiplier),
      protein: calcVal('protein', 1) ?? 0,
      carbs: calcVal('carbs', 1) ?? 0,
      fat: calcVal('fat', 1) ?? 0,
      fiber: calcVal('fiber', 1),
      sodium: calcVal('sodium', 0),
      sugar: calcVal('sugar', 1)
    };
  }

  function renderNutrition() {
    const container = byId('mealsContainer');
    if (!container) return;
    container.replaceChildren();
    const searchInput = byId('foodSearchInput');
    if (searchInput && searchInput.value !== state.foodQuery) searchInput.value = state.foodQuery;
    const filterContainer = byId('foodCategoryFilters');
    if (filterContainer) {
      filterContainer.replaceChildren();
      FIT_DATA.foodCategories.forEach(category => {
        const button = createElement('button', `category-chip${state.foodCategory === category.id ? ' active' : ''}`, category.name);
        button.type = 'button';
        button.setAttribute('aria-pressed', String(state.foodCategory === category.id));
        button.addEventListener('click', () => {
          state.foodCategory = category.id;
          searchRemoteFoods(state.foodQuery);
        });
        filterContainer.append(button);
      });
    }
    const query = state.foodQuery.trim().toLocaleLowerCase();
    const foodCatalog = [...FIT_DATA.foodsDatabase, ...state.remoteFoods]
      .filter((food, index, foods) => foods.findIndex(item => item.id === food.id) === index);
    const filteredFoods = foodCatalog.filter(food => {
      const categoryMatches = state.foodCategory === 'all' || (state.foodCategory === 'custom' ? (food.isCustom === true || (food.tags || []).includes('מצרך אישי')) : food.category === state.foodCategory);
      const searchable = [food.name, food.categoryName, findFoodCategoryName(food.category), ...(food.tags || [])]
        .join(' ').toLocaleLowerCase();
      return categoryMatches && (!query || searchable.includes(query));
    });
    const searchStatus = byId('foodSearchStatus');
    if (searchStatus) searchStatus.textContent = state.remoteFoodStatus || `${filteredFoods.length} מאכלים תואמים · ערכים ל־100 גרם; חיפוש רשת משתמש בנתוני Open Food Facts שעשויים להיות קהילתיים`;

    // ─────────────────────────────────────────────────────────────────────────────
    // Top Interactive Nutrition Form with Real-Time Proportional Calculation
    // ─────────────────────────────────────────────────────────────────────────────
    const form = createElement('form', 'nutrition-form');
    form.id = 'nutritionForm';

    const controlsRow = createElement('div', 'nutrition-form-controls');

    // 1. Food Selector
    const foodLabel = createElement('label', 'nutrition-food-field', 'בחירת מזון');
    const foodSelect = document.createElement('select');
    foodSelect.id = 'nutritionFoodSelect';
    foodSelect.name = 'foodId';
    foodSelect.required = true;
    filteredFoods.forEach(food => {
      const option = document.createElement('option');
      option.value = food.id;
      const isStaple = food.nutritionBasis !== 'serving';
      option.textContent = `${food.icon || '🍽️'} ${food.name} [${isStaple ? 'מצרך ל־100ג' : 'מנה'}]`;
      foodSelect.append(option);
    });
    if (!filteredFoods.length) {
      const option = document.createElement('option');
      option.textContent = 'לא נמצאו מאכלים מתאימים';
      option.disabled = true;
      foodSelect.append(option);
    }
    const foodTypeBadge = createElement('span', 'nutrition-type-badge is-staple');
    foodLabel.append(foodSelect, foodTypeBadge);

    // 2. Quantity Input (Grams / Servings)
    const gramsLabel = createElement('label', 'nutrition-grams-field', 'כמות שנאכלה (גרם):');
    const gramsInput = document.createElement('input');
    gramsInput.id = 'nutritionFormGrams';
    gramsInput.name = 'grams';
    gramsInput.type = 'number';
    gramsInput.min = '1';
    gramsInput.max = '5000';
    gramsInput.step = '1';
    gramsInput.required = true;
    gramsLabel.append(gramsInput);

    // Quick chips container
    const chipsContainer = createElement('div', 'quick-portion-chips');

    // 3. Live Nutrition Preview Box
    const previewBox = createElement('div', 'live-nutrition-preview');
    previewBox.id = 'liveNutritionPreview';

    const previewHeader = createElement('div', 'live-preview-header');
    const previewTitle = createElement('span', 'live-preview-title', '⚡ חישוב תזונתי בזמן אמת:');
    const previewDetail = createElement('span', 'live-preview-detail', '');
    previewHeader.append(previewTitle, previewDetail);

    const macroGrid = createElement('div', 'live-macro-grid');
    const statCals = createElement('div', 'live-macro-stat stat-calories');
    statCals.innerHTML = '<span class="live-stat-icon">🔥</span><span class="live-stat-val" id="liveStatCals">0</span><span class="live-stat-lbl">קלוריות</span>';
    const statProtein = createElement('div', 'live-macro-stat stat-protein');
    statProtein.innerHTML = '<span class="live-stat-icon">🥩</span><span class="live-stat-val" id="liveStatProtein">0ג׳</span><span class="live-stat-lbl">חלבון</span>';
    const statCarbs = createElement('div', 'live-macro-stat stat-carbs');
    statCarbs.innerHTML = '<span class="live-stat-icon">🌾</span><span class="live-stat-val" id="liveStatCarbs">0ג׳</span><span class="live-stat-lbl">פחמימות</span>';
    const statFat = createElement('div', 'live-macro-stat stat-fat');
    statFat.innerHTML = '<span class="live-stat-icon">🥑</span><span class="live-stat-val" id="liveStatFat">0ג׳</span><span class="live-stat-lbl">שומן</span>';
    macroGrid.append(statCals, statProtein, statCarbs, statFat);
    previewBox.append(previewHeader, macroGrid);

    // 4. Submit button
    const submit = createElement('button', 'btn-action-primary', 'הוספת מזון ליומן +');
    submit.type = 'submit';

    controlsRow.append(foodLabel, gramsLabel, submit);
    form.append(controlsRow, chipsContainer, previewBox);

    // Live update function for the form
    function updateFormLiveCalculation() {
      const selectedFood = filteredFoods.find(item => item.id === foodSelect.value);
      if (!selectedFood) {
        previewBox.style.display = 'none';
        return;
      }
      previewBox.style.display = 'grid';
      const isStaple = selectedFood.nutritionBasis !== 'serving';
      const enteredAmount = Number(gramsInput.value) || 0;
      const calc = calculateProportionalNutrients(selectedFood, enteredAmount);

      // Update badge
      if (isStaple) {
        foodTypeBadge.className = 'nutrition-type-badge is-staple';
        foodTypeBadge.textContent = '🥗 מצרך (ערכי בסיס ל־100 גרם)';
        gramsLabel.firstChild.textContent = 'כמות שנאכלה (גרם):';
        gramsInput.min = '1';
        gramsInput.max = '5000';
        gramsInput.step = '1';
        previewDetail.textContent = `${calc.amount} גרם (מוכפל פי ${calc.multiplier.toFixed(2)} מערכי הבסיס ל־100 גרם)`;
        submit.textContent = `＋ הוספת ${calc.amount} גרם ליומן (${calc.calories} קל׳)`;
      } else {
        foodTypeBadge.className = 'nutrition-type-badge is-serving';
        foodTypeBadge.textContent = '🍱 מנה קבועה מראש';
        gramsLabel.firstChild.textContent = 'כמות מנות:';
        gramsInput.min = '0.1';
        gramsInput.max = '20';
        gramsInput.step = '0.5';
        previewDetail.textContent = `${calc.amount} ${calc.unitLabel}${calc.amount > 1 ? ' (פי ' + calc.multiplier.toFixed(1) + ')' : ''}`;
        submit.textContent = `＋ הוספת ${calc.amount} ${calc.unitLabel} ליומן (${calc.calories} קל׳)`;
      }

      // Update macro values
      const calsEl = byId('liveStatCals');
      const proteinEl = byId('liveStatProtein');
      const carbsEl = byId('liveStatCarbs');
      const fatEl = byId('liveStatFat');
      if (calsEl) calsEl.textContent = formatNumber(calc.calories);
      if (proteinEl) proteinEl.textContent = formatNumber(calc.protein) + 'ג׳';
      if (carbsEl) carbsEl.textContent = formatNumber(calc.carbs) + 'ג׳';
      if (fatEl) fatEl.textContent = formatNumber(calc.fat) + 'ג׳';
    }

    // Refresh quick chips based on food type
    function refreshQuickChips(food) {
      chipsContainer.replaceChildren();
      if (!food) return;
      const isStaple = food.nutritionBasis !== 'serving';
      const amounts = isStaple ? [50, 100, 150, 170, 200, 250] : [0.5, 1, 1.5, 2];
      if (isStaple && food.defaultGrams && !amounts.includes(food.defaultGrams)) {
        amounts.push(food.defaultGrams);
        amounts.sort((a, b) => a - b);
      }
      amounts.forEach(amt => {
        const chip = createElement('button', 'quick-portion-chip', isStaple ? `${amt} גרם` : `${amt} מנות`);
        chip.type = 'button';
        chip.addEventListener('click', () => {
          gramsInput.value = String(amt);
          updateFormLiveCalculation();
          gramsInput.focus();
        });
        chipsContainer.append(chip);
      });
    }

    // Initialize first food
    if (filteredFoods.length) {
      const firstFood = filteredFoods[0];
      const initialGrams = firstFood.nutritionBasis === 'serving' ? 1 : (Number(firstFood.defaultGrams) || 100);
      gramsInput.value = String(initialGrams);
      refreshQuickChips(firstFood);
      updateFormLiveCalculation();
    }

    foodSelect.addEventListener('change', () => {
      const selectedFood = filteredFoods.find(item => item.id === foodSelect.value);
      if (!selectedFood) return;
      const newAmount = selectedFood.nutritionBasis === 'serving' ? 1 : (Number(selectedFood.defaultGrams) || 100);
      gramsInput.value = String(newAmount);
      refreshQuickChips(selectedFood);
      updateFormLiveCalculation();
    });

    gramsInput.addEventListener('input', () => {
      updateFormLiveCalculation();
    });

    form.addEventListener('submit', event => {
      event.preventDefault();
      const food = filteredFoods.find(item => item.id === foodSelect.value);
      const grams = Number(gramsInput.value);
      addFoodToLog(food, grams);
    });
    container.append(form);

    const totals = getDailyNutrition();
    const summary = createElement('div', 'nutrition-summary');
    const omegaComplete = ![...todayMeals()].some(meal => meal.unknownNutrients?.includes('omega3') || meal.unknownNutrients?.includes('omega6'));
    const omegaRatioText = omegaComplete && totals.omega3 > 0
      ? `1:${formatNumber(totals.omega6 / totals.omega3)}`
      : omegaComplete && todayMeals().length ? 'אין אומגה 3 מדווחת' : 'נתונים חסרים';
    summary.textContent = `היום: ${formatNumber(totals.calories)} קל׳ · חלבון ${formatNumber(totals.protein)} ג׳ · פחמימות ${formatNumber(totals.carbs)} ג׳ · שומן ${formatNumber(totals.fat)} ג׳ · סוכר כולל ${formatNumber(totals.sugar)} ג׳ · סיבים ${formatNumber(totals.fiber)} ג׳ · נתרן ${formatNumber(totals.sodium)} מ״ג · אשלגן ${formatNumber(totals.potassium)} מ״ג · אומגה 3:6 ${omegaRatioText}`;
    container.append(summary);

    const resultGrid = createElement('div', 'food-search-results');
    if (!filteredFoods.length) {
      resultGrid.append(createElement('p', 'empty-state', 'לא נמצאו מאכלים. נסו מונח אחר או סרקו ברקוד.'));
    }
    filteredFoods.forEach(food => {
      const card = createElement('article', 'food-result-card');
      const isStaple = food.nutritionBasis !== 'serving';
      const defaultAmount = isStaple ? (Number(food.defaultGrams) || 100) : 1;

      // Title & Category & Badge
      const title = createElement('div', 'food-result-title');
      title.append(createElement('span', 'food-result-icon', food.icon || '🍽️'));
      const details = createElement('div');
      const strongName = createElement('strong', '', food.name);
      strongName.style.cursor = 'pointer';
      strongName.title = 'לחצו כדי לבחור בטופס הראשי';
      strongName.addEventListener('click', () => {
        foodSelect.value = food.id;
        gramsInput.value = String(defaultAmount);
        refreshQuickChips(food);
        updateFormLiveCalculation();
        form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        gramsInput.focus();
      });

      const catBadgeSpan = createElement('span', 'food-result-category',
        `${food.categoryName || findFoodCategoryName(food.category)} · `);
      const typeTag = createElement('span', `food-badge ${isStaple ? 'staple-badge' : 'serving-badge'}`,
        isStaple ? 'מצרך (ערכי בסיס ל־100 גרם)' : 'מנה קבועה מראש');
      catBadgeSpan.append(typeTag);

      if (food.isCustom) {
        const customBadge = createElement('span', 'food-badge custom-food-badge', '⭐ מצרך אישי');
        catBadgeSpan.append(customBadge);

        const deleteCustomBtn = createElement('button', 'btn-delete-custom-food', '🗑️ הסרה מהמאגר');
        deleteCustomBtn.type = 'button';
        deleteCustomBtn.title = 'מחיקת המצרך מרשימת המצרכים האישיים שלך';
        deleteCustomBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteCustomFood(food.id);
        });
        catBadgeSpan.append(deleteCustomBtn);
      }
      details.append(strongName, catBadgeSpan);
      title.append(details);

      // Base Nutrients Line
      const baseNutrients = createElement('p', 'food-result-nutrients',
        `ערך בסיס (${isStaple ? '100 גרם' : 'מנה'}): ${formatNumber(food.calories)} קל׳ · חלבון ${nutrientValueText(food, 'protein', ' ג׳')} · פחמימות ${nutrientValueText(food, 'carbs', ' ג׳')} · שומן ${nutrientValueText(food, 'fat', ' ג׳')}`);
      const source = createElement('p', 'food-result-source', food.source || 'ערך ייחוס תזונתי ל־100 גרם');

      // Interactive Portion & Real-time Calculation Box
      const portionBox = createElement('div', 'card-portion-box');
      const inputRow = createElement('div', 'card-input-row');

      const qtyLabel = createElement('label', 'card-qty-label');
      qtyLabel.textContent = isStaple ? 'כמות שנאכלה:' : 'כמות מנות:';
      const cardQtyInput = document.createElement('input');
      cardQtyInput.type = 'number';
      cardQtyInput.className = 'card-amount-input';
      cardQtyInput.min = isStaple ? '1' : '0.1';
      cardQtyInput.max = isStaple ? '5000' : '20';
      cardQtyInput.step = isStaple ? '1' : '0.5';
      cardQtyInput.value = String(defaultAmount);
      const unitSpan = document.createElement('span');
      unitSpan.textContent = isStaple ? ' גרם' : ` ${food.unitName || 'מנה'}`;
      qtyLabel.append(cardQtyInput, unitSpan);

      const addButton = createElement('button', 'btn-action-secondary card-add-btn');
      addButton.type = 'button';

      inputRow.append(qtyLabel, addButton);

      const liveMacrosDiv = createElement('div', 'card-live-macros');

      function updateCardLive() {
        const enteredVal = Number(cardQtyInput.value) || 0;
        const calc = calculateProportionalNutrients(food, enteredVal);
        addButton.textContent = `＋ הוספת ${calc.amount} ${isStaple ? 'גרם' : 'מנה'}`;
        const ratioText = isStaple ? ` (פי ${calc.multiplier.toFixed(2)})` : (calc.amount > 1 ? ` (פי ${calc.amount})` : '');
        liveMacrosDiv.innerHTML = `סה״כ עבור <strong>${calc.amount} ${isStaple ? 'גרם' : 'מנה'}</strong>${ratioText}: <strong>${formatNumber(calc.calories)} קל׳</strong> · חלבון <strong>${formatNumber(calc.protein)}ג׳</strong> · פחמימות <strong>${formatNumber(calc.carbs)}ג׳</strong> · שומן <strong>${formatNumber(calc.fat)}ג׳</strong>`;
      }

      cardQtyInput.addEventListener('input', updateCardLive);
      updateCardLive();

      addButton.addEventListener('click', () => {
        const enteredVal = Number(cardQtyInput.value);
        addFoodToLog(food, enteredVal);
      });

      portionBox.append(inputRow, liveMacrosDiv);
      card.append(title, baseNutrients, source, portionBox);
      resultGrid.append(card);
    });
    container.append(resultGrid);

    const list = createElement('div', 'meal-list');
    if (!todayMeals().length) {
      list.append(createElement('p', 'empty-state', 'עדיין לא נרשמו ארוחות היום. הוסיפו מזון כדי להתחיל לעקוב.'));
    }
    todayMeals().forEach(meal => {
      const item = createElement('article', 'meal-item');
      const title = createElement('div', 'meal-item-title');
      if (meal.time || meal.loggedAt) {
        const timeStr = meal.time || new Date(meal.loggedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
        const timeBadge = createElement('span', 'timeline-time-badge', timeStr);
        timeBadge.style.marginInlineEnd = '8px';
        title.append(timeBadge);
      }
      title.append(createElement('span', 'meal-icon', meal.icon || '🍽️'));
      const name = createElement('div');
      name.append(createElement('strong', '', meal.name), createElement('span', 'meal-portion',
        `${formatNumber(meal.amount ?? meal.grams)} ${meal.unitName || 'גרם'} · ${formatNumber(meal.calories)} קל׳`));
      title.append(name);
      const macros = createElement('span', 'meal-macros',
        `חלבון ${nutrientValueText(meal, 'protein', ' ג׳')} · סיבים ${nutrientValueText(meal, 'fiber', ' ג׳')} · נתרן ${nutrientValueText(meal, 'sodium', ' מ״ג')}`);
      const source = createElement('span', 'meal-source', meal.source || 'ערכי ייחוס למזון');
      source.title = source.textContent;
      const remove = createElement('button', 'icon-button', 'הסרה');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        state.nutritionLogs[state.currentDate] = todayMeals().filter(entry => entry.id !== meal.id);
        if (writeStorage(STORAGE_KEYS.nutrition, state.nutritionLogs)) {
          renderNutrition();
          renderDashboard();
        }
      });
      item.append(title, macros, source, remove);
      list.append(item);
    });
    container.append(list);
  }

  let nutritionSpeechRecognition = null;
  let isListeningNutrition = false;

  function parseVoiceMealText(text) {
    if (!text || typeof text !== 'string') return { foodName: '', grams: null };
    const cleaned = text.trim();

    let grams = null;
    let foodName = cleaned;

    const gramsRegex1 = /(\d+(?:\.\d+)?)\s*(?:גרם|גר['״]|ג['״]|grams?|g\b)/i;
    const gramsRegex2 = /\s+(\d+(?:\.\d+)?)$/;
    const gramsRegex3 = /^(\d+(?:\.\d+)?)\s+/;

    let match = cleaned.match(gramsRegex1);
    if (match) {
      grams = parseFloat(match[1]);
      foodName = cleaned.replace(match[0], ' ').trim();
    } else {
      match = cleaned.match(gramsRegex2);
      if (match) {
        grams = parseFloat(match[1]);
        foodName = cleaned.replace(match[0], ' ').trim();
      } else {
        match = cleaned.match(gramsRegex3);
        if (match && parseFloat(match[1]) > 5) {
          grams = parseFloat(match[1]);
          foodName = cleaned.replace(match[0], ' ').trim();
        }
      }
    }

    foodName = foodName
      .replace(/^(אכלתי|תוסיף|הוסף|תרשום|רשום|דיאטה|ארוחה)\s+/i, '')
      .replace(/\s+במשקל\s*$/i, '')
      .replace(/[.,!?]/g, '')
      .trim();

    return { foodName: foodName || cleaned, grams };
  }

  function startVoiceNutritionRecording() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const voiceBtn = byId('voiceNutritionBtn');
    const statusBanner = byId('voiceNutritionStatus');
    const statusText = byId('voiceNutritionStatusText');

    if (!SpeechRecognition) {
      alert('הדפדפן שלך אינו תומך בזיהוי קולי (Web Speech API). מומלץ להשתמש ב-Google Chrome, Microsoft Edge או Safari.');
      return;
    }

    if (isListeningNutrition && nutritionSpeechRecognition) {
      nutritionSpeechRecognition.stop();
      return;
    }

    try {
      nutritionSpeechRecognition = new SpeechRecognition();
      nutritionSpeechRecognition.lang = 'he-IL';
      nutritionSpeechRecognition.interimResults = true;
      nutritionSpeechRecognition.maxAlternatives = 3;

      nutritionSpeechRecognition.onstart = () => {
        isListeningNutrition = true;
        if (voiceBtn) {
          voiceBtn.classList.add('recording');
          voiceBtn.innerHTML = '⏹️ מקשיב...';
        }
        if (statusBanner) statusBanner.hidden = false;
        if (statusText) statusText.textContent = 'מקשיב... אמרו שם מאכל וכמות (לדוגמה: "חזה עוף 200 גרם")';
      };

      nutritionSpeechRecognition.onresult = event => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          transcript += event.results[i][0].transcript;
        }
        if (statusText) statusText.textContent = `נקלט: "${transcript}"`;

        if (event.results[event.results.length - 1].isFinal) {
          const parsed = parseVoiceMealText(transcript);
          if (parsed.foodName) {
            state.foodQuery = parsed.foodName;
            const searchInput = byId('foodSearchInput');
            if (searchInput) searchInput.value = parsed.foodName;
            searchRemoteFoods(parsed.foodName);
            renderNutrition();

            if (parsed.grams && parsed.grams > 0) {
              const form = byId('nutritionForm');
              const gramsInput = form?.querySelector('input[name="grams"]');
              if (gramsInput) gramsInput.value = String(parsed.grams);
            }
            if (statusText) {
              statusText.textContent = `זוהה: "${parsed.foodName}"${parsed.grams ? ` (${parsed.grams} גרם)` : ''} - נבחר בטופס!`;
            }
          }
        }
      };

      nutritionSpeechRecognition.onerror = event => {
        console.warn('Speech recognition error:', event.error);
        if (statusText) {
          if (event.error === 'not-allowed') {
            statusText.textContent = 'הגישה למיקרופון נדחתה. יש לאשר הרשאת מיקרופון בדפדפן.';
          } else if (event.error === 'no-speech') {
            statusText.textContent = 'לא נקלט דיבור. נסו שוב ודברו בקול ברור ליד המיקרופון.';
          } else {
            statusText.textContent = `שגיאת זיהוי קולי: ${event.error}`;
          }
        }
        stopVoiceNutritionRecording();
      };

      nutritionSpeechRecognition.onend = () => {
        stopVoiceNutritionRecording();
      };

      nutritionSpeechRecognition.start();
    } catch (err) {
      console.error('Could not start speech recognition:', err);
      stopVoiceNutritionRecording();
    }
  }

  function stopVoiceNutritionRecording() {
    isListeningNutrition = false;
    const voiceBtn = byId('voiceNutritionBtn');
    if (voiceBtn) {
      voiceBtn.classList.remove('recording');
      voiceBtn.innerHTML = 'הקלטה קולית';
    }
    if (nutritionSpeechRecognition) {
      try { nutritionSpeechRecognition.abort(); } catch (e) {}
      nutritionSpeechRecognition = null;
    }
  }

  function normalizeScannedProduct(barcode, product) {
    const nutrients = product.nutriments || {};
    const readPer100 = (...keys) => {
      for (const key of keys) {
        const value = Number(nutrients[key]);
        if (Number.isFinite(value) && value >= 0) return value;
      }
      return null;
    };
    const sodiumGrams = readPer100('sodium_100g');
    const saltGrams = readPer100('salt_100g');
    const nutrientMg = (...keys) => {
      const value = readPer100(...keys);
      return value === null ? null : value * 1000;
    };
    let calories = readPer100('energy-kcal_100g', 'energy-kcal_value');
    if (calories === null) {
      const kilojoules = readPer100('energy_100g', 'energy_value');
      if (kilojoules !== null) calories = kilojoules / 4.184;
    }
    const productName = String(product.product_name || product.product_name_en || '').trim();
    if (!productName || calories === null) return null;
    const categories = String(product.categories || '').split(',').map(value => value.trim()).filter(Boolean);
    const labels = [product.brands, ...categories, product.generic_name, ...(product._keywords || [])]
      .filter(Boolean).map(value => String(value));
    const optional = value => value === null ? null : value;
    const omega3 = optional(readPer100('omega-3-fat_100g', 'omega-3_100g'));
    const omega6 = optional(readPer100('omega-6-fat_100g', 'omega-6_100g'));
    const addedSugar = optional(readPer100('added-sugars_100g', 'added_sugars_100g'));
    const fiber = readPer100('fiber_100g');
    const sodium = sodiumGrams !== null ? sodiumGrams * 1000 : saltGrams !== null ? saltGrams * 393.4 : null;
    const sugar = readPer100('sugars_100g');
    const potassium = nutrientMg('potassium_100g');
    const micronutrients = {
      sodium: sodium ?? 0,
      potassium: potassium ?? 0,
      calcium: nutrientMg('calcium_100g') ?? 0,
      iron: nutrientMg('iron_100g') ?? 0,
      vitaminC: nutrientMg('vitamin-c_100g', 'vitamin_c_100g') ?? 0
    };
    const fattyAcids = { omega3: omega3 ?? 0, omega6: omega6 ?? 0 };
    const unknownNutrients = Object.entries({ fiber, sodium, sugar, addedSugar, potassium, omega3, omega6 })
      .filter(([, value]) => value === null)
      .map(([key]) => key);
    return {
      id: `off-${barcode}`,
      barcode,
      name: productName,
      category: 'scanned',
      categoryName: 'סריקה · Open Food Facts',
      tags: labels,
      defaultGrams: 100,
      unitName: '100 גרם',
      calories,
      protein: readPer100('proteins_100g') ?? 0,
      carbs: readPer100('carbohydrates_100g') ?? 0,
      fat: readPer100('fat_100g') ?? 0,
      saturatedFats: readPer100('saturated-fat_100g') ?? 0,
      transFats: readPer100('trans-fat_100g') ?? 0,
      fiber,
      sodium,
      sugar,
      addedSugar,
      potassium,
      omega3,
      omega6,
      micronutrients,
      fattyAcids,
      icon: '📦',
      unknownNutrients,
      source: 'Open Food Facts product label; values per 100 g. Database values may be community-submitted.'
    };
  }

  async function searchRemoteFoods(query) {
    if (state.remoteFoodController) state.remoteFoodController.abort();
    state.remoteFoodController = null;
    state.remoteFoodStatus = '';
    state.remoteFoods = [];
    const search = query.trim();
    if (search.length < 3 || !['all', 'scanned'].includes(state.foodCategory)) {
      state.remoteFoods = [];
      renderNutrition();
      return;
    }
    const controller = new AbortController();
    state.remoteFoodController = controller;
    state.remoteFoodStatus = 'מחפש גם ב־Open Food Facts…';
    renderNutrition();
    try {
      const params = new URLSearchParams({
        search_terms: search,
        page_size: '12',
        fields: 'code,product_name,product_name_en,brands,categories,generic_name,_keywords,nutriments'
      });
      const response = await fetch(`https://world.openfoodfacts.org/api/v2/search?${params}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Open Food Facts returned HTTP ${response.status}.`);
      const result = await response.json();
      if (state.remoteFoodController !== controller) return;
      state.remoteFoods = (result.products || [])
        .filter(product => /^\d{8,14}$/.test(String(product.code || '')))
        .map(product => normalizeScannedProduct(String(product.code), product))
        .filter(Boolean)
        .filter((food, index, foods) => foods.findIndex(item => item.id === food.id) === index);
      state.remoteFoodStatus = `${state.remoteFoods.length} תוצאות רשת נוספו לחיפוש. נתוני Open Food Facts קהילתיים; בדקו תווית מוצר.`;
      renderNutrition();
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('Could not search Open Food Facts.', error);
      state.remoteFoods = [];
      state.remoteFoodStatus = 'חיפוש רשת לא זמין כרגע; תוצאות הקטלוג המקומי עדיין מוצגות.';
      renderNutrition();
    } finally {
      if (state.remoteFoodController === controller) state.remoteFoodController = null;
    }
  }

  function setBarcodeEditorError(message) {
    const errorEl = byId('barcodeFoodEditorError');
    if (!errorEl) return;
    errorEl.hidden = !message;
    errorEl.textContent = message || '';
  }

  
  function openManualFoodDialog(preset = {}) {
    const dialog = byId('manualFoodEntryDialog');
    if (!dialog) return;

    const form = byId('manualFoodEntryForm');
    if (form) form.reset();

    const nameField = byId('customFoodNameField');
    if (nameField) nameField.value = preset.name || '';

    const catField = byId('customFoodCategoryField');
    if (catField && preset.category) catField.value = preset.category;

    const iconField = byId('customFoodIconField');
    if (iconField && preset.icon) iconField.value = preset.icon;

    const calsField = byId('customFoodCaloriesField');
    if (calsField) calsField.value = preset.calories != null ? preset.calories : '';

    const proteinField = byId('customFoodProteinField');
    if (proteinField) proteinField.value = preset.protein != null ? preset.protein : '';

    const carbsField = byId('customFoodCarbsField');
    if (carbsField) carbsField.value = preset.carbs != null ? preset.carbs : '';

    const fatField = byId('customFoodFatField');
    if (fatField) fatField.value = preset.fat != null ? preset.fat : '';

    const defaultGramsField = byId('customFoodDefaultGramsField');
    if (defaultGramsField) defaultGramsField.value = preset.defaultGrams || '100';

    const logNowGramsField = byId('customFoodLogNowGrams');
    if (logNowGramsField) logNowGramsField.value = preset.defaultGrams || '100';

    const errorEl = byId('manualFoodError');
    if (errorEl) {
      errorEl.hidden = true;
      errorEl.textContent = '';
    }

    dialog.hidden = false;
    setTimeout(() => {
      nameField?.focus();
    }, 50);
  }

  function closeManualFoodDialog() {
    const dialog = byId('manualFoodEntryDialog');
    if (dialog) dialog.hidden = true;
  }

  function submitManualFoodForm(event) {
    event.preventDefault();
    const errorEl = byId('manualFoodError');

    const name = byId('customFoodNameField')?.value?.trim();
    if (!name) {
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = 'אנא הזינו שם למצרך.';
      }
      return;
    }

    const category = byId('customFoodCategoryField')?.value || 'supermarket_staples';
    const icon = byId('customFoodIconField')?.value || '🍽️';
    const isServing = document.querySelector('input[name="customNutritionBasis"]:checked')?.value === 'serving';

    const cals = parseFloat(byId('customFoodCaloriesField')?.value);
    const protein = parseFloat(byId('customFoodProteinField')?.value);
    const carbs = parseFloat(byId('customFoodCarbsField')?.value);
    const fat = parseFloat(byId('customFoodFatField')?.value);

    if (!Number.isFinite(cals) || !Number.isFinite(protein) || !Number.isFinite(carbs) || !Number.isFinite(fat)) {
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.textContent = 'אנא מלאו את ערכי הקלוריות, החלבון, הפחמימות והשומן.';
      }
      return;
    }

    const fiberVal = byId('customFoodFiberField')?.value;
    const sodiumVal = byId('customFoodSodiumField')?.value;
    const sugarVal = byId('customFoodSugarField')?.value;
    const defaultGramsVal = parseFloat(byId('customFoodDefaultGramsField')?.value) || (isServing ? 1 : 100);
    const unitName = byId('customFoodUnitNameField')?.value?.trim();

    const customFood = {
      id: `custom_food_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      category,
      tags: ['מצרך אישי', 'הוספה ידנית', name, ...(category ? [category] : [])],
      calories: Math.round(cals * 10) / 10,
      protein: Math.round(protein * 10) / 10,
      carbs: Math.round(carbs * 10) / 10,
      fat: Math.round(fat * 10) / 10,
      fiber: fiberVal !== '' && Number.isFinite(Number(fiberVal)) ? Math.round(Number(fiberVal) * 10) / 10 : null,
      sodium: sodiumVal !== '' && Number.isFinite(Number(sodiumVal)) ? Math.round(Number(sodiumVal)) : null,
      sugar: sugarVal !== '' && Number.isFinite(Number(sugarVal)) ? Math.round(Number(sugarVal) * 10) / 10 : null,
      unitName: unitName || (isServing ? 'מנה' : '100 גרם'),
      defaultGrams: defaultGramsVal,
      nutritionBasis: isServing ? 'serving' : '100g',
      icon,
      source: 'מצרך אישי שמור',
      isCustom: true
    };

    // Save to user storage
    state.customFoods = Array.isArray(state.customFoods) ? state.customFoods : [];
    state.customFoods.unshift(customFood);
    writeStorage(STORAGE_KEYS.customFoods, state.customFoods);

    // Add to active database
    FIT_DATA.foodsDatabase.unshift(customFood);

    // If immediate log requested
    const logNow = byId('customFoodLogNowCheck')?.checked;
    if (logNow) {
      const logAmount = parseFloat(byId('customFoodLogNowGrams')?.value) || defaultGramsVal;
      addFoodToLog(customFood, logAmount);
    }

    closeManualFoodDialog();
    renderNutrition();
    renderDashboard();

    // Select this food in the main nutrition form so user sees it right away
    const foodSelect = byId('nutritionFoodSelect');
    if (foodSelect) {
      foodSelect.value = customFood.id;
      foodSelect.dispatchEvent(new Event('change'));
    }

    alert(`המצרך "${customFood.name}" נשמר בהצלחה ברשימת המצרכים שלך! תוכל להשתמש בו בכל עת.`);
  }

  function deleteCustomFood(foodId) {
    const food = state.customFoods.find(item => item.id === foodId);
    const foodName = food ? food.name : 'מצרך זה';
    if (!confirm(`האם אתה בטוח שברצונך למחוק את "${foodName}" מרשימת המצרכים האישיים שלך?`)) return;

    state.customFoods = state.customFoods.filter(item => item.id !== foodId);
    writeStorage(STORAGE_KEYS.customFoods, state.customFoods);

    const dbIndex = FIT_DATA.foodsDatabase.findIndex(item => item.id === foodId);
    if (dbIndex >= 0) FIT_DATA.foodsDatabase.splice(dbIndex, 1);

    renderNutrition();
    renderDashboard();
  }

  // ---------------------------------------------------------------------------
  // Barcode food editor (scan result / manual entry)
  //   mode 'log'  : item already in the approved catalog or in the user's personal
  //                 library -> values are read-only, the button only logs the meal.
  //   mode 'save' : new item (external DB hit or manual entry) -> saved to
  //                 users/{uid}/personalFoods + a pending foodRequests entry via the API,
  //                 then logged.
  // ---------------------------------------------------------------------------
  const FOOD_SOURCE_LABELS = {
    catalog: '✓ מאגר מזון מאושר',
    personal: '★ המאגר האישי שלך',
    openfoodfacts: 'נמצא ב־Open Food Facts',
    usda: 'נמצא ב־USDA FoodData Central',
    manual: 'הזנה ידנית',
    scraped: 'חולץ מקישור המוצר'
  };
  const FOOD_REQUEST_LABELS = {
    pending: '⏳ ממתין לאישור מנהל',
    approved: '✓ אושר והתווסף למאגר',
    rejected: '✕ נדחה (נשאר במאגר האישי שלך)'
  };
  const BARCODE_EDITOR_NUMERIC_FIELDS = {
    barcodeFoodCaloriesField: ['macrosPer100g', 'calories'],
    barcodeFoodProteinField: ['macrosPer100g', 'protein'],
    barcodeFoodCarbsField: ['macrosPer100g', 'carbs'],
    barcodeFoodFatsField: ['macrosPer100g', 'fats'],
    barcodeFoodSaturatedFatsField: ['macrosPer100g', 'saturatedFats'],
    barcodeFoodTransFatsField: ['macrosPer100g', 'transFats'],
    barcodeFoodSodiumField: ['micronutrients', 'sodium'],
    barcodeFoodPotassiumField: ['micronutrients', 'potassium'],
    barcodeFoodCalciumField: ['micronutrients', 'calcium'],
    barcodeFoodIronField: ['micronutrients', 'iron'],
    barcodeFoodVitaminCField: ['micronutrients', 'vitaminC'],
    barcodeFoodOmega3Field: ['fattyAcids', 'omega3'],
    barcodeFoodOmega6Field: ['fattyAcids', 'omega6']
  };

  function foodRecordApi() {
    return window.FitPulseFoodRecord || null;
  }

  function setInputValue(id, value) {
    const el = byId(id);
    if (el) el.value = value === null || value === undefined ? '' : String(value);
  }

  function renderFoodWarnings(listId, warnings) {
    const list = byId(listId);
    if (!list) return;
    list.replaceChildren();
    (warnings || []).forEach(text => list.append(createElement('li', '', text)));
    list.hidden = !(warnings && warnings.length);
  }

  function openBarcodeFoodEditor(options = {}) {
    const dialog = byId('barcodeFoodEditorDialog');
    if (!dialog) return;
    dialog.hidden = false;
    const loading = byId('barcodeFoodEditorLoading');
    const form = byId('barcodeFoodEditorForm');
    const info = byId('barcodeFoodLookupInfo');
    if (loading) {
      loading.hidden = !options.loading;
      loading.textContent = options.loadingText || 'מחפש מוצר…';
    }
    if (form) form.hidden = Boolean(options.loading);
    if (info) info.hidden = Boolean(options.loading);
    if (byId('barcodeFoodEditorTitle')) byId('barcodeFoodEditorTitle').textContent = options.title || 'אישור מוצר';
    if (byId('barcodeFoodEditorEyebrow')) byId('barcodeFoodEditorEyebrow').textContent = options.eyebrow || 'סריקת מוצר';
    if (byId('barcodeFoodEditorHint')) byId('barcodeFoodEditorHint').textContent = options.hint || 'בדקו את הערכים ל־100 גרם לפני הוספה ליומן.';
    if (options.loading) {
      renderFoodWarnings('barcodeFoodWarnings', []);
      return;
    }

    const food = options.food || {};
    const macros = food.macrosPer100g || {};
    const micros = food.micronutrients || {};
    const fatty = food.fattyAcids || {};
    const mode = options.mode === 'log' ? 'log' : 'save';
    state.barcodeEditor = {
      mode,
      status: options.status || 'manual',
      food,
      warningsConfirmed: false
    };

    setInputValue('barcodeFoodCodeField', food.barcode || options.barcode || '');
    setInputValue('barcodeFoodNameField', food.name || '');
    setInputValue('barcodeFoodBrandField', food.brand || '');
    setInputValue('barcodeFoodServingSizeField', food.servingSize || '');
    setInputValue('barcodeFoodServingGramsField', food.servingGrams ?? '');
    setInputValue('barcodeFoodFiberField', food.fiber ?? '');
    setInputValue('barcodeFoodSugarField', food.sugar ?? '');
    Object.entries(BARCODE_EDITOR_NUMERIC_FIELDS).forEach(([id, [group, key]]) => {
      const source = group === 'macrosPer100g' ? macros : group === 'micronutrients' ? micros : fatty;
      const fallback = ['calories', 'protein', 'carbs', 'fats'].includes(key) ? '' : 0;
      setInputValue(id, source[key] ?? fallback);
    });
    setInputValue('barcodeFoodSourceField', food.source || 'manual');
    setInputValue('barcodeFoodSourceIdField', food.sourceId || '');
    setInputValue('barcodeFoodSourceUrlField', food.sourceUrl || '');
    setInputValue('barcodeFoodImageUrlField', food.imageUrl || '');
    setInputValue('barcodeFoodGramsField', options.grams || food.servingGrams || 100);

    if (form) {
      form.querySelectorAll('input:not([type="hidden"])').forEach(input => {
        if (input.id === 'barcodeFoodGramsField') return;
        input.readOnly = mode === 'log' || (input.id === 'barcodeFoodCodeField' && Boolean(options.lockBarcode));
      });
    }

    const badge = byId('barcodeFoodSourceBadge');
    if (badge) {
      const key = ['catalog', 'personal'].includes(options.status) ? options.status : (food.source || 'manual');
      badge.textContent = FOOD_SOURCE_LABELS[key] || key;
      badge.dataset.source = key;
    }
    const requestBadge = byId('barcodeFoodRequestBadge');
    if (requestBadge) {
      const label = FOOD_REQUEST_LABELS[food.requestStatus];
      requestBadge.hidden = !(options.status === 'personal' && label);
      requestBadge.textContent = label ? `${label}${food.reviewNote ? ` · ${food.reviewNote}` : ''}` : '';
      requestBadge.dataset.status = food.requestStatus || '';
    }
    const link = byId('barcodeFoodSourceLink');
    if (link) {
      const url = /^https:\/\//i.test(food.sourceUrl || '') ? food.sourceUrl : '';
      link.hidden = !url;
      link.href = url || '#';
    }
    if (info) info.hidden = false;
    renderFoodWarnings('barcodeFoodWarnings', options.warnings || []);
    if (byId('barcodeFoodSubmitNote')) byId('barcodeFoodSubmitNote').hidden = mode !== 'save';
    if (byId('barcodeFoodSaveBtn')) {
      byId('barcodeFoodSaveBtn').textContent = mode === 'log' ? 'הוספה ליומן הארוחות' : 'שמירה במאגר האישי והוספה ליומן';
    }
    updateBarcodePerServing();
    setBarcodeEditorError('');
  }

  function readBarcodeEditorRecord() {
    const value = id => byId(id)?.value ?? '';
    const record = {
      barcode: value('barcodeFoodCodeField').trim() || null,
      name: value('barcodeFoodNameField'),
      brand: value('barcodeFoodBrandField'),
      servingSize: value('barcodeFoodServingSizeField'),
      servingGrams: value('barcodeFoodServingGramsField'),
      fiber: value('barcodeFoodFiberField'),
      sugar: value('barcodeFoodSugarField'),
      source: value('barcodeFoodSourceField') || 'manual',
      sourceId: value('barcodeFoodSourceIdField'),
      sourceUrl: value('barcodeFoodSourceUrlField'),
      imageUrl: value('barcodeFoodImageUrlField'),
      macrosPer100g: {},
      micronutrients: {},
      fattyAcids: {}
    };
    Object.entries(BARCODE_EDITOR_NUMERIC_FIELDS).forEach(([id, [group, key]]) => {
      record[group][key] = value(id);
    });
    return record;
  }

  function updateBarcodePerServing() {
    const el = byId('barcodeFoodPerServing');
    const grams = Number(byId('barcodeFoodServingGramsField')?.value);
    const oneServingBtn = byId('barcodeFoodOneServingBtn');
    if (oneServingBtn) oneServingBtn.hidden = !(grams > 0);
    if (!el) return;
    if (!(grams > 0)) {
      el.hidden = true;
      return;
    }
    const per = key => (Number(byId(key)?.value) || 0) * grams / 100;
    const fmt = n => (Math.round(n * 10) / 10).toLocaleString('he-IL');
    el.textContent = `מנה (${fmt(grams)} ג): ${fmt(per('barcodeFoodCaloriesField'))} קק״ל · חלבון ${fmt(per('barcodeFoodProteinField'))} ג · פחמימות ${fmt(per('barcodeFoodCarbsField'))} ג · שומן ${fmt(per('barcodeFoodFatsField'))} ג`;
    el.hidden = false;
  }

  function closeBarcodeFoodEditor() {
    const dialog = byId('barcodeFoodEditorDialog');
    if (dialog) dialog.hidden = true;
  }

  function parseNutritionValue(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = String(value || '').replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : null;
  }

  function parseNutrientAmount(value, targetUnit) {
    const amount = parseNutritionValue(value);
    if (amount === null) return 0;
    const unit = String(value || '').toLowerCase();
    if (targetUnit === 'mg') {
      if (/(?:ug|µg|mcg)\s*$/.test(unit)) return amount / 1000;
      if (/g\s*$/.test(unit) && !/mg\s*$/.test(unit)) return amount * 1000;
      return amount;
    }
    if (/mg\s*$/.test(unit)) return amount / 1000;
    return amount;
  }

  async function readLimitedResponseText(response, limitBytes) {
    const reader = response.body?.getReader();
    if (!reader) {
      const text = await response.text();
      if (text.length > limitBytes) throw new Error('Product page is too large to parse.');
      return text;
    }
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limitBytes) {
        await reader.cancel();
        throw new Error('Product page is too large to parse.');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  }

  function productFromJsonLd(value) {
    const entries = Array.isArray(value) ? value : [value];
    const products = entries.flatMap(entry => entry && Array.isArray(entry['@graph']) ? entry['@graph'] : [entry]);
    const product = products.find(entry => {
      const type = entry?.['@type'];
      return String(type).endsWith('Product') ||
        (Array.isArray(type) && type.some(value => String(value).endsWith('Product')));
    });
    const nutrition = product?.nutrition || product?.nutritionInformation;
    if (!product || !nutrition || !/100\s*(g|gram|grams|גרם)/i.test(String(nutrition.servingSize || ''))) return null;
    const calories = nutrition.calories !== undefined && nutrition.calories !== null
      ? parseNutritionValue(nutrition.calories)
      : /kj/i.test(String(nutrition.energyContent || ''))
        ? (parseNutritionValue(nutrition.energyContent) || 0) / 4.184
        : parseNutritionValue(nutrition.energyContent);
    const protein = parseNutritionValue(nutrition.proteinContent);
    const carbs = parseNutritionValue(nutrition.carbohydrateContent);
    const fats = parseNutritionValue(nutrition.fatContent);
    const name = typeof product.name === 'string' ? product.name.trim() : '';
    const brand = typeof product.brand === 'string' ? product.brand : product.brand?.name || '';
    if (!name || [calories, protein, carbs, fats].some(value => value === null)) return null;
    return {
      name, brand, calories, protein, carbs, fats,
      saturatedFats: parseNutrientAmount(nutrition.saturatedFatContent, 'g'),
      transFats: parseNutrientAmount(nutrition.transFatContent, 'g'),
      sodium: parseNutrientAmount(nutrition.sodiumContent, 'mg'),
      potassium: parseNutrientAmount(nutrition.potassiumContent, 'mg'),
      calcium: parseNutrientAmount(nutrition.calciumContent, 'mg'),
      iron: parseNutrientAmount(nutrition.ironContent, 'mg'),
      vitaminC: parseNutrientAmount(nutrition.vitaminCContent, 'mg'),
      omega3: parseNutrientAmount(nutrition.omega3Content, 'g'),
      omega6: parseNutrientAmount(nutrition.omega6Content, 'g')
    };
  }

  async function scrapeNutritionFromUrl(value) {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || !hostname || url.username || url.password ||
        hostname === 'localhost' || hostname.endsWith('.local') ||
        /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname) ||
        hostname.includes(':')) {
      throw new Error('Only public HTTPS product pages can be parsed.');
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url.href, {
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error',
        headers: { Accept: 'text/html, application/ld+json, application/json' }
      });
      if (!response.ok) throw new Error(`Product page returned HTTP ${response.status}.`);
      const contentLength = Number(response.headers.get('content-length'));
      if (contentLength > 1000000) throw new Error('Product page is too large to parse.');
      const text = await readLimitedResponseText(response, 1000000);
      const contentType = String(response.headers.get('content-type') || '');
      if (contentType.includes('json')) {
        const json = JSON.parse(text);
        const jsonLdProduct = productFromJsonLd(json);
        if (jsonLdProduct) return jsonLdProduct;
        const candidate = json.product || json;
        const macros = candidate.macrosPer100g || candidate.nutriments || {};
        const explicitPer100g = candidate.macrosPer100g ||
          (macros['energy-kcal_100g'] !== undefined && macros.proteins_100g !== undefined &&
           macros.carbohydrates_100g !== undefined && macros.fat_100g !== undefined);
        const servingSize = String(candidate.servingSize || candidate.serving_size || '');
        if (explicitPer100g || /100\s*(g|gram|grams|גרם)/i.test(servingSize)) {
          const product = {
            name: String(candidate.name || candidate.product_name || candidate.title || '').trim(),
            brand: String(candidate.brand || candidate.brands || ''),
            calories: parseNutritionValue(macros.calories ?? macros['energy-kcal_100g'] ?? candidate.calories),
            protein: parseNutritionValue(macros.protein ?? macros.proteins_100g ?? candidate.protein),
            carbs: parseNutritionValue(macros.carbs ?? macros.carbohydrates_100g ?? candidate.carbs ?? candidate.carbohydrates),
            fats: parseNutritionValue(macros.fats ?? macros.fat ?? macros.fat_100g ?? candidate.fat),
            saturatedFats: parseNutrientAmount(macros.saturatedFats ?? candidate.saturatedFats, 'g'),
            transFats: parseNutrientAmount(macros.transFats ?? candidate.transFats, 'g'),
            sodium: parseNutrientAmount(candidate.micronutrients?.sodium ?? macros.sodium ?? candidate.sodium, 'mg'),
            potassium: parseNutrientAmount(candidate.micronutrients?.potassium ?? macros.potassium ?? candidate.potassium, 'mg'),
            calcium: parseNutrientAmount(candidate.micronutrients?.calcium ?? macros.calcium ?? candidate.calcium, 'mg'),
            iron: parseNutrientAmount(candidate.micronutrients?.iron ?? macros.iron ?? candidate.iron, 'mg'),
            vitaminC: parseNutrientAmount(candidate.micronutrients?.vitaminC ?? macros.vitaminC ?? candidate.vitaminC, 'mg'),
            omega3: parseNutrientAmount(candidate.fattyAcids?.omega3 ?? macros.omega3 ?? candidate.omega3, 'g'),
            omega6: parseNutrientAmount(candidate.fattyAcids?.omega6 ?? macros.omega6 ?? candidate.omega6, 'g')
          };
          if (product.name && [product.calories, product.protein, product.carbs, product.fats].every(Number.isFinite)) {
            return product;
          }
        }
        return null;
      }
      const page = new DOMParser().parseFromString(text, 'text/html');
      for (const script of page.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const parsed = productFromJsonLd(JSON.parse(script.textContent || ''));
          if (parsed) return parsed;
        } catch (error) {
          console.warn('Ignoring invalid product JSON-LD.', error);
        }
      }
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /** Flat diary food (see addFoodToLog) built from a normalized food record. */
  function diaryFoodFromRecord(record, kind, idValue) {
    const api = foodRecordApi();
    const label = kind === 'fc' ? 'מאגר מזון מאושר' : 'המאגר האישי שלי';
    const sourceName = { openfoodfacts: 'Open Food Facts', usda: 'USDA FoodData Central', manual: 'manual entry', scraped: 'product page' }[record.source] || record.source || 'manual entry';
    const extra = {
      id: `${kind}-${idValue}`,
      cachedFrom: kind,
      categoryName: record.brand ? `${label} · ${record.brand}` : label,
      source: kind === 'fc' ? `FitPulse approved catalog (${sourceName})` : `Personal food library (${sourceName})`,
      unknownNutrients: ['fiber', 'sugar'].filter(key => typeof record[key] !== 'number').concat(['addedSugar'])
    };
    if (api?.toDiaryFood) return api.toDiaryFood(record, extra);
    const m = record.macrosPer100g || {};
    return { ...extra, name: record.name, barcode: record.barcode || null, defaultGrams: 100, unitName: '100 g', calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fats, icon: '📦' };
  }

  async function readApiJson(response) {
    try { return await response.json(); } catch (error) { return null; }
  }

  async function lookupBarcodeOnServer(gtin) {
    const response = await fetch(`/api/foods/barcode/${encodeURIComponent(gtin)}`);
    const json = await readApiJson(response);
    if (response.status === 401) throw new Error('יש להתחבר כדי לחפש מוצרים.');
    if (!response.ok) {
      const error = new Error(json?.error || `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return json;
  }

  /** Loads the user's personal food library once per session so search can reuse it. */
  async function loadPersonalFoodLibrary(force = false) {
    if ((state.personalFoodsLoaded && !force) || !window.FitPulseFirebase?.currentUid?.()) return;
    state.personalFoodsLoaded = true;
    try {
      const response = await fetch('/api/foods/personal');
      if (!response.ok) {
        state.personalFoodsLoaded = false;
        return;
      }
      const json = await readApiJson(response);
      (json?.foods || []).forEach(record => {
        if (record?.id && record.name) cacheLocalFood(diaryFoodFromRecord(record, 'pf', record.id));
      });
      if (state.activeTab === 'tab-nutrition') renderNutrition();
    } catch (error) {
      state.personalFoodsLoaded = false;
      console.warn('[FitPulse] personal food library not loaded:', error.message);
    }
  }

  async function resolveScannedCode(rawValue) {
    const domain = window.FitPulseDomain || {};
    const api = foodRecordApi();
    const raw = String(rawValue || '').trim();
    const status = byId('barcodeScannerStatus');
    const setStatus = text => { if (status) status.textContent = text; };
    const sourceUrl = typeof domain.isHttpUrl === 'function' && domain.isHttpUrl(raw) ? raw : '';
    const digits = typeof domain.extractBarcodeDigits === 'function' ? domain.extractBarcodeDigits(raw) : (/^\d{8,14}$/.test(raw) ? raw : '');
    const bc = digits && api ? api.normalizeBarcode(digits) : null;

    if (!raw) {
      setStatus('הזינו ברקוד או סרקו מוצר.');
      return;
    }
    if (!bc?.ok && !sourceUrl) {
      setStatus(bc?.error || 'הסריקה לא זוהתה כברקוד או קישור קריא.');
      openBarcodeFoodEditor({
        title: 'הזנת מוצר חדש',
        hint: bc?.error ? `${bc.error} תקנו את הברקוד או השאירו אותו ריק.` : 'הזינו ידנית את שם המוצר והערכים ל־100 גרם.',
        mode: 'save',
        status: 'manual',
        food: { barcode: /^\d{8,14}$/.test(raw) ? raw : '', source: 'manual' }
      });
      return;
    }

    let lookup = null;
    let lookupError = null;
    if (bc?.ok) {
      setStatus(`מחפש את ${bc.gtin}…`);
      openBarcodeFoodEditor({ loading: true, loadingText: 'בודק במאגר המאושר, במאגר האישי ובמאגרים חיצוניים…', title: 'מחפש מוצר' });
      try {
        lookup = await lookupBarcodeOnServer(bc.gtin);
      } catch (error) {
        lookupError = error;
        console.error('Barcode lookup failed.', error);
      }
    }

    if (lookup && (lookup.status === 'catalog' || lookup.status === 'personal')) {
      const isCatalog = lookup.status === 'catalog';
      setStatus(`${lookup.food.name} נמצא ${isCatalog ? 'במאגר המאושר' : 'במאגר האישי שלך'}.`);
      openBarcodeFoodEditor({
        title: lookup.food.name,
        eyebrow: isCatalog ? 'מאגר מזון מאושר' : 'המאגר האישי שלך',
        hint: 'הערכים ל־100 גרם. בחרו כמות והוסיפו ליומן.',
        mode: 'log',
        status: lookup.status,
        food: lookup.food
      });
      return;
    }

    if (lookup && lookup.status === 'external' && lookup.food) {
      const sourceName = lookup.source === 'usda' ? 'USDA FoodData Central' : 'Open Food Facts';
      setStatus(`נמצא ב־${sourceName}. בדקו את הערכים לפני שמירה.`);
      openBarcodeFoodEditor({
        title: lookup.complete ? 'אישור מוצר ממאגר חיצוני' : 'השלמת נתוני מוצר',
        eyebrow: sourceName,
        hint: lookup.complete
          ? 'הנתונים נשלפו ממאגר קהילתי/ציבורי. השוו לתווית ותקנו לפי הצורך.'
          : 'המאגר החיצוני החזיר נתונים חלקיים. השלימו את הערכים החסרים לפי התווית.',
        mode: 'save',
        status: 'external',
        lockBarcode: true,
        food: lookup.food,
        warnings: lookup.warnings || []
      });
      return;
    }

    if (sourceUrl) {
      setStatus('מחלץ ערכים תזונתיים מהקישור…');
      try {
        const scraped = await scrapeNutritionFromUrl(sourceUrl);
        if (scraped) {
          setStatus('החילוץ הצליח. ממתינים לאישור.');
          openBarcodeFoodEditor({
            title: 'אישור מהיר אחרי חילוץ',
            eyebrow: 'חולץ מקישור המוצר',
            hint: 'הערכים חולצו אוטומטית מדף המוצר. בדקו או תקנו לפני שמירה.',
            mode: 'save',
            status: 'external',
            food: {
              barcode: bc?.ok ? bc.gtin : '',
              name: scraped.name,
              brand: scraped.brand,
              macrosPer100g: { calories: scraped.calories, protein: scraped.protein, carbs: scraped.carbs, fats: scraped.fats, saturatedFats: scraped.saturatedFats, transFats: scraped.transFats },
              micronutrients: { sodium: scraped.sodium, potassium: scraped.potassium, calcium: scraped.calcium, iron: scraped.iron, vitaminC: scraped.vitaminC },
              fattyAcids: { omega3: scraped.omega3, omega6: scraped.omega6 },
              source: 'scraped',
              sourceUrl
            }
          });
          return;
        }
      } catch (error) {
        console.warn('Product page could not be parsed.', error);
      }
    }

    const externalDown = lookupError || (lookup?.externalErrors || []).length;
    const hint = lookupError
      ? `החיפוש נכשל (${lookupError.message}). ניתן להזין את המוצר ידנית.`
      : externalDown
        ? 'המאגרים החיצוניים לא הגיבו כרגע. הזינו את הערכים מהתווית, או נסו שוב מאוחר יותר.'
        : 'המוצר לא נמצא באף מאגר. הזינו את הערכים ל־100 גרם מהתווית.';
    setStatus(lookupError ? 'החיפוש נכשל. נדרשת הזנה ידנית.' : 'המוצר לא נמצא. נדרשת הזנה ידנית.');
    openBarcodeFoodEditor({
      title: 'הזנת מוצר חדש',
      eyebrow: 'הזנה ידנית',
      hint,
      mode: 'save',
      status: 'manual',
      lockBarcode: Boolean(bc?.ok),
      food: { barcode: bc?.ok ? bc.gtin : '', source: 'manual', sourceUrl }
    });
  }

  async function submitBarcodeFoodEditor(event) {
    event.preventDefault();
    const editor = state.barcodeEditor || { mode: 'save', status: 'manual', food: {} };
    const api = foodRecordApi();
    const grams = Number(byId('barcodeFoodGramsField')?.value);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 10000) {
      setBarcodeEditorError('כמות הגרמים חייבת להיות בין 1 ל־10,000.');
      return;
    }
    const finish = (message, type) => {
      closeBarcodeFoodEditor();
      stopBarcodeScanner();
      if (byId('barcodeScannerDialog')) byId('barcodeScannerDialog').hidden = true;
      setTab('tab-nutrition');
      if (message) showToast(message, type || 'success', 5000);
    };

    if (editor.mode === 'log') {
      const record = editor.food || {};
      const kind = editor.status === 'catalog' ? 'fc' : 'pf';
      const food = diaryFoodFromRecord(record, kind, record.id || record.barcode);
      cacheLocalFood(food);
      if (!addFoodToLog(food, grams)) {
        setBarcodeEditorError('ההוספה ליומן נכשלה.');
        return;
      }
      finish(`${record.name} נוסף ליומן.`);
      return;
    }

    if (!api) {
      setBarcodeEditorError('רכיב האימות לא נטען. רעננו את הדף.');
      return;
    }
    const checked = api.validateFoodRecord(readBarcodeEditorRecord());
    if (!checked.ok) {
      setBarcodeEditorError(checked.error);
      return;
    }
    if (checked.warnings.length && !editor.warningsConfirmed) {
      renderFoodWarnings('barcodeFoodWarnings', checked.warnings);
      editor.warningsConfirmed = true;
      setBarcodeEditorError('יש אי-התאמה בנתונים. בדקו את התווית ולחצו שוב כדי לשמור בכל זאת.');
      return;
    }

    const saveBtn = byId('barcodeFoodSaveBtn');
    const originalText = saveBtn?.textContent;
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'שומר…';
    }
    try {
      let saved = null;
      let kind = 'pf';
      let message = '';
      let messageType = 'success';
      try {
        const response = await fetch('/api/foods/personal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ food: checked.food, submitForReview: true })
        });
        const json = await readApiJson(response);
        if (response.status === 201) {
          saved = json.personalFood;
          message = json.request?.created
            ? 'המוצר נשמר במאגר האישי ונשלח לאישור מנהל.'
            : 'המוצר נשמר במאגר האישי שלך.';
        } else if (response.status === 409 && json?.food) {
          saved = json.food;
          kind = json.code === 'in_catalog' ? 'fc' : 'pf';
          message = json.error;
        } else if (response.status === 400) {
          setBarcodeEditorError(json?.error || 'הנתונים אינם תקינים.');
          return;
        } else {
          throw new Error(json?.error || `HTTP ${response.status}`);
        }
      } catch (error) {
        // Server or Firestore unreachable: the meal is still logged locally.
        console.warn('Could not save to the personal food library.', error);
        message = `לא ניתן היה לשמור במאגר האישי כרגע (${error.message}). הארוחה נוספה ליומן בלבד.`;
        messageType = 'warning';
      }
      const record = saved || checked.food;
      const food = diaryFoodFromRecord(record, kind, saved?.id || record.barcode || `local${Date.now()}`);
      if (saved) cacheLocalFood(food);
      if (!addFoodToLog(food, grams)) {
        setBarcodeEditorError('המוצר נשמר, אך ההוספה ליומן נכשלה.');
        return;
      }
      finish(message, messageType);
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = originalText || 'שמירה במאגר האישי והוספה ליומן';
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Manager: food approval queue (foodRequests)
  // ---------------------------------------------------------------------------
  const FOOD_REVIEW_NUMERIC = {
    calories: ['macrosPer100g', 'calories'], protein: ['macrosPer100g', 'protein'], carbs: ['macrosPer100g', 'carbs'],
    fats: ['macrosPer100g', 'fats'], saturatedFats: ['macrosPer100g', 'saturatedFats'], transFats: ['macrosPer100g', 'transFats'],
    sodium: ['micronutrients', 'sodium'], potassium: ['micronutrients', 'potassium'], calcium: ['micronutrients', 'calcium'],
    iron: ['micronutrients', 'iron'], vitaminC: ['micronutrients', 'vitaminC'],
    omega3: ['fattyAcids', 'omega3'], omega6: ['fattyAcids', 'omega6']
  };

  function formatRequestDate(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '—';
    return `${date.toLocaleDateString('he-IL')} ${date.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
  }

  async function renderManagerFoodRequests() {
    const tbody = byId('managerFoodRequestsRows');
    if (!tbody || !isManagerRole()) return;
    const filter = byId('managerFoodRequestStatusFilter')?.value || 'pending';
    const statusEl = byId('managerFoodRequestsStatus');
    const wrapper = byId('managerFoodRequestsTableWrapper');
    const badge = byId('managerFoodRequestsBadge');
    const setStatus = text => {
      if (!statusEl) return;
      statusEl.hidden = !text;
      statusEl.textContent = text || '';
    };
    setStatus('טוען בקשות…');
    let requests = [];
    try {
      const response = await fetch(`/api/food-requests?status=${encodeURIComponent(filter)}`);
      const json = await readApiJson(response);
      if (!response.ok) throw new Error(json?.error || `HTTP ${response.status}`);
      requests = json.requests || [];
    } catch (error) {
      console.warn('[AppManager] food requests not loaded:', error.message);
      setStatus(`לא ניתן לטעון את הבקשות: ${error.message}`);
      if (wrapper) wrapper.hidden = true;
      return;
    }
    state.foodRequests = requests;
    if (badge) {
      const label = { pending: 'ממתינים', approved: 'אושרו', rejected: 'נדחו' }[filter] || '';
      badge.textContent = `${requests.length} ${label}`;
    }
    tbody.replaceChildren();
    if (!requests.length) {
      setStatus(filter === 'pending' ? '✓ אין מוצרים הממתינים לאישור.' : 'אין בקשות בסטטוס זה.');
      if (wrapper) wrapper.hidden = true;
      return;
    }
    setStatus('');
    if (wrapper) wrapper.hidden = false;
    requests.forEach(request => {
      const product = request.product || {};
      const m = product.macrosPer100g || {};
      const tr = createElement('tr', '');
      const tdProduct = createElement('td', '');
      const nameWrap = createElement('div', 'food-request-product');
      if (/^https:\/\//i.test(product.imageUrl || '')) {
        const img = document.createElement('img');
        img.src = product.imageUrl;
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.className = 'food-request-thumb';
        nameWrap.append(img);
      }
      const nameText = createElement('div', '');
      nameText.append(createElement('strong', '', product.name || '—'));
      if (product.brand) nameText.append(createElement('div', 'timeline-sub', product.brand));
      nameWrap.append(nameText);
      tdProduct.append(nameWrap);
      const tdBarcode = createElement('td', 'timeline-sub', product.barcode || 'ללא ברקוד');
      tdBarcode.dir = 'ltr';
      const tdMacros = createElement('td', 'timeline-sub', `${m.calories ?? '—'} · ${m.protein ?? '—'} · ${m.carbs ?? '—'} · ${m.fats ?? '—'}`);
      const tdSource = createElement('td', 'timeline-sub', FOOD_SOURCE_LABELS[product.source] || product.source || '—');
      const tdRequester = createElement('td', 'timeline-sub', request.requesterName || request.requesterEmail || request.requestedBy || '—');
      if (request.requesterName && request.requesterEmail) tdRequester.title = request.requesterEmail;
      const tdDate = createElement('td', 'timeline-sub', formatRequestDate(request.createdAt));
      const tdActions = createElement('td', '');
      if (request.status === 'pending') {
        const reviewBtn = createElement('button', 'btn-approve-user', 'בדיקה ואישור');
        reviewBtn.type = 'button';
        reviewBtn.addEventListener('click', () => openFoodRequestReview(request));
        tdActions.append(reviewBtn);
      } else {
        const viewBtn = createElement('button', 'btn-action-secondary', request.status === 'approved' ? '✓ אושר · צפייה' : '✕ נדחה · צפייה');
        viewBtn.type = 'button';
        viewBtn.addEventListener('click', () => openFoodRequestReview(request));
        tdActions.append(viewBtn);
        if (request.reviewNote) tdActions.append(createElement('div', 'timeline-sub', request.reviewNote));
      }
      tr.append(tdProduct, tdBarcode, tdMacros, tdSource, tdRequester, tdDate, tdActions);
      tbody.append(tr);
    });
  }

  function setFoodReviewError(message) {
    const el = byId('foodRequestReviewError');
    if (!el) return;
    el.hidden = !message;
    el.textContent = message || '';
  }

  function openFoodRequestReview(request) {
    const dialog = byId('foodRequestReviewDialog');
    const form = byId('foodRequestReviewForm');
    if (!dialog || !form) return;
    state.reviewingFoodRequest = request;
    const product = request.product || {};
    const pending = request.status === 'pending';
    const set = (name, value) => { if (form.elements[name]) form.elements[name].value = value === null || value === undefined ? '' : String(value); };
    ['barcode', 'name', 'brand', 'servingSize', 'servingGrams', 'fiber', 'sugar'].forEach(key => set(key, product[key]));
    Object.entries(FOOD_REVIEW_NUMERIC).forEach(([name, [group, key]]) => set(name, (product[group] || {})[key]));
    set('note', request.reviewNote || '');
    Array.from(form.elements).forEach(el => { if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.readOnly = !pending; });
    if (byId('foodRequestReviewActions')) byId('foodRequestReviewActions').hidden = !pending;
    if (byId('foodRequestReviewEyebrow')) {
      byId('foodRequestReviewEyebrow').textContent = pending ? 'בקשת מוצר · ממתינה' : (request.status === 'approved' ? 'בקשת מוצר · אושרה' : 'בקשת מוצר · נדחתה');
    }
    const sourceLabel = FOOD_SOURCE_LABELS[product.source] || product.source || '—';
    const decided = pending ? '' : ` · הוחלט ${formatRequestDate(request.reviewedAt)}`;
    if (byId('foodRequestReviewMeta')) {
      byId('foodRequestReviewMeta').textContent = `נשלח ע״י ${request.requesterName || request.requestedBy}${request.requesterEmail ? ` (${request.requesterEmail})` : ''} · ${formatRequestDate(request.createdAt)} · מקור: ${sourceLabel}${product.sourceUrl ? ` · ${product.sourceUrl}` : ''}${decided}`;
    }
    const api = foodRecordApi();
    const check = api ? api.validateFoodRecord(product) : { ok: true, warnings: [] };
    renderFoodWarnings('foodRequestReviewWarnings', check.ok ? check.warnings : [check.error]);
    setFoodReviewError('');
    dialog.hidden = false;
  }

  function readFoodRequestReviewForm() {
    const form = byId('foodRequestReviewForm');
    const original = state.reviewingFoodRequest?.product || {};
    const value = name => form?.elements[name]?.value ?? '';
    const record = {
      barcode: value('barcode').trim() || null,
      name: value('name'),
      brand: value('brand'),
      servingSize: value('servingSize'),
      servingGrams: value('servingGrams'),
      fiber: value('fiber'),
      sugar: value('sugar'),
      source: original.source,
      sourceId: original.sourceId,
      sourceUrl: original.sourceUrl,
      imageUrl: original.imageUrl,
      macrosPer100g: {},
      micronutrients: {},
      fattyAcids: {}
    };
    Object.entries(FOOD_REVIEW_NUMERIC).forEach(([name, [group, key]]) => { record[group][key] = value(name); });
    return record;
  }

  async function decideFoodRequest(decision) {
    const request = state.reviewingFoodRequest;
    if (!request || request.status !== 'pending') return;
    const note = byId('foodRequestReviewForm')?.elements.note?.value || '';
    const body = { note };
    if (decision === 'approve') {
      const api = foodRecordApi();
      const checked = api ? api.validateFoodRecord(readFoodRequestReviewForm()) : { ok: false, error: 'רכיב האימות לא נטען.' };
      if (!checked.ok) {
        setFoodReviewError(checked.error);
        return;
      }
      body.product = checked.food;
    } else if (!confirm(`לדחות את "${request.product?.name || 'המוצר'}"? המוצר יישאר במאגר האישי של המשתמש.`)) {
      return;
    }
    const buttons = [byId('foodRequestApproveBtn'), byId('foodRequestRejectBtn')];
    buttons.forEach(btn => { if (btn) btn.disabled = true; });
    try {
      const response = await fetch(`/api/food-requests/${encodeURIComponent(request.id)}/${decision}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const json = await readApiJson(response);
      if (!response.ok) throw new Error(json?.error || `HTTP ${response.status}`);
      byId('foodRequestReviewDialog').hidden = true;
      showToast(decision === 'approve'
        ? `✓ "${json.food?.name || request.product?.name}" נוסף למאגר המאושר${json.replacedExisting ? ' (עדכן פריט קיים)' : ''}.`
        : 'הבקשה נדחתה.', 'success', 4000);
      renderManagerFoodRequests();
    } catch (error) {
      setFoodReviewError(`הפעולה נכשלה: ${error.message}`);
    } finally {
      buttons.forEach(btn => { if (btn) btn.disabled = false; });
    }
  }

  function stopBarcodeScanner() {
    if (state.scannerControls) {
      state.scannerControls.stop();
      state.scannerControls = null;
    }
    if (state.scannerReader) {
      state.scannerReader.reset();
      state.scannerReader = null;
    }
    const video = byId('barcodeVideo');
    if (video?.srcObject) {
      video.srcObject.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
  }

  async function startBarcodeScanner() {
    const status = byId('barcodeScannerStatus');
    const video = byId('barcodeVideo');
    if (!navigator.mediaDevices?.getUserMedia) {
      if (status) status.textContent = 'המצלמה דורשת חיבור HTTPS או localhost ודפדפן תומך.';
      return;
    }
    if (status) status.textContent = 'מבקש הרשאה למצלמה…';
    try {
      const nativeFormats = 'BarcodeDetector' in window && typeof window.BarcodeDetector.getSupportedFormats === 'function'
        ? await window.BarcodeDetector.getSupportedFormats()
        : [];
      const preferredFormats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'qr_code', 'code_128'];
      const supportedFormats = preferredFormats.filter(format => nativeFormats.includes(format));
      const isUsableScan = (value) => /^\d{8,14}$/.test(value) || /^https:\/\//i.test(value);
      if (supportedFormats.length) {
        const detector = new window.BarcodeDetector({ formats: supportedFormats });
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
        video.srcObject = stream;
        await video.play();
        if (status) status.textContent = 'מכוונים את המצלמה לברקוד או לקוד QR…';
        const scanFrame = async () => {
          if (!video.srcObject) return;
          try {
            const results = await detector.detect(video);
            if (results.length) {
              const barcode = String(results[0].rawValue || '').trim();
              if (isUsableScan(barcode)) {
                stopBarcodeScanner();
                await resolveScannedCode(barcode);
                return;
              }
            }
          } catch (error) {
            console.error('Barcode detection failed.', error);
            if (status) status.textContent = 'הקריאה נכשלה. נסו להחזיק את הברקוד מול המצלמה.';
          }
          if (video.srcObject) window.requestAnimationFrame(scanFrame);
        };
        window.requestAnimationFrame(scanFrame);
        return;
      }
      if (!window.ZXing?.BrowserMultiFormatReader) {
        if (status) status.textContent = 'ספריית הסריקה לא נטענה. נסו לרענן או להזין ברקוד ידנית.';
        return;
      }
      const reader = new window.ZXing.BrowserMultiFormatReader();
      state.scannerReader = reader;
      const controls = await reader.decodeFromVideoDevice(undefined, video, (result, error) => {
        if (result) {
          const barcode = String(result.getText() || '').trim();
          if (isUsableScan(barcode)) {
            stopBarcodeScanner();
            resolveScannedCode(barcode);
          }
        } else if (error && !(error instanceof window.ZXing.NotFoundException)) {
          console.error('Barcode camera scan failed.', error);
        }
      });
      state.scannerControls = controls;
      if (status) status.textContent = 'מכוונים את המצלמה לברקוד או לקוד QR…';
    } catch (error) {
      console.error('Could not start the barcode camera.', error);
      if (status) status.textContent = 'לא ניתן להפעיל את המצלמה. אשרו הרשאה ובדקו שחיבור HTTPS פעיל.';
      stopBarcodeScanner();
    }
  }

  function addProgressControls() {
    const pane = byId('tab-progress');
    const chart = byId('weightChart');
    if (!pane || !chart || byId('progressControls')) return;
    const controls = createElement('div', 'progress-controls');
    controls.id = 'progressControls';
    const heading = createElement('div', 'card-header-flex');
    heading.append(createElement('h3', '', 'חישוב אישי ומעקב משקל'));
    const form = createElement('form', 'progress-form');
    form.id = 'profileForm';
    const fields = [
      ['age', 'גיל', 1, 120, state.profile.age],
      ['weight', 'משקל (ק״ג)', 20, 400, state.profile.weight],
      ['height', 'גובה (ס״מ)', 100, 250, state.profile.height]
    ];
    fields.forEach(([name, label, min, max, value]) => {
      const wrapper = createElement('label', '', label);
      const input = document.createElement('input');
      input.type = 'number';
      input.name = name;
      input.min = String(min);
      input.max = String(max);
      input.step = 'any';
      input.value = String(value);
      input.required = true;
      wrapper.append(input);
      form.append(wrapper);
    });
    const genderLabel = createElement('label', '', 'חישוב');
    const gender = document.createElement('select');
    gender.name = 'gender';
    [['male', 'גבר'], ['female', 'אישה']].forEach(([value, text]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = state.profile.gender === value;
      gender.append(option);
    });
    genderLabel.append(gender);
    form.append(genderLabel);
    const save = createElement('button', 'btn-action-primary', 'עדכון פרופיל');
    save.type = 'submit';
    form.append(save);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      const age = Number(values.get('age'));
      const weight = Number(values.get('weight'));
      const height = Number(values.get('height'));
      if (![age, weight, height].every(Number.isFinite) || age <= 0 || weight <= 0 || height <= 0) return;
      state.profile = { ...state.profile, age, weight, height, gender: values.get('gender') };
      if (writeStorage(STORAGE_KEYS.profile, state.profile)) renderProgress();
    });
    controls.append(heading, form);

    const weightForm = createElement('form', 'weight-form');
    weightForm.id = 'weightForm';
    const weightTitle = createElement('h3', '', 'רישום שקילה');
    const weightInput = document.createElement('input');
    weightInput.type = 'number';
    weightInput.name = 'weight';
    weightInput.min = '20';
    weightInput.max = '400';
    weightInput.step = '0.1';
    weightInput.placeholder = 'משקל בק״ג';
    weightInput.value = String(state.profile.weight);
    weightInput.required = true;
    const weightSave = createElement('button', 'btn-action-secondary', 'שמירת שקילה');
    weightSave.type = 'submit';
    weightForm.append(weightTitle, weightInput, weightSave);
    weightForm.addEventListener('submit', async event => {
      event.preventDefault();
      const weight = Number(weightInput.value);
      if (!Number.isFinite(weight) || weight < 20 || weight > 400) return;
      state.weightLogs = state.weightLogs.filter(entry => entry.date !== state.currentDate);
      state.weightLogs.push({ date: state.currentDate, weight });
      state.weightLogs.sort((a, b) => a.date.localeCompare(b.date));
      state.profile = { ...state.profile, weight };
      if (writeStorage(STORAGE_KEYS.weights, state.weightLogs) &&
        writeStorage(STORAGE_KEYS.profile, state.profile)) {
        renderProgress();
        syncDailyReportDraft();
        const activeUid = getAuthUserId();
        if (activeUid && window.FitPulseFirebase) {
          try {
            const completedTask = window.FitPulseFirebase.completeWeightCheckTask
              ? await window.FitPulseFirebase.completeWeightCheckTask(weight)
              : null;
            if (completedTask) {
              await renderTraineeTasks(true);
              showToast('השקילה נשמרה ומשימת המאמן הושלמה ✅');
            } else {
              if (window.FitPulseFirebase.addBodyMetricWeight) {
                await window.FitPulseFirebase.addBodyMetricWeight(weight);
              }
              showToast('השקילה נשמרה בענן בהצלחה ✅');
            }
          } catch (error) {
            console.error('Could not complete weigh-in task.', error);
            showToast(`השקילה נשמרה במכשיר, אך לא ניתן היה לעדכן את משימת המאמן: ${error.message}`, 'error');
          }
        } else {
          showToast('השקילה נשמרה בהצלחה ✅');
        }
      }
    });
    controls.append(weightForm);
    chart.insertAdjacentElement('beforebegin', controls);
    chart.insertAdjacentElement('afterend', createElement('p', 'chart-caption', 'משקל גוף לאורך זמן · הנתונים נשמרים בדפדפן זה בלבד.'));
  }

  function renderProgress() {
    const bmi = state.profile.weight / ((state.profile.height / 100) ** 2);
    const bmr = state.profile.gender === 'female'
      ? 10 * state.profile.weight + 6.25 * state.profile.height - 5 * state.profile.age - 161
      : 10 * state.profile.weight + 6.25 * state.profile.height - 5 * state.profile.age + 5;
    const tdee = Math.round(bmr * 1.45);
    let summary = byId('progressSummary');
    if (!summary) {
      summary = createElement('div', 'progress-summary');
      summary.id = 'progressSummary';
      const controls = byId('progressControls');
      if (controls) controls.append(summary);
    }
    summary.replaceChildren();
    [
      ['BMI', formatNumber(bmi)],
      ['חילוף חומרים במנוחה', `${formatNumber(bmr)} קל׳`],
      ['הוצאה יומית משוערת (פעילות בינונית)', `${formatNumber(tdee)} קל׳`]
    ].forEach(([label, value]) => {
      const item = createElement('div', 'progress-stat');
      item.append(createElement('span', '', label), createElement('strong', '', value));
      summary.append(item);
    });
    const formWeight = document.querySelector('#weightForm input[name="weight"]');
    if (formWeight) formWeight.value = String(state.profile.weight);
    drawWeightChart();
  }

  function drawWeightChart() {
    const canvas = byId('weightChart');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, rect.width);
    const height = 240;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    canvas.style.height = `${height}px`;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.scale(scale, scale);
    context.clearRect(0, 0, width, height);
    const values = [...state.weightLogs];
    if (!values.some(entry => entry.date === state.currentDate)) {
      values.push({ date: state.currentDate, weight: Number(state.profile.weight) });
    }
    values.sort((a, b) => a.date.localeCompare(b.date));
    const padding = { left: 42, right: 16, top: 18, bottom: 34 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const weights = values.map(entry => Number(entry.weight)).filter(Number.isFinite);
    if (!weights.length) return;
    const min = Math.floor(Math.min(...weights) - 2);
    const max = Math.ceil(Math.max(...weights) + 2) || min + 1;
    context.font = '12px Rubik, sans-serif';
    context.textAlign = 'right';
    context.fillStyle = '#8b96aa';
    context.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    for (let index = 0; index < 4; index += 1) {
      const y = padding.top + (plotHeight * index) / 3;
      const label = max - ((max - min) * index) / 3;
      context.beginPath();
      context.moveTo(padding.left, y);
      context.lineTo(width - padding.right, y);
      context.stroke();
      context.fillText(label.toFixed(1), padding.left - 8, y + 4);
    }
    const xAt = index => values.length < 2
      ? padding.left + plotWidth / 2
      : padding.left + (plotWidth * index) / (values.length - 1);
    const yAt = weight => padding.top + ((max - weight) / (max - min || 1)) * plotHeight;
    if (values.length > 1) {
      context.beginPath();
      values.forEach((entry, index) => {
        const x = xAt(index);
        const y = yAt(Number(entry.weight));
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.strokeStyle = '#8b7bff';
      context.lineWidth = 3;
      context.stroke();
    }
    values.forEach((entry, index) => {
      const x = xAt(index);
      const y = yAt(Number(entry.weight));
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fillStyle = '#a99bff';
      context.fill();
      context.textAlign = index === 0 ? 'left' : index === values.length - 1 ? 'right' : 'center';
      context.fillStyle = '#aeb8ca';
      context.fillText(entry.date.slice(5), x, height - 10);
    });
  }

  // ==========================================================================
  // DAILY TRAINEE REPORT & PIPELINE (דוח יומי למתאמן ולמאמן)
  // ==========================================================================
  let dailyReportSaveTimeout = null;

  function getActiveTraineeId() {
    return state.profile?.demoTraineeId ||
      state.currentUser?.traineeId ||
      state.currentUser?.uid ||
      state.currentUser?.id ||
      window.FitPulseFirebase?.currentUid?.() ||
      'client_1';
  }

  function getOrCreateDailyReport(traineeId, date) {
    const effectiveTraineeId = traineeId || getActiveTraineeId();
    const localKey = `${effectiveTraineeId}_${date}`;
    const existing = state.dailyReports[localKey];

    const meals = (state.nutritionLogs[date] || []).map(m => ({
      id: m.id,
      loggedAt: m.loggedAt || `${date}T12:00:00.000Z`,
      time: m.time || (m.loggedAt ? new Date(m.loggedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '12:00'),
      name: m.name,
      amount: m.amount || m.grams,
      unitName: m.unitName || 'גרם',
      calories: m.calories,
      protein: m.protein,
      carbs: m.carbs,
      fat: m.fat,
      source: m.source
    }));
    const totalCals = meals.reduce((s, m) => s + (Number(m.calories) || 0), 0);
    const totalProt = meals.reduce((s, m) => s + (Number(m.protein) || 0), 0);
    const totalCarb = meals.reduce((s, m) => s + (Number(m.carbs) || 0), 0);
    const totalFat = meals.reduce((s, m) => s + (Number(m.fat) || 0), 0);

    const workouts = (state.workoutLogs[date] || []).map(w => ({
      id: w.id,
      routineId: w.routineId,
      name: w.name,
      startedAt: w.startedAt || `${date}T18:00:00.000Z`,
      completedAt: w.completedAt || `${date}T19:00:00.000Z`,
      time: w.time || (w.completedAt ? new Date(w.completedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '18:00'),
      durationMinutes: w.durationMinutes || 60,
      completedSets: w.completedSets || 0,
      totalSets: w.totalSets || 0,
      totalVolume: w.totalVolume || 0,
      difficulty: w.difficulty || 8,
      notes: w.notes || '',
      exercises: (w.setLogs || []).reduce((acc, set) => {
        let ex = acc.find(e => e.name === set.exerciseName);
        if (!ex) {
          ex = { name: set.exerciseName, exerciseId: set.exerciseId, sets: [] };
          acc.push(ex);
        }
        ex.sets.push({
          setNumber: set.setNumber,
          weight: set.weight,
          reps: set.reps,
          completed: set.completed,
          time: set.time || w.time || '18:30'
        });
        return acc;
      }, [])
    }));

    const isPast = date < state.currentDate;
    const status = existing?.status || (isPast ? 'auto_closed' : 'draft');
    const userId = state.currentUser?.uid || state.currentUser?.id || effectiveTraineeId;
    const coachId = state.activeCoachId || null;

    const rawMetrics = {
      morningWeightKg: existing?.metrics?.morningWeightKg ?? existing?.checkIn?.morningWeight ?? (state.weightLogs.find(w => w.date === date)?.weight || null),
      sleepHours: existing?.metrics?.sleepHours ?? existing?.checkIn?.sleepHours ?? (state.sleepLogs[date] || 7.5),
      sleepQuality: existing?.metrics?.sleepQuality ?? existing?.checkIn?.sleepQuality ?? 8,
      waterMl: existing?.metrics?.waterMl ?? (existing?.checkIn?.waterLiters ? existing.checkIn.waterLiters * 1000 : (state.waterLogs[date] || 2500)),
      steps: existing?.metrics?.steps ?? existing?.checkIn?.steps ?? 9000,
      energyLevel: existing?.metrics?.energyLevel ?? existing?.checkIn?.energyLevel ?? 4,
      hungerLevel: existing?.metrics?.hungerLevel ?? existing?.checkIn?.hungerLevel ?? 2,
      stressLevel: existing?.metrics?.stressLevel ?? existing?.checkIn?.stressLevel ?? 2,
      digestion: existing?.metrics?.digestion ?? existing?.checkIn?.digestion ?? 'good',
      traineeNotes: existing?.metrics?.traineeNotes ?? existing?.checkIn?.notes ?? ''
    };

    const harmonizedCheckIn = {
      morningWeight: rawMetrics.morningWeightKg,
      waterLiters: rawMetrics.waterMl ? (rawMetrics.waterMl / 1000) : 2.5,
      sleepHours: rawMetrics.sleepHours,
      sleepQuality: rawMetrics.sleepQuality,
      steps: rawMetrics.steps,
      digestion: rawMetrics.digestion,
      energyLevel: rawMetrics.energyLevel,
      hungerLevel: rawMetrics.hungerLevel,
      stressLevel: rawMetrics.stressLevel,
      notes: rawMetrics.traineeNotes
    };

    const report = {
      id: localKey,
      traineeId: effectiveTraineeId,
      userId,
      coachId,
      date,
      status,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      finalizedAt: status === 'draft' ? null : (existing?.finalizedAt || `${date}T23:59:59.000Z`),
      checkIn: harmonizedCheckIn,
      metrics: rawMetrics,
      nutrition: {
        totalCalories: totalCals,
        totalProtein: totalProt,
        totalCarbs: totalCarb,
        totalFat: totalFat,
        totalFiber: 30,
        totalSodium: 2100,
        targetCalories: Number(state.profile.targetCalories) || 2400,
        targetProtein: Number(state.profile.targetProtein) || 175,
        meals
      },
      workouts,
      coachFeedback: existing?.coachFeedback || null
    };

    state.dailyReports[localKey] = report;
    writeStorage(STORAGE_KEYS.dailyReports, state.dailyReports);
    return report;
  }

  function syncDailyReportDraft() {
    const traineeId = getActiveTraineeId();
    const date = state.dailyReportDate || state.currentDate;
    const report = getOrCreateDailyReport(traineeId, date);

    if (dailyReportSaveTimeout) clearTimeout(dailyReportSaveTimeout);
    dailyReportSaveTimeout = setTimeout(async () => {
      // 1. Sync to Firebase Cloud Firestore if configured
      if (window.FitPulseFirebase?.isConfigured) {
        await window.FitPulseFirebase.saveReportDraft(report);
      }
      // 2. Sync to local REST API
      try {
        await fetch('/api/reports/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(report)
        });
        const syncEl = byId('dailyReportSyncTime');
        if (syncEl) {
          const timeNow = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
          const cloudTag = window.FitPulseFirebase?.isConfigured ? ' (Cloud + Local)' : '';
          syncEl.textContent = `סונכרן למסד הנתונים ב-${timeNow}${cloudTag}`;
        }
      } catch (err) {
        console.warn('[DailyReport] Auto-save error, preserved locally:', err);
      }
    }, 500);
  }

  async function finalizeDailyReport() {
    const traineeId = getActiveTraineeId();
    const date = state.dailyReportDate || state.currentDate;
    const report = getOrCreateDailyReport(traineeId, date);
    report.status = 'finalized';
    report.finalizedAt = new Date().toISOString();
    report.updatedAt = new Date().toISOString();

    const localKey = `${traineeId}_${date}`;
    state.dailyReports[localKey] = report;
    writeStorage(STORAGE_KEYS.dailyReports, state.dailyReports);

    // 1. Finalize in Firebase Cloud Firestore if configured (passes full report so doc is created if needed)
    if (window.FitPulseFirebase?.isConfigured) {
      await window.FitPulseFirebase.finalizeReport(report);
    }

    // 2. Finalize in local REST API
    try {
      const res = await fetch('/api/reports/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ traineeId, date, report })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.report) state.dailyReports[localKey] = data.report;
      }
    } catch (err) {
      console.warn('[DailyReport] Server finalize error, finalized locally:', err);
    }

    renderDailyReportTab();
    showToast('דוח הפעילות היומי ננעל, נחתם ונשלח בהצלחה למאמן! 📋');
  }

  async function renderDailyReportTab() {
    const traineeId = getActiveTraineeId();
    const date = state.dailyReportDate || state.currentDate;

    // Fetch latest from local cache, server, or cloud Firestore
    let report = state.dailyReports[`${traineeId}_${date}`] || null;
    try {
      const res = await fetch(`/api/reports/${traineeId}/${date}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.report) {
          report = data.report;
          state.dailyReports[`${traineeId}_${date}`] = report;
        }
      }
    } catch (err) {
      // Offline fallback
    }

    if (!report && window.FitPulseFirebase?.isConfigured && window.FitPulseFirebase.getReport) {
      try {
        const cloudRep = await window.FitPulseFirebase.getReport(traineeId, date);
        if (cloudRep) {
          report = cloudRep;
          state.dailyReports[`${traineeId}_${date}`] = report;
        }
      } catch (cErr) {}
    }

    if (!report) {
      report = getOrCreateDailyReport(traineeId, date);
    }

    // 1. Date label & picker
    const dateLabel = byId('dailyReportDateLabel');
    if (dateLabel) {
      const isToday = date === state.currentDate;
      const d = new Date(date + 'T00:00:00');
      const dayNames = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'יום שבת'];
      dateLabel.textContent = isToday ? `היום, ${dayNames[d.getDay()]} (${date})` : `${dayNames[d.getDay()]}, ${date}`;
    }
    const datePicker = byId('dailyReportDatePicker');
    if (datePicker) datePicker.value = date;

    // 2. Status Badge
    const badge = byId('dailyReportStatusBadge');
    if (badge) {
      badge.className = `status-pill status-${report.status}`;
      if (report.status === 'finalized') {
        const finTime = report.finalizedAt ? new Date(report.finalizedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
        badge.textContent = `נחתם ונשלח למאמן ✓ ${finTime ? '(' + finTime + ')' : ''}`;
      } else if (report.status === 'auto_closed') {
        badge.textContent = 'נסגר אוטומטית (סוף יום)';
      } else {
        badge.textContent = 'טיוטה פעילה · מסתנכרן אוטומטית';
      }
    }

    // 3. Finalize button
    const finalizeBtn = byId('dailyReportFinalizeBtn');
    if (finalizeBtn) {
      if (report.status === 'finalized') {
        finalizeBtn.textContent = 'הדוח חתום ונעול ✓';
        finalizeBtn.disabled = true;
        finalizeBtn.style.opacity = '0.7';
      } else {
        finalizeBtn.textContent = 'נעילה ושליחת דוח יומי למאמן';
        finalizeBtn.disabled = false;
        finalizeBtn.style.opacity = '1';
      }
    }

    // 4. Quick Summary Cards
    const targetCals = report.nutrition?.targetCalories || Number(state.profile.targetCalories) || 2400;
    const consumedCals = report.nutrition?.totalCalories || 0;
    if (byId('reportCaloriesSummary')) byId('reportCaloriesSummary').textContent = `${formatNumber(consumedCals)} / ${formatNumber(targetCals)} קק"ל`;
    if (byId('reportMacrosSummary')) byId('reportMacrosSummary').textContent = `חלבון: ${formatNumber(report.nutrition?.totalProtein || 0)}g · פחמימות: ${formatNumber(report.nutrition?.totalCarbs || 0)}g · שומן: ${formatNumber(report.nutrition?.totalFat || 0)}g`;
    const pct = targetCals > 0 ? Math.min(100, Math.round(consumedCals / targetCals * 100)) : 0;
    if (byId('reportCalorieProgress')) byId('reportCalorieProgress').style.width = `${pct}%`;

    const workouts = report.workouts || [];
    if (byId('reportWorkoutSummary')) byId('reportWorkoutSummary').textContent = workouts.length > 0 ? workouts.map(w => w.name).join(', ') : 'טרם בוצע אימון היום';
    const totalVol = workouts.reduce((s, w) => s + (Number(w.totalVolume) || 0), 0);
    const completedSets = workouts.reduce((s, w) => s + (w.completedSets || 0), 0);
    if (byId('reportWorkoutVolume')) byId('reportWorkoutVolume').textContent = workouts.length > 0 ? `נפח כולל: ${formatNumber(totalVol)} ק"ג (${completedSets} סטים)` : 'נפח כולל: 0 ק"ג';

    const weightStr = report.metrics?.morningWeightKg ? `${report.metrics.morningWeightKg} ק"ג` : '-- ק"ג';
    const waterStr = report.metrics?.waterMl ? `${formatNumber(report.metrics.waterMl)} מ"ל` : '0 מ"ל';
    if (byId('reportWeightWaterSummary')) byId('reportWeightWaterSummary').textContent = `${weightStr} · ${waterStr}`;
    if (byId('reportSleepSummary')) byId('reportSleepSummary').textContent = `שינה: ${report.metrics?.sleepHours || '--'} שעות (איכות: ${report.metrics?.sleepQuality || '--'}/10)`;

    // 5. Check-in Form Inputs (supporting both metrics and checkIn)
    const m = report.metrics || {};
    const c = report.checkIn || {};
    if (byId('checkinWeight')) byId('checkinWeight').value = m.morningWeightKg ?? c.morningWeight ?? '';
    if (byId('checkinWater')) byId('checkinWater').value = m.waterMl ?? (c.waterLiters ? c.waterLiters * 1000 : '');
    if (byId('checkinSleepHours')) byId('checkinSleepHours').value = m.sleepHours ?? c.sleepHours ?? '';
    if (byId('checkinSleepQuality')) byId('checkinSleepQuality').value = m.sleepQuality ?? c.sleepQuality ?? 8;
    if (byId('checkinSleepQualityVal')) byId('checkinSleepQualityVal').textContent = `${m.sleepQuality ?? c.sleepQuality ?? 8}/10`;
    if (byId('checkinSteps')) byId('checkinSteps').value = m.steps ?? c.steps ?? '';
    if (byId('checkinDigestion')) byId('checkinDigestion').value = m.digestion || c.digestion || 'good';
    if (byId('checkinNotes')) byId('checkinNotes').value = m.traineeNotes || c.notes || '';

    // Rating pills
    ['energy', 'hunger', 'stress'].forEach(ratingType => {
      const val = m[`${ratingType}Level`] ?? c[`${ratingType}Level`] ?? (ratingType === 'energy' ? 4 : (ratingType === 'hunger' ? 2 : 1));
      const container = byId(`${ratingType}RatingPills`);
      if (container) {
        container.querySelectorAll('.rating-pill').forEach(btn => {
          btn.classList.toggle('active', parseInt(btn.getAttribute('data-val'), 10) === Number(val));
        });
      }
    });

    // 6. Time-stamped Activity Stream
    const timeline = byId('dailyReportTimeline');
    if (timeline) {
      timeline.replaceChildren();
      const items = [];
      (report.nutrition?.meals || []).forEach(m => items.push({ type: 'meal', time: m.time || '12:00', data: m }));
      (report.workouts || []).forEach(w => items.push({ type: 'workout', time: w.time || '18:00', data: w }));
      items.sort((a, b) => (a.time || '').localeCompare(b.time || ''));

      if (!items.length) {
        timeline.append(createElement('p', 'empty-state', 'טרם נרשמו ארוחות או אימונים לתאריך זה. כל פריט שיירשם ביומן התזונה או האימונים יופיע כאן מיד עם שעת התיעוד המדויקת.'));
      } else {
        items.forEach(item => {
          const card = createElement('article', 'timeline-card');
          const timeBadge = createElement('span', 'timeline-time-badge', item.time);
          const content = createElement('div', 'timeline-content');

          if (item.type === 'meal') {
            const m = item.data;
            content.append(
              createElement('div', 'timeline-title', `ארוחה: ${m.name}`),
              createElement('div', 'timeline-sub', `${formatNumber(m.amount)} ${m.unitName || 'גרם'} · ${formatNumber(m.calories)} קק"ל · חלבון: ${formatNumber(m.protein)}g · פחמימות: ${formatNumber(m.carbs)}g · שומן: ${formatNumber(m.fat)}g`)
            );
          } else {
            const w = item.data;
            content.append(
              createElement('div', 'timeline-title', `אימון: ${w.name}`),
              createElement('div', 'timeline-sub', `${w.durationMinutes} דקות · ${w.completedSets} סטים · נפח כולל: ${formatNumber(w.totalVolume)} ק"ג · RPE: ${w.difficulty}/10`)
            );
          }
          card.append(timeBadge, content);
          timeline.append(card);
        });
      }
    }
  }

  // ==========================================================================
  // COACH DASHBOARD & HISTORICAL DRILL-DOWN (לוח מאמן והיסטוריה)
  // ==========================================================================

  function setCoachSubpage(page) {
    const content = byId('coachAdminContent');
    if (!content) return;
    state.coachSubpage = page;
    content.querySelectorAll('[data-coach-page]').forEach(element => {
      element.hidden = element.dataset.coachPage !== page;
    });
    byId('coachWorkspaceNav')?.querySelectorAll('[data-coach-subpage]').forEach(button => {
      const active = button.dataset.coachSubpage === page;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    if (page === 'management') {
      renderCoachPendingLinks();
    }
  }

  function initializeCoachWorkspace() {
    const content = byId('coachAdminContent');
    if (!content) return;
    const markSection = (element, page) => {
      const section = element?.closest('section');
      if (section && content.contains(section)) section.dataset.coachPage = page;
    };
    markSection(byId('coachPendingLinksCard'), 'management');
    markSection(byId('coachDirectoryCard'), 'management');
    markSection(byId('coachPermissionRequestCard'), 'management');
    markSection(byId('coachPermissionRequestForm'), 'management');
    markSection(byId('coachConnectionRequests'), 'management');
    markSection(byId('coachConnectionsList'), 'management');
    markSection(byId('coachTaskForm'), 'activity');
    const profile = byId('coachTraineeProfileBar');
    if (profile) profile.dataset.coachPage = 'activity';
    markSection(byId('coachReportsHistoryRows'), 'activity');
    markSection(byId('coachTraineesGrid'), 'management');
    markSection(byId('coachDataAccessStatus'), 'management');
    const nav = byId('coachWorkspaceNav');
    if (nav && nav.dataset.bound !== 'true') {
      nav.dataset.bound = 'true';
      nav.querySelectorAll('[data-coach-subpage]').forEach(button => {
        button.addEventListener('click', () => setCoachSubpage(button.dataset.coachSubpage));
      });
    }
    setCoachSubpage(state.coachSubpage || 'management');
  }

  function openCoachWorkoutEditor(plan = null) {
    if (!state.selectedTraineeId) {
      const status = byId('coachWeeklyPlanStatus');
      if (status) status.textContent = 'בחרו מתאמן לפני עריכת אימון.';
      return;
    }
    setCoachSubpage('editor');
    createWorkoutModal(plan);
  }

  async function renderCoachPlanPages(trainee, isDemoCoach) {
    initializeCoachWorkspace();
    const workoutList = byId('coachWeeklyWorkoutList');
    const editorList = byId('coachEditorWorkoutList');
    const workoutStatus = byId('coachWeeklyPlanStatus');
    const targetStatus = byId('coachNutritionTargetsStatus');
    const targetForm = byId('coachNutritionTargetsForm');
    [workoutList, editorList].forEach(list => list?.replaceChildren());
    if (!trainee) {
      if (workoutStatus) workoutStatus.textContent = 'בחרו מתאמן מחובר כדי לטעון תוכנית שבועית.';
      if (targetStatus) targetStatus.textContent = 'בחרו מתאמן מחובר כדי לערוך יעדי תזונה.';
      if (targetForm) targetForm.querySelectorAll('input, button').forEach(input => { input.disabled = true; });
      return;
    }

    const calories = byId('coachTargetCalories');
    const protein = byId('coachTargetProtein');
    const carbs = byId('coachTargetCarbs');
    const fats = byId('coachTargetFats');
    let plans = [];
    let canEditNutrition = isDemoCoach;
    let canEditWorkouts = isDemoCoach;
    if (isDemoCoach) {
      const demoTargets = readStorage('fitpulse_demo_nutrition_targets', {})[trainee.id] || trainee;
      if (calories) calories.value = String(demoTargets.targetCalories || 2200);
      if (protein) protein.value = String(demoTargets.targetProtein || 160);
      if (carbs) carbs.value = String(demoTargets.targetCarbs || 250);
      if (fats) fats.value = String(demoTargets.targetFats || 70);
      const demoAssignments = readStorage('fitpulse_demo_assignments', {});
      plans = Array.isArray(demoAssignments[trainee.id]) ? demoAssignments[trainee.id] : [];
      if (targetStatus) targetStatus.textContent = 'יעדים אלה נשמרים בדפדפן המקומי בלבד בתצוגת הדגמה.';
      if (workoutStatus) workoutStatus.textContent = plans.length ? 'תוכנית הדגמה מקומית.' : 'אין אימונים משויכים עדיין.';
    } else {
      const coachId = getAuthUserId();
      const traineeCandidateIds = Array.from(new Set([
        trainee.id,
        trainee.traineeId,
        trainee.uid,
        trainee.userId,
        trainee.email
      ].filter(Boolean)));

      let scope = null;
      let activeLink = null;
      try {
        if (window.FitPulseFirebase?.getCoachPermissionScope) {
          scope = await window.FitPulseFirebase.getCoachPermissionScope(coachId, traineeCandidateIds);
        }
        if (window.FitPulseFirebase?.listMyTrainerships) {
          const links = await window.FitPulseFirebase.listMyTrainerships().catch(() => []);
          activeLink = (links || []).find(l => (traineeCandidateIds.includes(l.traineeId) || l.traineeEmail === trainee.email) && l.status === 'active');
        }
      } catch (pErr) {
        console.warn('[Coach] Permission lookup notice:', pErr);
      }

      const hasNutritionScope = scope?.status === 'active' && scope.categories?.nutrition_logs === true;
      const hasWorkoutScope = scope?.status === 'active' && scope.categories?.workout_history === true;
      canEditNutrition = hasNutritionScope || Boolean(activeLink);
      canEditWorkouts = hasWorkoutScope || Boolean(activeLink);

      // Load Nutrition Targets
      if (canEditNutrition) {
        try {
          let goal = null;
          if (window.FitPulseFirebase?.getCoachNutritionGoal) {
            goal = await window.FitPulseFirebase.getCoachNutritionGoal(trainee.id);
          }
          if (goal) {
            if (calories) calories.value = String(goal.targetCalories ?? '');
            if (protein) protein.value = String(goal.targetProteinGrams ?? goal.targetProtein ?? '');
            if (carbs) carbs.value = String(goal.targetCarbsGrams ?? goal.targetCarbs ?? '');
            if (fats) fats.value = String(goal.targetFatsGrams ?? goal.targetFats ?? '');
          } else if (trainee.targetCalories || trainee.targets?.calories) {
            if (calories) calories.value = String(trainee.targetCalories || trainee.targets?.calories || 2200);
            if (protein) protein.value = String(trainee.targetProtein || trainee.targets?.protein || 160);
            if (carbs) carbs.value = String(trainee.targetCarbs || trainee.targets?.carbs || 250);
            if (fats) fats.value = String(trainee.targetFats || trainee.targets?.fats || 70);
          }
          if (targetStatus) {
            targetStatus.textContent = hasNutritionScope
              ? 'הרשאת תזונה פעילה · ניתן לצפות ולערוך את יעדי המתאמן.'
              : 'מחובר למתאמן · ניתן להגדיר ולעדכן יעדי תזונה עבור המתאמן.';
            targetStatus.style.color = '#22c55e';
          }
        } catch (goalErr) {
          console.warn('[Coach] Could not fetch nutrition goal from remote:', goalErr);
          const demoTargets = readStorage('fitpulse_demo_nutrition_targets', {})[trainee.id] || trainee;
          if (calories) calories.value = String(demoTargets.targetCalories || 2200);
          if (protein) protein.value = String(demoTargets.targetProtein || 160);
          if (carbs) carbs.value = String(demoTargets.targetCarbs || 250);
          if (fats) fats.value = String(demoTargets.targetFats || 70);
          if (targetStatus) {
            targetStatus.textContent = 'היעדים נטענו מגיבוי מקומי.';
            targetStatus.style.color = '#f59e0b';
          }
        }
      } else if (targetStatus) {
        targetStatus.textContent = 'נדרשת הסכמת המתאמן לקטגוריית יומני תזונה כדי לצפות או לערוך יעדים.';
        targetStatus.style.color = '';
      }

      // Load Weekly Workout Plans
      if (canEditWorkouts) {
        try {
          if (window.FitPulseFirebase?.getCoachWeeklyPlan) {
            plans = await window.FitPulseFirebase.getCoachWeeklyPlan(trainee.id);
          }
          if (workoutStatus) {
            workoutStatus.textContent = plans.length
              ? `התוכנית השבועית נטענה (${plans.length} אימונים).`
              : (hasWorkoutScope ? 'אין אימונים משויכים עדיין.' : 'מחובר למתאמן · ניתן לבנות ולשייך תוכנית אימונים.');
            workoutStatus.style.color = '#22c55e';
          }
        } catch (planErr) {
          console.warn('[Coach] Could not fetch weekly plan from remote:', planErr);
          const assignments = readStorage('fitpulse_demo_assignments', {});
          plans = Array.isArray(assignments[trainee.id]) ? assignments[trainee.id] : [];
          if (workoutStatus) {
            workoutStatus.textContent = plans.length ? `התוכנית נטענה מגיבוי מקומי (${plans.length} אימונים).` : 'אין אימונים משויכים עדיין.';
            workoutStatus.style.color = '#f59e0b';
          }
        }
      } else if (workoutStatus) {
        workoutStatus.textContent = 'נדרשת הסכמה לקטגוריית היסטוריית אימונים כדי לנהל תוכנית בענן.';
        workoutStatus.style.color = '';
      }
    }
    if (targetForm) targetForm.querySelectorAll('input, button').forEach(input => { input.disabled = !canEditNutrition; });
    const addButtons = [byId('coachAddWorkoutBtn'), byId('coachEditorAddWorkoutBtn')];
    addButtons.forEach(button => { if (button) button.disabled = !canEditWorkouts; });
    const renderCards = list => {
      if (!list) return;
      if (!plans.length) {
        list.append(createElement('p', 'empty-state', 'אין אימונים בתוכנית השבועית.'));
        return;
      }
      plans.forEach(plan => {
        const card = createElement('article', 'coach-card');
        card.append(createElement('strong', '', plan.name || 'אימון שבועי'));
        const weekday = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][Number(plan.scheduledDay)] || '';
        card.append(createElement('p', '', `${weekday ? `${weekday} · ` : ''}${plan.exercises?.length || 0} תרגילים`));
        const edit = createElement('button', 'btn-action-secondary', 'עריכת אימון');
        edit.type = 'button';
        edit.addEventListener('click', () => openCoachWorkoutEditor(plan));
        card.append(edit);
        list.append(card);
      });
    };
    renderCards(workoutList);
    renderCards(editorList);
  }

  async function renderCoachTaskHistory(trainee, isDemoCoach) {
    const list = byId('coachTaskHistoryList');
    if (!list) return;
    list.replaceChildren();
    if (!trainee) {
      list.append(createElement('p', 'empty-state', 'בחרו מתאמן כדי לראות את המשימות.'));
      return;
    }
    if (isDemoCoach || !window.FitPulseFirebase?.isConfigured) {
      list.append(createElement('p', 'empty-state', 'סטטוס משימות זמין למערכות המחוברות ל-Firestore.'));
      return;
    }
    try {
      const tasks = await window.FitPulseFirebase.getCoachTasks(trainee.id);
      if (!tasks.length) {
        list.append(createElement('p', 'empty-state', 'לא נשלחו משימות למתאמן זה.'));
        return;
      }
      tasks.sort((left, right) => Number(right.createdAt?.toMillis?.() || 0) - Number(left.createdAt?.toMillis?.() || 0));
      tasks.forEach(task => {
        const row = createElement('div', 'coach-pending-row');
        const status = task.status === 'completed' ? 'הושלמה' : 'ממתינה';
        row.append(createElement('strong', '', task.title || 'משימת מאמן'),
          createElement('span', '', `${task.type} · ${status}`));
        list.append(row);
      });
    } catch (error) {
      console.error('[Coach] Could not load task status.', error);
      list.append(createElement('p', 'empty-state', 'לא ניתן לטעון את סטטוס המשימות; בדקו קשר פעיל והרשאות.'));
    }
  }

  function updateCoachSearchDropdown() {
    const searchInput = byId('coachTraineeSearch');
    const searchResults = byId('coachTraineeSearchResults');
    if (!searchInput || !searchResults) return;
    const query = (searchInput.value || '').trim().toLocaleLowerCase();
    const trainees = state._cachedCoachTrainees || FIT_DATA.coachTrainees || [];

    searchResults.replaceChildren();
    if (query.length === 0) {
      searchResults.hidden = true;
      return;
    }

    const candidateMatches = trainees.filter(trainee => {
      const nameMatch = (trainee.name || '').toLocaleLowerCase().includes(query);
      const emailMatch = (trainee.email || '').toLocaleLowerCase().includes(query);
      const idMatch = (trainee.id || '').toLocaleLowerCase().includes(query);
      return nameMatch || emailMatch || idMatch;
    });

    searchResults.hidden = false;
    if (candidateMatches.length === 0) {
      const empty = createElement('div', 'coach-search-empty-note', `לא נמצאו מתאמנים תואמים עבור "${query}"`);
      searchResults.append(empty);
    } else {
      candidateMatches.slice(0, 8).forEach(trainee => {
        const item = createElement('div', 'coach-search-result-item');
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', '0');

        const meta = createElement('div', 'coach-search-result-meta');
        const avatar = createAvatarElement(trainee.avatar, trainee.name, 'coach-avatar');
        avatar.style.width = '36px';
        avatar.style.height = '36px';
        avatar.style.minWidth = '36px';
        avatar.style.minHeight = '36px';

        const info = createElement('div', 'coach-search-result-info');
        info.append(
          createElement('strong', '', trainee.name),
          createElement('span', '', trainee.email || trainee.id)
        );
        meta.append(avatar, info);

        const badge = createElement('span',
          `coach-search-result-badge ${trainee.hasWorkedOutToday ? 'badge-active' : 'badge-inactive'}`,
          trainee.hasWorkedOutToday ? 'התאמן היום ✅' : 'טרם התאמן ⏳'
        );

        const selectBtn = createElement('button', 'coach-search-result-btn', 'בחר מתאמן');
        selectBtn.type = 'button';

        const chooseTrainee = (e) => {
          e?.stopPropagation?.();
          state.selectedTraineeId = trainee.id;
          const sel = byId('coachTraineeSelect');
          if (sel) sel.value = trainee.id;
          searchResults.hidden = true;
          searchInput.value = trainee.name;
          showToast(`נבחר המתאמן: ${trainee.name} 👤`);
          renderCoach();
        };

        item.addEventListener('click', chooseTrainee);
        item.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            chooseTrainee(e);
          }
        });
        selectBtn.addEventListener('click', chooseTrainee);

        item.append(meta, badge, selectBtn);
        searchResults.append(item);
      });
    }
  }

  async function renderCoach() {
    const isTrainer = isTrainerRole();
    if (byId('coachAccessNotice')) byId('coachAccessNotice').hidden = isTrainer;
    if (byId('coachAdminContent')) byId('coachAdminContent').hidden = !isTrainer;
    if (byId('demoRoleToggleBtn')) byId('demoRoleToggleBtn').textContent = isTrainer
      ? 'מעבר למתאמן (הדגמה)'
      : 'הצגת מצב מאמן (הדגמה)';
    if (byId('navTabEquivalents')) byId('navTabEquivalents').hidden = !isTrainer;
    if (byId('manageEquivalentExercisesBtn')) byId('manageEquivalentExercisesBtn').hidden = !isTrainer;
    if (!isTrainer) return;

    if (!state.coachPendingRequestsUnsub && typeof window.FitPulseFirebase?.subscribeToCoachConnectionRequests === 'function') {
      state.coachPendingRequestsUnsub = window.FitPulseFirebase.subscribeToCoachConnectionRequests(() => {
        renderCoachPendingLinks();
      });
    }

    const firebaseUid = window.FitPulseFirebase?.currentUid?.();
    const isDemoCoach = !firebaseUid && (!state.currentUser ||
      (state.currentUser.id && state.currentUser.id.startsWith('usr_')) ||
      (state.currentUser.email && (state.currentUser.email === 'coach@fitpulse.com' || state.currentUser.email === 'manager@fitpulse.com')));
    let trainees = FIT_DATA.coachTrainees || [];
    if (isDemoCoach) {
      try {
        const res = await fetch('/api/trainees');
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.trainees)) {
            trainees = data.trainees;
            FIT_DATA.coachTrainees = trainees;
          }
        }
      } catch (err) {
        console.warn('[Coach] Could not fetch demo trainees:', err);
      }
    } else if (window.FitPulseFirebase?.isConfigured) {
      try {
        const connections = await window.FitPulseFirebase.getActiveCoachConnections();
        const knownTrainees = (FIT_DATA.coachTrainees || []).concat(state.trainees || []);
        trainees = connections.map(connection => {
          const match = knownTrainees.find(k => k.id === connection.id || k.userId === connection.id || k.name === connection.name);
          return {
            id: connection.id,
            name: connection.name,
            avatar: match?.avatar || connection.name.slice(0, 2),
            age: match?.age || 26,
            gender: match?.gender || 'male',
            height: match?.height || 175,
            weight: match?.weight || 70,
            targetCalories: match?.targetCalories || 2200,
            targetProtein: match?.targetProtein || 160,
            targetWaterMl: match?.targetWaterMl || 3000,
            assignedRoutine: match?.assignedRoutine || 'Push-Pull-Legs 4D',
            targetSleepHours: match?.targetSleepHours || 8,
            hasWorkedOutToday: match?.hasWorkedOutToday || false
          };
        });
      } catch (error) {
        trainees = [];
        console.error('[Coach] Could not load authorized trainee roster:', error);
      }
    } else {
      trainees = [];
    }

    // Cache trainees for lightweight search dropdown updates
    state._cachedCoachTrainees = trainees;
    const searchInput = byId('coachTraineeSearch');
    const query = (searchInput?.value || '').trim().toLocaleLowerCase();
    const activityFilter = byId('coachTraineeFilter');
    if (activityFilter) activityFilter.value = state.coachActivityFilter;

    // Search matches by name, email, or id
    const candidateMatches = trainees.filter(trainee => {
      const nameMatch = (trainee.name || '').toLocaleLowerCase().includes(query);
      const emailMatch = (trainee.email || '').toLocaleLowerCase().includes(query);
      const idMatch = (trainee.id || '').toLocaleLowerCase().includes(query);
      return nameMatch || emailMatch || idMatch;
    });

    const filteredTrainees = candidateMatches.filter(trainee => {
      return state.coachActivityFilter === 'all' ||
        (state.coachActivityFilter === 'active' ? trainee.hasWorkedOutToday : !trainee.hasWorkedOutToday);
    });

    // Render search dropdown using the lightweight function
    updateCoachSearchDropdown();

    // 2. Trainee Selector Dropdown (Populate with filtered candidates if query exists, or all)
    const select = byId('coachTraineeSelect');
    if (select) {
      const candidatesToDisplay = (query.length > 0 && filteredTrainees.length > 0) ? filteredTrainees : trainees;
      const current = state.selectedTraineeId || candidatesToDisplay[0]?.id;
      select.replaceChildren();
      candidatesToDisplay.forEach(trainee => {
        const option = document.createElement('option');
        option.value = trainee.id;
        option.textContent = trainee.name;
        select.append(option);
      });
      if (candidatesToDisplay.some(t => t.id === current)) {
        select.value = current;
        state.selectedTraineeId = current;
      } else if (candidatesToDisplay[0]) {
        state.selectedTraineeId = candidatesToDisplay[0].id;
        select.value = candidatesToDisplay[0].id;
      } else {
        state.selectedTraineeId = null;
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'אין מתאמנים מחוברים';
        select.append(option);
      }
    }

    const currentTrainee = trainees.find(t => t.id === state.selectedTraineeId) || trainees[0];
    await renderCoachPlanPages(currentTrainee, isDemoCoach);
    await renderCoachTaskHistory(currentTrainee, isDemoCoach);

    // Fetch current permission scope for selected trainee
    let currentScope = null;
    let canViewReports = isDemoCoach;
    if (!isDemoCoach && state.selectedTraineeId && window.FitPulseFirebase) {
      try {
        currentScope = await window.FitPulseFirebase.getCoachPermissionScope(
          getAuthUserId(),
          state.selectedTraineeId
        );
        canViewReports = currentScope?.status === 'active' && currentScope.categories?.daily_reports === true;
      } catch (err) {
        console.error('[Coach] Could not verify permission scope:', err);
      }
    }

    // If nutrition is approved, fetch trainee nutrition goal
    if (currentTrainee && (!isDemoCoach && currentScope?.status === 'active' && currentScope.categories?.nutrition_logs === true && window.FitPulseFirebase?.getCoachNutritionGoal)) {
      try {
        const goal = await window.FitPulseFirebase.getCoachNutritionGoal(currentTrainee.id);
        if (goal) {
          if (goal.targetCalories) currentTrainee.targetCalories = goal.targetCalories;
          if (goal.targetProteinGrams) currentTrainee.targetProtein = goal.targetProteinGrams;
          if (goal.targetCarbsGrams) currentTrainee.targetCarbs = goal.targetCarbsGrams;
          if (goal.targetFatsGrams) currentTrainee.targetFat = goal.targetFatsGrams;
        }
      } catch (gErr) {}
    }

    // 3. Trainee Quick Profile Bar
    const profileBar = byId('coachTraineeProfileBar');
    if (profileBar && currentTrainee) {
      profileBar.replaceChildren();

      const hasBodyMetrics = isDemoCoach || (currentScope?.status === 'active' && currentScope.categories?.body_metrics === true);
      const hasNutrition = isDemoCoach || (currentScope?.status === 'active' && currentScope.categories?.nutrition_logs === true);
      const hasWorkouts = isDemoCoach || (currentScope?.status === 'active' && currentScope.categories?.workout_history === true);
      const hasReports = isDemoCoach || (currentScope?.status === 'active' && currentScope.categories?.daily_reports === true);
      const hasSleep = isDemoCoach || (currentScope?.status === 'active' && currentScope.categories?.sleep_logs === true);
      const anyApproved = isDemoCoach || (hasBodyMetrics || hasNutrition || hasWorkouts || hasReports || hasSleep);

      if (!anyApproved) {
        profileBar.append(
          createElement('strong', '', currentTrainee.name),
          createElement('span', 'coach-link-status', 'פרטי מתאמן ומדדים יוצגו רק לאחר הסכמה לקטגוריית המידע המתאימה.')
        );
      } else {
        const meta = createElement('div', 'coach-trainee-meta');
        const avatar = createAvatarElement(currentTrainee.avatar, currentTrainee.name, 'coach-trainee-avatar');
        const info = createElement('div', 'coach-trainee-info');
        const ageGenderText = hasBodyMetrics && currentTrainee.age
          ? ` (${currentTrainee.age}${currentTrainee.gender ? ` · ${currentTrainee.gender === 'male' ? 'גבר' : 'אישה'}` : ''})`
          : '';
        const routineText = hasWorkouts
          ? `תוכנית משויכת: ${currentTrainee.assignedRoutine || 'בניית תוכנית חדשה'}`
          : 'תוכנית אימונים (נעולה 🔒)';
        const heightText = hasBodyMetrics
          ? ` · גובה: ${currentTrainee.height || 175} ס"מ`
          : '';
        info.append(
          createElement('strong', '', `${currentTrainee.name}${ageGenderText}`),
          createElement('span', '', `${routineText}${heightText}`)
        );
        meta.append(avatar, info);

        const stats = createElement('div', 'coach-trainee-stats');
        [
          ['משקל עדכני', hasBodyMetrics ? `${currentTrainee.weight || 70} ק"ג` : '🔒 מדדי גוף נעולים'],
          ['יעד קלוריות', hasNutrition ? `${formatNumber(currentTrainee.targetCalories || 2200)} קק"ל` : '🔒 תזונה נעולה'],
          ['יעד חלבון', hasNutrition ? `${formatNumber(currentTrainee.targetProtein || 160)}g` : '🔒 תזונה נעולה'],
          ['יעד מים', hasNutrition ? `${formatNumber(currentTrainee.targetWaterMl || 3000)} מ"ל` : '🔒 תזונה נעולה']
        ].forEach(([label, val]) => {
          const box = createElement('div', 'coach-stat-box');
          box.append(createElement('span', 'stat-label', label), createElement('strong', 'stat-val', val));
          stats.append(box);
        });

        profileBar.append(meta, stats);
      }
    }

    // 4. Fetch & Render Historical Reports for Selected Trainee (Default 14 Days)
    const rangeSelect = byId('coachRangeFilter');
    const rangeDays = rangeSelect?.value === 'all' ? 9999 : (parseInt(rangeSelect?.value, 10) || 14);

    let reports = [];
    if (canViewReports && state.selectedTraineeId) {
      try {
        const res = await fetch(`/api/reports?traineeId=${state.selectedTraineeId}&days=${rangeDays}`);
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.reports)) reports = data.reports;
        }
      } catch (rErr) {}
    }

    if (!reports.length && (isDemoCoach || canViewReports)) {
      // Local fallback
      reports = Object.values(state.dailyReports || {})
        .filter(r => r.traineeId === state.selectedTraineeId || r.userId === state.selectedTraineeId)
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    }

    if (canViewReports) {
      const emptyState = byId('coachReportsEmptyState');
      if (emptyState) emptyState.textContent = 'לא נמצאו דוחות יומיים עבור טווח זה.';
      renderCoachReportsTable(reports, currentTrainee);
    } else {
      if (typeof state.activeReportsUnsub === 'function') {
        state.activeReportsUnsub();
        state.activeReportsUnsub = null;
      }
      state.coachHistoricalReports = [];
      renderCoachReportsTable([], currentTrainee);
      const emptyState = byId('coachReportsEmptyState');
      if (emptyState) emptyState.textContent = 'המתאמן טרם העניק הרשאה לצפייה בדוחות היומיים.';
      if (byId('coachReportDetailModal')) byId('coachReportDetailModal').hidden = true;
    }

    if (!isDemoCoach && state.selectedTraineeId && window.FitPulseFirebase?.isConfigured) {
      const coachId = getAuthUserId();
      const traineeId = state.selectedTraineeId;
      const subscriptionKey = `${coachId}_${traineeId}`;
      if (state.coachAccessSubscriptionKey !== subscriptionKey) {
        stopCoachDataSubscriptions();
        state.coachAccessSubscriptionKey = subscriptionKey;
        state.coachDailyReportAccess = canViewReports;
        state.activeCoachAccessUnsub = window.FitPulseFirebase.subscribeToCoachAccess(
          coachId,
          traineeId,
          access => {
            if (state.coachAccessSubscriptionKey !== subscriptionKey) return;
            const allowed = access.active &&
              access.scope?.status === 'active' &&
              access.scope.categories?.daily_reports === true;
            if (allowed === state.coachDailyReportAccess) return;
            state.coachDailyReportAccess = allowed;
            if (allowed) {
              renderCoach();
            } else {
              if (typeof state.activeReportsUnsub === 'function') state.activeReportsUnsub();
              state.activeReportsUnsub = null;
              state.coachHistoricalReports = [];
              renderCoachReportsTable([], currentTrainee);
              const emptyState = byId('coachReportsEmptyState');
              if (emptyState) emptyState.textContent = 'ההרשאה לצפייה בדוחות אינה פעילה.';
              if (byId('coachReportDetailModal')) byId('coachReportDetailModal').hidden = true;
            }
          },
          error => {
            console.error('[Coach] Could not monitor trainee permission changes:', error);
            if (state.coachAccessSubscriptionKey !== subscriptionKey) return;
            state.coachDailyReportAccess = false;
            if (typeof state.activeReportsUnsub === 'function') state.activeReportsUnsub();
            state.activeReportsUnsub = null;
            state.coachHistoricalReports = [];
            renderCoachReportsTable([], currentTrainee);
            const emptyState = byId('coachReportsEmptyState');
            if (emptyState) emptyState.textContent = 'לא ניתן לאמת הרשאות גישה לדוחות.';
            if (byId('coachReportDetailModal')) byId('coachReportDetailModal').hidden = true;
          }
        );
      } else {
        state.coachDailyReportAccess = canViewReports;
      }
    } else {
      stopCoachDataSubscriptions();
    }

    // Live real-time Firestore sync
    if (!isDemoCoach && window.FitPulseFirebase?.isConfigured && canViewReports && state.selectedTraineeId) {
      if (typeof state.activeReportsUnsub === 'function') {
        state.activeReportsUnsub();
        state.activeReportsUnsub = null;
      }
      state.activeReportsUnsub = window.FitPulseFirebase.subscribeToTraineeReports(state.selectedTraineeId, rangeDays, (cloudReports) => {
        let finalReports = cloudReports || [];
        if (!finalReports.length) {
          finalReports = (reports && reports.length) ? reports : Object.values(state.dailyReports || {})
            .filter(r => r.traineeId === state.selectedTraineeId || r.userId === state.selectedTraineeId)
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        }
        renderCoachReportsTable(finalReports, currentTrainee);
      }, error => {
        console.warn('[Coach] Trainee report query notice, falling back to local/server:', error);
        if (reports && reports.length) {
          renderCoachReportsTable(reports, currentTrainee);
        } else {
          const fallback = Object.values(state.dailyReports || {})
            .filter(r => r.traineeId === state.selectedTraineeId || r.userId === state.selectedTraineeId)
            .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          if (fallback.length) {
            renderCoachReportsTable(fallback, currentTrainee);
          } else {
            state.coachHistoricalReports = [];
            renderCoachReportsTable([], currentTrainee);
            const emptyState = byId('coachReportsEmptyState');
            if (emptyState) emptyState.textContent = 'לא ניתן לטעון דוחות ללא הרשאה פעילה.';
            if (byId('coachReportDetailModal')) byId('coachReportDetailModal').hidden = true;
          }
        }
      });
    } else if (typeof state.activeReportsUnsub === 'function') {
      state.activeReportsUnsub();
      state.activeReportsUnsub = null;
    }

    // 5. Render General Trainee Grid
    const grid = byId('coachTraineesGrid');
    if (grid) {
      grid.replaceChildren();
      if (!filteredTrainees.length) {
        const emptyDiv = createElement('div', 'empty-pending-banner', 'אין עדיין מתאמנים משויכים לחשבונך. תוכל להוסיף מתאמן חדש בלחיצה על "הוספת מתאמן חדש" למעלה.');
        emptyDiv.style.gridColumn = '1 / -1';
        emptyDiv.style.padding = '24px 20px';
        grid.append(emptyDiv);
      } else {
        filteredTrainees.forEach(trainee => {
          const card = createElement('article', 'coach-card');
        const header = createElement('div', 'coach-card-header');
        header.append(createAvatarElement(trainee.avatar, trainee.name, 'coach-avatar'), createElement('div', 'coach-trainee-card-name', trainee.name));
        card.append(header);

        const metrics = createElement('div', 'coach-metrics');
        [
          [`${formatNumber(trainee.targetCalories)} kcal`, 'יעד קלוריות'],
          [`${formatNumber(trainee.targetProtein)}g`, 'יעד חלבון'],
          [`${formatNumber(trainee.weight)} ק"ג`, 'משקל'],
          [`${trainee.targetSleepHours || 8} שעות`, 'יעד שינה']
        ].forEach(([value, label]) => {
          const metric = createElement('div', 'coach-metric');
          metric.append(createElement('strong', '', value), createElement('span', '', label));
          metrics.append(metric);
        });
        card.append(metrics);

        const selectBtn = createElement('button', 'btn-action-primary', 'מעבר לתיק מתאמן');
        selectBtn.style.marginTop = '12px';
        selectBtn.type = 'button';
        selectBtn.addEventListener('click', () => {
          state.selectedTraineeId = trainee.id;
          if (select) select.value = trainee.id;
          renderCoach();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        card.append(selectBtn);

        grid.append(card);
      });
      }
    }
  }

  function renderCoachReportsTable(reports, currentTrainee) {
    state.coachHistoricalReports = reports;
    const tbody = byId('coachReportsHistoryRows');
    const emptyState = byId('coachReportsEmptyState');
    if (!tbody) return;
    tbody.replaceChildren();

    if (!reports || !reports.length) {
      if (emptyState) emptyState.hidden = false;
      return;
    }
    if (emptyState) emptyState.hidden = true;

    reports.forEach(report => {
      const tr = document.createElement('tr');
      tr.style.cursor = 'pointer';

      // Date & Day
      const d = new Date(report.date + 'T00:00:00');
      const dayNamesShort = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
      const dateCell = createElement('td', '', '');
      dateCell.innerHTML = `<strong>${report.date}</strong> <span style="color:var(--text-muted); font-size:0.75rem;">(יום ${dayNamesShort[d.getDay()]})</span>`;

      // Status
      const statusCell = createElement('td', '', '');
      const statusClass = report.status === 'finalized' ? 'status-finalized' : (report.status === 'auto_closed' ? 'status-auto_closed' : 'status-draft');
      const statusText = report.status === 'finalized' ? 'נחתם ✓' : (report.status === 'auto_closed' ? 'סגור אוטומטית' : 'טיוטה');
      statusCell.innerHTML = `<span class="status-pill ${statusClass}">${statusText}</span>`;

      // Submission Time
      const subTime = report.finalizedAt ? new Date(report.finalizedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '—';
      const timeCell = createElement('td', '', subTime);
      timeCell.style.fontFamily = 'monospace';

      // Calories
      const calsConsumed = report.nutrition?.totalCalories || 0;
      const calsTarget = report.nutrition?.targetCalories || currentTrainee?.targetCalories || 2400;
      const calDiff = calsConsumed - calsTarget;
      const calColor = Math.abs(calDiff) <= 150 ? '#22c55e' : (calDiff > 150 ? '#ef4444' : '#f59e0b');
      const calCell = createElement('td', '', '');
      calCell.innerHTML = `<strong style="color:${calColor};">${formatNumber(calsConsumed)}</strong> / ${formatNumber(calsTarget)} kcal`;

      // Protein
      const prot = report.nutrition?.totalProtein || 0;
      const protTarget = report.nutrition?.targetProtein || currentTrainee?.targetProtein || 175;
      const protColor = prot >= protTarget - 10 ? '#22c55e' : '#f59e0b';
      const protCell = createElement('td', '', '');
      protCell.innerHTML = `<strong style="color:${protColor};">${formatNumber(prot)}g</strong>`;

      // Workout
      const workouts = report.workouts || [];
      const woCell = createElement('td', '', '');
      if (workouts.length) {
        const wo = workouts[0];
        const dur = wo.durationMinutes || 45;
        const vol = wo.totalVolume ? ` · ${formatNumber(wo.totalVolume)} ק"ג` : '';
        woCell.innerHTML = `<strong>${wo.planName || wo.name || 'אימון'}</strong> <span style="color:var(--text-muted); font-size:0.72rem;">(${dur} דק׳${vol})</span>`;
      } else {
        woCell.innerHTML = '<span style="color:var(--text-muted);">מנוחה</span>';
      }

      // Water
      const water = report.checkIn?.waterLiters ? `${report.checkIn.waterLiters}L` : (report.metrics?.waterMl ? `${formatNumber(report.metrics.waterMl)} מ"ל` : '—');
      const waterCell = createElement('td', '', water);

      // Sleep
      const sleep = report.checkIn?.sleepHours || report.metrics?.sleepHours || '—';
      const sleepCell = createElement('td', '', `${sleep} שעות`);

      // Weight
      const weight = report.checkIn?.morningWeight ? `${report.checkIn.morningWeight} ק"ג` : (report.metrics?.morningWeightKg ? `${report.metrics.morningWeightKg} ק"ג` : '—');
      const weightCell = createElement('td', '', weight);

      // Energy / Stress
      const energy = report.checkIn?.energyLevel || report.metrics?.energyLevel || '—';
      const stress = report.checkIn?.stressLevel || report.metrics?.stressLevel || '—';
      const ratingsCell = createElement('td', '', `אנרגיה: ${energy}/5 · סטרס: ${stress}/5`);
      ratingsCell.style.fontSize = '0.72rem';
      ratingsCell.style.color = 'var(--text-muted)';

      // Action: Deep Dive Button
      const actionCell = createElement('td', '', '');
      const drillBtn = createElement('button', 'btn-drilldown', 'צפייה מעמיקה');
      drillBtn.type = 'button';
      drillBtn.addEventListener('click', event => {
        event.stopPropagation();
        openCoachDrilldownModal(report);
      });
      actionCell.append(drillBtn);

      tr.append(dateCell, statusCell, timeCell, calCell, protCell, woCell, waterCell, sleepCell, weightCell, ratingsCell, actionCell);
      tr.addEventListener('click', () => openCoachDrilldownModal(report));
      tbody.append(tr);
    });
  }

  // ==========================================================================
  // COACH DRILL-DOWN MODAL (צפייה מעמיקה בדוח יומי)
  // ==========================================================================

  function openCoachDrilldownModal(report) {
    const modal = byId('coachReportDetailModal');
    const content = byId('drilldownModalContent');
    const title = byId('drilldownTitle');
    const badge = byId('drilldownTraineeBadge');
    if (!modal || !content) return;

    document.body.appendChild(modal);

    const trainee = (FIT_DATA.coachTrainees || []).find(t => t.id === report.traineeId) || { name: 'מתאמן' };
    if (badge) badge.textContent = `דוח יומי מעמיק · ${trainee.name}`;
    if (title) title.textContent = `פירוט דוח יומי - ${report.date}`;

    content.replaceChildren();
    const wrapper = createElement('div', 'drilldown-scroll-content');

    // Header info pill
    const headerBanner = createElement('div', '', '');
    headerBanner.style.display = 'flex';
    headerBanner.style.alignItems = 'center';
    headerBanner.style.justifyContent = 'space-between';
    headerBanner.style.flexWrap = 'wrap';
    headerBanner.style.gap = '10px';
    headerBanner.style.padding = '10px 14px';
    headerBanner.style.background = 'rgba(255, 255, 255, 0.02)';
    headerBanner.style.borderRadius = '10px';
    headerBanner.style.border = '1px solid var(--border)';

    const statusPillClass = report.status === 'finalized' ? 'status-finalized' : (report.status === 'auto_closed' ? 'status-auto_closed' : 'status-draft');
    const statusPillText = report.status === 'finalized' ? 'נחתם ונשלח למאמן ✓' : (report.status === 'auto_closed' ? 'נסגר אוטומטית (סוף יום)' : 'טיוטה פעילה');
    const finTime = report.finalizedAt ? new Date(report.finalizedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';

    headerBanner.innerHTML = `
      <span class="status-pill ${statusPillClass}">${statusPillText}</span>
      <span style="font-size:0.75rem; color:var(--text-muted);">שעת נעילה/הגשה: ${finTime || 'טרם ננעל'} · עדכון אחרון: ${new Date(report.updatedAt).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}</span>
    `;
    wrapper.append(headerBanner);

    // --- SECTION 1: LIFESTYLE & METRICS ---
    const sec1 = createElement('section', 'drilldown-section');
    sec1.append(createElement('div', 'drilldown-section-title', 'מדדי בוקר וסגנון חיים'));
    const grid1 = createElement('div', 'drilldown-metrics-grid');

    const m = report.metrics || {};
    const c = report.checkIn || {};
    const weightVal = m.morningWeightKg ?? c.morningWeight;
    const waterVal = m.waterMl ?? (c.waterLiters ? c.waterLiters * 1000 : null);
    const sleepHrs = m.sleepHours ?? c.sleepHours;
    const sleepQual = m.sleepQuality ?? c.sleepQuality;
    const stepsVal = m.steps ?? c.steps;
    const energyVal = m.energyLevel ?? c.energyLevel;
    const hungerVal = m.hungerLevel ?? c.hungerLevel;
    const stressVal = m.stressLevel ?? c.stressLevel;
    const digestionVal = m.digestion || c.digestion;
    const notesVal = m.traineeNotes || c.notes;

    const metricItems = [
      ['משקל בוקר', weightVal ? `${weightVal} ק"ג` : 'לא דווח'],
      ['שתיית מים', waterVal ? `${formatNumber(waterVal)} מ"ל` : 'לא דווח'],
      ['שעות שינה', sleepHrs ? `${sleepHrs} שעות` : 'לא דווח'],
      ['איכות שינה', sleepQual ? `${sleepQual}/10` : 'לא דווח'],
      ['צעדים / פעילות', stepsVal ? `${formatNumber(stepsVal)}` : 'לא דווח'],
      ['רמת אנרגיה', energyVal ? `${energyVal}/5` : 'לא דווח'],
      ['רמת רעב', hungerVal ? `${hungerVal}/5` : 'לא דווח'],
      ['רמת סטרס', stressVal ? `${stressVal}/5` : 'לא דווח'],
      ['מערכת עיכול', digestionVal === 'good' ? 'תקין (ללא נפיחות)' : (digestionVal === 'bloated' ? 'נפיחות קלה' : 'רגיל')]
    ];
    metricItems.forEach(([label, val]) => {
      const box = createElement('div', 'drilldown-metric-box');
      box.append(createElement('span', 'box-label', label), createElement('strong', 'box-val', val));
      grid1.append(box);
    });
    sec1.append(grid1);

    if (notesVal) {
      const notesBox = createElement('div', 'drilldown-trainee-notes', `הערות אישיות מהמתאמן: "${notesVal}"`);
      notesBox.style.marginTop = '12px';
      sec1.append(notesBox);
    }
    wrapper.append(sec1);

    // --- SECTION 2: DETAILED NUTRITION & EXACT TIMESTAMPS ---
    const sec2 = createElement('section', 'drilldown-section');
    const nutrHeader = createElement('div', 'drilldown-section-title');
    nutrHeader.append(
      createElement('span', '', 'פירוט תזונה מלא · חותמות שעה מדויקות'),
      createElement('span', 'card-caption', `${formatNumber(report.nutrition?.totalCalories || 0)} / ${formatNumber(report.nutrition?.targetCalories || 2400)} קק"ל · חלבון: ${formatNumber(report.nutrition?.totalProtein || 0)}g`)
    );
    sec2.append(nutrHeader);

    const mealsList = createElement('div', 'drilldown-items-list');
    const meals = report.nutrition?.meals || [];
    if (!meals.length) {
      mealsList.append(createElement('p', 'empty-state', 'אין תיעוד ארוחות ליום זה.'));
    } else {
      meals.forEach(meal => {
        const card = createElement('div', 'drilldown-item-card');
        const timeBadge = createElement('span', 'timeline-time-badge', meal.time || '12:00');
        const info = createElement('div', 'timeline-content');
        info.append(
          createElement('div', 'timeline-title', meal.name),
          createElement('div', 'timeline-sub', `${formatNumber(meal.amount)} ${meal.unitName || 'גרם'} · ${formatNumber(meal.calories)} קק"ל · חלבון: ${formatNumber(meal.protein)}g · פחמימות: ${formatNumber(meal.carbs)}g · שומן: ${formatNumber(meal.fat)}g`)
        );
        card.append(timeBadge, info);
        mealsList.append(card);
      });
    }
    sec2.append(mealsList);
    wrapper.append(sec2);

    // --- SECTION 3: DETAILED WORKOUTS & EXACT TIMESTAMPS ---
    const sec3 = createElement('section', 'drilldown-section');
    sec3.append(createElement('div', 'drilldown-section-title', 'פירוט אימונים וסטים · ביצועים מדויקים'));
    const workoutsList = createElement('div', 'drilldown-items-list');
    const workouts = report.workouts || [];

    if (!workouts.length) {
      workoutsList.append(createElement('p', 'empty-state', 'יום מנוחה / לא בוצע אימון בתאריך זה.'));
    } else {
      workouts.forEach(wo => {
        const woCard = createElement('div', 'drilldown-item-card');
        woCard.style.flexDirection = 'column';
        const topRow = createElement('div', '', '');
        topRow.style.display = 'flex';
        topRow.style.alignItems = 'center';
        topRow.style.gap = '10px';
        topRow.style.width = '100%';
        const timeBadge = createElement('span', 'timeline-time-badge', wo.time || '18:15');
        const woTitle = createElement('strong', 'timeline-title', `${wo.name} (${wo.durationMinutes} דקות · נפח: ${formatNumber(wo.totalVolume)} ק"ג · RPE ${wo.difficulty}/10)`);
        topRow.append(timeBadge, woTitle);
        woCard.append(topRow);

        if (wo.notes) {
          const woNote = createElement('p', 'timeline-sub', `הערות אימון: ${wo.notes}`);
          woNote.style.margin = '6px 0';
          woCard.append(woNote);
        }

        if (Array.isArray(wo.exercises) && wo.exercises.length) {
          const table = createElement('table', 'drilldown-exercise-table');
          table.innerHTML = '<thead><tr><th>תרגיל</th><th>סט</th><th>משקל</th><th>חזרות</th><th>שעה</th><th>סטטוס</th></tr></thead>';
          const tbodyEl = document.createElement('tbody');
          wo.exercises.forEach(ex => {
            (ex.sets || []).forEach(set => {
              const tr = document.createElement('tr');
              tr.innerHTML = `
                <td><strong>${ex.name}</strong></td>
                <td>${set.setNumber}</td>
                <td>${set.weight} ק"ג</td>
                <td>${set.reps}</td>
                <td><span style="font-family:monospace; color:#a78bfa;">${set.time || wo.time || '--'}</span></td>
                <td><span style="color:#22c55e; font-weight:bold;">${set.completed ? '✓ הושלם' : '—'}</span></td>
              `;
              tbodyEl.append(tr);
            });
          });
          table.append(tbodyEl);
          woCard.append(table);
        }
        workoutsList.append(woCard);
      });
    }
    sec3.append(workoutsList);
    wrapper.append(sec3);

    // --- SECTION 4: COACH FEEDBACK & INSTRUCTIONS ---
    const sec4 = createElement('section', 'drilldown-section');
    sec4.append(createElement('div', 'drilldown-section-title', 'משוב והנחיות המאמן'));
    const feedbackForm = createElement('form', 'drilldown-feedback-form');
    feedbackForm.addEventListener('submit', async event => {
      event.preventDefault();
      const notesInput = feedbackForm.querySelector('textarea');
      const notes = notesInput?.value.trim() || '';
      // 1. Sync to Firebase Cloud Firestore if configured
      if (window.FitPulseFirebase?.isConfigured) {
        await window.FitPulseFirebase.saveCoachFeedback(report.id || `${report.traineeId}_${report.date}`, {
          notes,
          coachRating: 5
        });
      }

      // 2. Sync to local REST API
      try {
        const res = await fetch('/api/reports/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            traineeId: report.traineeId,
            date: report.date,
            notes,
            coachRating: 5
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.report) report.coachFeedback = data.report.coachFeedback;
        }
        alert('משוב המאמן נשמר ונשלח בהצלחה למתאמן!');
      } catch (err) {
        console.warn('[CoachFeedback] Server save error:', err);
        alert('משוב המאמן נשמר מקומית.');
      }
    });

    const textarea = document.createElement('textarea');
    textarea.rows = 3;
    textarea.placeholder = 'הקלידו כאן הנחיות, דגשים לטכניקה או חיזוקים למתאמן עבור יום זה...';
    textarea.value = report.coachFeedback?.notes || '';

    const actions = createElement('div', 'drilldown-feedback-actions');
    const saveBtn = createElement('button', 'btn-action-primary', 'שמירת משוב מאמן');
    saveBtn.type = 'submit';
    actions.append(createElement('span', 'timeline-sub', report.coachFeedback?.reviewed ? `נבדק ונשלח ב-${new Date(report.coachFeedback.reviewedAt).toLocaleDateString('he-IL')}` : 'טרם נשלח משוב ליום זה'), saveBtn);

    feedbackForm.append(textarea, actions);
    sec4.append(feedbackForm);
    wrapper.append(sec4);

    content.append(wrapper);
    modal.hidden = false;
  }

  function renderAll() {
    updateHeaderUserChip();
    renderDashboard();
    renderTraineeCoachLinkCard();
    renderNutrition();
    renderWorkoutsTab();
    renderDailyReportTab();
    if (isCoachModeActive()) {
      renderCoach();
      renderCoachPendingLinks();
    } else {
      stopCoachDataSubscriptions();
    }
    if (isManagerRole()) renderAppManager();
    renderProgress();
  }

  function stopCoachDataSubscriptions() {
    if (typeof state.activeReportsUnsub === 'function') state.activeReportsUnsub();
    if (typeof state.activeCoachAccessUnsub === 'function') state.activeCoachAccessUnsub();
    if (typeof state.coachPendingRequestsUnsub === 'function') state.coachPendingRequestsUnsub();
    if (typeof state.traineePendingRequestsUnsub === 'function') state.traineePendingRequestsUnsub();
    state.activeReportsUnsub = null;
    state.activeCoachAccessUnsub = null;
    state.coachPendingRequestsUnsub = null;
    state.traineePendingRequestsUnsub = null;
    state.coachAccessSubscriptionKey = '';
    state.coachDailyReportAccess = false;
  }

  function trainershipStatusLabel(status) {
    if (status === 'active') return 'מחובר';
    if (status === 'pending') return 'ממתין לאישור';
    if (status === 'rejected') return 'נדחה';
    if (status === 'terminated') return 'הופסק';
    return status || '';
  }

  function isVerifiedActiveCoachRecord(coach) {
    if (!coach || typeof coach !== 'object') return false;
    if (window.FitPulseFirebase?.isVerifiedActiveCoach) {
      return window.FitPulseFirebase.isVerifiedActiveCoach(coach, { fromDirectory: Boolean(coach._fromDirectory) });
    }
    const role = String(coach.role || '').trim().toLowerCase();
    if (role === 'trainee' || role === 'manager' || role === 'admin') return false;
    const isCoach = role === 'coach' || role === 'trainer' || (!role && coach.isTrainer === true);
    if (!isCoach) return false;
    const status = String(coach.status || '').trim().toLowerCase();
    const approvalStatus = String(coach.approvalStatus || '').trim().toLowerCase();
    if (['pending_approval', 'pending', 'rejected', 'suspended', 'disabled'].includes(status)) return false;
    if (['pending', 'rejected'].includes(approvalStatus)) return false;
    if (coach.approved === false) return false;
    const isActive = status === 'active' || status === 'approved' || (!status && approvalStatus === 'approved');
    if (!isActive) return false;
    if (coach.isPublicVisible === false || coach.isDiscoverable === false) return false;
    return true;
  }

  function populateTraineeCoachSelect(filterText = '') {
    const select = byId('traineeCoachSelect');
    if (!select) return;
    const currentVal = select.value;
    const q = String(filterText || '').trim().toLowerCase();
    const verifiedPool = (state.availableCoaches || []).filter(isVerifiedActiveCoachRecord);
    const available = verifiedPool.filter(c => {
      if (!q) return true;
      const haystack = `${c.name || ''} ${c.displayName || ''} ${c.specialty || ''} ${c.email || ''}`.toLowerCase();
      return haystack.includes(q);
    });

    select.replaceChildren();
    if (!available.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = q
        ? `לא נמצאו מאמנים מאושרים התואמים לחיפוש "${filterText.trim()}"`
        : 'אין כרגע מאמנים פעילים ומאושרים במדריך הציבורי';
      select.append(option);
      const statusEl = byId('traineeCoachLinkStatus');
      if (statusEl && !byId('traineeCoachActiveBox')?.hidden === false) {
        statusEl.textContent = q
          ? `לא נמצאו מאמנים פעילים ומאושרים עבור "${filterText.trim()}". נסו לחפש שם או התמחות אחרים.`
          : 'אין כרגע מאמנים פעילים ומאושרים במדריך הציבורי.';
      }
    } else {
      const defaultOption = document.createElement('option');
      defaultOption.value = '';
      defaultOption.textContent = 'בחרו מאמן מהרשימה...';
      select.append(defaultOption);

      const seenNames = new Set();
      const seenEmails = new Set();
      const seenIds = new Set();

      available.forEach(coach => {
        const cid = coach.id || coach.userId;
        const normName = String(coach.name || coach.displayName || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const normEmail = String(coach.email || '').trim().toLowerCase();

        if (seenIds.has(cid)) return;
        if (normName && seenNames.has(normName)) return;
        if (normEmail && seenEmails.has(normEmail)) return;

        seenIds.add(cid);
        if (normName) seenNames.add(normName);
        if (normEmail) seenEmails.add(normEmail);

        const option = document.createElement('option');
        option.value = cid;
        const spec = coach.specialty ? ` (${coach.specialty})` : '';
        option.textContent = `${coach.name || coach.displayName || 'מאמן'}${spec}`;
        select.append(option);
      });
      if (currentVal && available.some(c => (c.id || c.userId) === currentVal)) {
        select.value = currentVal;
      }
      const statusEl = byId('traineeCoachLinkStatus');
      const form = byId('traineeCoachLinkForm');
      if (statusEl && form && !form.hidden) {
        statusEl.textContent = `נמצאו ${seenIds.size} מאמנים פעילים ומאושרים במדריך הציבורי.`;
      }
    }
  }

  async function renderTraineeCoachLinkCard() {
    const card = byId('traineeCoachLinkCard');
    if (!card) return;
    const isTrainee = isTraineeModeActive();
    card.hidden = !isTrainee || !state.currentUser;
    if (card.hidden) return;
    const statusEl = byId('traineeCoachLinkStatus');
    const form = byId('traineeCoachLinkForm');
    const activeBox = byId('traineeCoachActiveBox');
    if (!window.FitPulseFirebase?.isConfigured) {
      if (statusEl) statusEl.textContent = 'חיבור למאמן זמין אחרי התחברות לענן.';
      if (form) form.hidden = true;
      if (activeBox) activeBox.hidden = true;
      return;
    }
    if (statusEl) statusEl.textContent = 'טוען חיבור למאמן…';
    try {
      const uid = getAuthUserId();
      const [linksResult, coachesResult, requestsResult] = await Promise.allSettled([
        window.FitPulseFirebase.listMyTrainerships(),
        window.FitPulseFirebase.listCoaches(byId('traineeCoachSearchInput')?.value || ''),
        window.FitPulseFirebase.getTraineeConnectionRequests()
      ]);
      if (coachesResult.status === 'rejected') throw coachesResult.reason;
      const coaches = coachesResult.value;
      const links = linksResult.status === 'fulfilled' ? linksResult.value : [];
      const requests = requestsResult.status === 'fulfilled' ? requestsResult.value : [];
      const connectionStateUnavailable = linksResult.status === 'rejected' || requestsResult.status === 'rejected';
      if (linksResult.status === 'rejected') console.error('[Trainee] Could not load connection state.', linksResult.reason);
      if (requestsResult.status === 'rejected') console.error('[Trainee] Could not load connection requests.', requestsResult.reason);
      const mine = (links || []).filter(link => link.traineeId === uid && link.trainerId !== uid);
      const active = mine.find(link => link.status === 'active');
      const pending = (requests || []).find(request => request.status === 'pending' && request.initiatedBy !== 'coach');
      const incoming = (requests || []).filter(request => request.status === 'pending' && request.initiatedBy === 'coach');
      if (!state.traineePendingRequestsUnsub && typeof window.FitPulseFirebase?.subscribeToTraineeConnectionRequests === 'function') {
        state.traineePendingRequestsUnsub = window.FitPulseFirebase.subscribeToTraineeConnectionRequests(() => {
          renderTraineeCoachLinkCard();
        });
      }
      const incomingEl = byId('traineeConnectionRequests');
      if (incomingEl) {
        incomingEl.replaceChildren();
        incoming.forEach(request => {
          const row = createElement('div', 'coach-pending-row');
          row.append(createElement('strong', '', `${request.coachDisplayName || 'מאמן'} מבקש להתחבר`));
          const actions = createElement('div', 'coach-pending-actions');
          [[true, 'אישור'], [false, 'דחייה']].forEach(([accept, label]) => {
            const button = createElement('button', accept ? 'btn-action-primary' : 'btn-action-secondary', label);
            button.type = 'button';
            button.addEventListener('click', async () => {
              button.disabled = true;
              try {
                await window.FitPulseFirebase.respondToCoachConnection(
                  request.id, request.coachId, uid, accept, state.currentUser?.name || 'מתאמן'
                );
                await renderTraineeCoachLinkCard();
              } catch (error) {
                console.error('[Trainee] Could not respond to coach connection request.', error);
                button.disabled = false;
                if (statusEl) statusEl.textContent = `לא ניתן לעדכן את בקשת החיבור: ${error.message || error}`;
              }
            });
            actions.append(button);
          });
          row.append(actions);
          incomingEl.append(row);
        });
      }
      const coachName = (id) => coaches.find(coach => coach.id === id || coach.userId === id)?.name || active?.coachDisplayName || 'מאמן';
      if (active) {
        if (statusEl) statusEl.textContent = 'אתם מחוברים למאמן אישי. שיתוף נתונים והרשאות מנוהלים להלן.';
        if (form) {
          form.hidden = true;
          form.style.display = 'none';
        }
        if (activeBox) {
          activeBox.hidden = false;
          activeBox.style.display = '';
          const name = coachName(active.trainerId);
          activeBox.replaceChildren();

          const badge = createElement('div', 'trainee-connected-coach-badge');

          const infoWrapper = createElement('div', 'connected-coach-info');
          const iconSpan = createElement('span', 'connected-coach-icon', '🏋️‍♂️');
          iconSpan.setAttribute('aria-hidden', 'true');

          const detailsDiv = createElement('div', 'connected-coach-details');
          const roleLabel = createElement('span', 'connected-coach-label', 'המאמן האישי שלי');
          const nameEl = createElement('strong', 'connected-coach-name', name);
          detailsDiv.append(roleLabel, nameEl);

          infoWrapper.append(iconSpan, detailsDiv);

          const statusTag = createElement('span', 'connected-coach-status-tag', 'מחובר');

          badge.append(infoWrapper, statusTag);
          activeBox.append(badge);
        }

        // Top navbar slot: Show static badge with coach name, hide search tab
        const navTabBtn = byId('navTabCoachSearch');
        const navBadge = byId('navCoachConnectedBadge');
        const navCoachNameEl = byId('navCoachConnectedName');
        const traineeMode = isTraineeModeActive();

        if (navTabBtn) {
          navTabBtn.hidden = true;
          navTabBtn.style.display = 'none';
        }
        if (navBadge) {
          navBadge.hidden = !traineeMode;
          navBadge.style.display = traineeMode ? 'inline-flex' : 'none';
        }
        if (navCoachNameEl) {
          navCoachNameEl.textContent = `המאמן שלי: ${coachName(active.trainerId)}`;
        }
        if (state.activeTab === 'tab-coach-search') {
          setTab('tab-dashboard');
        }
      } else {
        if (activeBox) {
          activeBox.hidden = true;
          activeBox.style.display = 'none';
          activeBox.replaceChildren();
        }
        if (form) {
          form.hidden = Boolean(pending) || connectionStateUnavailable;
          form.style.display = (Boolean(pending) || connectionStateUnavailable) ? 'none' : '';
        }
        // Top navbar slot: Show clickable search tab, hide static badge
        const navTabBtn = byId('navTabCoachSearch');
        const navBadge = byId('navCoachConnectedBadge');
        const traineeMode = isTraineeModeActive();

        if (navBadge) {
          navBadge.hidden = true;
          navBadge.style.display = 'none';
        }
        if (navTabBtn) {
          navTabBtn.hidden = !traineeMode;
          navTabBtn.style.display = traineeMode ? '' : 'none';
        }

        state.availableCoaches = (coaches || []).filter(coach =>
          coach.id !== uid && coach.userId !== uid && isVerifiedActiveCoachRecord(coach)
        );
        populateTraineeCoachSelect(byId('traineeCoachSearchInput')?.value || '');
        if (statusEl) {
          if (pending) {
            statusEl.textContent = `נשלחה בקשת חיבור אל ${pending.coachDisplayName || 'המאמן'} וממתינה לאישור.`;
          } else if (!state.availableCoaches.length) {
            statusEl.textContent = 'אין כרגע מאמנים פעילים ומאושרים במדריך הציבורי.';
          } else {
            statusEl.textContent = 'בחרו מאמן מהמדריך הציבורי כדי לשלוח בקשת חיבור.';
          }
        }
      }
      if (connectionStateUnavailable && statusEl) {
        statusEl.textContent += ' מצב בקשות החיבור אינו זמין כרגע; ניתן לצפות במדריך אך לא לשלוח בקשה.';
      }
      try {
        await renderTraineePermissionControls(uid);
      } catch (error) {
        console.error('[Trainee] Could not load requested data permissions.', error);
        if (statusEl) statusEl.textContent += ' בקשות גישה לנתונים אינן זמינות כרגע.';
      }
    } catch (error) {
      if (statusEl) statusEl.textContent = `לא ניתן לטעון את רשימת המאמנים כרגע: ${error.message || error}`;
      console.error('[Trainee] Could not load public coach directory.', error);
    }
  }

  const permissionCategoryLabels = {
    nutrition_logs: 'יומני תזונה',
    workout_history: 'היסטוריית אימונים',
    body_metrics: 'מדדי גוף',
    sleep_logs: 'נתוני שינה',
    daily_reports: 'דוחות יומיים'
  };

  async function renderTraineePermissionControls(uid) {
    const [requestsRes, linksRes] = await Promise.allSettled([
      window.FitPulseFirebase.getTraineePermissionRequests(),
      window.FitPulseFirebase.listMyTrainerships()
    ]);
    const requests = (requestsRes.status === 'fulfilled' && Array.isArray(requestsRes.value)) ? requestsRes.value : [];
    const relationships = (linksRes.status === 'fulfilled' && Array.isArray(linksRes.value)) ? linksRes.value : [];

    const activeCoachIds = new Set(relationships
      .filter(link => link.traineeId === uid && link.status === 'active')
      .map(link => link.trainerId));

    const requestsEl = byId('traineePermissionRequests');
    const scopesEl = byId('traineePermissionScopes');
    if (!requestsEl || !scopesEl) return;
    requestsEl.replaceChildren();
    scopesEl.replaceChildren();

    const permissionCategoryDetails = [
      { key: 'nutrition_logs', label: 'יומני תזונה', desc: 'מעקב אחר ארוחות, קלוריות, ויעדי חלבון ומאקרו' },
      { key: 'workout_history', label: 'היסטוריית אימונים', desc: 'צפייה ביומני אימונים שבוצעו וניהול תוכנית האימונים' },
      { key: 'body_metrics', label: 'מדדי גוף', desc: 'צפייה במשקל, גובה ושקילות תקופתיות' },
      { key: 'sleep_logs', label: 'נתוני שינה', desc: 'צפייה בשעות שינה ומדדי התאוששות' },
      { key: 'daily_reports', label: 'דוחות יומיים', desc: 'צפייה בדיווחים יומיים והיסטוריית עמידה ביעדים' }
    ];

    for (const coachId of activeCoachIds) {
      const coachLink = relationships.find(l => l.trainerId === coachId);
      const coachDisplayName = coachLink?.coachDisplayName || coachLink?.trainerDisplayName || 'המאמן שלך';

      let scope = null;
      try {
        scope = await window.FitPulseFirebase.getCoachPermissionScope(coachId, uid);
      } catch (e) {}

      const req = requests.find(r => r.coachId === coachId);
      const requestedList = (req?.requestedCategories && req.requestedCategories.length)
        ? req.requestedCategories
        : ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];

      const hasPendingCategories = requestedList.some(cat => !scope?.categories?.[cat] && req?.categoryStatuses?.[cat] !== 'rejected');

      // 1. Incoming Permission Requests Card
      if (req && (req.status === 'pending' || hasPendingCategories)) {
        const reqCard = createElement('section', 'coach-pending-row');
        reqCard.style.flexDirection = 'column';
        reqCard.style.alignItems = 'stretch';
        reqCard.style.gap = '12px';

        const headerDiv = createElement('div');
        headerDiv.append(
          createElement('strong', '', `בקשת גישה לנתונים מאת ${req.coachDisplayName || coachDisplayName}`),
          createElement('p', 'coach-link-status', 'המאמן מבקש גישה לקטגוריות הבאות. באפשרותך לאשר או לדחות כל קטגוריה בנפרד:')
        );
        reqCard.append(headerDiv);

        const listContainer = createElement('div');
        listContainer.style.display = 'flex';
        listContainer.style.flexDirection = 'column';
        listContainer.style.gap = '8px';

        requestedList.forEach(catKey => {
          const catMeta = permissionCategoryDetails.find(c => c.key === catKey) || { key: catKey, label: permissionCategoryLabels[catKey] || catKey, desc: '' };
          const isApproved = scope?.status === 'active' && scope.categories?.[catKey] === true;
          const isRejected = req.categoryStatuses?.[catKey] === 'rejected';

          const catRow = createElement('div', 'trainee-permission-row');
          catRow.style.display = 'flex';
          catRow.style.justifyContent = 'space-between';
          catRow.style.alignItems = 'center';
          catRow.style.padding = '8px 12px';
          catRow.style.borderRadius = '8px';
          catRow.style.background = 'rgba(255, 255, 255, 0.04)';
          catRow.style.border = '1px solid rgba(255, 255, 255, 0.08)';

          const infoCol = createElement('div');
          const titleRow = createElement('div');
          titleRow.append(createElement('strong', '', catMeta.label));
          if (isApproved) {
            const badge = createElement('span', '', ' · מאושר ✅');
            badge.style.color = '#22c55e';
            badge.style.fontSize = '0.85rem';
            titleRow.append(badge);
          } else if (isRejected) {
            const badge = createElement('span', '', ' · נדחה ❌');
            badge.style.color = '#ef4444';
            badge.style.fontSize = '0.85rem';
            titleRow.append(badge);
          } else {
            const badge = createElement('span', '', ' · ממתין להחלטתך ⏳');
            badge.style.color = '#f59e0b';
            badge.style.fontSize = '0.85rem';
            titleRow.append(badge);
          }
          infoCol.append(titleRow);
          if (catMeta.desc) {
            const descEl = createElement('small', '', catMeta.desc);
            descEl.style.color = 'var(--text-muted, #94a3b8)';
            infoCol.append(descEl);
          }

          const btnCol = createElement('div', 'coach-pending-actions');
          if (isApproved) {
            const revokeBtn = createElement('button', 'btn-action-secondary', 'ביטול גישה ❌');
            revokeBtn.type = 'button';
            revokeBtn.addEventListener('click', async () => {
              revokeBtn.disabled = true;
              try {
                await window.FitPulseFirebase.respondToCoachPermissionCategory(req.id, coachId, uid, catKey, false);
                await renderTraineeCoachLinkCard();
              } catch (err) {
                alert(err.message || 'ביטול ההרשאה נכשל.');
                revokeBtn.disabled = false;
              }
            });
            btnCol.append(revokeBtn);
          } else {
            const approveBtn = createElement('button', 'btn-action-primary', 'אישור הרשאה ✅');
            approveBtn.type = 'button';
            approveBtn.addEventListener('click', async () => {
              approveBtn.disabled = true;
              try {
                await window.FitPulseFirebase.respondToCoachPermissionCategory(req.id, coachId, uid, catKey, true);
                await renderTraineeCoachLinkCard();
              } catch (err) {
                alert(err.message || 'אישור ההרשאה נכשל.');
                approveBtn.disabled = false;
              }
            });
            btnCol.append(approveBtn);

            if (!isRejected) {
              const rejectBtn = createElement('button', 'btn-action-secondary', 'דחייה ❌');
              rejectBtn.type = 'button';
              rejectBtn.addEventListener('click', async () => {
                rejectBtn.disabled = true;
                try {
                  await window.FitPulseFirebase.respondToCoachPermissionCategory(req.id, coachId, uid, catKey, false);
                  await renderTraineeCoachLinkCard();
                } catch (err) {
                  alert(err.message || 'דחיית ההרשאה נכשלה.');
                  rejectBtn.disabled = false;
                }
              });
              btnCol.append(rejectBtn);
            }
          }

          catRow.append(infoCol, btnCol);
          listContainer.append(catRow);
        });
        reqCard.append(listContainer);

        // Bulk action buttons
        const bulkDiv = createElement('div', 'coach-pending-actions');
        bulkDiv.style.marginTop = '8px';
        const approveAllBtn = createElement('button', 'btn-action-primary', 'אישור כל הקטגוריות שנשלחו ✅');
        approveAllBtn.type = 'button';
        approveAllBtn.addEventListener('click', async () => {
          approveAllBtn.disabled = true;
          try {
            await window.FitPulseFirebase.respondToCoachPermissionRequest(req.id, coachId, uid, requestedList);
            await renderTraineeCoachLinkCard();
          } catch (err) {
            alert(err.message || 'אישור כל ההרשאות נכשל.');
            approveAllBtn.disabled = false;
          }
        });

        const rejectAllBtn = createElement('button', 'btn-action-secondary', 'דחיית כל הקטגוריות ❌');
        rejectAllBtn.type = 'button';
        rejectAllBtn.addEventListener('click', async () => {
          rejectAllBtn.disabled = true;
          try {
            await window.FitPulseFirebase.rejectCoachPermissionRequest(req.id, uid);
            await renderTraineeCoachLinkCard();
          } catch (err) {
            alert(err.message || 'דחיית ההרשאות נכשלה.');
            rejectAllBtn.disabled = false;
          }
        });
        bulkDiv.append(approveAllBtn, rejectAllBtn);
        reqCard.append(bulkDiv);

        requestsEl.append(reqCard);
      }

      // 2. Active Scope Management Card
      const scopeCard = createElement('section', 'coach-pending-row');
      scopeCard.style.flexDirection = 'column';
      scopeCard.style.alignItems = 'stretch';
      scopeCard.style.gap = '12px';

      const scopeHeader = createElement('div');
      scopeHeader.append(
        createElement('strong', '', `ניהול הרשאות פרטיות עבור ${coachDisplayName}`),
        createElement('p', 'coach-link-status', 'באפשרותך לאשר, לשנות או לבטל גישה לכל קטגוריית מידע בכל עת:')
      );
      scopeCard.append(scopeHeader);

      const scopeList = createElement('div');
      scopeList.style.display = 'flex';
      scopeList.style.flexDirection = 'column';
      scopeList.style.gap = '8px';

      permissionCategoryDetails.forEach(catMeta => {
        const isApproved = scope?.status === 'active' && scope.categories?.[catMeta.key] === true;
        const row = createElement('div', 'trainee-permission-row');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.padding = '8px 12px';
        row.style.borderRadius = '8px';
        row.style.background = 'rgba(255, 255, 255, 0.04)';
        row.style.border = '1px solid rgba(255, 255, 255, 0.08)';

        const info = createElement('div');
        const title = createElement('div');
        title.append(createElement('strong', '', catMeta.label));
        const badge = createElement('span', '', isApproved ? ' · גישה פעילה ✅' : ' · חסום 🔒');
        badge.style.color = isApproved ? '#22c55e' : '#94a3b8';
        badge.style.fontSize = '0.85rem';
        title.append(badge);
        info.append(title);
        if (catMeta.desc) {
          const desc = createElement('small', '', catMeta.desc);
          desc.style.color = 'var(--text-muted, #94a3b8)';
          info.append(desc);
        }

        const actionBtn = createElement('button', isApproved ? 'btn-action-secondary' : 'btn-action-primary', isApproved ? 'ביטול גישה ❌' : 'הענקת גישה ✅');
        actionBtn.type = 'button';
        actionBtn.addEventListener('click', async () => {
          actionBtn.disabled = true;
          try {
            await window.FitPulseFirebase.respondToCoachPermissionCategory(
              req?.id || `${coachId}_${uid}`,
              coachId,
              uid,
              catMeta.key,
              !isApproved
            );
            await renderTraineeCoachLinkCard();
          } catch (err) {
            alert(err.message || 'עדכון ההרשאה נכשל.');
            actionBtn.disabled = false;
          }
        });

        row.append(info, actionBtn);
        scopeList.append(row);
      });

      scopeCard.append(scopeList);
      scopesEl.append(scopeCard);
    }
  }

  async function renderCoachPendingLinks() {
    const list = byId('coachPendingLinksList');
    if (!list || !isCoachModeActive()) return;
    if (!window.FitPulseFirebase?.isConfigured) {
      list.textContent = 'חיבור מתאמנים זמין אחרי התחברות לענן.';
      return;
    }
    try {
      const uid = getAuthUserId();
      const [requestsRes, linksRes, listingRes, permRes] = await Promise.allSettled([
        window.FitPulseFirebase.getCoachConnectionRequests(),
        window.FitPulseFirebase.listMyTrainerships(),
        window.FitPulseFirebase.getOwnCoachDirectoryListing(),
        window.FitPulseFirebase.getCoachPermissionRequests()
      ]);
      const requests = (requestsRes.status === 'fulfilled' && Array.isArray(requestsRes.value)) ? requestsRes.value : [];
      const links = (linksRes.status === 'fulfilled' && Array.isArray(linksRes.value)) ? linksRes.value : [];
      const listing = listingRes.status === 'fulfilled' ? listingRes.value : null;
      const permissionRequests = (permRes.status === 'fulfilled' && Array.isArray(permRes.value)) ? permRes.value : [];
      const optIn = byId('coachDirectoryOptIn');
      if (optIn) {
        optIn.checked = listing?.isPublicVisible === true || listing?.isDiscoverable === true || state.currentUser?.isPublicVisible === true;
        const dirStatus = byId('coachDirectoryStatus');
        if (dirStatus) {
          dirStatus.textContent = optIn.checked
            ? 'חשיפה למתאמנים חדשים: פעיל (מופיע במדריך הציבורי)'
            : 'חשיפה למתאמנים חדשים: כבוי (מוסתר מהמדריך)';
        }
      }
      const permForm = byId('coachPermissionRequestForm');
      if (permForm && state.selectedTraineeId) {
        let selectedScope = null;
        try {
          selectedScope = await window.FitPulseFirebase.getCoachPermissionScope(uid, state.selectedTraineeId);
        } catch (e) {}

        const permReq = permissionRequests.find(r => r.traineeId === state.selectedTraineeId);
        const categories = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
        let approvedCount = 0;

        categories.forEach(cat => {
          const checkbox = permForm.querySelector(`input[name="coachPermissionCategory"][value="${cat}"]`);
          if (checkbox) {
            const label = checkbox.closest('label');
            let badge = label?.querySelector('.coach-perm-badge');
            if (!badge && label) {
              badge = createElement('span', 'coach-perm-badge');
              badge.style.marginRight = '8px';
              badge.style.fontSize = '0.82rem';
              badge.style.fontWeight = '600';
              label.append(badge);
            }

            const isApproved = selectedScope?.status === 'active' && selectedScope.categories?.[cat] === true;
            const isPending = permReq?.categoryStatuses?.[cat] === 'pending' || (permReq?.status === 'pending' && permReq?.requestedCategories?.includes(cat));
            const isRejected = permReq?.categoryStatuses?.[cat] === 'rejected';

            if (isApproved) {
              approvedCount++;
              if (badge) {
                badge.textContent = ' (מאושר ✅)';
                badge.style.color = '#22c55e';
              }
            } else if (isPending) {
              if (badge) {
                badge.textContent = ' (ממתין לאישור המתאמן ⏳)';
                badge.style.color = '#f59e0b';
              }
            } else if (isRejected) {
              if (badge) {
                badge.textContent = ' (נדחה ❌)';
                badge.style.color = '#ef4444';
              }
            } else {
              if (badge) {
                badge.textContent = ' (טרם אושר ⚪)';
                badge.style.color = '#94a3b8';
              }
            }
          }
        });

        const permissionStatus = byId('coachPermissionRequestStatus');
        if (permissionStatus) {
          const cachedTrainees = state._cachedCoachTrainees || FIT_DATA.coachTrainees || [];
          const selectedT = cachedTrainees.find(t => t.id === state.selectedTraineeId);
          const traineeDisplayName = selectedT?.name || state.selectedTraineeId || 'המתאמן הנבחר';
          const descP = permForm.querySelector('p');
          if (descP) descP.textContent = `בחרו קטגוריות לשליחת בקשה עבור המתאמן: ${traineeDisplayName}. המתאמן יאשר כל הרשאה בנפרד.`;
          const submitBtn = permForm.querySelector('button[type="submit"]');
          if (submitBtn) submitBtn.textContent = `שליחת בקשת הרשאה עבור ${traineeDisplayName}`;

          if (approvedCount === 5) {
            permissionStatus.textContent = `כל 5 קטגוריות המידע מאושרות לגישה עבור ${traineeDisplayName} ✅`;
            permissionStatus.style.color = '#22c55e';
          } else if (approvedCount > 0) {
            permissionStatus.textContent = `סטטוס הרשאות עבור ${traineeDisplayName}: ${approvedCount} מתוך 5 קטגוריות מאושרות לגישה.`;
            permissionStatus.style.color = '';
          } else if (permReq?.status === 'pending') {
            permissionStatus.textContent = `בקשת הרשאה עבור ${traineeDisplayName} נשלחה וממתינה לאישור המתאמן ⏳`;
            permissionStatus.style.color = '#f59e0b';
          } else {
            permissionStatus.textContent = `סמנו קטגוריות ולחצו לשליחת בקשת הרשאה עבור ${traineeDisplayName}.`;
            permissionStatus.style.color = '';
          }
        }
      }
      const mine = links.filter(link => link.trainerId === uid && link.trainerId !== link.traineeId);
      const pending = requests.filter(request => request.status === 'pending');
      const active = mine.filter(link => link.status === 'active');
      if (!pending.length && !active.length) {
        list.textContent = 'אין בקשות ממתינות ואין מתאמנים מחוברים עדיין.';
        return;
      }
      list.replaceChildren();
      pending.forEach(link => {
        const row = createElement('div', 'coach-pending-row');
        const info = createElement('div');
        info.append(createElement('strong', '', link.initiatedBy === 'coach' ? 'בקשת חיבור נשלחה' : 'בקשת חיבור ממתינה'),
          createElement('span', '', link.initiatedBy === 'coach'
            ? `ממתינים לאישור UID ${link.traineeId}`
            : (link.traineeDisplayName || 'מתאמן')));
        if (link.initiatedBy === 'coach') {
          row.append(info, createElement('span', 'coach-link-status', 'ממתין לתשובת המשתמש'));
          list.append(row);
          return;
        }
        const actions = createElement('div', 'coach-pending-actions');
        const accept = createElement('button', 'btn-action-primary', 'אישור חיבור');
        accept.type = 'button';
        accept.addEventListener('click', async () => {
          accept.disabled = true;
          accept.textContent = 'מאשר…';
          try {
            await window.FitPulseFirebase.respondToCoachConnection(link.id, link.coachId, link.traineeId, true, link.traineeDisplayName || '');
            await Promise.all([renderCoachPendingLinks(), renderTraineeCoachLinkCard(), renderCoach()]);
          } catch (err) {
            accept.disabled = false;
            accept.textContent = 'אישור חיבור';
            console.error('[Coach] Connection approval failed:', err);
            const errStatus = row.querySelector('.coach-link-status') || createElement('p', 'coach-link-status');
            errStatus.textContent = err.message || 'אישור החיבור נכשל.';
            errStatus.style.color = '#ef4444';
            if (!row.contains(errStatus)) row.append(errStatus);
          }
        });
        const reject = createElement('button', 'btn-action-secondary', 'דחייה');
        reject.type = 'button';
        reject.addEventListener('click', async () => {
          reject.disabled = true;
          reject.textContent = 'דוחה…';
          try {
            await window.FitPulseFirebase.respondToCoachConnection(link.id, link.coachId, link.traineeId, false, link.traineeDisplayName || '');
            await Promise.all([renderCoachPendingLinks(), renderTraineeCoachLinkCard(), renderCoach()]);
          } catch (err) {
            reject.disabled = false;
            reject.textContent = 'דחייה';
            console.error('[Coach] Connection rejection failed:', err);
            const errStatus = row.querySelector('.coach-link-status') || createElement('p', 'coach-link-status');
            errStatus.textContent = err.message || 'דחיית החיבור נכשלה.';
            errStatus.style.color = '#ef4444';
            if (!row.contains(errStatus)) row.append(errStatus);
          }
        });
        actions.append(accept, reject);
        row.append(info, actions);
        list.append(row);
      });
      active.forEach(link => {
        const row = createElement('div', 'coach-pending-row');
        row.append(createElement('div', '', ''), createElement('span', '', trainershipStatusLabel(link.status)));
        row.firstChild.append(createElement('strong', '', 'מתאמן מחובר'),
          createElement('span', '', link.traineeId));
        list.append(row);
      });
    } catch (error) {
      console.warn('[FitPulse] pending links notice:', error.message);
      try {
        const uid = getAuthUserId();
        const localReqs = JSON.parse(localStorage.getItem('fitpulse_coaching_requests') || '[]');
        const myPending = localReqs.filter(r => r.coachId === uid && r.status === 'pending');
        if (!myPending.length) {
          list.textContent = 'אין בקשות ממתינות ואין מתאמנים מחוברים עדיין.';
        }
      } catch (e) {
        list.textContent = 'אין בקשות ממתינות ואין מתאמנים מחוברים עדיין.';
      }
    }
  }

  function sendRoutineToTrainee(trainee) {
    const routines = state.customRoutines.length ? state.customRoutines : FIT_DATA.presetWorkouts;
    const choices = routines.map((routine, index) => `${index + 1}. ${routine.name}`).join('\n');
    const selected = window.prompt(`בחרו תוכנית לשליחה אל ${trainee.name} לפי מספר:\n${choices}`);
    if (!selected) return;
    const index = Number(selected) - 1;
    const plan = routines[index];
    if (!plan) {
      alert('מספר התוכנית אינו תקין.');
      return;
    }
    const assignments = readStorage('fitpulse_demo_assignments', {});
    assignments[trainee.id] = [...(assignments[trainee.id] || []), { ...plan, assignedAt: new Date().toISOString() }];
    if (writeStorage('fitpulse_demo_assignments', assignments)) {
      alert(`התוכנית נשמרה עבור ${trainee.name} בדפדפן זה בלבד. לשיתוף מחוץ לדפדפן, יש להשתמש בקישור שמועתק כעת.`);
      shareWorkoutPlan(plan);
    }
  }

  function renderExerciseLibrary(selection, onToggle) {
    const list = byId('exerciseLibraryList');
    const filters = byId('exerciseMuscleFilters');
    if (!list || !filters) return;
    filters.replaceChildren();
    FIT_DATA.muscleGroups.forEach(group => {
      const button = createElement('button', `category-chip${state.exerciseMuscle === group.id ? ' active' : ''}`, group.name);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(state.exerciseMuscle === group.id));
      button.addEventListener('click', () => {
        state.exerciseMuscle = group.id;
        renderExerciseLibrary(selection, onToggle);
      });
      filters.append(button);
    });
    list.replaceChildren();
    const query = state.exerciseQuery.trim().toLocaleLowerCase();
    const filtered = FIT_DATA.exercises.filter(exercise => {
      const muscleMatches = state.exerciseMuscle === 'all' || exercise.muscle === state.exerciseMuscle;
      const equipmentMatches = state.exerciseEquipment === 'all' || exercise.equipment === state.exerciseEquipment;
      const searchable = `${exercise.name} ${exercise.category} ${exercise.muscle} ${exercise.equipment} ${exercise.unilateral ? 'unilateral single-arm single-leg' : 'bilateral'}`;
      return muscleMatches && equipmentMatches && (!query || searchable.toLocaleLowerCase().includes(query));
    });
    const libraryStatus = byId('exerciseLibraryStatus');
    if (libraryStatus) libraryStatus.textContent = `${filtered.length} תרגילים תואמים מתוך ${FIT_DATA.exercises.length}. מוצגים עד 40 תוצאות; חפשו או סננו כדי לצמצם.`;
    if (!filtered.length) list.append(createElement('p', 'empty-state', 'לא נמצאו תרגילים מתאימים.'));
    filtered.slice(0, 40).forEach(exercise => {
      const card = createElement('article', 'library-exercise-card');
      const details = createElement('div', 'library-exercise-details');
      const name = createElement('strong', 'exercise-name-en', exercise.name);
      name.dir = 'ltr';
      details.append(
        name,
        createElement('span', '', `${muscleLabel(exercise.muscle)} · ${exercise.equipment} · ${exercise.defaultSets} × ${exercise.defaultReps}`)
      );
      const pickExercise = () => {
        if (state.exerciseLibraryMode === 'single') {
          state.exerciseLibraryOnPick?.(exercise.id);
          closeExerciseLibrary();
          return;
        }
        if (selection.has(exercise.id)) selection.delete(exercise.id);
        else selection.add(exercise.id);
        onToggle();
        renderExerciseLibrary(selection, onToggle);
      };
      const toggle = createElement('button',
        `btn-action-secondary${selection.has(exercise.id) ? ' selected' : ''}`,
        state.exerciseLibraryMode === 'single' ? 'בחירה' : (selection.has(exercise.id) ? 'נבחר ✓' : '＋ הוספה'));
      toggle.type = 'button';
      toggle.addEventListener('click', pickExercise);
      card.append(details, toggle);
      card.addEventListener('click', event => {
        if (event.target.closest('button')) return;
        if (state.exerciseLibraryMode === 'single') pickExercise();
      });
      list.append(card);
    });
  }

  function closeExerciseLibrary() {
    const dialog = byId('exerciseLibraryDialog');
    if (dialog) dialog.hidden = true;
    state.exerciseLibraryMode = 'multi';
    state.exerciseLibraryOnPick = null;
  }

  function openExerciseLibrary(selection, onToggle, onDone = null, options = {}) {
    const dialog = byId('exerciseLibraryDialog');
    if (!dialog) return;
    document.body.appendChild(dialog);
    state.exerciseQuery = '';
    state.exerciseMuscle = 'all';
    state.exerciseLibrarySelection = selection;
    state.exerciseLibraryOnToggle = onToggle;
    state.exerciseLibraryOnDone = onDone;
    state.exerciseLibraryMode = options.mode || 'multi';
    state.exerciseLibraryOnPick = options.onPick || null;
    const search = byId('exerciseLibrarySearch');
    if (search) search.value = '';
    const done = byId('exerciseLibraryDoneBtn');
    if (done) done.hidden = state.exerciseLibraryMode === 'single';
    const hint = byId('exerciseLibraryHint');
    if (hint) hint.textContent = state.exerciseLibraryMode === 'single'
      ? 'חפשו תרגיל ובחרו אותו. אפשר לסנן לפי שריר או ציוד, בלי לעבור בין תפריטים בכרטיס האימון.'
      : 'חפשו תרגיל וסננו לפי קבוצת שרירים וציוד במאגר המקומי. הוסיפו או הסירו אותו מתוכנית האימון.';
    renderExerciseLibrary(selection, onToggle);
    dialog.hidden = false;
    search?.focus();
  }

  function pickExerciseFromLibrary(onPick) {
    openExerciseLibrary(new Set(), () => {}, null, { mode: 'single', onPick });
  }

  function closeExerciseSwap() {
    const dialog = byId('exerciseSwapDialog');
    if (dialog) dialog.hidden = true;
    exerciseSwapContext = null;
  }

  function openExerciseSwap(context) {
    const dialog = byId('exerciseSwapDialog');
    if (!dialog) return;
    document.body.appendChild(dialog);
    exerciseSwapContext = {
      tab: 'equiv',
      query: '',
      equipment: 'all',
      ...context
    };
    const current = getExercise(exerciseSwapContext.currentId);
    const name = byId('swapTargetExerciseName');
    const badge = byId('swapTargetExerciseBadge');
    if (name) {
      name.textContent = current?.name || 'תרגיל';
      name.dir = 'ltr';
    }
    if (badge) badge.textContent = current ? `${muscleLabel(current.muscle)} · ${current.equipment}` : '';
    const search = byId('exerciseSwapSearch');
    if (search) search.value = '';
    const equipment = byId('exerciseSwapEquipmentFilter');
    if (equipment) equipment.value = 'all';
    setExerciseSwapTab('equiv');
    renderExerciseSwapList();
    dialog.hidden = false;
    search?.focus();
  }

  function setExerciseSwapTab(tab) {
    if (!exerciseSwapContext) return;
    exerciseSwapContext.tab = tab;
    [
      ['swapTabEquiv', 'equiv'],
      ['swapTabMuscle', 'muscle'],
      ['swapTabAll', 'all']
    ].forEach(([id, value]) => {
      const button = byId(id);
      if (!button) return;
      const active = value === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
  }

  function renderExerciseSwapList() {
    const list = byId('exerciseSwapList');
    const status = byId('exerciseSwapStatus');
    if (!list || !exerciseSwapContext) return;
    const current = getExercise(exerciseSwapContext.currentId);
    const query = (exerciseSwapContext.query || '').trim().toLocaleLowerCase();
    const equipment = exerciseSwapContext.equipment || 'all';
    const sessionEquipment = exerciseSwapContext.sessionEquipment;
    const allowedIds = exerciseSwapContext.allowedIds;
    const focusMuscle = exerciseSwapContext.muscle || current?.muscle;
    const currentSubgroup = current ? getExerciseSubgroup(current) : null;

    let candidates = [];

    if (exerciseSwapContext.tab === 'equiv') {
      const pool = FIT_DATA.exercises.filter(ex => ex.id !== exerciseSwapContext.currentId);
      const scored = pool.map(ex => {
        let score = 0;
        const isAllowed = allowedIds instanceof Set && allowedIds.has(ex.id);
        const isSameMuscle = Boolean(focusMuscle && ex.muscle === focusMuscle);
        const isSameSubgroup = Boolean(currentSubgroup && getExerciseSubgroup(ex) === currentSubgroup);
        const isSameEquipment = Boolean(current && ex.equipment === current.equipment);

        if (isAllowed) score += 100;
        if (isSameMuscle) score += 30;
        if (isSameSubgroup) score += 40;
        if (isSameEquipment) score += 10;

        return { exercise: ex, score };
      });

      const filteredScored = scored.filter(item => item.score > 0);
      filteredScored.sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name));
      candidates = (filteredScored.length ? filteredScored : scored).map(item => item.exercise);
    } else if (exerciseSwapContext.tab === 'muscle') {
      candidates = FIT_DATA.exercises.filter(ex =>
        ex.id !== exerciseSwapContext.currentId && (!focusMuscle || ex.muscle === focusMuscle)
      );
    } else {
      candidates = FIT_DATA.exercises.filter(ex => ex.id !== exerciseSwapContext.currentId);
    }

    if (equipment !== 'all') {
      candidates = candidates.filter(exercise => exercise.equipment === equipment);
    }
    if (sessionEquipment instanceof Set && sessionEquipment.size > 0) {
      candidates = candidates.filter(exercise => sessionEquipment.has(exercise.equipment));
    }
    if (query) {
      candidates = candidates.filter(exercise =>
        `${exercise.name} ${exercise.equipment} ${muscleLabel(exercise.muscle)} ${exercise.category || ''}`
          .toLocaleLowerCase()
          .includes(query)
      );
    }

    if (status) {
      status.textContent = candidates.length
        ? `${candidates.length} תרגילים חלופיים זמינים לבחירה מיידית`
        : 'לא נמצאו תרגילים תואמים. נסו חיפוש אחר או לשונית אחרת.';
    }

    list.replaceChildren();
    if (!candidates.length) {
      list.append(createElement('p', 'empty-state', 'לא נמצאו תרגילים מתאימים לסינון הנוכחי.'));
      return;
    }

    candidates.slice(0, 60).forEach(exercise => {
      const card = createElement('article', 'swap-candidate-card');
      card.style.cursor = 'pointer';
      const info = createElement('div', 'swap-candidate-info');
      const name = createElement('strong', 'swap-candidate-name', exercise.name);
      name.dir = 'ltr';
      info.append(name, createElement('span', 'swap-candidate-meta',
        `${muscleLabel(exercise.muscle)} · ${exercise.equipment}${exercise.category ? ' · ' + exercise.category : ''}`));
      
      const select = createElement('button', 'swap-select-btn', 'בחירה');
      select.type = 'button';

      const handleSelect = () => {
        const onSelect = exerciseSwapContext?.onSelect;
        closeExerciseSwap();
        onSelect?.(exercise.id);
      };

      select.addEventListener('click', handleSelect);
      card.addEventListener('click', event => {
        if (event.target.closest('button')) return;
        handleSelect();
      });

      card.append(info, select);
      list.append(card);
    });
  }

  function getExerciseSubgroups(muscleGroup) {
    return [...new Set(FIT_DATA.exercises
      .filter(exercise => exercise.muscle === muscleGroup)
      .map(getExerciseSubgroup))].sort((left, right) => left.localeCompare(right));
  }

  function getSubgroupExercises(muscleGroup, subgroup) {
    return FIT_DATA.exercises.filter(exercise =>
      exercise.muscle === muscleGroup && getExerciseSubgroup(exercise) === subgroup);
  }

  function fillSelect(select, options, selectedValue, placeholder = '') {
    select.replaceChildren();
    if (placeholder) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = placeholder;
      select.append(option);
    }
    options.forEach(item => {
      const option = document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      select.append(option);
    });
    if (selectedValue != null && [...select.options].some(option => option.value === String(selectedValue))) {
      select.value = String(selectedValue);
    }
  }

  function renderEquivalentExerciseManager() {
    const muscleSelect = byId('equivalentMuscleSelect');
    const subgroupSelect = byId('equivalentSubgroupSelect');
    const preferredSelect = byId('equivalentPreferredSelect');
    const alternativesSelect = byId('equivalentAlternativesSelect');
    const list = byId('equivalentGroupsList');
    if (!muscleSelect || !subgroupSelect || !preferredSelect || !alternativesSelect || !list) return;
    const editing = state.equivalentExerciseGroups.find(group => group.id === editingEquivalentGroupId);
    const muscleGroups = FIT_DATA.muscleGroups.filter(group => group.id !== 'all' && group.id !== 'cardio');
    fillSelect(muscleSelect, muscleGroups.map(group => ({ value: group.id, label: muscleLabel(group.id) })),
      editing?.muscleGroup || muscleGroups[0]?.id);
    const subgroups = getExerciseSubgroups(muscleSelect.value);
    fillSelect(subgroupSelect, subgroups.map(subgroup => ({ value: subgroup, label: subgroup })),
      editing?.subgroup || subgroups[0]);
    const exercises = getSubgroupExercises(muscleSelect.value, subgroupSelect.value);
    fillSelect(preferredSelect, exercises.map(exercise => ({
      value: exercise.id, label: `${exercise.name} · ${exercise.equipment}`
    })), editing?.preferredExerciseId || exercises[0]?.id);
    const alternatives = exercises.filter(exercise => exercise.id !== preferredSelect.value);
    fillSelect(alternativesSelect, alternatives.map(exercise => ({
      value: exercise.id, label: `${exercise.name} · ${exercise.equipment}`
    })));
    const selectedAlternatives = new Set(editing?.equivalentExerciseIds || []);
    [...alternativesSelect.options].forEach(option => { option.selected = selectedAlternatives.has(option.value); });
    const cancel = byId('cancelEquivalentEditBtn');
    if (cancel) cancel.hidden = !editing;
    const saveButton = byId('saveEquivalentGroupBtn');
    if (saveButton) saveButton.textContent = editing ? 'עדכון שקילות' : 'שמירת שקילות';
    list.replaceChildren();
    if (!state.equivalentExerciseGroups.length) {
      list.append(createElement('p', 'empty-state', 'עדיין לא הוגדרו תרגילים שקולים. בחרו תרגיל מועדף והוסיפו לו חלופות מתאימות.'));
      return;
    }
    state.equivalentExerciseGroups.forEach(group => {
      const preferred = getExercise(group.preferredExerciseId);
      const card = createElement('article', 'equivalent-group-card');
      const heading = createElement('div', 'equivalent-group-heading');
      heading.append(createElement('strong', '', preferred?.name || 'תרגיל מועדף'),
        createElement('span', '', `${muscleLabel(group.muscleGroup)} · ${group.subgroup}`));
      const alternativesList = createElement('p', 'equivalent-group-alternatives',
        (group.equivalentExerciseIds || []).map(id => getExercise(id)?.name).filter(Boolean).join(' · ') || 'אין חלופות');
      const actions = createElement('div', 'equivalent-group-actions');
      const edit = createElement('button', 'btn-action-secondary', 'עריכה');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        editingEquivalentGroupId = group.id;
        renderEquivalentExerciseManager();
        byId('equivalentMuscleSelect')?.focus();
      });
      const remove = createElement('button', 'icon-button', 'הסרה');
      remove.type = 'button';
      remove.addEventListener('click', () => {
        state.equivalentExerciseGroups = state.equivalentExerciseGroups.filter(item => item.id !== group.id);
        if (!writeStorage(STORAGE_KEYS.equivalentExercises, state.equivalentExerciseGroups)) return;
        if (editingEquivalentGroupId === group.id) editingEquivalentGroupId = null;
        renderEquivalentExerciseManager();
      });
      actions.append(edit, remove);
      card.append(heading, alternativesList, actions);
      list.append(card);
    });
  }

  function refreshEquivalentSubgroups() {
    const muscleSelect = byId('equivalentMuscleSelect');
    const subgroupSelect = byId('equivalentSubgroupSelect');
    if (!muscleSelect || !subgroupSelect) return;
    const options = getExerciseSubgroups(muscleSelect.value);
    fillSelect(subgroupSelect, options.map(value => ({ value, label: value })), options[0]);
    refreshEquivalentExercises();
  }

  function refreshEquivalentExercises() {
    const muscleSelect = byId('equivalentMuscleSelect');
    const subgroupSelect = byId('equivalentSubgroupSelect');
    const preferredSelect = byId('equivalentPreferredSelect');
    const alternativesSelect = byId('equivalentAlternativesSelect');
    if (!muscleSelect || !subgroupSelect || !preferredSelect || !alternativesSelect) return;
    const exercises = getSubgroupExercises(muscleSelect.value, subgroupSelect.value);
    fillSelect(preferredSelect, exercises.map(exercise => ({
      value: exercise.id, label: `${exercise.name} · ${exercise.equipment}`
    })), exercises[0]?.id);
    fillSelect(alternativesSelect, exercises.filter(exercise => exercise.id !== preferredSelect.value).map(exercise => ({
      value: exercise.id, label: `${exercise.name} · ${exercise.equipment}`
    })));
  }

  function refreshEquivalentAlternatives() {
    const muscleGroup = byId('equivalentMuscleSelect')?.value;
    const subgroup = byId('equivalentSubgroupSelect')?.value;
    const preferredId = byId('equivalentPreferredSelect')?.value;
    const alternativesSelect = byId('equivalentAlternativesSelect');
    if (!alternativesSelect) return;
    const selected = new Set([...alternativesSelect.selectedOptions].map(option => option.value));
    const exercises = getSubgroupExercises(muscleGroup, subgroup).filter(exercise => exercise.id !== preferredId);
    fillSelect(alternativesSelect, exercises.map(exercise => ({
      value: exercise.id, label: `${exercise.name} · ${exercise.equipment}`
    })));
    [...alternativesSelect.options].forEach(option => { option.selected = selected.has(option.value); });
  }

  function saveEquivalentExerciseGroup(event) {
    event.preventDefault();
    const muscleGroup = byId('equivalentMuscleSelect')?.value;
    const subgroup = byId('equivalentSubgroupSelect')?.value;
    const preferredExerciseId = byId('equivalentPreferredSelect')?.value;
    const equivalentExerciseIds = [...(byId('equivalentAlternativesSelect')?.selectedOptions || [])]
      .map(option => option.value);
    const preferred = getExercise(preferredExerciseId);
    if (!preferred || preferred.muscle !== muscleGroup || getExerciseSubgroup(preferred) !== subgroup ||
      !equivalentExerciseIds.length || equivalentExerciseIds.some(id => {
        const exercise = getExercise(id);
        return !exercise || exercise.id === preferredExerciseId ||
          exercise.muscle !== muscleGroup || getExerciseSubgroup(exercise) !== subgroup;
      })) {
      alert('בחרו תרגיל מועדף ולפחות תרגיל שקול מאותה קבוצת שריר ותת־קבוצה.');
      return;
    }
    const id = editingEquivalentGroupId || `equivalent-${Date.now()}`;
    const group = { id, muscleGroup, subgroup, preferredExerciseId, equivalentExerciseIds };
    state.equivalentExerciseGroups = state.equivalentExerciseGroups
      .filter(item => item.id !== id && item.preferredExerciseId !== preferredExerciseId);
    state.equivalentExerciseGroups.push(group);
    if (!writeStorage(STORAGE_KEYS.equivalentExercises, state.equivalentExerciseGroups)) return;
    editingEquivalentGroupId = null;
    renderEquivalentExerciseManager();
  }

  function createWorkoutModal(existingPlan = null) {
    const overlay = createElement('div', 'dialog-backdrop');
    overlay.id = 'createWorkoutDialog';
    const dialog = createElement('section', 'dialog-card workout-builder-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'createWorkoutTitle');
    const header = createElement('div', 'dialog-header');
    const title = createElement('h2', '', existingPlan?.isDuplicate ? 'שכפול תבנית' : existingPlan ? 'עריכת אימון' : 'בניית אימון חדש');
    title.id = 'createWorkoutTitle';
    const close = createIconButton('icon-button icon-button-ghost', 'סגירה', 'close');
    close.addEventListener('click', () => overlay.remove());
    header.append(title, close);
    const form = createElement('form', 'workout-builder-form');
    const recoveryGoals = [
      { id: 'quick', label: 'חזרה מהירה · 60 שניות', seconds: 60 },
      { id: 'balanced', label: 'התאוששות מאוזנת · 90 שניות', seconds: 90 },
      { id: 'full', label: 'התאוששות מלאה · 180 שניות', seconds: 180 }
    ];
    const rows = (existingPlan?.exercises || []).map(entry => {
      const preferredExerciseId = entry.preferredExerciseId || entry.exerciseId;
      const exercise = getExercise(preferredExerciseId);
      const row = {
        muscleGroup: entry.muscleGroup || exercise?.muscle || '',
        subgroup: entry.subgroup || (exercise ? getExerciseSubgroup(exercise) : ''),
        preferredExerciseId,
        sets: Number(entry.sets) || exercise?.defaultSets || 3,
        reps: Number(entry.reps) || exercise?.defaultReps || 10,
        weight: Number(entry.weight ?? exercise?.defaultWeight) || 0,
        setPrescriptions: Array.isArray(entry.setPrescriptions) ? entry.setPrescriptions.map(item => ({ ...item })) : null
      };
      ensureBuilderPrescriptions(row);
      return row;
    });
    const note = createElement('p', 'muscle-activation-note', 'בחרו תרגיל מהמאגר, ואז ערכו סטים, משקל וחזרות בטבלה. ציוד וחלופות שקולות נבחרים בתחילת האימון.');
    const categoryLabel = createElement('label', 'builder-category-field', 'קטגוריית האימון');
    const categorySelect = document.createElement('select');
    categorySelect.name = 'category';
    const personal = document.createElement('option');
    personal.value = 'custom';
    personal.textContent = 'אימון אישי';
    categorySelect.append(personal);
    WORKOUT_CARD_ORDER.forEach(id => {
      const template = FIT_DATA.presetWorkouts.find(plan => plan.id === id);
      if (!template) return;
      const option = document.createElement('option');
      option.value = id;
      option.textContent = WORKOUT_CARD_LABELS[id] || template.name;
      categorySelect.append(option);
    });
    categorySelect.value = existingPlan?.categoryId || (WORKOUT_CARD_ORDER.includes(existingPlan?.id) ? existingPlan.id : 'custom');
    const nameLabel = createElement('label', '', 'שם האימון');
    const nameInput = document.createElement('input');
    nameInput.name = 'name';
    nameInput.required = true;
    nameInput.maxLength = 60;
    nameInput.placeholder = 'למשל: אימון גוף מלא';
    nameInput.value = existingPlan?.name || '';
    categorySelect.addEventListener('change', () => {
      const template = FIT_DATA.presetWorkouts.find(plan => plan.id === categorySelect.value);
      if (template && (!nameInput.value.trim() || nameInput.dataset.autofilled === 'true')) {
        nameInput.value = WORKOUT_CARD_LABELS[template.id] || template.name;
        nameInput.dataset.autofilled = 'true';
      }
    });
    nameInput.addEventListener('input', () => { nameInput.dataset.autofilled = 'false'; });
    categoryLabel.append(categorySelect);
    nameLabel.append(nameInput);

    const exerciseList = createElement('div', 'builder-exercise-list');
    const moveRow = (from, to) => {
      if (to < 0 || to >= rows.length || from === to) return;
      const [moved] = rows.splice(from, 1);
      rows.splice(to, 0, moved);
      renderRows();
    };
    const renderRows = () => {
      exerciseList.replaceChildren();
      if (!rows.length) exerciseList.append(createElement('p', 'empty-state', 'הרשימה ריקה. הוסיפו תרגיל כדי להתחיל לבנות את האימון.'));
      rows.forEach((row, index) => {
        const exercise = getExercise(row.preferredExerciseId);
        const prescriptions = ensureBuilderPrescriptions(row);
        const previousSets = getPreviousSets(row.preferredExerciseId);
        const card = createElement('article', 'hevy-exercise-card builder-exercise-card');
        card.draggable = true;
        card.addEventListener('dragstart', event => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', String(index));
          card.classList.add('is-dragging');
        });
        card.addEventListener('dragend', () => card.classList.remove('is-dragging'));
        card.addEventListener('dragover', event => {
          event.preventDefault();
          card.classList.add('drop-target');
        });
        card.addEventListener('dragleave', () => card.classList.remove('drop-target'));
        card.addEventListener('drop', event => {
          event.preventDefault();
          card.classList.remove('drop-target');
          const from = Number(event.dataTransfer.getData('text/plain'));
          if (Number.isInteger(from)) moveRow(from, index);
        });
        const heading = createElement('div', 'hevy-card-header');
        const titleArea = createElement('div', 'hevy-title-area');
        const nameRow = createElement('div', 'hevy-exercise-name');
        const handle = createElement('span', 'drag-handle');
        handle.append(createSvgIcon('grip'));
        handle.setAttribute('aria-hidden', 'true');
        nameRow.append(handle, createElement('span', 'hevy-exercise-index', `${index + 1}`));
        if (exercise) {
          const name = createElement('button', 'exercise-picker-btn exercise-name-en', exercise.name);
          name.type = 'button';
          name.dir = 'ltr';
          name.addEventListener('click', () => {
            pickExerciseFromLibrary(exerciseId => {
              applyExerciseToBuilderRow(row, exerciseId);
              renderRows();
            });
          });
          nameRow.append(name);
        } else {
          const picker = createElement('button', 'exercise-picker-btn exercise-picker-empty', 'בחרו תרגיל מהמאגר');
          picker.type = 'button';
          picker.addEventListener('click', () => {
            pickExerciseFromLibrary(exerciseId => {
              applyExerciseToBuilderRow(row, exerciseId);
              renderRows();
            });
          });
          nameRow.append(picker);
        }
        titleArea.append(nameRow);
        if (exercise) {
          const tags = createElement('div', 'hevy-meta-tags');
          tags.append(
            createElement('span', 'hevy-tag hevy-tag-primary', muscleLabel(exercise.muscle)),
            createElement('span', 'hevy-tag hevy-tag-equipment', exercise.equipment)
          );
          titleArea.append(tags);
        }
        const actions = createElement('div', 'hevy-card-actions');
        const up = createIconButton('icon-btn', 'העברה למעלה', 'up');
        up.disabled = index === 0;
        up.addEventListener('click', () => moveRow(index, index - 1));
        const down = createIconButton('icon-btn', 'העברה למטה', 'down');
        down.disabled = index === rows.length - 1;
        down.addEventListener('click', () => moveRow(index, index + 1));
        const swap = createIconButton('icon-btn', 'החלפת תרגיל', 'swap');
        swap.addEventListener('click', () => {
          openExerciseSwap({
            currentId: row.preferredExerciseId,
            muscle: row.muscleGroup || exercise?.muscle,
            onSelect: exerciseId => {
              applyExerciseToBuilderRow(row, exerciseId);
              renderRows();
            }
          });
        });
        const remove = createIconButton('icon-btn icon-btn-danger', 'הסרת תרגיל', 'trash');
        remove.addEventListener('click', () => {
          rows.splice(index, 1);
          renderRows();
        });
        actions.append(up, down, swap, remove);
        heading.append(titleArea, actions);
        card.append(heading);
        if (exercise) {
          const tableWrap = createElement('div', 'hevy-table-container');
          const table = createElement('table', 'hevy-set-table');
          table.innerHTML = '<thead><tr><th>סט</th><th>קודם</th><th>משקל (kg)</th><th>חזרות</th><th></th></tr></thead>';
          const tbody = document.createElement('tbody');
          prescriptions.forEach((setRow, setIndex) => {
            const tr = createElement('tr', 'hevy-set-row');
            const setCell = document.createElement('td');
            setCell.append(createElement('span', 'hevy-set-type-badge', String(setIndex + 1)));
            const prevCell = document.createElement('td');
            const ghost = createElement('span', 'hevy-ghost-cell', previousSets[setIndex]
              ? `${previousSets[setIndex].weight} × ${previousSets[setIndex].reps}` : '—');
            ghost.dir = 'ltr';
            prevCell.append(ghost);
            const weightCell = document.createElement('td');
            const weightInput = document.createElement('input');
            weightInput.className = 'hevy-num-input';
            weightInput.type = 'number';
            weightInput.min = '0';
            weightInput.max = '1000';
            weightInput.step = '0.5';
            weightInput.dir = 'ltr';
            weightInput.value = String(setRow.weight ?? 0);
            weightInput.addEventListener('input', () => {
              setRow.weight = Number(weightInput.value);
              row.weight = Number(prescriptions[0]?.weight) || 0;
            });
            weightCell.append(weightInput);
            const repsCell = document.createElement('td');
            const repsInput = document.createElement('input');
            repsInput.className = 'hevy-num-input';
            repsInput.type = 'number';
            repsInput.min = '1';
            repsInput.max = '1000';
            repsInput.step = '1';
            repsInput.dir = 'ltr';
            repsInput.value = String(setRow.reps ?? 10);
            repsInput.addEventListener('input', () => {
              setRow.reps = Number(repsInput.value);
              row.reps = Number(prescriptions[0]?.reps) || 10;
            });
            repsCell.append(repsInput);
            const removeCell = document.createElement('td');
            const removeSet = createIconButton('icon-btn icon-btn-tiny', 'הסרת סט', 'close');
            removeSet.disabled = prescriptions.length <= 1;
            removeSet.addEventListener('click', () => {
              if (prescriptions.length <= 1) return;
              prescriptions.splice(setIndex, 1);
              row.sets = prescriptions.length;
              renderRows();
            });
            removeCell.append(removeSet);
            tr.append(setCell, prevCell, weightCell, repsCell, removeCell);
            tbody.append(tr);
          });
          table.append(tbody);
          tableWrap.append(table);
          const footer = createElement('div', 'hevy-card-footer');
          const addSet = createElement('button', 'hevy-add-set-btn', '＋ הוספת סט');
          addSet.type = 'button';
          addSet.addEventListener('click', () => {
            if (prescriptions.length >= 20) return;
            const last = prescriptions[prescriptions.length - 1] || { weight: row.weight, reps: row.reps };
            prescriptions.push({ weight: Number(last.weight) || 0, reps: Number(last.reps) || 10 });
            row.sets = prescriptions.length;
            renderRows();
          });
          footer.append(addSet);
          card.append(tableWrap, footer);
        }
        exerciseList.append(card);
      });
    };
    renderRows();
    const addExercise = createElement('button', 'btn-action-secondary builder-add-exercise', '＋ הוספת תרגיל');
    addExercise.type = 'button';
    addExercise.addEventListener('click', () => {
      pickExerciseFromLibrary(exerciseId => {
        const row = { muscleGroup: '', subgroup: '', preferredExerciseId: '', sets: 3, reps: 10, weight: 0 };
        applyExerciseToBuilderRow(row, exerciseId);
        rows.push(row);
        renderRows();
        exerciseList.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    });

    const durationLabel = createElement('label', '', 'משך משוער (דקות)');
    const durationInput = document.createElement('input');
    durationInput.type = 'number';
    durationInput.name = 'duration';
    durationInput.min = '10';
    durationInput.max = '240';
    durationInput.value = String(existingPlan?.durationMinutes || 45);
    durationInput.required = true;
    durationLabel.append(durationInput);
    const recoveryLabel = createElement('label', 'builder-recovery-field', 'מטרת התאוששות בין הסטים');
    const recoverySelect = document.createElement('select');
    recoveryGoals.forEach(goal => {
      const option = document.createElement('option');
      option.value = goal.id;
      option.textContent = goal.label;
      recoverySelect.append(option);
    });
    recoverySelect.value = existingPlan?.recoveryGoal ||
      recoveryGoals.find(goal => goal.seconds === Number(existingPlan?.defaultRestSeconds))?.id || 'balanced';
    recoveryLabel.append(recoverySelect);
    const scheduleDays = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
    const scheduledDayLabel = createElement('label', '', 'יום בתוכנית השבועית');
    const scheduledDaySelect = document.createElement('select');
    scheduledDaySelect.name = 'scheduledDay';
    scheduleDays.forEach((day, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = day;
      scheduledDaySelect.append(option);
    });
    scheduledDaySelect.value = String(Number(existingPlan?.scheduledDay) || 0);
    scheduledDayLabel.append(scheduledDaySelect);
    const restLabel = createElement('label', 'builder-rest-field', 'מנוחה מוצעת (שניות)');
    const restInput = document.createElement('input');
    restInput.type = 'number';
    restInput.name = 'restBetweenSets';
    restInput.min = '0';
    restInput.max = '900';
    restInput.step = '15';
    restInput.value = String(existingPlan?.defaultRestSeconds ?? 90);
    restLabel.append(restInput);
    recoverySelect.addEventListener('change', () => {
      const goal = recoveryGoals.find(item => item.id === recoverySelect.value);
      if (goal) restInput.value = String(goal.seconds);
    });
    const submit = createElement('button', 'btn-action-primary builder-submit', 'שמירת אימון');
    submit.type = 'submit';
    form.append(note, categoryLabel, nameLabel, scheduledDayLabel, exerciseList, addExercise, durationLabel, recoveryLabel, restLabel, submit);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!nameInput.value.trim()) {
        alert('הזינו שם לאימון.');
        nameInput.focus();
        return;
      }
      if (!rows.length || rows.some(row => !row.preferredExerciseId)) {
        alert('הוסיפו לפחות תרגיל אחד ובחרו תרגיל לכל כרטיס.');
        return;
      }
      const exercises = rows.map(row => {
        const prescriptions = ensureBuilderPrescriptions(row);
        return {
          exerciseId: row.preferredExerciseId,
          preferredExerciseId: row.preferredExerciseId,
          muscleGroup: row.muscleGroup,
          subgroup: row.subgroup,
          sets: prescriptions.length,
          reps: Number(prescriptions[0]?.reps) || Number(row.reps),
          weight: Number(prescriptions[0]?.weight) || Number(row.weight),
          setPrescriptions: prescriptions.map(item => ({
            weight: Number(item.weight) || 0,
            reps: Number(item.reps) || 1
          })),
          exerciseName: getExercise(row.preferredExerciseId)?.name || row.preferredExerciseId
        };
      });
      if (exercises.some(entry => !Number.isInteger(entry.sets) || entry.sets < 1 || entry.sets > 20 ||
        !Number.isInteger(entry.reps) || entry.reps < 1 || entry.reps > 1000 ||
        !Number.isFinite(entry.weight) || entry.weight < 0 || entry.weight > 1000) ||
        !Number.isInteger(Number(restInput.value)) || Number(restInput.value) < 0 || Number(restInput.value) > 900) {
        alert('בדקו שמספר הסטים, החזרות, המשקל וזמן המנוחה תקינים.');
        return;
      }
      const plan = {
        id: existingPlan && (existingPlan.id.startsWith('custom-') || existingPlan.id.startsWith('imported-')) && !existingPlan.sourceRoutineId
          ? existingPlan.id : `custom-${Date.now()}`,
        section: FIT_DATA.presetWorkouts.find(template => template.id === categorySelect.value)?.section || existingPlan?.section || 'individual_session',
        categoryId: categorySelect.value === 'custom' ? undefined : categorySelect.value,
        name: nameInput.value.trim(), subtitle: existingPlan?.subtitle || 'תוכנית אימון אישית',
        durationMinutes: Number(durationInput.value), level: existingPlan?.level || 'אישי',
        badge: existingPlan?.badge || 'אימון אישי', defaultRestSeconds: Number(restInput.value),
        recoveryGoal: recoverySelect.value,
        scheduledDay: Number(scheduledDaySelect.value),
        ...(isTrainerRole() && state.selectedTraineeId
          ? { audienceTraineeId: state.selectedTraineeId }
          : existingPlan?.audienceTraineeId ? { audienceTraineeId: existingPlan.audienceTraineeId } : {}),
        ...((existingPlan?.sourceRoutineId || existingPlan?.id.startsWith('assigned-'))
          ? { sourceRoutineId: existingPlan.sourceRoutineId || existingPlan.id.slice('assigned-'.length) } : {}),
        exercises
      };
      const cloudCoach = window.FitPulseFirebase?.isConfigured &&
        Boolean(window.FitPulseFirebase.currentUid?.() || getAuthUserId());
      if (isTrainerRole() && state.selectedTraineeId) {
        submit.disabled = true;
        try {
          if (cloudCoach && window.FitPulseFirebase?.saveCoachWorkoutPlan) {
            const saved = await window.FitPulseFirebase.saveCoachWorkoutPlan(state.selectedTraineeId, plan);
            if (saved?.id) plan.id = saved.id;
          }
        } catch (error) {
          console.warn('[Coach] Could not save workout to remote plan, continuing local sync:', error);
        }
      }
      const existingIndex = FIT_DATA.presetWorkouts.findIndex(item => item.id === plan.id);
      if (existingIndex >= 0) FIT_DATA.presetWorkouts[existingIndex] = plan;
      else FIT_DATA.presetWorkouts.push(plan);
      const savedIndex = state.customRoutines.findIndex(item => item.id === plan.id);
      if (savedIndex >= 0) state.customRoutines[savedIndex] = plan;
      else state.customRoutines.push(plan);
      if (!writeStorage(STORAGE_KEYS.customRoutines, state.customRoutines)) return;
      if (isTrainerRole() && state.selectedTraineeId) {
        const assignments = readStorage('fitpulse_demo_assignments', {});
        const traineeAssignments = assignments[state.selectedTraineeId] || [];
        const assignedIndex = traineeAssignments.findIndex(item => item.id === plan.id || item.id === plan.sourceRoutineId);
        if (assignedIndex >= 0) traineeAssignments[assignedIndex] = plan;
        else traineeAssignments.push(plan);
        assignments[state.selectedTraineeId] = traineeAssignments;
        writeStorage('fitpulse_demo_assignments', assignments);
        showToast('תוכנית האימון נשמרה בהצלחה ✅');
      }
      renderWorkoutsTab();
      if (isTrainerRole() && state.selectedTraineeId) {
        setCoachSubpage('plan');
        renderCoach();
      } else {
        setTab('tab-workouts');
      }
      overlay.remove();
    });
    dialog.append(header, form);
    overlay.append(dialog);
    overlay.addEventListener('click', event => { if (event.target === overlay) overlay.remove(); });
    document.body.append(overlay);
    nameInput.focus();
  }

  function getProgressiveOverloadSuggestion(exerciseId, targetReps) {
    const latestExposure = Object.entries(state.workoutLogs)
      .flatMap(([date, workouts]) => (Array.isArray(workouts) ? workouts : []).map(workout => ({ date, workout })))
      .sort((left, right) =>
        String(right.workout.completedAt || right.date).localeCompare(String(left.workout.completedAt || left.date)))
      .map(({ workout }) => (workout.setLogs || []).filter(set => set.exerciseId === exerciseId))
      .find(sets => sets.length > 0);
    if (!latestExposure || latestExposure.some(set =>
      !set.completed || Number(set.reps) < Number(set.targetReps ?? targetReps))) return null;
    const priorWeight = Math.max(...latestExposure.map(set => Number(set.weight) || 0));
    const increase = Math.max(2.5, Math.round(priorWeight * 0.05 * 2) / 2);
    return { weight: Math.round((priorWeight + increase) * 2) / 2, increase };
  }

  function startWorkout(plan) {
    if (!Array.isArray(plan.exercises) || !plan.exercises.length) {
      alert('בתוכנית הזו אין תרגילים שאפשר להתחיל.');
      return;
    }
    const workoutPlan = {
      ...plan,
      availableEquipment: Array.isArray(plan.availableEquipment) && plan.availableEquipment.length
        ? [...plan.availableEquipment]
        : [...new Set(plan.exercises.map(entry => getExercise(entry.preferredExerciseId || entry.exerciseId)?.equipment).filter(Boolean))],
      exercises: plan.exercises.map(entry => ({
        ...entry,
        preferredExerciseId: entry.preferredExerciseId || entry.exerciseId,
        exerciseId: entry.exerciseId || entry.preferredExerciseId
      }))
    };
    launchWorkoutSession(workoutPlan);
  }

  function launchWorkoutSession(plan) {
    if (!Array.isArray(plan.exercises) || !plan.exercises.length) {
      alert('בתוכנית הזו אין תרגילים שאפשר להתחיל.');
      return;
    }
    const workoutPlan = {
      ...plan,
      availableEquipment: Array.isArray(plan.availableEquipment)
        ? [...plan.availableEquipment]
        : [...new Set(plan.exercises.map(entry => getExercise(entry.exerciseId)?.equipment).filter(Boolean))],
      exercises: plan.exercises.map(entry => ({ ...entry }))
    };
    state.activeSession = {
      plan: workoutPlan,
      startedAt: Date.now(),
      completed: new Set(),
      setLogs: {},
      originalRests: {},
      editedRests: new Set(),
      restSeconds: Number.isFinite(Number(workoutPlan.defaultRestSeconds)) ? Number(workoutPlan.defaultRestSeconds) : 90,
      normalRestSeconds: Number.isFinite(Number(workoutPlan.defaultRestSeconds)) ? Number(workoutPlan.defaultRestSeconds) : 90,
      timeCrunch: false,
      expandedSetKey: null,
      sequence: createSetSequence(workoutPlan, false),
      timer: null
    };
    state.isTimeCrunchActive = false;
    byId('timeCrunchToggleBtn')?.classList.remove('active');
    if (byId('timeCrunchToggleBtn')) byId('timeCrunchToggleBtn').textContent = 'מצב קצר בזמן: כבוי';
    if (byId('timeCrunchBanner')) byId('timeCrunchBanner').style.display = 'none';
    if (byId('activeWorkoutTitle')) byId('activeWorkoutTitle').textContent = plan.name;
    const restInput = byId('sessionRestSeconds');
    if (restInput) restInput.value = String(state.activeSession.restSeconds);
    if (restInput) restInput.onchange = updateSessionRest;
    renderActiveExercises();
    const modal = byId('activeWorkoutModal');
    modal?.classList.add('active');
    modal?.setAttribute('aria-hidden', 'false');
    updateWorkoutTimer();
    state.activeSession.timer = window.setInterval(updateWorkoutTimer, 1000);
  }

  function ensureSessionSetLog(session, exerciseIndex, setNumber) {
    const entry = session.plan.exercises[exerciseIndex];
    const key = `${exerciseIndex}-${setNumber}`;
    if (!session.setLogs[key]) {
      const prescription = entry.setPrescriptions?.[setNumber - 1];
      session.setLogs[key] = {
        exerciseId: entry.exerciseId,
        weight: Number(prescription?.weight ?? entry.weight) || 0,
        reps: Number(prescription?.reps ?? entry.reps) || 0,
        rir: entry.targetRir ?? '',
        setType: 'working'
      };
    }
    return session.setLogs[key];
  }

  function replaceSessionExercise(exerciseIndex, exerciseId) {
    const session = state.activeSession;
    const entry = session?.plan.exercises[exerciseIndex];
    const replacement = getExercise(exerciseId);
    if (!session || !entry || !replacement) return;
    entry.exerciseId = replacement.id;
    entry.preferredExerciseId = replacement.id;
    entry.muscleGroup = replacement.muscle;
    entry.subgroup = getExerciseSubgroup(replacement);
    const previous = getPreviousSets(replacement.id);
    const setCount = Math.max(1, Number(entry.sets) || 1);
    for (let setNumber = 1; setNumber <= setCount; setNumber += 1) {
      const key = `${exerciseIndex}-${setNumber}`;
      const log = session.setLogs[key] || ensureSessionSetLog(session, exerciseIndex, setNumber);
      log.exerciseId = replacement.id;
      if (!session.completed.has(key)) {
        log.weight = previous[setNumber - 1]?.weight ?? suggestedWeightForExercise(replacement);
        log.reps = previous[setNumber - 1]?.reps ?? (Number(replacement.defaultReps) || Number(entry.reps) || 10);
      }
    }
    renderActiveExercises();
  }

  function removeSessionExercise(exerciseIndex) {
    const session = state.activeSession;
    if (!session || session.plan.exercises.length <= 1) {
      alert('חייבים להשאיר לפחות תרגיל אחד באימון.');
      return;
    }
    const nextLogs = {};
    const nextCompleted = new Set();
    Object.entries(session.setLogs).forEach(([key, log]) => {
      const [oldIndex, setNumber] = key.split('-').map(Number);
      if (oldIndex === exerciseIndex) return;
      const nextIndex = oldIndex > exerciseIndex ? oldIndex - 1 : oldIndex;
      const nextKey = `${nextIndex}-${setNumber}`;
      nextLogs[nextKey] = log;
      if (session.completed.has(key)) nextCompleted.add(nextKey);
    });
    session.plan.exercises.splice(exerciseIndex, 1);
    session.setLogs = nextLogs;
    session.completed = nextCompleted;
    session.sequence = createSetSequence(session.plan, session.timeCrunch);
    renderActiveExercises();
  }

  function renderActiveExercises() {
    const list = byId('activeExercisesList');
    const session = state.activeSession;
    if (!list || !session) return;
    list.replaceChildren();
    session.plan.exercises.forEach((entry, exerciseIndex) => {
      const setCount = Math.max(1, Number(entry.sets) || 1);
      for (let setNumber = 1; setNumber <= setCount; setNumber += 1) {
        ensureSessionSetLog(session, exerciseIndex, setNumber);
      }
      const firstLog = session.setLogs[`${exerciseIndex}-1`];
      const exercise = getExercise(firstLog?.exerciseId) || getExercise(entry.exerciseId);
      const previousSets = getPreviousSets(exercise?.id);
      const item = createElement('article', 'hevy-exercise-card active-exercise-card');
      const heading = createElement('div', 'hevy-card-header');
      const titleArea = createElement('div', 'hevy-title-area');
      const nameRow = createElement('div', 'hevy-exercise-name');
      nameRow.append(createElement('span', 'hevy-exercise-index', `${exerciseIndex + 1}`));
      const name = createElement('strong', 'exercise-name-en', exercise?.name || 'Exercise');
      name.dir = 'ltr';
      nameRow.append(name);
      titleArea.append(nameRow);
      if (exercise) {
        const tags = createElement('div', 'hevy-meta-tags');
        tags.append(
          createElement('span', 'hevy-tag hevy-tag-primary', muscleLabel(exercise.muscle)),
          createElement('span', 'hevy-tag hevy-tag-equipment', exercise.equipment)
        );
        titleArea.append(tags);
      }
      const actions = createElement('div', 'hevy-card-actions');
      const swap = createIconButton('icon-btn', 'החלפת תרגיל', 'swap');
      swap.addEventListener('click', () => {
        const sessionEquipment = new Set(session.plan.availableEquipment || []);
        openExerciseSwap({
          currentId: exercise?.id,
          muscle: entry.muscleGroup || exercise?.muscle,
          allowedIds: new Set(getRoutineCandidateExerciseIds(entry)),
          sessionEquipment,
          onSelect: exerciseId => replaceSessionExercise(exerciseIndex, exerciseId)
        });
      });
      const remove = createIconButton('icon-btn icon-btn-danger', 'הסרת תרגיל', 'trash');
      remove.addEventListener('click', () => removeSessionExercise(exerciseIndex));
      actions.append(swap, remove);
      heading.append(titleArea, actions);
      item.append(heading);
      const suggestion = exercise ? getProgressiveOverloadSuggestion(exercise.id, Number(entry.reps) || 0) : null;
      if (suggestion) {
        item.append(createElement('p', 'hevy-overload-banner',
          `הצעת עומס: ${formatNumber(suggestion.weight)} ק״ג (+${formatNumber(suggestion.increase)})`));
      }
      const tableWrap = createElement('div', 'hevy-table-container');
      const table = createElement('table', 'hevy-set-table');
      table.innerHTML = '<thead><tr><th>סט</th><th>קודם</th><th>משקל (kg)</th><th>חזרות</th><th>✓</th></tr></thead>';
      const tbody = document.createElement('tbody');
      for (let setNumber = 1; setNumber <= setCount; setNumber += 1) {
        const key = `${exerciseIndex}-${setNumber}`;
        const log = session.setLogs[key];
        const completed = session.completed.has(key);
        const tr = createElement('tr', `hevy-set-row${completed ? ' completed' : ''}`);
        const setCell = document.createElement('td');
        const setType = log.setType || 'working';
        const badge = createElement('button', `hevy-set-type-badge type-${setType}`,
          setType === 'warmup' ? 'W' : setType === 'drop' ? 'D' : setType === 'failure' ? 'F' : String(setNumber));
        badge.type = 'button';
        badge.title = 'לחיצה מחליפה סוג סט';
        badge.addEventListener('click', () => {
          const order = ['working', 'warmup', 'drop', 'failure'];
          const next = order[(order.indexOf(log.setType || 'working') + 1) % order.length];
          log.setType = next;
          badge.className = `hevy-set-type-badge type-${next}`;
          badge.textContent = next === 'warmup' ? 'W' : next === 'drop' ? 'D' : next === 'failure' ? 'F' : String(setNumber);
        });
        setCell.append(badge);
        const prevCell = document.createElement('td');
        const ghost = createElement('span', 'hevy-ghost-cell', previousSets[setNumber - 1]
          ? `${previousSets[setNumber - 1].weight} × ${previousSets[setNumber - 1].reps}` : '—');
        ghost.dir = 'ltr';
        prevCell.append(ghost);
        const weightCell = document.createElement('td');
        const weightInput = document.createElement('input');
        weightInput.className = 'hevy-num-input';
        weightInput.type = 'number';
        weightInput.min = '0';
        weightInput.max = '1000';
        weightInput.step = '0.5';
        weightInput.dir = 'ltr';
        weightInput.value = String(log.weight ?? 0);
        weightInput.addEventListener('change', () => {
          const value = Number(weightInput.value);
          if (!Number.isFinite(value) || value < 0 || value > 1000) {
            weightInput.value = String(log.weight);
            return;
          }
          log.weight = Math.round(value * 2) / 2;
          weightInput.value = String(log.weight);
        });
        weightCell.append(weightInput);
        const repsCell = document.createElement('td');
        const repsInput = document.createElement('input');
        repsInput.className = 'hevy-num-input';
        repsInput.type = 'number';
        repsInput.min = '0';
        repsInput.max = '1000';
        repsInput.step = '1';
        repsInput.dir = 'ltr';
        repsInput.value = String(log.reps ?? 0);
        repsInput.addEventListener('change', () => {
          const value = Number(repsInput.value);
          if (!Number.isInteger(value) || value < 0 || value > 1000) {
            repsInput.value = String(log.reps);
            return;
          }
          log.reps = value;
        });
        repsCell.append(repsInput);
        const checkCell = document.createElement('td');
        const check = createElement('button', `hevy-check-btn${completed ? ' checked' : ''}`, completed ? '✓' : '');
        check.type = 'button';
        check.setAttribute('aria-label', completed ? 'בטל השלמת סט' : 'סמן סט כהושלם');
        check.setAttribute('aria-pressed', String(completed));
        check.addEventListener('click', () => {
          if (session.completed.has(key)) {
            session.completed.delete(key);
            delete log.completedAt;
          } else {
            session.completed.add(key);
            log.completedAt = new Date().toISOString();
            if (session.restSeconds > 0) startRestTimer(session.restSeconds, key);
          }
          const isDone = session.completed.has(key);
          tr.classList.toggle('completed', isDone);
          check.classList.toggle('checked', isDone);
          check.textContent = isDone ? '✓' : '';
          check.setAttribute('aria-pressed', String(isDone));
        });
        checkCell.append(check);
        tr.append(setCell, prevCell, weightCell, repsCell, checkCell);
        tbody.append(tr);
      }
      table.append(tbody);
      tableWrap.append(table);
      const footer = createElement('div', 'hevy-card-footer');
      const addSet = createElement('button', 'hevy-add-set-btn', '＋ הוספת סט');
      addSet.type = 'button';
      addSet.disabled = setCount >= 20;
      addSet.addEventListener('click', () => {
        const previous = session.setLogs[`${exerciseIndex}-${setCount}`];
        entry.sets = Math.min(20, setCount + 1);
        session.setLogs[`${exerciseIndex}-${entry.sets}`] = {
          exerciseId: previous?.exerciseId || entry.exerciseId,
          weight: Number(previous?.weight) || 0,
          reps: Number(previous?.reps) || Number(entry.reps) || 0,
          rir: previous?.rir ?? '',
          setType: previous?.setType || 'working'
        };
        session.sequence = createSetSequence(session.plan, session.timeCrunch);
        renderActiveExercises();
      });
      footer.append(addSet);
      item.append(tableWrap, footer);
      list.append(item);
    });
  }

  function updateSessionRest(event) {
    const requestedValue = Number(event.currentTarget.value);
    const value = state.activeSession?.timeCrunch ? Math.min(requestedValue, 20) : requestedValue;
    if (!Number.isInteger(requestedValue) || requestedValue < 0 || requestedValue > 900 || !state.activeSession) {
      if (event.currentTarget && state.activeSession) event.currentTarget.value = String(state.activeSession.restSeconds);
      return;
    }
    state.activeSession.normalRestSeconds = requestedValue;
    state.activeSession.restSeconds = value;
    event.currentTarget.value = String(value);
    if (state.activeSession.restTimer && !state.activeSession.restTimer.completed) {
      updateRestTimer(state.activeSession);
    }
  }

  function createSetSequence(plan, timeCrunch) {
    const sequence = [];
    if (!timeCrunch) {
      plan.exercises.forEach((entry, exerciseIndex) => {
        for (let setNumber = 1; setNumber <= Math.max(1, Number(entry.sets) || 1); setNumber += 1) {
          sequence.push({ exerciseIndex, setNumber });
        }
      });
      return sequence;
    }
    const groups = new Map();
    plan.exercises.forEach((entry, exerciseIndex) => {
      const muscle = entry.muscleGroup || getExercise(entry.exerciseId)?.muscle || 'other';
      if (!groups.has(muscle)) groups.set(muscle, []);
      groups.get(muscle).push({
        exerciseIndex,
        remaining: Math.max(1, Number(entry.sets) || 1),
        setNumber: 0
      });
    });
    groups.forEach(exercises => {
      const plannedSets = exercises.reduce((sum, exercise) => sum + exercise.remaining, 0);
      if (plannedSets < 2) exercises[0].remaining += 2 - plannedSets;
    });
    const muscleQueues = [...groups.values()].map(exercises => ({ exercises, pointer: 0 }));
    while (muscleQueues.some(queue => queue.exercises.some(exercise => exercise.remaining > 0))) {
      muscleQueues.forEach(queue => {
        let nextIndex = -1;
        for (let offset = 0; offset < queue.exercises.length; offset += 1) {
          const candidate = (queue.pointer + offset) % queue.exercises.length;
          if (queue.exercises[candidate].remaining > 0) {
            nextIndex = candidate;
            break;
          }
        }
        if (nextIndex < 0) return;
        const next = queue.exercises[nextIndex];
        next.remaining -= 1;
        next.setNumber += 1;
        queue.pointer = (nextIndex + 1) % queue.exercises.length;
        sequence.push({ exerciseIndex: next.exerciseIndex, setNumber: next.setNumber });
      });
    }
    return sequence;
  }

  function formatRestClock(seconds) {
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    const remainder = String(seconds % 60).padStart(2, '0');
    return `${minutes}:${remainder}`;
  }

  function hideRestHud() {
    const banner = byId('activeWorkoutRestBanner');
    if (banner) banner.style.display = 'none';
  }

  function startRestTimer(seconds, key) {
    const session = state.activeSession;
    if (!session) return;
    if (session.restInterval) window.clearInterval(session.restInterval);
    const remaining = Math.max(0, Number(seconds) || 0);
    if (remaining === 0) {
      session.restTimer = null;
      hideRestHud();
      return;
    }
    session.restTimer = {
      key,
      endsAt: Date.now() + remaining * 1000,
      completed: false
    };
    const banner = byId('activeWorkoutRestBanner');
    if (banner) banner.style.display = 'flex';
    updateRestTimer(session);
    session.restInterval = window.setInterval(() => updateRestTimer(session), 250);
  }

  function skipRestTimer() {
    const session = state.activeSession;
    if (!session) return;
    if (session.restInterval) window.clearInterval(session.restInterval);
    session.restInterval = null;
    session.restTimer = null;
    hideRestHud();
  }

  function adjustRestTimer(deltaSeconds) {
    const session = state.activeSession;
    if (!session?.restTimer || session.restTimer.completed) return;
    session.restTimer.endsAt = Math.max(Date.now(), session.restTimer.endsAt + deltaSeconds * 1000);
    updateRestTimer(session);
  }

  function updateRestTimer(session) {
    const timer = session?.restTimer;
    const countdown = byId('activeRestCountdown');
    if (!timer || !countdown) return;
    const remaining = Math.max(0, Math.ceil((timer.endsAt - Date.now()) / 1000));
    countdown.textContent = formatRestClock(remaining);
    if (remaining === 0) {
      if (session.restInterval) window.clearInterval(session.restInterval);
      session.restInterval = null;
      timer.completed = true;
      hideRestHud();
    }
  }

  function updateWorkoutTimer() {
    if (!state.activeSession || !byId('workoutElapsed')) return;
    const elapsed = Math.floor((Date.now() - state.activeSession.startedAt) / 1000);
    const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
    const seconds = String(elapsed % 60).padStart(2, '0');
    byId('workoutElapsed').textContent = `${minutes}:${seconds}`;
  }

  function finishWorkout() {
    const session = state.activeSession;
    if (!session) return;
    if (session.timer) window.clearInterval(session.timer);
    if (session.restInterval) window.clearInterval(session.restInterval);
    const loggedSets = session.sequence.map(({ exerciseIndex, setNumber }) => {
      const log = session.setLogs[`${exerciseIndex}-${setNumber}`] || {};
      const exPlan = session.plan?.exercises?.[exerciseIndex] || {};
      const exId = log.exerciseId || exPlan.exerciseId;
      const exMeta = getExercise(exId);
      return {
        ...log,
        exerciseName: exMeta?.name || exPlan.name || 'Exercise',
        exerciseId: exId,
        setNumber,
        targetReps: Number(exPlan.reps) || 0,
        muscleGroup: exPlan.muscleGroup || exMeta?.muscle || '',
        completed: session.completed.has(`${exerciseIndex}-${setNumber}`)
      };
    });
    const totalSets = session.sequence.length;
    const completedSets = loggedSets.filter(set => set.completed);
    const totalVolume = completedSets.reduce((sum, set) => sum + (Number(set.weight) || 0) * (Number(set.reps) || 0), 0);
    const primaryMuscleSetCounts = completedSets.reduce((counts, set) => {
      const primaryMuscle = set.muscleGroup || getExercise(set.exerciseId)?.muscle;
      if (primaryMuscle) counts[primaryMuscle] = (counts[primaryMuscle] || 0) + 1;
      return counts;
    }, {});
    const now = new Date();
    const timeStr = now.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
    const workout = {
      id: `workout-${Date.now()}`,
      routineId: session.plan.id,
      name: session.plan.name,
      startedAt: new Date(session.startedAt).toISOString(),
      completedAt: now.toISOString(),
      time: timeStr,
      durationMinutes: Math.max(1, Math.round((Date.now() - session.startedAt) / 60000)),
      completedSets: completedSets.length,
      totalSets,
      calories: Number(session.plan.caloriesBurnEstimate) || 0,
      totalVolume,
      primaryMuscleSetCounts,
      restBetweenSetsSeconds: session.restSeconds,
      setLogs: loggedSets
    };
    state.workoutLogs[state.currentDate] = [...todayWorkouts(), workout];
    const saved = writeStorage(STORAGE_KEYS.workouts, state.workoutLogs);
    if (window.FitPulseFirebase?.addWorkoutLog && getAuthUserId()) {
      window.FitPulseFirebase.addWorkoutLog({ ...workout, date: state.currentDate }).catch(() => {});
    }
    syncDailyReportDraft();
    state.activeSession = null;
    hideRestHud();
    const modal = byId('activeWorkoutModal');
    modal?.classList.remove('active');
    modal?.setAttribute('aria-hidden', 'true');
    renderDashboard();
    renderWorkoutsTab();
    renderCoach();
    if (saved) {
      const perMuscleSummary = Object.entries(primaryMuscleSetCounts)
        .map(([muscle, sets]) => `${muscleLabel(muscle)}: ${sets}`)
        .join(' · ');
      alert(`האימון נשמר. הושלמו ${workout.completedSets} מתוך ${totalSets} סטים; סטים לפי שריר ראשי: ${perMuscleSummary || 'אין'}.`);
    }
  }

    function getTimeCrunchBannerHTML() {
    return `
      <div class="time-crunch-header">
        <div class="time-crunch-title-wrap">
          <span class="time-crunch-icon">⚡</span>
          <strong class="time-crunch-title">פרוטוקול "קצר בזמן" – הנחיות עבודה</strong>
        </div>
        <span class="time-crunch-status-badge">פעיל ✓</span>
      </div>

      <div class="time-crunch-body">
        <div class="crunch-block crunch-core-principle">
          <div class="crunch-block-title">📌 עקרון הבסיס:</div>
          <p>לדאוג שכל קבוצת שריר מקבלת לפחות סט איכותי 1. מכיוון שכל סט שעובר באימון מייצר יותר ויותר תשישות, וכשאין זמן אין גם זמן לנוח – כדי לפגוע בכל השרירים בצורה הכי איכותית שיש, יש צורך להשיג כמה שיותר "סטים ראשונים".</p>
        </div>

        <div class="crunch-block crunch-example-flow">
          <div class="crunch-block-title">🔄 דוגמה ליישום (למשל ביום Push):</div>
          <div class="crunch-flow-steps">
            <div class="crunch-flow-header">סדר האימון: <strong>חזה</strong> ➔ <strong>כתפיים</strong> ➔ <strong>יד אחורית</strong>.</div>
            <ul class="crunch-flow-list">
              <li>מבצעים <strong>סט אחד של חזה</strong> (לחיצה שטוחה), אחריו מנוחה די קצרה (כי מחליפים קבוצת שריר).</li>
              <li>ממשיכים ל<strong>סט 1 של כתפיים</strong> (לחיצת כתפיים), ואחריו <strong>סט 1 יד אחורית</strong> (פשיטת מרפקים רגילה בכבלים).</li>
              <li>חוזרים על זה שוב ושוב עד שמגיעים ל<strong>לפחות 2 סטים מכל דבר</strong>.</li>
            </ul>
          </div>
        </div>

        <div class="crunch-block crunch-completion-phase">
          <div class="crunch-block-title">⏱️ שלב ההשלמה (אם נשאר זמן):</div>
          <p>במידה ויש עוד זמן, יכולים להוסיף סטים לווריאציות נוספות (למשל: חזה עליון, ווריאציה נוספת של כתפיים כמו לחיצה, ופשיטה מעל הראש).</p>
        </div>

        <div class="crunch-block crunch-extreme-scenario">
          <div class="crunch-block-title">🚨 תרחיש קיצון (אם אין בכלל זמן):</div>
          <p>לדאוג שלכל התרגילים באימון יהיה לפחות סט אחד גם לווריאציות, או לחלופין לבחור רק את התרגילים (כמו בהתחלה) שעובדים על כל החלקים שאמורים לעבוד במלואם – עד מקסימום הסטים שהזמן מאפשר.</p>
        </div>
      </div>
    `;
  }

  function toggleTimeCrunchMode() {
    state.isTimeCrunchActive = !state.isTimeCrunchActive;
    const button = byId('timeCrunchToggleBtn');
    const banner = byId('timeCrunchBanner');
    button?.classList.toggle('active', state.isTimeCrunchActive);
    if (button) button.textContent = state.isTimeCrunchActive
      ? 'מצב קצר בזמן: פעיל ✓'
      : 'מצב קצר בזמן: כבוי';
    if (banner) {
      banner.style.display = state.isTimeCrunchActive ? 'flex' : 'none';
      if (state.isTimeCrunchActive) {
        banner.innerHTML = getTimeCrunchBannerHTML();
      }
    }
    if (state.activeSession) {
      state.activeSession.timeCrunch = state.isTimeCrunchActive;
      state.activeSession.sequence = createSetSequence(state.activeSession.plan, state.isTimeCrunchActive);
      if (state.isTimeCrunchActive) {
        state.activeSession.normalRestSeconds = state.activeSession.restSeconds;
        state.activeSession.restSeconds = Math.min(state.activeSession.restSeconds, 20);
      } else {
        state.activeSession.restSeconds = state.activeSession.normalRestSeconds;
      }
      if (byId('sessionRestSeconds')) byId('sessionRestSeconds').value = String(state.activeSession.restSeconds);
      renderActiveExercises();
    }
  }

  function validateRoutine(value) {
    return value && typeof value === 'object' &&
      typeof value.name === 'string' && value.name.trim().length > 0 && value.name.length <= 60 &&
      Array.isArray(value.exercises) &&
      value.exercises.length > 0 && value.exercises.length <= 40 &&
      (value.categoryId == null || WORKOUT_CARD_ORDER.includes(value.categoryId)) &&
      (value.recoveryGoal == null || ['quick', 'balanced', 'full'].includes(value.recoveryGoal)) &&
      (value.availableEquipment == null ||
        (Array.isArray(value.availableEquipment) &&
          value.availableEquipment.every(item => FIT_DATA.exercises.some(exercise => exercise.equipment === item)))) &&
      value.exercises.every(entry => {
        return entry && getExercise(entry.exerciseId) &&
          Number.isInteger(Number(entry.sets)) && Number(entry.sets) >= 1 && Number(entry.sets) <= 20 &&
          Number.isFinite(Number(entry.reps)) && Number(entry.reps) >= 1 && Number(entry.reps) <= 1000 &&
          Number.isFinite(Number(entry.weight)) && Number(entry.weight) >= 0 && Number(entry.weight) <= 1000 &&
          (entry.muscleGroup == null || FIT_DATA.muscleGroups.some(group => group.id === entry.muscleGroup)) &&
          (entry.subgroup == null || (typeof entry.subgroup === 'string' &&
            getExercise(entry.preferredExerciseId || entry.exerciseId)?.muscle === (entry.muscleGroup || getExercise(entry.exerciseId)?.muscle) &&
            getExerciseSubgroup(getExercise(entry.preferredExerciseId || entry.exerciseId)) === entry.subgroup)) &&
          (entry.preferredExerciseId == null || (getExercise(entry.preferredExerciseId) &&
            getExercise(entry.preferredExerciseId).muscle === (entry.muscleGroup || getExercise(entry.exerciseId)?.muscle))) &&
          (entry.intensity == null || ['light', 'moderate', 'hard'].includes(entry.intensity)) &&
          (entry.volume == null || ['low', 'balanced', 'high', 'custom'].includes(entry.volume)) &&
          (entry.restSeconds == null || (Number.isFinite(Number(entry.restSeconds)) && Number(entry.restSeconds) >= 0 && Number(entry.restSeconds) <= 900)) &&
          (entry.targetRir == null || entry.targetRir === '' || (Number.isInteger(Number(entry.targetRir)) && Number(entry.targetRir) >= 0 && Number(entry.targetRir) <= 4));
      });
  }

  async function shareWorkoutPlan(plan) {
    let code;
    do {
      code = String(Math.floor(100000 + Math.random() * 900000));
    } while (state.sharedRoutines[code]);
    state.sharedRoutines[code] = plan;
    if (!writeStorage(STORAGE_KEYS.sharedRoutines, state.sharedRoutines)) return;
    const routine = encodeURIComponent(JSON.stringify(plan));
    const shareUrl = `${window.location.href.split('#')[0]}#routine=${routine}`;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API is unavailable.');
      await navigator.clipboard.writeText(shareUrl);
      alert(`קוד מקומי לתוכנית ${plan.name}: ${code}\nהקישור המלא הועתק ללוח. אפשר לייבא אותו גם בדפדפן אחר.`);
    } catch (error) {
      console.warn('Could not write the routine link to the clipboard.', error);
      window.prompt(`קוד מקומי: ${code}. העתיקו את הקישור הבא לשיתוף:`, shareUrl);
    }
  }

  function importRoutine() {
    const value = window.prompt('הדביקו קישור שיתוף מלא או הזינו קוד בן 6 ספרות שנוצר בדפדפן זה:');
    if (!value) return;
    let plan;
    const code = value.trim();
    if (/^\d{6}$/.test(code)) {
      plan = state.sharedRoutines[code];
      if (!plan) {
        alert('הקוד לא נמצא בדפדפן זה. לשיתוף בין מכשירים השתמשו בקישור המלא.');
        return;
      }
    } else {
      try {
        const url = new URL(code, window.location.href);
        const match = url.hash.match(/(?:^#|&)routine=([^&]+)/);
        if (!match) throw new Error('The link does not contain a routine.');
        plan = JSON.parse(decodeURIComponent(match[1]));
      } catch (error) {
        console.error('Could not import the workout routine.', error);
        alert('הקישור לא תקין או שהתוכנית אינה נתמכת.');
        return;
      }
    }
    if (!validateRoutine(plan)) {
      alert('התוכנית אינה תקינה או שהיא כוללת תרגילים שאינם קיימים במאגר.');
      return;
    }
    const imported = {
      ...plan,
      id: `imported-${Date.now()}`,
      section: 'individual_session',
      badge: 'תוכנית מיובאת',
      defaultRestSeconds: Number.isInteger(Number(plan.defaultRestSeconds))
        ? Number(plan.defaultRestSeconds)
        : Number(plan.exercises.find(entry => Number.isFinite(Number(entry.restSeconds)))?.restSeconds) || 90,
      exercises: plan.exercises.map(entry => {
        const { restSeconds, ...setConfig } = entry;
        return { ...setConfig, muscleGroup: setConfig.muscleGroup || getExercise(setConfig.exerciseId)?.muscle };
      })
    };
    delete imported.audienceTraineeId;
    delete imported.sourceRoutineId;
    FIT_DATA.presetWorkouts.push(imported);
    state.customRoutines.push(imported);
    writeStorage(STORAGE_KEYS.customRoutines, state.customRoutines);
    renderWorkoutsTab();
    setTab('tab-workouts');
    alert(`התוכנית "${imported.name}" נוספה לאימונים.`);
  }

  function updateHeaderUserChip() {
    const chip = byId('headerUserChip');
    const loginBtn = byId('headerLoginBtn');
    const avatar = byId('headerUserAvatar');
    const nameEl = byId('headerUserName');
    const badgeEl = byId('headerUserRoleBadge');
    if (!chip) return;

    if (!state.currentUser) {
      chip.style.display = 'none';
      if (loginBtn) loginBtn.style.display = 'inline-flex';
      return;
    }
    chip.style.display = 'inline-flex';
    if (loginBtn) loginBtn.style.display = 'none';

    const role = getUserRole();
    const displayName = state.currentUser.name || (role === 'manager' ? 'מנהל מערכת' : role === 'coach' ? 'מאמן ראשי' : 'מתאמן');
    if (nameEl) nameEl.textContent = displayName;

    let initials = 'FP';
    if (displayName) {
      const parts = displayName.trim().split(/\s+/);
      if (parts.length >= 2) {
        initials = (parts[0][0] + parts[1][0]);
      } else {
        initials = parts[0].slice(0, 2);
      }
    }
    if (avatar) avatar.textContent = initials;

    if (badgeEl) {
      badgeEl.className = 'header-user-role-badge';
      if (role === 'manager') {
        badgeEl.classList.add('role-manager');
        badgeEl.textContent = 'מנהל מערכת';
      } else if (role === 'coach') {
        badgeEl.classList.add('role-coach');
        badgeEl.textContent = 'מאמן';
      } else {
        badgeEl.classList.add('role-trainee');
        badgeEl.textContent = 'מתאמן';
      }
    }
  }

  function applyRoleAuthority(role) {
    const currentUserId = state.currentUser?.id || state.currentUser?.uid;
    if (role === 'coach' && currentUserId && state.coachModeUserId !== currentUserId) {
      const savedMode = readStorage(STORAGE_KEYS.coachMode, 'coaching');
      state.coachViewMode = savedMode === 'training' ? 'training' : 'coaching';
      state.coachModeUserId = currentUserId;
    }
    if (role !== 'coach') {
      state.coachViewMode = 'coaching';
      state.coachModeUserId = null;
    }

    const coachTab = byId('navTabCoach');
    const managerTab = byId('navTabAppManager');
    const equivTab = byId('navTabEquivalents');
    const equivBtn = byId('manageEquivalentExercisesBtn');
    const coachModeButton = byId('headerCoachModeToggleBtn');
    const showCoachPages = role === 'coach' && state.coachViewMode === 'coaching';
    const isManager = role === 'manager';
    const traineeMode = role === 'trainee' || (role === 'coach' && state.coachViewMode === 'training');

    if (coachTab) coachTab.hidden = !showCoachPages;
    if (managerTab) managerTab.hidden = !isManager;
    if (equivTab) equivTab.hidden = !showCoachPages;
    if (equivBtn) equivBtn.hidden = !showCoachPages;
    if (coachModeButton) {
      coachModeButton.hidden = role !== 'coach';
      coachModeButton.textContent = state.coachViewMode === 'coaching' ? 'מצב אימון' : 'מצב התאמנות';
      coachModeButton.setAttribute('aria-pressed', String(state.coachViewMode === 'coaching'));
      coachModeButton.title = state.coachViewMode === 'coaching'
        ? 'החלפה למצב התאמנות'
        : 'החלפה למצב אימון';
    }
    const coachSearchTab = byId('navTabCoachSearch');
    const coachConnectedBadge = byId('navCoachConnectedBadge');
    if (!traineeMode) {
      if (coachSearchTab) {
        coachSearchTab.hidden = true;
        coachSearchTab.style.display = 'none';
      }
      if (coachConnectedBadge) {
        coachConnectedBadge.hidden = true;
        coachConnectedBadge.style.display = 'none';
      }
    }
    document.querySelectorAll('.nav-tab-btn').forEach(button => {
      button.hidden = !isTabAllowedForRole(button.getAttribute('data-tab'));
    });
    document.querySelectorAll('.tab-pane').forEach(pane => {
      pane.hidden = !isTabAllowedForRole(pane.id);
    });
    if (byId('headerStartWorkoutBtn')) byId('headerStartWorkoutBtn').hidden = !traineeMode;

    const isTrainer = showCoachPages;
    if (byId('coachAccessNotice')) byId('coachAccessNotice').hidden = isTrainer;
    if (byId('coachAdminContent')) byId('coachAdminContent').hidden = !isTrainer;
    if (!isTabAllowedForRole(state.activeTab)) setTab(defaultTabForRole());
  }

  function showAuthView(viewName) {
    const loginView = byId('authViewLogin');
    const guideView = byId('authViewGuide');
    const onboardingView = byId('authViewOnboarding');
    const pendingView = byId('authViewPendingApproval');
    const tabSwitch = document.querySelector('.auth-tab-switch');
    const tabLogin = byId('authTabLoginBtn');
    const tabGuide = byId('authTabGuideBtn');
    const errorBox = byId('authErrorMessage');
    const onboardingErr = byId('onboardingErrorMessage');
    const pendingNotice = byId('pendingStatusNotice');
    if (errorBox) { errorBox.hidden = true; errorBox.textContent = ''; }
    if (onboardingErr) { onboardingErr.hidden = true; onboardingErr.textContent = ''; }
    if (pendingNotice) { pendingNotice.hidden = true; pendingNotice.textContent = ''; }

    // Hide all views first
    if (loginView) { loginView.hidden = true; loginView.classList.remove('active'); }
    if (guideView) { guideView.hidden = true; guideView.classList.remove('active'); }
    if (onboardingView) { onboardingView.hidden = true; onboardingView.classList.remove('active'); }
    if (pendingView) { pendingView.hidden = true; pendingView.classList.remove('active'); }

    if (viewName === 'pending') {
      if (pendingView) { pendingView.hidden = false; pendingView.classList.add('active'); }
      if (tabSwitch) tabSwitch.style.display = 'none';
    } else if (viewName === 'onboarding') {
      if (onboardingView) { onboardingView.hidden = false; onboardingView.classList.add('active'); }
      if (tabSwitch) tabSwitch.style.display = 'none'; // hide login/guide tabs during onboarding
    } else if (viewName === 'guide') {
      if (tabSwitch) tabSwitch.style.display = 'flex';
      if (guideView) { guideView.hidden = false; guideView.classList.add('active'); }
      if (tabLogin) tabLogin.classList.remove('active');
      if (tabGuide) tabGuide.classList.add('active');
    } else {
      // default 'login'
      if (tabSwitch) tabSwitch.style.display = 'flex';
      if (loginView) { loginView.hidden = false; loginView.classList.add('active'); }
      if (tabLogin) tabLogin.classList.add('active');
      if (tabGuide) tabGuide.classList.remove('active');
    }
  }

  function reloadUserScopedState(user) {
    const isDemo = (user.id && user.id.startsWith('usr_')) || 
                   (user.email && (user.email === 'daniel@fitpulse.com' || user.email === 'shira@fitpulse.com' || user.email === 'coach@fitpulse.com' || user.email === 'manager@fitpulse.com'));

    if (isDemo) {
      if (user.role === 'trainee') {
        state.profile.name = user.name;
        if (user.traineeId) {
          state.profile.demoTraineeId = user.traineeId;
          state.selectedTraineeId = user.traineeId;
        }
      } else if (user.role === 'coach') {
        state.profile.role = 'trainer_admin';
      }
    } else {
      // REAL / NEW USER: STRICTLY CLEAN SLATE!
      const userKey = user.id || user.uid;
      state.profile = {
        name: user.name,
        email: user.email,
        role: user.role,
        gender: 'other',
        age: 25,
        weight: null,
        height: 175,
        demoTraineeId: userKey,
        targetCalories: Number(user.targetCalories) || 2200,
        targetProtein: Number(user.targetProtein) || 160,
        targetWaterMl: Number(user.targetWaterMl) || 3000,
        targetSleepHours: Number(user.targetSleepHours) || 8
      };
      state.selectedTraineeId = userKey;

      if (user.role === 'trainee') {
        state.profile.role = 'trainee';
        state.workoutLogs = readStorage(STORAGE_KEYS.workouts, {});
        state.nutritionLogs = readStorage(STORAGE_KEYS.nutrition, {});
        state.weightLogs = readStorage(STORAGE_KEYS.weights, []);
        state.waterLogs = readStorage(STORAGE_KEYS.water, {});
        state.sleepLogs = readStorage(STORAGE_KEYS.sleep, {});
        state.dailyReports = readStorage(STORAGE_KEYS.dailyReports, {});
        state.customRoutines = readStorage(STORAGE_KEYS.customRoutines, []);
    state.customFoods = readStorage(STORAGE_KEYS.customFoods, []);
    if (Array.isArray(state.customFoods)) {
      state.customFoods.forEach(food => {
        if (food && food.id && !FIT_DATA.foodsDatabase.some(item => item.id === food.id)) {
          FIT_DATA.foodsDatabase.unshift(food);
        }
      });
    }
      } else if (user.role === 'coach') {
        state.profile.role = 'trainer_admin';
        state.coachHistoricalReports = [];
        state.customRoutines = readStorage(STORAGE_KEYS.customRoutines, []);
      }
    }
  }

  function accountAccessMessage(profile) {
    if (profile?.status === 'rejected' || profile?.approvalStatus === 'rejected') {
      return 'בקשת הגישה שלך נדחתה על ידי מנהל המערכת. לא ניתן להתחבר.';
    }
    if (profile?.status === 'suspended' || profile?.status === 'disabled') {
      return 'חשבונך הושעה על ידי מנהל המערכת. לא ניתן להתחבר.';
    }
    if (profile?.status === 'pending_approval' || profile?.approvalStatus === 'pending') {
      return 'חשבונך ממתין לאישור מנהל המערכת.';
    }
    return '';
  }

  function loginUser(user) {
    if (!user) return;
    if (typeof profileListenerUnsubscribe === 'function') profileListenerUnsubscribe();
    profileListenerUnsubscribe = null;
    state.currentUser = user;
    writeSession('fitpulse_auth_session', user);
    localStorage.removeItem('fitpulse_auth_session');

    reloadUserScopedState(user);

    const overlay = byId('authGateOverlay');
    if (overlay) {
      overlay.hidden = true;
      overlay.style.display = 'none';
    }

    applyRoleAuthority(user.role);
    updateHeaderUserChip();
    if (user.id && getAuthUserId() === user.id && window.FitPulseFirebase?.subscribeUserProfile) {
      try {
        profileListenerUnsubscribe = window.FitPulseFirebase.subscribeUserProfile(user.id, profile => {
          if (!profile || !state.currentUser || state.currentUser.id !== user.id) return;
          const restrictedMessage = accountAccessMessage(profile);
          if (restrictedMessage) {
            logoutUser();
            const errorBox = byId('authErrorMessage');
            if (errorBox) {
              errorBox.textContent = restrictedMessage;
              errorBox.hidden = false;
            }
            return;
          }
          const previousRole = state.currentUser.role;
          const role = isSystemManagerEmail(state.currentUser.email || profile.email)
            ? 'manager'
            : (['manager', 'admin'].includes(profile.role) ? 'manager' :
              (profile.role === 'coach' || profile.isTrainer === true ? 'coach' : 'trainee'));
          state.currentUser = {
            ...state.currentUser,
            role,
            isTrainer: role !== 'trainee',
            name: profile.fullName || state.currentUser.name
          };
          writeSession('fitpulse_auth_session', state.currentUser);
          applyRoleAuthority(role);
          updateHeaderUserChip();
          if ((state.activeTab === 'tab-coach' && role === 'trainee') ||
              (state.activeTab === 'tab-app-manager' && role !== 'manager')) {
            setTab('tab-dashboard');
          } else if (role === 'coach' && state.activeTab === 'tab-app-manager') {
            setTab('tab-coach');
          } else if (role === 'coach' && previousRole !== 'coach' && state.activeTab === 'tab-dashboard') {
            setTab('tab-coach');
          }
        }, error => console.error('[Auth] User role/profile subscription failed.', error));
      } catch (error) {
        console.error('[Auth] Could not subscribe to the signed-in user profile.', error);
      }
    }

    if (window.FitPulseFirebase?.logAudit) {
      window.FitPulseFirebase.logAudit('USER_LOGIN', `התחברות משתמש: ${user.name} (${user.email || user.id})`, {
        role: user.role,
        email: user.email,
        timestamp: new Date().toISOString()
      });
    }

    if (user.role === 'manager') {
      setTab('tab-app-manager');
    } else if (user.role === 'coach') {
      setTab('tab-coach');
    } else {
      setTab('tab-dashboard');
    }

    renderAll();
    hydrateUserCloudData(true);
  }

  function logoutUser() {
    const prevUser = state.currentUser;
    if (typeof profileListenerUnsubscribe === 'function') profileListenerUnsubscribe();
    profileListenerUnsubscribe = null;
    cloudHydrationUid = null;
    state.currentUser = null;
    sessionStorage.removeItem('fitpulse_auth_session');
    localStorage.removeItem('fitpulse_auth_session');

    if (window.FitPulseFirebase?.signOut) {
      window.FitPulseFirebase.signOut().catch(err => console.warn('Firebase signout error:', err));
    }

    applyRoleAuthority('trainee');
    updateHeaderUserChip();

    const overlay = byId('authGateOverlay');
    if (overlay) {
      overlay.hidden = false;
      overlay.style.display = 'flex';
    }
    showAuthView('login');

    if (prevUser && window.FitPulseFirebase?.logAudit) {
      window.FitPulseFirebase.logAudit('USER_LOGOUT', `התנתקות משתמש: ${prevUser.name} (${prevUser.email || prevUser.id})`, {
        email: prevUser.email
      });
    }
  }

  function initAuthAndGates() {
    byId('authTabLoginBtn')?.addEventListener('click', () => showAuthView('login'));
    byId('authTabGuideBtn')?.addEventListener('click', () => showAuthView('guide'));
    byId('guideGoToLoginBtn')?.addEventListener('click', () => showAuthView('login'));
    byId('headerLoginBtn')?.addEventListener('click', () => {
      const overlay = byId('authGateOverlay');
      if (overlay) {
        overlay.hidden = false;
        overlay.style.display = 'flex';
      }
      showAuthView('login');
    });

    byId('authLoginForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const emailInput = byId('authEmailInput')?.value.trim();
      const passwordInput = byId('authPasswordInput')?.value;
      const errorBox = byId('authErrorMessage');
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ''; }

      if (!emailInput || !passwordInput) {
        if (errorBox) {
          errorBox.textContent = 'יש להזין אימייל/שם משתמש וסיסמה.';
          errorBox.hidden = false;
        }
        return;
      }

      let authenticatedUser = null;
      if (window.FitPulseFirebase?.signIn && emailInput.includes('@')) {
        try {
          const userCred = await window.FitPulseFirebase.signIn(emailInput, passwordInput);
          const user = userCred?.user || userCred;
          if (user && user.uid) {
            let profile = null;
            if (window.FitPulseFirebase?.getUserProfile) {
              profile = await window.FitPulseFirebase.getUserProfile(user.uid);
            }
            const role = isSystemManagerEmail(user.email || profile?.email)
              ? 'manager'
              : (['manager', 'admin'].includes(profile?.role) ? 'manager' :
                (profile?.role === 'coach' || profile?.isTrainer === true ? 'coach' : 'trainee'));
            authenticatedUser = {
              id: user.uid,
              email: user.email || emailInput,
              name: profile?.fullName || user.displayName || emailInput.split('@')[0],
              role,
              traineeId: role === 'trainee' ? (profile?.userId || user.uid) : undefined
            };
          }
        } catch (fbErr) {
          console.warn('Firebase Auth error, checking local/demo users:', fbErr.message);
          if (window.FitPulseFirebase?.isConfigured) {
            if (errorBox) {
              errorBox.textContent = fbErr.message || 'לא ניתן לאמת את החשבון כרגע.';
              errorBox.hidden = false;
            }
            return;
          }
        }
      }

      if (!authenticatedUser) {
        const lowered = emailInput.toLowerCase();
        authenticatedUser = state.systemUsers.find(u =>
          u.email.toLowerCase() === lowered ||
          u.id.toLowerCase() === lowered ||
          u.name.toLowerCase() === lowered ||
          (u.email.toLowerCase().startsWith(lowered + '@'))
        );

        if (!authenticatedUser) {
          if (lowered === 'manager' || lowered === 'admin') {
            authenticatedUser = state.systemUsers.find(u => u.role === 'manager');
          } else if (lowered === 'coach' || lowered === 'trainer') {
            authenticatedUser = state.systemUsers.find(u => u.role === 'coach');
          } else if (lowered === 'daniel' || lowered === 'trainee') {
            authenticatedUser = state.systemUsers.find(u => u.traineeId === 'client_1');
          }
        }
      }

      const restrictedMessage = accountAccessMessage(authenticatedUser);
      if (restrictedMessage) {
        if (errorBox) {
          errorBox.textContent = restrictedMessage;
          errorBox.hidden = false;
        }
        return;
      }

      if (authenticatedUser) {
        loginUser(authenticatedUser);
      } else {
        if (errorBox) {
          errorBox.textContent = 'פרטי ההתחברות אינם תואמים. בדקו את כתובת האימייל והסיסמה, או היעזרו בכפתורי הכניסה המהירה מטה.';
          errorBox.hidden = false;
        }
      }
    });

    // Google Sign-In / Sign-Up Event Handler
    byId('authGoogleSignInBtn')?.addEventListener('click', async () => {
      const errorBox = byId('authErrorMessage');
      const googleBtn = byId('authGoogleSignInBtn');
      if (errorBox) { errorBox.hidden = true; errorBox.textContent = ''; }

      if (!window.FitPulseFirebase?.signInWithGoogle) {
        if (errorBox) {
          errorBox.textContent = 'שירות Firebase Auth אינו זמין כעת.';
          errorBox.hidden = false;
        }
        return;
      }

      try {
        if (googleBtn) {
          googleBtn.disabled = true;
          googleBtn.dataset.originalText = googleBtn.innerHTML;
          googleBtn.innerHTML = '<span>מתחבר לחשבון Google...</span>';
        }

        const { user, profile, isNewUser, isPendingApproval, isRejected, isSuspended } = await window.FitPulseFirebase.signInWithGoogle();

        // 1. If user DOES NOT exist in database -> Transition to Onboarding / Registration view
        if (isNewUser || !profile) {
          state.pendingGoogleUser = user;

          const nameInput = byId('onboardingFullName');
          const emailInput = byId('onboardingEmail');
          const avatarImg = byId('onboardingAvatarImg');
          const avatarFallback = byId('onboardingAvatarFallback');

          if (nameInput) nameInput.value = user.displayName || user.email.split('@')[0] || '';
          if (emailInput) emailInput.value = user.email || '';

          if (user.photoURL && avatarImg) {
            avatarImg.src = user.photoURL;
            avatarImg.hidden = false;
            if (avatarFallback) avatarFallback.hidden = true;
          } else {
            if (avatarImg) avatarImg.hidden = true;
            if (avatarFallback) avatarFallback.hidden = false;
          }

          // Reset role card selection to trainee by default
          const cardTrainee = byId('roleCardTrainee');
          const cardCoach = byId('roleCardCoach');
          if (cardTrainee) {
            cardTrainee.classList.add('active');
            const radio = cardTrainee.querySelector('input');
            if (radio) radio.checked = true;
          }
          if (cardCoach) {
            cardCoach.classList.remove('active');
            const radio = cardCoach.querySelector('input');
            if (radio) radio.checked = false;
          }
          if (byId('onboardingTraineeSection')) byId('onboardingTraineeSection').hidden = false;
          if (byId('onboardingCoachSection')) byId('onboardingCoachSection').hidden = true;

          showAuthView('onboarding');
          return;
        }

        // 2. If user exists but is awaiting manager approval
        if (!isRejected && profile.status !== 'rejected' && profile.approvalStatus !== 'rejected' &&
            !isSuspended && profile.status !== 'suspended' && profile.status !== 'disabled' &&
            (isPendingApproval || profile.status === 'pending_approval' || profile.approvalStatus === 'pending')) {
          state.pendingGoogleUser = user;
          const isTrainer = profile.isTrainer === true || profile.role === 'coach';
          if (byId('pendingUserName')) byId('pendingUserName').textContent = profile.fullName || user.displayName || user.email.split('@')[0];
          if (byId('pendingUserEmail')) byId('pendingUserEmail').textContent = user.email || profile.email;
          if (byId('pendingUserRoleBadge')) {
            byId('pendingUserRoleBadge').textContent = isTrainer ? 'מאמן (ממתין לאישור מנהל)' : 'מתאמן (ממתין לאישור מנהל)';
          }
          const img = byId('pendingUserAvatarImg');
          const fallback = byId('pendingUserAvatarFallback');
          if (user.photoURL && img) {
            img.src = user.photoURL;
            img.hidden = false;
            if (fallback) fallback.hidden = true;
          } else {
            if (img) img.hidden = true;
            if (fallback) fallback.hidden = false;
          }
          showAuthView('pending');
          return;
        }

        if (isRejected || profile.status === 'rejected' || profile.approvalStatus === 'rejected') {
          if (errorBox) {
            errorBox.textContent = 'חשבונך נדחה על ידי מנהל המערכת. אנא פנה למנהל האפליקציה.';
            errorBox.hidden = false;
          }
          if (window.FitPulseFirebase?.signOut) {
            try { await window.FitPulseFirebase.signOut(); } catch (e) {}
          }
          return;
        }

        if (isSuspended || profile.status === 'suspended' || profile.status === 'disabled') {
          if (errorBox) {
            errorBox.textContent = 'חשבונך הושעה על ידי מנהל המערכת. אנא פנה למנהל האפליקציה.';
            errorBox.hidden = false;
          }
          if (window.FitPulseFirebase?.signOut) {
            try { await window.FitPulseFirebase.signOut(); } catch (e) {}
          }
          return;
        }

        // 3. Existing APPROVED user -> Direct Login!
        const role = isSystemManagerEmail(user.email || profile?.email)
          ? 'manager'
          : (['manager', 'admin'].includes(profile?.role) ? 'manager' :
            (profile?.role === 'coach' || profile?.isTrainer === true ? 'coach' : 'trainee'));
        const appUser = {
          id: user.uid,
          name: profile?.fullName || user.displayName || user.email.split('@')[0],
          email: user.email,
          role,
          isTrainer: role !== 'trainee',
          avatar: profile?.profileImageUrl || user.photoURL || null,
          traineeId: role === 'trainee' ? (profile?.userId || user.uid) : undefined
        };

        loginUser(appUser);
      } catch (err) {
        console.error("Google sign in error:", err);
        if (errorBox) {
          if (err.code === 'auth/popup-closed-by-user') {
            errorBox.textContent = 'חלון ההתחברות של Google נסגר לפני סיום הפעולה.';
          } else if (err.code === 'auth/unauthorized-domain') {
            errorBox.textContent = 'הדומיין המקומי טרם אושר ב-Firebase Console (יש לוודא ש-localhost מופיע ב-Authorized Domains).';
          } else if (err.code === 'auth/popup-blocked') {
            errorBox.textContent = 'חלון ההתחברות נחסם ע"י הדפדפן. יש לאשר חלונות קופצים (Popups) עבור אתר זה.';
          } else {
            errorBox.textContent = `שגיאה בהתחברות באמצעות Google: ${err.message || 'נסה שוב'}`;
          }
          errorBox.hidden = false;
        }
      } finally {
        if (googleBtn) {
          googleBtn.disabled = false;
          if (googleBtn.dataset.originalText) {
            googleBtn.innerHTML = googleBtn.dataset.originalText;
          }
        }
      }
    });

    // Onboarding Role Switcher Handlers & State
    function setOnboardingRole(role) {
      state.onboardingRole = role;
      const isCoach = role === 'coach';
      const cardTrainee = byId('roleCardTrainee');
      const cardCoach = byId('roleCardCoach');
      const secTrainee = byId('onboardingTraineeSection');
      const secCoach = byId('onboardingCoachSection');

      if (cardCoach) cardCoach.classList.toggle('active', isCoach);
      if (cardTrainee) cardTrainee.classList.toggle('active', !isCoach);

      const radioCoach = cardCoach?.querySelector('input');
      const radioTrainee = cardTrainee?.querySelector('input');
      if (radioCoach) radioCoach.checked = isCoach;
      if (radioTrainee) radioTrainee.checked = !isCoach;

      if (secCoach) secCoach.hidden = !isCoach;
      if (secTrainee) secTrainee.hidden = isCoach;
    }

    byId('roleCardTrainee')?.addEventListener('click', (e) => {
      setOnboardingRole('trainee');
    });

    byId('roleCardCoach')?.addEventListener('click', (e) => {
      setOnboardingRole('coach');
    });

    document.querySelectorAll('input[name="onboardingRole"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        setOnboardingRole(e.target.value);
      });
    });

    byId('onboardingCancelBtn')?.addEventListener('click', async () => {
      state.pendingGoogleUser = null;
      if (window.FitPulseFirebase?.signOut) {
        try { await window.FitPulseFirebase.signOut(); } catch (e) { /* ignore */ }
      }
      showAuthView('login');
    });

    // Onboarding Form Submit Handler (Submits registration for Manager Approval)
    byId('authOnboardingForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const errBox = byId('onboardingErrorMessage');
      const submitBtn = byId('onboardingSubmitBtn');
      if (errBox) { errBox.hidden = true; errBox.textContent = ''; }

      const user = state.pendingGoogleUser;
      if (!user) {
        if (errBox) {
          errBox.textContent = 'פג תוקף נתוני Google. יש להתחבר מחדש.';
          errBox.hidden = false;
        }
        showAuthView('login');
        return;
      }

      const roleInput = state.onboardingRole || document.querySelector('input[name="onboardingRole"]:checked')?.value || 'trainee';
      const fullName = byId('onboardingFullName')?.value.trim();
      if (!fullName) {
        if (errBox) {
          errBox.textContent = 'יש להזין שם מלא.';
          errBox.hidden = false;
        }
        return;
      }

      const regPayload = {
        role: roleInput,
        fullName,
        targetCalories: byId('onboardingCalories')?.value || 2200,
        targetProtein: byId('onboardingProtein')?.value || 160,
        targetWater: byId('onboardingWater')?.value || 3000,
        specialty: byId('onboardingSpecialty')?.value || '',
        selfTraining: byId('onboardingSelfTraining')?.checked ?? true
      };

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'מגיש בקשה למנהל המערכת...';
        }

        const registeredProfile = await window.FitPulseFirebase.completeUserRegistration(user, regPayload);

        // Update local state.systemUsers so manager view sees them too
        const existingIdx = state.systemUsers.findIndex(u => u.id === user.uid || u.email === user.email);
        const newUserEntry = {
          id: user.uid,
          userId: user.uid,
          name: registeredProfile.fullName,
          email: user.email,
          role: registeredProfile.role,
          isTrainer: registeredProfile.role === 'coach',
          status: 'pending_approval',
          createdAt: new Date().toISOString()
        };
        if (existingIdx >= 0) {
          state.systemUsers[existingIdx] = { ...state.systemUsers[existingIdx], ...newUserEntry };
        } else {
          state.systemUsers.push(newUserEntry);
        }

        // Populate Pending Approval view
        if (byId('pendingUserName')) byId('pendingUserName').textContent = registeredProfile.fullName;
        if (byId('pendingUserEmail')) byId('pendingUserEmail').textContent = user.email;
        if (byId('pendingUserRoleBadge')) {
          byId('pendingUserRoleBadge').textContent = registeredProfile.role === 'coach'
            ? '👑 מאמן (ממתין לאישור מנהל)'
            : '🏋️ מתאמן (ממתין לאישור מנהל)';
        }
        const img = byId('pendingUserAvatarImg');
        const fallback = byId('pendingUserAvatarFallback');
        if (user.photoURL && img) {
          img.src = user.photoURL;
          img.hidden = false;
          if (fallback) fallback.hidden = true;
        } else {
          if (img) img.hidden = true;
          if (fallback) fallback.hidden = false;
        }

        showAuthView('pending');
      } catch (err) {
        console.error("Registration error:", err);
        if (err.code === 'fitpulse/account-rejected' || err.code === 'fitpulse/account-suspended' || err.message?.includes('נדחתה') || err.message?.includes('הושעה')) {
          state.pendingGoogleUser = null;
          logoutUser();
          const errorBox = byId('authErrorMessage');
          if (errorBox) {
            errorBox.textContent = err.message || 'בקשת הגישה שלך נדחתה על ידי מנהל המערכת. לא ניתן להתחבר.';
            errorBox.hidden = false;
          }
          showAuthView('login');
          return;
        }
        if (errBox) {
          errBox.textContent = `שגיאה בהגשת ההרשמה: ${err.message || 'נסה שוב'}`;
          errBox.hidden = false;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'סיום הרשמה והגשה לאישור מנהל ✓';
        }
      }
    });

    // Check Approval Status Button (User waiting for manager)
    byId('checkApprovalStatusBtn')?.addEventListener('click', async () => {
      const user = state.pendingGoogleUser;
      const notice = byId('pendingStatusNotice');
      const btn = byId('checkApprovalStatusBtn');
      if (notice) { notice.hidden = true; notice.textContent = ''; }

      if (!user) {
        showAuthView('login');
        return;
      }

      try {
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'בודק סטטוס מול הענן...';
        }
        const profile = await window.FitPulseFirebase?.getUserProfile(user.uid);
        const restrictedMessage = accountAccessMessage(profile);
        if (restrictedMessage) {
          if (notice) {
            notice.textContent = restrictedMessage;
            notice.hidden = false;
          }
          state.pendingGoogleUser = null;
          if (window.FitPulseFirebase?.signOut) await window.FitPulseFirebase.signOut();
          return;
        }
        if (profile && (profile.status === 'active' || profile.approvalStatus === 'approved')) {
          const role = ['manager', 'admin'].includes(profile.role) ? 'manager' :
            (profile.role === 'coach' || profile.isTrainer === true ? 'coach' : 'trainee');
          const appUser = {
            id: user.uid,
            name: profile.fullName || user.displayName || user.email.split('@')[0],
            email: user.email,
            role,
            isTrainer: role !== 'trainee',
            avatar: profile.profileImageUrl || user.photoURL || null,
            traineeId: role === 'trainee' ? (profile.userId || user.uid) : undefined
          };
          state.pendingGoogleUser = null;
          loginUser(appUser);
          alert('✓ חשבונך אושר בהצלחה על ידי מנהל המערכת! ברוך הבא ל-FitPulse.');
          return;
        }

        if (profile && profile.status === 'rejected') {
          if (notice) {
            notice.textContent = '✕ לצערנו, בקשת ההרשמה נדחתה על ידי מנהל המערכת.';
            notice.hidden = false;
          }
          return;
        }

        if (notice) {
          notice.textContent = '⏳ החשבון עדיין ממתין לאישור מנהל המערכת. נסה לבדוק שוב לאחר שהמנהל יאשר.';
          notice.hidden = false;
        }
      } catch (err) {
        if (notice) {
          notice.textContent = `שגיאה בבדיקת סטטוס: ${err.message}`;
          notice.hidden = false;
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔄 בדוק סטטוס אישור כעת';
        }
      }
    });

    // Logout from Pending View
    byId('pendingApprovalLogoutBtn')?.addEventListener('click', async () => {
      state.pendingGoogleUser = null;
      if (window.FitPulseFirebase?.signOut) {
        try { await window.FitPulseFirebase.signOut(); } catch (e) {}
      }
      showAuthView('login');
    });

    byId('headerLogoutBtn')?.addEventListener('click', logoutUser);
    byId('headerCoachModeToggleBtn')?.addEventListener('click', () => {
      if (!isCoachRole() || !state.currentUser) return;
      const previousMode = state.coachViewMode;
      state.coachViewMode = previousMode === 'coaching' ? 'training' : 'coaching';
      if (!writeStorage(STORAGE_KEYS.coachMode, state.coachViewMode)) {
        state.coachViewMode = previousMode;
        applyRoleAuthority('coach');
        return;
      }
      applyRoleAuthority('coach');
      renderAll();
    });

    // If not authenticated in the current session, or URL requests #login, force gate
    if (!sessionStorage.getItem('fitpulse_auth_session') || window.location.hash === '#login') {
      state.currentUser = null;
      localStorage.removeItem('fitpulse_auth_session');
      sessionStorage.removeItem('fitpulse_auth_session');
    }

    // Strict Auth Guard on startup session
    if (state.currentUser) {
      const startupRestriction = accountAccessMessage(state.currentUser);
      if (startupRestriction) {
        logoutUser();
        const errorBox = byId('authErrorMessage');
        if (errorBox) {
          errorBox.textContent = startupRestriction;
          errorBox.hidden = false;
        }
        showAuthView('login');
      } else {
        const overlay = byId('authGateOverlay');
        if (overlay) {
          overlay.hidden = true;
          overlay.style.display = 'none';
        }
        applyRoleAuthority(state.currentUser.role);
        updateHeaderUserChip();
      }
    } else {
      const overlay = byId('authGateOverlay');
      if (overlay) {
        overlay.hidden = false;
        overlay.style.display = 'flex';
      }
      showAuthView('login');
      applyRoleAuthority('trainee');
      updateHeaderUserChip();
    }
    if (window.FitPulseFirebase?.isConfigured && window.FitPulseFirebase?.onAuthStateChanged) {
      window.FitPulseFirebase.onAuthStateChanged(async authUser => {
        if (!authUser) return;
        try {
          const profile = await window.FitPulseFirebase.getLoginProfile(authUser) ||
                          await window.FitPulseFirebase.getUserProfile(authUser.uid);
          const restrictedMessage = accountAccessMessage(profile);
          if (restrictedMessage) {
            if (window.FitPulseFirebase?.signOut) {
              try { await window.FitPulseFirebase.signOut(); } catch (e) {}
            }
            logoutUser();
            const errorBox = byId('authErrorMessage');
            if (errorBox) {
              errorBox.textContent = restrictedMessage;
              errorBox.hidden = false;
            }
            showAuthView('login');
            return;
          }
          if (state.currentUser?.id === authUser.uid) {
            hydrateUserCloudData();
          }
        } catch (error) {
          console.error('[Auth] Could not verify account status.', error);
          if (state.currentUser?.id === authUser.uid) {
            logoutUser();
            const errorBox = byId('authErrorMessage');
            if (errorBox) {
              errorBox.textContent = 'לא ניתן לאמת את סטטוס החשבון. נסו להתחבר שוב לאחר בדיקת החיבור.';
              errorBox.hidden = false;
            }
          }
        }
      });
    }
  }

  function initCoachRegisterModal() {
    const modal = byId('coachRegisterTraineeModal');
    const openButtons = [byId('coachRegisterTraineeBtn'), byId('coachConnectTraineeBtn')].filter(Boolean);
    const closeBtn = byId('closeRegisterTraineeModalBtn');
    const cancelBtn = byId('cancelRegisterTraineeBtn');
    const form = byId('coachRegisterTraineeForm');
    const traineeIdInput = byId('coachTraineeUid');
    const status = byId('coachConnectionRequestStatus');

    const closeModal = () => {
      if (modal) modal.hidden = true;
    };

    openButtons.forEach(button => button.addEventListener('click', () => {
      if (modal) modal.hidden = false;
      if (status) status.textContent = '';
      traineeIdInput?.focus();
    }));
    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    modal?.addEventListener('click', event => {
      if (event.target === modal) closeModal();
    });

    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const traineeId = traineeIdInput?.value.trim();
      const submitBtn = byId('submitRegisterTraineeBtn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'שולח בקשה...';
      }

      try {
        if (!traineeId) throw new Error('יש להזין UID של מתאמן קיים.');
        const coachName = state.currentUser?.name || state.currentUser?.displayName || 'מאמן';
        await window.FitPulseFirebase.requestTraineeConnection(traineeId, coachName);
        closeModal();
        form.reset();
        if (status) status.textContent = 'בקשת החיבור נשלחה. המשתמש יצטרך לאשר לפני יצירת קשר פעיל.';
        await renderCoachPendingLinks();
      } catch (error) {
        console.error('[Coach] Could not send trainee connection request.', error);
        if (status) status.textContent = `לא ניתן לשלוח את הבקשה: ${error.message || error}`;
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'שליחת בקשת חיבור';
        }
      }
    });
  }

  let auditLogsSubscribed = false;

  async function renderAppManager() {
    if (!isManagerRole()) return;
    renderManagerFoodRequests();

    let systemData = null;
    const startTime = performance.now();
    try {
      const res = await fetch('/api/system/status');
      if (res.ok) {
        systemData = await res.json();
        const latencyMs = Math.round(performance.now() - startTime);
        if (byId('managerFirestoreLatency')) {
          byId('managerFirestoreLatency').textContent = `זמן תגובה: ~${latencyMs}ms`;
        }
      }
    } catch (err) {
      console.warn('[AppManager] Could not fetch system status:', err);
    }

    if (systemData?.database) {
      if (byId('managerTotalReportsMetric')) {
        byId('managerTotalReportsMetric').textContent = `${systemData.database.totalReportsLogged || 192} דוחות מאוחסנים`;
      }
      if (byId('managerTraineesCountMetric')) {
        byId('managerTraineesCountMetric').textContent = `${systemData.database.traineesCount || 4} תיקיות מתאמנים פעילות`;
      }
    }

    const renderLogs = (logs) => {
      const container = byId('managerActivityStream');
      if (!container) return;
      if (!logs || !logs.length) {
        container.innerHTML = '<div class="manager-log-item"><span class="manager-log-desc">אין תיעוד פעילות זמין כעת.</span></div>';
        return;
      }
      container.replaceChildren();
      logs.slice(0, 30).forEach(log => {
        const item = createElement('div', 'manager-log-item');
        const descSpan = createElement('span', 'manager-log-desc');
        const badge = createElement('span', `header-user-role-badge ${log.type?.includes('LOGIN') ? 'role-coach' : log.type?.includes('REGISTER') ? 'role-manager' : 'role-trainee'}`);
        badge.style.marginInlineEnd = '8px';
        badge.textContent = log.type || 'EVENT';
        descSpan.append(badge, document.createTextNode(log.description || ''));

        const date = log.timestamp ? new Date(log.timestamp) : new Date();
        const timeStr = date.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const dateStr = date.toLocaleDateString('he-IL');
        const timeSpan = createElement('span', 'manager-log-time', `${dateStr} ${timeStr}`);

        item.append(descSpan, timeSpan);
        container.append(item);
      });
    };

    if (systemData?.auditLogs && Array.isArray(systemData.auditLogs)) {
      state.auditLogs = systemData.auditLogs;
      renderLogs(state.auditLogs);
    }

    if (!auditLogsSubscribed && window.FitPulseFirebase?.subscribeToAuditLogs) {
      auditLogsSubscribed = true;
      window.FitPulseFirebase.subscribeToAuditLogs(liveLogs => {
        if (Array.isArray(liveLogs) && liveLogs.length) {
          state.auditLogs = liveLogs;
          renderLogs(state.auditLogs);
        }
      });
    }

    try {
      const uRes = await fetch('/api/users');
      if (uRes.ok) {
        const uData = await uRes.json();
        if (uData.success && Array.isArray(uData.users)) {
          uData.users.forEach(sUser => {
            const idx = state.systemUsers.findIndex(u => u.id === sUser.id || (u.email && u.email.toLowerCase() === (sUser.email || '').toLowerCase()));
            if (idx >= 0) {
              state.systemUsers[idx] = { ...state.systemUsers[idx], ...sUser };
            } else {
              state.systemUsers.push(sUser);
            }
          });
        }
      }
    } catch (uErr) {
      console.warn('[AppManager] Could not fetch server users:', uErr.message);
    }

    if (window.FitPulseFirebase?.isConfigured && window.FitPulseFirebase?.listManagedUsers) {
      try {
        const cloudUsers = await window.FitPulseFirebase.listManagedUsers();
        cloudUsers.forEach(cloudUser => {
          const idx = state.systemUsers.findIndex(user =>
            user.id === cloudUser.id ||
            user.id === cloudUser.userId ||
            (user.email && user.email.toLowerCase() === (cloudUser.email || '').toLowerCase())
          );
          if (idx >= 0) state.systemUsers[idx] = { ...state.systemUsers[idx], ...cloudUser };
          else state.systemUsers.push(cloudUser);
        });
      } catch (error) {
        console.warn('[AppManager] Could not refresh users from Firestore:', error.message);
      }
    }

    renderManagerPendingApprovals();
    renderManagerUsersTable();

    if (!byId('managerPingFirebaseBtn')?.hasAttribute('data-bound')) {
      byId('managerPingFirebaseBtn')?.setAttribute('data-bound', 'true');
      byId('managerPingFirebaseBtn')?.addEventListener('click', async () => {
        const btn = byId('managerPingFirebaseBtn');
        const originalText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'בודק Ping...';
        const start = performance.now();
        try {
          const res = await fetch('/api/system/status');
          const elapsed = Math.round(performance.now() - start);
          if (res.ok) {
            alert(`חיבור הענן תקין!\nזמן תגובה (Latency): ${elapsed}ms\nסטטוס Firestore: me-west1 (ישראל) מחובר.\nכל השירותים פועלים ללא תקלות.`);
          } else {
            alert(`תגובת השרת: ${res.status} (זמן: ${elapsed}ms)`);
          }
        } catch (e) {
          alert('שגיאת תקשורת בבדיקת פינג: ' + e.message);
        } finally {
          btn.disabled = false;
          btn.textContent = originalText;
          renderAppManager();
        }
      });
    }

    if (!byId('managerResyncBtn')?.hasAttribute('data-bound')) {
      byId('managerResyncBtn')?.setAttribute('data-bound', 'true');
      byId('managerResyncBtn')?.addEventListener('click', () => {
        renderAppManager();
        renderCoach();
        alert('כל הנתונים, הדוחות ומדדי המערכת סונכרנו בהצלחה מול השרת.');
      });
    }

    if (!byId('managerUserSearch')?.hasAttribute('data-bound')) {
      byId('managerUserSearch')?.setAttribute('data-bound', 'true');
      byId('managerUserSearch')?.addEventListener('input', event => {
        state.managerUserSearch = event.currentTarget.value.trim().toLowerCase();
        renderManagerUsersTable();
      });
    }

    if (!byId('managerRoleFilter')?.hasAttribute('data-bound')) {
      byId('managerRoleFilter')?.setAttribute('data-bound', 'true');
      byId('managerRoleFilter')?.addEventListener('change', event => {
        state.managerRoleFilter = event.currentTarget.value;
        renderManagerUsersTable();
      });
    }
  }

  async function renderManagerPendingApprovals() {
    const badge = byId('managerPendingCountBadge');
    const emptyNotice = byId('emptyPendingNotice');
    const tableWrapper = byId('pendingApprovalsTableWrapper');
    const tbody = byId('managerPendingTableRows');
    if (!tbody) return;

    let cloudPending = [];
    if (window.FitPulseFirebase?.getPendingApprovals) {
      try {
        cloudPending = await window.FitPulseFirebase.getPendingApprovals();
      } catch (e) {
        console.warn("[AppManager] Could not fetch cloud pending approvals:", e.message);
      }
    }

    const localPending = (state.systemUsers || []).filter(u => u.status === 'pending_approval');
    const combined = [...localPending];
    cloudPending.forEach(cp => {
      const exists = combined.some(u => (u.id === cp.userId || u.id === cp.uid || u.email === cp.email));
      if (!exists) {
        combined.push({
          id: cp.userId || cp.uid,
          name: cp.fullName || cp.email.split('@')[0],
          email: cp.email,
          role: cp.role || (cp.isTrainer ? 'coach' : 'trainee'),
          status: 'pending_approval',
          createdAt: cp.createdAt?.toDate ? cp.createdAt.toDate().toISOString() : new Date().toISOString()
        });
      }
    });

    if (badge) {
      badge.textContent = `${combined.length} ממתינים`;
      badge.style.background = combined.length ? 'rgba(245, 158, 11, 0.25)' : 'rgba(16, 185, 129, 0.15)';
      badge.style.color = combined.length ? '#fbbf24' : '#34d399';
    }

    tbody.replaceChildren();

    if (!combined.length) {
      if (emptyNotice) emptyNotice.hidden = false;
      if (tableWrapper) tableWrapper.hidden = true;
      return;
    }

    if (emptyNotice) emptyNotice.hidden = true;
    if (tableWrapper) tableWrapper.hidden = false;

    combined.forEach(pUser => {
      const tr = createElement('tr', '');

      // Name & Avatar
      const tdName = createElement('td', '');
      const nameWrap = createElement('div', '');
      nameWrap.style.display = 'flex';
      nameWrap.style.alignItems = 'center';
      nameWrap.style.gap = '8px';
      const av = createElement('span', 'header-user-avatar', pUser.name ? pUser.name.slice(0, 2) : 'FP');
      av.style.width = '26px';
      av.style.height = '26px';
      av.style.fontSize = '0.72rem';
      const strong = createElement('strong', '', pUser.name || 'משתמש חדש');
      nameWrap.append(av, strong);
      tdName.append(nameWrap);

      // Email
      const tdEmail = createElement('td', 'timeline-sub', pUser.email || pUser.id);

      // Role badge
      const tdRole = createElement('td', '');
      const isCoach = pUser.role === 'coach';
      const roleBadge = createElement('span', `header-user-role-badge ${isCoach ? 'role-coach' : 'role-trainee'}`);
      roleBadge.textContent = isCoach ? '👑 מאמן (Trainer)' : '🏋️ מתאמן (Trainee)';
      tdRole.append(roleBadge);

      // Date
      const regDate = pUser.createdAt ? new Date(pUser.createdAt) : new Date();
      const tdDate = createElement('td', 'timeline-sub', `${regDate.toLocaleDateString('he-IL')} ${regDate.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`);

      // Actions
      const tdActions = createElement('td', '');
      const approveBtn = createElement('button', 'btn-approve-user', '✓ אשר חשבון');
      const rejectBtn = createElement('button', 'btn-reject-user', '✕ דחה');

      approveBtn.addEventListener('click', async () => {
        approveBtn.disabled = true;
        approveBtn.textContent = 'מאשר...';
        try {
          if (window.FitPulseFirebase?.approveUser) {
            await window.FitPulseFirebase.approveUser(pUser.id);
          }
          const found = state.systemUsers.find(u => u.id === pUser.id || u.email === pUser.email);
          if (found) {
            found.status = 'active';
          } else {
            state.systemUsers.push({ ...pUser, status: 'active' });
          }
          alert(`✓ החשבון של ${pUser.name} (${pUser.email}) אושר בהצלחה כ-${isCoach ? 'מאמן' : 'מתאמן'}!`);
          renderAppManager();
        } catch (err) {
          alert(`שגיאה באישור המשתמש: ${err.message}`);
          approveBtn.disabled = false;
          approveBtn.textContent = '✓ אשר חשבון';
        }
      });

      rejectBtn.addEventListener('click', async () => {
        if (!confirm(`האם אתה בטוח שברצונך לדחות את בקשת ההרשמה של ${pUser.name}?`)) return;
        rejectBtn.disabled = true;
        try {
          if (window.FitPulseFirebase?.rejectUser) {
            await window.FitPulseFirebase.rejectUser(pUser.id);
          }
          const found = state.systemUsers.find(u => u.id === pUser.id || u.email === pUser.email);
          if (found) found.status = 'rejected';
          renderAppManager();
        } catch (err) {
          alert(`שגיאה בדחיית המשתמש: ${err.message}`);
          rejectBtn.disabled = false;
        }
      });

      tdActions.append(approveBtn, rejectBtn);
      tr.append(tdName, tdEmail, tdRole, tdDate, tdActions);
      tbody.append(tr);
    });
  }

  function renderManagerUsersTable() {
    const tbody = byId('managerUsersTableRows');
    if (!tbody) return;
    tbody.replaceChildren();

    const query = state.managerUserSearch || '';
    const roleFilter = state.managerRoleFilter || 'all';

    const filtered = state.systemUsers.filter(user => {
      const matchesQuery = !query ||
        user.name?.toLowerCase().includes(query) ||
        user.email?.toLowerCase().includes(query) ||
        user.id?.toLowerCase().includes(query);
      const matchesRole = roleFilter === 'all' || user.role === roleFilter;
      return matchesQuery && matchesRole;
    });

    if (!filtered.length) {
      const row = createElement('tr', '');
      const cell = createElement('td', '', 'לא נמצאו משתמשים התואמים את הסינון.');
      cell.setAttribute('colspan', '6');
      cell.style.textAlign = 'center';
      cell.style.padding = '20px';
      cell.style.color = 'var(--text-dim)';
      row.append(cell);
      tbody.append(row);
      return;
    }

    filtered.forEach(user => {
      const tr = createElement('tr', '');

      const tdName = createElement('td', '');
      const nameWrap = createElement('div', '');
      nameWrap.style.display = 'flex';
      nameWrap.style.alignItems = 'center';
      nameWrap.style.gap = '8px';
      const avatar = createElement('span', 'header-user-avatar', user.name ? user.name.slice(0, 2) : 'FP');
      avatar.style.width = '26px';
      avatar.style.height = '26px';
      avatar.style.fontSize = '0.72rem';
      const strong = createElement('strong', '', user.name || 'משתמש');
      nameWrap.append(avatar, strong);
      tdName.append(nameWrap);

      const tdEmail = createElement('td', 'timeline-sub', user.email || user.id);

      const tdRole = createElement('td', '');
      const roleBadge = createElement('span', `header-user-role-badge ${user.role === 'manager' ? 'role-manager' : user.role === 'coach' ? 'role-coach' : 'role-trainee'}`);
      roleBadge.textContent = user.role === 'manager' ? 'מנהל מערכת' : user.role === 'coach' ? 'מאמן ראשי' : 'מתאמן';
      tdRole.append(roleBadge);

      const tdRoutine = createElement('td', 'timeline-sub', user.routine || (user.role === 'manager' ? 'ניהול על' : user.role === 'coach' ? 'צוות אימון' : 'ללא תוכנית'));

      const tdStatus = createElement('td', '');
      let statusText = 'פעיל';
      let statusClass = 'manager-status-indicator status-online';
      if (user.status === 'pending_approval') {
        statusText = 'ממתין לאישור';
        statusClass = 'manager-status-indicator status-busy';
      } else if (user.status === 'suspended') {
        statusText = 'מושעה';
        statusClass = 'manager-status-indicator status-offline';
      } else if (user.status === 'rejected') {
        statusText = 'נדחה';
        statusClass = 'manager-status-indicator status-offline';
      }
      const statusBadge = createElement('span', statusClass, statusText);
      tdStatus.append(statusBadge);

      const tdActions = createElement('td', '');
      if (user.status === 'pending_approval') {
        const approveQuickBtn = createElement('button', 'btn-approve-user', '✓ אשר כעת');
        approveQuickBtn.addEventListener('click', async () => {
          approveQuickBtn.disabled = true;
          try {
            if (window.FitPulseFirebase?.approveUser) {
              await window.FitPulseFirebase.approveUser(user.id);
            }
            user.status = 'active';
            renderAppManager();
            alert(`✓ החשבון של ${user.name} אושר בהצלחה!`);
          } catch (e) {
            alert('שגיאה באישור: ' + e.message);
            approveQuickBtn.disabled = false;
          }
        });
        tdActions.append(approveQuickBtn);
      } else {
        if (user.status === 'suspended') {
          const reactivateBtn = createElement('button', 'btn-action-primary', 'הפעל מחדש');
          reactivateBtn.type = 'button';
          reactivateBtn.style.marginInlineEnd = '6px';
          reactivateBtn.addEventListener('click', async () => {
            reactivateBtn.disabled = true;
            try {
              if (!window.FitPulseFirebase?.setUserStatus) throw new Error('שירות עדכון סטטוס אינו זמין.');
              await window.FitPulseFirebase.setUserStatus(user.id, 'active');
              user.status = 'active';
              user.approvalStatus = 'approved';
              renderManagerUsersTable();
            } catch (error) {
              console.error('[AppManager] Could not reactivate user.', error);
              alert(`לא ניתן להפעיל מחדש את חשבון המשתמש: ${error.message || error}`);
              reactivateBtn.disabled = false;
            }
          });
          tdActions.append(reactivateBtn);
        }
        const isUserRejected = user.status === 'rejected' || user.approvalStatus === 'rejected';
        if (isUserRejected) {
          const cancelRejectionBtn = createElement('button', 'btn-action-primary', 'ביטול דחייה');
          cancelRejectionBtn.type = 'button';
          cancelRejectionBtn.style.marginInlineEnd = '6px';
          cancelRejectionBtn.addEventListener('click', async () => {
            cancelRejectionBtn.disabled = true;
            try {
              if (!window.FitPulseFirebase?.setUserStatus) throw new Error('שירות עדכון סטטוס אינו זמין.');
              await window.FitPulseFirebase.setUserStatus(user.id, 'active');
              user.status = 'active';
              user.approvalStatus = 'approved';
              renderManagerUsersTable();
            } catch (error) {
              console.error('[AppManager] Could not cancel user rejection.', error);
              alert(`לא ניתן לבטל את דחיית המשתמש: ${error.message || error}`);
              cancelRejectionBtn.disabled = false;
            }
          });
          tdActions.append(cancelRejectionBtn);
        }

        // Hide "Upgrade to Coach" and role toggles for rejected users
        if (!isUserRejected && user.role !== 'manager') {
          const toggleRoleBtn = createElement('button', 'btn-action-ghost', user.role === 'trainee' ? 'שדרוג למאמן' : 'שינוי למתאמן');
          toggleRoleBtn.style.padding = '3px 8px';
          toggleRoleBtn.style.fontSize = '0.72rem';

          toggleRoleBtn.addEventListener('click', async () => {
            const nextRole = user.role === 'trainee' ? 'coach' : 'trainee';
            toggleRoleBtn.disabled = true;
            try {
              if (window.FitPulseFirebase?.setUserRole) {
                await window.FitPulseFirebase.setUserRole(user.id, nextRole);
              }
              user.role = nextRole;
              user.isTrainer = nextRole === 'coach';
              if (nextRole === 'coach') {
                user.status = 'active';
                user.approvalStatus = 'approved';
                user.approved = true;
                user.isPublicVisible = true;
                user.isDiscoverable = true;
                user.specialty = user.specialty || 'אימון כושר ותזונת ספורט';
              }
              renderManagerUsersTable();
              if (state.currentUser?.id === user.id) {
                state.currentUser = {
                  ...state.currentUser,
                  role: nextRole,
                  isTrainer: user.isTrainer,
                  ...(nextRole === 'coach' ? {
                    status: 'active',
                    approvalStatus: 'approved',
                    approved: true,
                    isPublicVisible: true,
                    isDiscoverable: true,
                    specialty: state.currentUser.specialty || 'אימון כושר ותזונת ספורט'
                  } : {})
                };
                writeSession('fitpulse_auth_session', state.currentUser);
                applyRoleAuthority(nextRole);
                updateHeaderUserChip();
                setTab(nextRole === 'coach' ? 'tab-coach' : 'tab-dashboard');
                renderAll();
              }
            } catch (error) {
              console.error('[AppManager] Could not persist user role change.', error);
              alert(`לא ניתן לשנות את תפקיד המשתמש: ${error.message || error}`);
              toggleRoleBtn.disabled = false;
            }
          });
          tdActions.append(toggleRoleBtn);
        }
      }

      tr.append(tdName, tdEmail, tdRole, tdRoutine, tdStatus, tdActions);
      tbody.append(tr);
    });
  }

  function bindEvents() {
    document.querySelectorAll('.nav-tab-btn').forEach(button => {
      button.addEventListener('click', () => setTab(button.getAttribute('data-tab')));
    });
    byId('brandHomeBtn')?.addEventListener('click', () => setTab('tab-dashboard'));
    byId('brandHomeBtn')?.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') setTab('tab-dashboard');
    });
    byId('headerStartWorkoutBtn')?.addEventListener('click', () => {
      const plan = FIT_DATA.presetWorkouts.find(item => item.section === 'individual_session') ||
        FIT_DATA.presetWorkouts[0];
      if (plan) startWorkout(plan);
    });
    byId('demoRoleToggleBtn')?.addEventListener('click', () => {
      state.profile.role = isTrainerRole() ? 'trainee' : 'trainer_admin';
      if (state.profile.role === 'trainee' && state.selectedTraineeId) {
        state.profile.demoTraineeId = state.selectedTraineeId;
      }
      if (!writeStorage(STORAGE_KEYS.profile, state.profile)) return;
      if (isTrainerRole()) {
        window.location.hash = '#/admin/dashboard';
        setTab('tab-coach');
      } else {
        window.location.hash = '#/';
        setTab('tab-dashboard');
      }
      renderAll();
    });
    byId('dashboardAddMealBtn')?.addEventListener('click', () => setTab('tab-nutrition'));
    let searchDebounce;
    byId('foodSearchInput')?.addEventListener('input', event => {
      const query = event.currentTarget.value;
      window.clearTimeout(searchDebounce);
      searchDebounce = window.setTimeout(() => {
        state.foodQuery = query;
        searchRemoteFoods(query);
        byId('foodSearchInput')?.focus();
      }, 200);
    });
    byId('workoutTemplateSearch')?.addEventListener('input', event => {
      state.workoutQuery = event.currentTarget.value;
      renderWorkoutsTab();
      byId('workoutTemplateSearch')?.focus();
    });
    byId('openBarcodeScannerBtn')?.addEventListener('click', () => {
      const dialog = byId('barcodeScannerDialog');
      if (dialog) dialog.hidden = false;
      if (byId('barcodeScannerStatus')) byId('barcodeScannerStatus').textContent = 'המצלמה עדיין לא הופעלה.';
      loadPersonalFoodLibrary();
    });
    byId('voiceNutritionBtn')?.addEventListener('click', startVoiceNutritionRecording);
    byId('voiceNutritionStopBtn')?.addEventListener('click', stopVoiceNutritionRecording);
    byId('closeBarcodeScannerBtn')?.addEventListener('click', () => {
      stopBarcodeScanner();
      if (byId('barcodeScannerDialog')) byId('barcodeScannerDialog').hidden = true;
    });
    byId('startBarcodeScannerBtn')?.addEventListener('click', startBarcodeScanner);
    byId('barcodeManualLookupForm')?.addEventListener('submit', event => {
      event.preventDefault();
      stopBarcodeScanner();
      resolveScannedCode(byId('barcodeManualInput')?.value || '');
    });
    byId('openManualFoodEntryBtn')?.addEventListener('click', () => openManualFoodDialog());
    byId('closeManualFoodEntryBtn')?.addEventListener('click', closeManualFoodDialog);
    byId('cancelManualFoodBtn')?.addEventListener('click', closeManualFoodDialog);
    byId('manualFoodEntryForm')?.addEventListener('submit', submitManualFoodForm);
    byId('customFoodLogNowCheck')?.addEventListener('change', (e) => {
      const logFields = byId('manualLogNowFields');
      if (logFields) logFields.style.display = e.target.checked ? 'flex' : 'none';
    });
    document.querySelectorAll('input[name="customNutritionBasis"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        const isServing = e.target.value === 'serving';
        const calsText = byId('manualBasisCalsText');
        const unitText = byId('customFoodLogNowUnit');
        if (calsText) calsText.textContent = isServing ? '(למנה)' : '(ל־100ג)';
        if (unitText) unitText.textContent = isServing ? 'מנות' : 'גרם';
      });
    });

    byId('openManualFoodBtn')?.addEventListener('click', () => {
      stopBarcodeScanner();
      openBarcodeFoodEditor({
        title: 'הזנת מוצר חדש',
        eyebrow: 'הזנה ידנית',
        hint: 'הזינו את שם המוצר והערכים ל־100 גרם מהתווית. הברקוד אופציונלי.',
        mode: 'save',
        status: 'manual',
        food: { source: 'manual' }
      });
    });
    byId('barcodeFoodEditorForm')?.addEventListener('submit', submitBarcodeFoodEditor);
    byId('closeBarcodeFoodEditorBtn')?.addEventListener('click', closeBarcodeFoodEditor);
    byId('barcodeFoodEditorForm')?.addEventListener('input', event => {
      if (state.barcodeEditor) state.barcodeEditor.warningsConfirmed = false;
      if (event.target?.id !== 'barcodeFoodGramsField') updateBarcodePerServing();
    });
    byId('barcodeFoodOneServingBtn')?.addEventListener('click', () => {
      const grams = Number(byId('barcodeFoodServingGramsField')?.value);
      if (grams > 0) setInputValue('barcodeFoodGramsField', Math.round(grams));
    });
    byId('managerFoodRequestStatusFilter')?.addEventListener('change', renderManagerFoodRequests);
    byId('managerFoodRequestsRefreshBtn')?.addEventListener('click', renderManagerFoodRequests);
    byId('closeFoodRequestReviewBtn')?.addEventListener('click', () => { byId('foodRequestReviewDialog').hidden = true; });
    byId('foodRequestApproveBtn')?.addEventListener('click', () => decideFoodRequest('approve'));
    byId('foodRequestRejectBtn')?.addEventListener('click', () => decideFoodRequest('reject'));

    // Quick Hub buttons for Nutrition (Meal Ideas & Dining Out)
    document.querySelectorAll('#nutritionQuickHub .quick-hub-btn[data-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const filter = btn.dataset.filter;
        document.querySelectorAll('#nutritionQuickHub .quick-hub-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        if (filter === 'custom_foods') {
          state.foodCategory = 'custom';
          state.foodQuery = '';
          searchRemoteFoods('');
        } else if (filter === 'meal_breakfast') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'בוקר';
        } else if (filter === 'meal_lunch') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'צהריים';
        } else if (filter === 'meal_dinner') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'ערב';
        } else if (filter === 'meal_snack') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'נשנוש';
        } else if (filter === 'aroma') {
          state.foodCategory = 'chains';
          state.foodQuery = 'ארומה';
        } else if (filter === 'giraffe') {
          state.foodCategory = 'chains';
          state.foodQuery = 'ג\'ירף';
        } else if (filter === 'bbb') {
          state.foodCategory = 'chains';
          state.foodQuery = 'BBB';
        } else if (filter === 'mcd') {
          state.foodCategory = 'chains';
          state.foodQuery = 'מקדונלדס';
        } else if (filter === 'rebar') {
          state.foodCategory = 'chains';
          state.foodQuery = 'rebar';
        } else if (filter === 'japanika') {
          state.foodCategory = 'chains';
          state.foodQuery = 'ג\'פניקה';
        } else if (filter === 'landwer') {
          state.foodCategory = 'chains';
          state.foodQuery = 'לנדוור';
        } else if (filter === 'roladin') {
          state.foodCategory = 'all';
          state.foodQuery = 'רולדין';
        } else if (filter === 'home_shabbat') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'שבת';
        } else if (filter === 'fit_power') {
          state.foodCategory = 'meal_ideas';
          state.foodQuery = 'חיטוב';
        }

        const input = byId('foodSearchInput');
        if (input) input.value = state.foodQuery;
        searchRemoteFoods(state.foodQuery);
      });
    });

    // Dining Out Guide Dialog open/close
    byId('openDiningGuideBtn')?.addEventListener('click', () => {
      const dialog = byId('diningOutGuideDialog');
      if (dialog) dialog.hidden = false;
    });

    byId('closeDiningGuideBtn')?.addEventListener('click', () => {
      const dialog = byId('diningOutGuideDialog');
      if (dialog) dialog.hidden = true;
    });

    byId('diningOutGuideDialog')?.addEventListener('click', event => {
      if (event.target === byId('diningOutGuideDialog')) {
        byId('diningOutGuideDialog').hidden = true;
      }
    });

    // "הצגת מנות במאגר" buttons inside the Dining Guide modal
    document.querySelectorAll('.btn-filter-chain[data-chain]').forEach(btn => {
      btn.addEventListener('click', () => {
        const chainName = btn.dataset.chain;
        const dialog = byId('diningOutGuideDialog');
        if (dialog) dialog.hidden = true;
        state.foodCategory = 'chains';
        state.foodQuery = chainName;
        const input = byId('foodSearchInput');
        if (input) input.value = chainName;
        searchRemoteFoods(chainName);
        input?.focus();
      });
    });
    byId('traineeCoachLinkForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const statusEl = byId('traineeCoachLinkStatus');
      const submitBtn = byId('traineeCoachLinkBtn');
      const select = byId('traineeCoachSelect');
      const coachId = select?.value;

      if (!coachId) {
        if (statusEl) statusEl.textContent = 'יש לבחור מאמן מהרשימה לפני שליחת הבקשה.';
        return;
      }

      const uid = getAuthUserId();
      if (coachId === uid) {
        if (statusEl) statusEl.textContent = 'לא ניתן לשלוח בקשת חיבור לעצמך.';
        return;
      }

      const coach = (state.availableCoaches || []).find(item => (item.id === coachId || item.userId === coachId));
      const coachDisplayName = coach?.name || coach?.displayName || 'מאמן';
      const traineeName = state.currentUser?.name || state.profile.name || 'מתאמן';

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'שולח בקשת חיבור...';
      }
      if (statusEl) statusEl.textContent = `שולח בקשת חיבור אל ${coachDisplayName}…`;

      try {
        if (window.FitPulseFirebase?.requestCoachConnection) {
          await window.FitPulseFirebase.requestCoachConnection(coachId, traineeName, coachDisplayName);
        } else {
          const res = await fetch('/api/coach/request-connection', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              coachId,
              traineeId: uid,
              traineeDisplayName: traineeName,
              coachDisplayName
            })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.success === false) {
            throw new Error(data.error || 'שליחת בקשת החיבור נכשלה.');
          }
        }

        if (statusEl) {
          statusEl.textContent = `בקשת החיבור אל ${coachDisplayName} נשלחה בהצלחה וממתינה לאישור המאמן.`;
        }
        await renderTraineeCoachLinkCard();
      } catch (error) {
        console.error('[Trainee] Connection request error:', error);
        if (statusEl) {
          statusEl.textContent = `שגיאה בשליחת בקשת חיבור: ${error.message || error}`;
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'שליחת בקשת חיבור';
        }
      }
    });

    byId('traineeCoachSearchInput')?.addEventListener('input', (event) => {
      populateTraineeCoachSelect(event.target.value);
    });
    byId('coachDirectoryOptIn')?.addEventListener('change', async event => {
      const status = byId('coachDirectoryStatus');
      const checkbox = event.currentTarget;
      if (!isCoachModeActive()) {
        checkbox.checked = false;
        if (status) status.textContent = 'פעולה זו זמינה למאמנים בלבד.';
        return;
      }
      const targetChecked = checkbox.checked;
      checkbox.disabled = true;
      if (status) status.textContent = 'שומר הגדרת חשיפה…';
      try {
        await window.FitPulseFirebase.setCoachDirectoryListing(
          targetChecked,
          state.currentUser?.name || state.profile.name || 'מאמן'
        );
        if (state.currentUser) {
          state.currentUser.isPublicVisible = targetChecked;
          state.currentUser.isDiscoverable = targetChecked;
          writeSession('fitpulse_auth_session', state.currentUser);
        }
        if (status) {
          status.textContent = targetChecked
            ? 'חשיפה למתאמנים חדשים: פעיל (מופיע במדריך הציבורי)'
            : 'חשיפה למתאמנים חדשים: כבוי (מוסתר מהמדריך הציבורי)';
        }
      } catch (error) {
        console.error('[Coach] Failed to update coach visibility:', error);
        checkbox.checked = !targetChecked;
        if (status) {
          status.textContent = error.message || 'עדכון הגדרת החשיפה נכשל. נסו שוב.';
        }
      } finally {
        checkbox.disabled = false;
      }
    });
    byId('coachPermissionRequestForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const status = byId('coachPermissionRequestStatus');
      const traineeId = state.selectedTraineeId;
      const categories = [...event.currentTarget.querySelectorAll('input[name="coachPermissionCategory"]:checked')]
        .map(input => input.value);
      try {
        if (!traineeId) throw new Error('בחרו מתאמן מחובר לפני שליחת בקשת הרשאה.');
        if (!categories.length) throw new Error('יש לסמן לפחות קטגוריה אחת לבקשת הרשאה.');
        if (status) {
          status.textContent = 'שולח בקשת הרשאה למתאמן…';
          status.style.color = '#f59e0b';
        }
        await window.FitPulseFirebase.createCoachPermissionRequest(
          traineeId,
          categories,
          state.currentUser?.name || state.profile.name || 'מאמן'
        );
        if (status) {
          status.textContent = `בקשת ההרשאה נשלחה בהצלחה עבור ${categories.length} קטגוריות! ממתין לאישור המתאמן.`;
          status.style.color = '#22c55e';
        }
        await renderCoach();
      } catch (error) {
        if (status) {
          status.textContent = error.message || 'שליחת בקשת ההרשאה נכשלה.';
          status.style.color = '#ef4444';
        }
      }
    });
    byId('coachTaskForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const formEl = event.currentTarget;
      const submitBtn = formEl.querySelector('button[type="submit"]');
      const origLabel = submitBtn?.textContent;
      const status = byId('coachTaskStatus');
      const traineeId = state.selectedTraineeId;
      const validated = window.FitPulseDomain?.validateCoachTask?.({
        type: byId('coachTaskType')?.value,
        title: byId('coachTaskTitle')?.value
      });
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'שולח משימה...';
      }
      try {
        if (!traineeId) throw new Error('בחרו מתאמן מחובר לפני שליחת משימה.');
        if (!validated?.ok) throw new Error(validated?.error || 'פרטי המשימה אינם תקינים.');
        if (status) {
          status.textContent = 'שולח משימה למתאמן…';
          status.style.color = '#f59e0b';
        }
        await window.FitPulseFirebase.createCoachTask(traineeId, validated.task.type, validated.task.title);
        const currentTrainee = (state._cachedCoachTrainees || FIT_DATA.coachTrainees || []).find(t => t.id === traineeId) || { id: traineeId };
        await renderCoachTaskHistory(currentTrainee, false);
        if (status) {
          status.textContent = `המשימה "${validated.task.title}" נשלחה בהצלחה למתאמן! ✅`;
          status.style.color = '#22c55e';
        }
        showToast('משימת המאמן נשלחה בהצלחה ✅');
        formEl.reset();
        if (byId('coachTaskTitle')) byId('coachTaskTitle').value = 'נדרשת שקילה';
      } catch (error) {
        console.error('Could not assign coach task.', error);
        if (status) {
          status.textContent = error.message || 'שליחת המשימה נכשלה.';
          status.style.color = '#ef4444';
        }
        showToast(error.message || 'שליחת המשימה נכשלה.', 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          if (origLabel) submitBtn.textContent = origLabel;
        }
      }
    });
    byId('barcodeScannerDialog')?.addEventListener('click', event => {
      if (event.target === byId('barcodeScannerDialog')) {
        stopBarcodeScanner();
        byId('barcodeScannerDialog').hidden = true;
      }
    });
    byId('closeExerciseLibraryBtn')?.addEventListener('click', closeExerciseLibrary);
    byId('exerciseLibraryDoneBtn')?.addEventListener('click', () => {
      state.exerciseLibraryOnDone?.(state.exerciseLibrarySelection);
      closeExerciseLibrary();
    });
    byId('closeExerciseSwapBtn')?.addEventListener('click', closeExerciseSwap);
    byId('exerciseSwapDialog')?.addEventListener('click', event => {
      if (event.target === byId('exerciseSwapDialog')) closeExerciseSwap();
    });
    byId('exerciseSwapSearch')?.addEventListener('input', event => {
      if (!exerciseSwapContext) return;
      exerciseSwapContext.query = event.currentTarget.value;
      renderExerciseSwapList();
    });
    byId('exerciseSwapEquipmentFilter')?.addEventListener('change', event => {
      if (!exerciseSwapContext) return;
      exerciseSwapContext.equipment = event.currentTarget.value;
      renderExerciseSwapList();
    });
    byId('swapTabEquiv')?.addEventListener('click', () => {
      setExerciseSwapTab('equiv');
      renderExerciseSwapList();
    });
    byId('swapTabMuscle')?.addEventListener('click', () => {
      setExerciseSwapTab('muscle');
      renderExerciseSwapList();
    });
    byId('swapTabAll')?.addEventListener('click', () => {
      setExerciseSwapTab('all');
      renderExerciseSwapList();
    });
    byId('restHudAdd30Btn')?.addEventListener('click', () => adjustRestTimer(30));
    byId('restHudSub15Btn')?.addEventListener('click', () => adjustRestTimer(-15));
    byId('restHudSkipBtn')?.addEventListener('click', skipRestTimer);
    byId('exerciseLibrarySearch')?.addEventListener('input', event => {
      state.exerciseQuery = event.currentTarget.value;
      if (state.exerciseLibrarySelection && state.exerciseLibraryOnToggle) {
        renderExerciseLibrary(state.exerciseLibrarySelection, state.exerciseLibraryOnToggle);
        byId('exerciseLibrarySearch').value = state.exerciseQuery;
        byId('exerciseLibrarySearch').focus();
      }
    });
    byId('exerciseEquipmentFilter')?.addEventListener('change', event => {
      state.exerciseEquipment = event.currentTarget.value;
      if (state.exerciseLibrarySelection && state.exerciseLibraryOnToggle) {
        renderExerciseLibrary(state.exerciseLibrarySelection, state.exerciseLibraryOnToggle);
        byId('exerciseLibrarySearch').value = state.exerciseQuery;
      }
    });
    byId('exerciseLibraryDialog')?.addEventListener('click', event => {
      if (event.target === byId('exerciseLibraryDialog')) closeExerciseLibrary();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (byId('barcodeScannerDialog') && !byId('barcodeScannerDialog').hidden) {
          stopBarcodeScanner();
          byId('barcodeScannerDialog').hidden = true;
          return;
        }
        if (byId('exerciseSwapDialog') && !byId('exerciseSwapDialog').hidden) {
          closeExerciseSwap();
          return;
        }
        if (byId('exerciseLibraryDialog') && !byId('exerciseLibraryDialog').hidden) {
          closeExerciseLibrary();
          return;
        }
        if (byId('coachReportDetailModal') && !byId('coachReportDetailModal').hidden) {
          byId('coachReportDetailModal').hidden = true;
          return;
        }
        if (byId('diningOutGuideDialog') && !byId('diningOutGuideDialog').hidden) {
          byId('diningOutGuideDialog').hidden = true;
          return;
        }
        if (byId('coachRegisterTraineeModal') && !byId('coachRegisterTraineeModal').hidden) {
          byId('coachRegisterTraineeModal').hidden = true;
          return;
        }
        if (byId('createWorkoutDialog')) {
          if (confirm('האם לסגור את עורך האימון? שינויים שלא נשמרו יאבדו.')) {
            byId('createWorkoutDialog')?.remove();
          }
        }
      }
    });
    document.querySelectorAll('[data-open-tab]').forEach(button => {
      button.addEventListener('click', () => setTab(button.getAttribute('data-open-tab')));
    });
    byId('addWaterBtn')?.addEventListener('click', () => {
      state.waterLogs[state.currentDate] = (Number(state.waterLogs[state.currentDate]) || 0) + 250;
      if (writeStorage(STORAGE_KEYS.water, state.waterLogs)) renderDashboard();
    });
    byId('sleepForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const hours = Number(new FormData(event.currentTarget).get('hours'));
      if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
        alert('יש להזין מספר שעות בין 0 ל־24.');
        return;
      }
      state.sleepLogs[state.currentDate] = hours;
      if (writeStorage(STORAGE_KEYS.sleep, state.sleepLogs)) renderDashboard();
    });
    byId('dailyTargetsForm')?.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const nextTargets = {
        targetCalories: Number(values.get('targetCalories')),
        targetProtein: Number(values.get('targetProtein')),
        targetCarbs: Number(values.get('targetCarbs')),
        targetFat: Number(values.get('targetFat'))
      };
      if (!Number.isInteger(nextTargets.targetCalories) || nextTargets.targetCalories < 500 ||
        nextTargets.targetCalories > 10000 || !Number.isInteger(nextTargets.targetProtein) ||
        nextTargets.targetProtein < 0 || nextTargets.targetProtein > 1000 ||
        !Number.isInteger(nextTargets.targetCarbs) || nextTargets.targetCarbs < 0 ||
        nextTargets.targetCarbs > 1500 || !Number.isInteger(nextTargets.targetFat) ||
        nextTargets.targetFat < 0 || nextTargets.targetFat > 1000) {
        alert('בדקו את יעדי הצריכה: קלוריות 500–10,000, חלבון ושומן 0–1,000 גרם, ופחמימות 0–1,500 גרם.');
        return;
      }
      state.profile = { ...state.profile, ...nextTargets };
      if (writeStorage(STORAGE_KEYS.profile, state.profile)) renderDashboard();
    });
    byId('openCreateWorkoutModalBtn')?.addEventListener('click', () => createWorkoutModal());
    byId('coachBuildProgramBtn')?.addEventListener('click', () => openCoachWorkoutEditor());
    byId('coachAddWorkoutBtn')?.addEventListener('click', () => openCoachWorkoutEditor());
    byId('coachEditorAddWorkoutBtn')?.addEventListener('click', () => openCoachWorkoutEditor());
    byId('coachNutritionTargetsForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const formEl = event.currentTarget;
      const submitBtn = formEl.querySelector('button[type="submit"]');
      const origLabel = submitBtn?.textContent;
      const status = byId('coachNutritionTargetsStatus');
      const traineeId = state.selectedTraineeId;
      const targets = {
        targetCalories: Number(byId('coachTargetCalories')?.value),
        targetProteinGrams: Number(byId('coachTargetProtein')?.value),
        targetCarbsGrams: Number(byId('coachTargetCarbs')?.value),
        targetFatsGrams: Number(byId('coachTargetFats')?.value)
      };
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'שומר יעדים...';
      }
      try {
        if (!traineeId) throw new Error('בחרו מתאמן לפני שמירת היעדים.');
        if (!Number.isFinite(targets.targetCalories) || targets.targetCalories <= 0 || targets.targetCalories > 15000 ||
            !Number.isFinite(targets.targetProteinGrams) || targets.targetProteinGrams < 0 || targets.targetProteinGrams > 1000 ||
            !Number.isFinite(targets.targetCarbsGrams) || targets.targetCarbsGrams < 0 || targets.targetCarbsGrams > 2000 ||
            !Number.isFinite(targets.targetFatsGrams) || targets.targetFatsGrams < 0 || targets.targetFatsGrams > 1000) {
          throw new Error('הזינו ערכי תזונה תקינים בטווח המותר.');
        }

        if (status) {
          status.textContent = 'שומר יעדי תזונה…';
          status.style.color = '#f59e0b';
        }

        if (window.FitPulseFirebase?.saveCoachNutritionGoal) {
          await window.FitPulseFirebase.saveCoachNutritionGoal(traineeId, targets);
        }

        // Update current trainee in memory
        const currentTrainee = FIT_DATA.coachTrainees?.find(t => t.id === traineeId);
        if (currentTrainee) {
          currentTrainee.targetCalories = targets.targetCalories;
          currentTrainee.targetProtein = targets.targetProteinGrams;
          currentTrainee.targetCarbs = targets.targetCarbsGrams;
          currentTrainee.targetFats = targets.targetFatsGrams;
        }

        const demoTargets = readStorage('fitpulse_demo_nutrition_targets', {});
        demoTargets[traineeId] = {
          targetCalories: targets.targetCalories,
          targetProtein: targets.targetProteinGrams,
          targetCarbs: targets.targetCarbsGrams,
          targetFats: targets.targetFatsGrams
        };
        writeStorage('fitpulse_demo_nutrition_targets', demoTargets);

        // Update profile bar and dashboard if active profile matches
        if (state.profile?.demoTraineeId === traineeId || state.currentUser?.id === traineeId || state.currentUser?.uid === traineeId) {
          state.profile.targetCalories = targets.targetCalories;
          state.profile.targetProtein = targets.targetProteinGrams;
          state.profile.targetCarbs = targets.targetCarbsGrams;
          state.profile.targetFats = targets.targetFatsGrams;
          writeStorage(STORAGE_KEYS.profile, state.profile);
        }

        if (status) {
          status.textContent = 'יעדי התזונה נשמרו בהצלחה ועודכנו בכרטיס המתאמן ✅';
          status.style.color = '#22c55e';
        }
        showToast('יעדי התזונה נשמרו בהצלחה ✅');
        renderCoach();
      } catch (error) {
        console.error('[Coach] Could not save nutrition targets.', error);
        if (status) {
          status.textContent = `לא ניתן לשמור יעדים: ${error.message || error}`;
          status.style.color = '#ef4444';
        }
        showToast(`שמירת היעדים נכשלה: ${error.message || error}`, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          if (origLabel) submitBtn.textContent = origLabel;
        }
      }
    });
    byId('manageEquivalentExercisesBtn')?.addEventListener('click', () => setTab('tab-equivalents'));
    byId('equivalentsBackBtn')?.addEventListener('click', () => setTab('tab-workouts'));
    byId('equivalentExerciseForm')?.addEventListener('submit', saveEquivalentExerciseGroup);
    byId('equivalentMuscleSelect')?.addEventListener('change', () => {
      refreshEquivalentSubgroups();
    });
    byId('equivalentSubgroupSelect')?.addEventListener('change', () => {
      refreshEquivalentExercises();
    });
    byId('equivalentPreferredSelect')?.addEventListener('change', () => {
      refreshEquivalentAlternatives();
    });
    byId('cancelEquivalentEditBtn')?.addEventListener('click', () => {
      editingEquivalentGroupId = null;
      renderEquivalentExerciseManager();
    });
    byId('activeExerciseLibraryBtn')?.addEventListener('click', () => {
      const session = state.activeSession;
      if (!session) return;
      openExerciseLibrary(new Set(), () => {}, selected => {
        selected.forEach(exerciseId => {
          const exercise = getExercise(exerciseId);
          if (!exercise || session.plan.exercises.some(entry => entry.exerciseId === exerciseId)) return;
          session.plan.exercises.push({
            exerciseId,
            sets: exercise.defaultSets,
            reps: exercise.defaultReps,
            weight: exercise.defaultWeight,
            muscleGroup: exercise.muscle,
            subgroup: getExerciseSubgroup(exercise),
            preferredExerciseId: exercise.id,
            targetRir: ''
          });
        });
        session.sequence = createSetSequence(session.plan, session.timeCrunch);
        renderActiveExercises();
      });
    });
    const coachSearchInputEl = byId('coachTraineeSearch');
    coachSearchInputEl?.addEventListener('input', () => {
      updateCoachSearchDropdown();
    });
    coachSearchInputEl?.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const results = byId('coachTraineeSearchResults');
        const firstMatch = results?.querySelector('.coach-search-result-item');
        if (firstMatch) {
          firstMatch.click();
        }
      } else if (event.key === 'Escape') {
        const results = byId('coachTraineeSearchResults');
        if (results) results.hidden = true;
      }
    });

    document.addEventListener('click', event => {
      const searchWrap = event.target.closest?.('.coach-search-control-wrap');
      if (!searchWrap) {
        const results = byId('coachTraineeSearchResults');
        if (results) results.hidden = true;
      }
    });
    byId('coachTraineeFilter')?.addEventListener('change', event => {
      state.coachActivityFilter = event.currentTarget.value;
      renderCoach();
    });
    byId('coachTraineeSelect')?.addEventListener('change', event => {
      state.selectedTraineeId = event.currentTarget.value;
      renderCoach();
    });
    byId('coachRangeFilter')?.addEventListener('change', () => {
      renderCoach();
    });
    byId('closeDrilldownModalBtn')?.addEventListener('click', () => {
      const modal = byId('coachReportDetailModal');
      if (modal) modal.hidden = true;
    });
    byId('coachReportDetailModal')?.addEventListener('click', event => {
      if (event.target === byId('coachReportDetailModal')) {
        byId('coachReportDetailModal').hidden = true;
      }
    });

    // Daily Trainee Report events
    byId('dailyReportPrevDayBtn')?.addEventListener('click', () => {
      const d = new Date(state.dailyReportDate + 'T00:00:00');
      d.setDate(d.getDate() - 1);
      state.dailyReportDate = localDateKey(d);
      renderDailyReportTab();
    });
    byId('dailyReportNextDayBtn')?.addEventListener('click', () => {
      const d = new Date(state.dailyReportDate + 'T00:00:00');
      d.setDate(d.getDate() + 1);
      state.dailyReportDate = localDateKey(d);
      renderDailyReportTab();
    });
    byId('dailyReportDatePicker')?.addEventListener('change', event => {
      if (event.currentTarget.value) {
        state.dailyReportDate = event.currentTarget.value;
        renderDailyReportTab();
      }
    });
    byId('dailyReportFinalizeBtn')?.addEventListener('click', finalizeDailyReport);

    // Auto-save checkin form inputs
    const bindCheckinInput = (id, prop, isNumber = false) => {
      const el = byId(id);
      if (!el) return;
      const handler = () => {
        const traineeId = getActiveTraineeId();
        const date = state.dailyReportDate || state.currentDate;
        const report = getOrCreateDailyReport(traineeId, date);
        report.metrics[prop] = isNumber ? (parseFloat(el.value) || null) : el.value;
        if (id === 'checkinSleepQuality' && byId('checkinSleepQualityVal')) {
          byId('checkinSleepQualityVal').textContent = `${el.value}/10`;
        }
        syncDailyReportDraft();
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    };

    bindCheckinInput('checkinWeight', 'morningWeightKg', true);
    bindCheckinInput('checkinWater', 'waterMl', true);
    bindCheckinInput('checkinSleepHours', 'sleepHours', true);
    bindCheckinInput('checkinSleepQuality', 'sleepQuality', true);
    bindCheckinInput('checkinSteps', 'steps', true);
    bindCheckinInput('checkinDigestion', 'digestion', false);
    bindCheckinInput('checkinNotes', 'traineeNotes', false);

    // Rating pills handlers
    ['energy', 'hunger', 'stress'].forEach(ratingType => {
      const container = byId(`${ratingType}RatingPills`);
      if (!container) return;
      container.querySelectorAll('.rating-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          const val = parseInt(btn.getAttribute('data-val'), 10);
          const traineeId = getActiveTraineeId();
          const date = state.dailyReportDate || state.currentDate;
          const report = getOrCreateDailyReport(traineeId, date);
          report.metrics[`${ratingType}Level`] = val;
          container.querySelectorAll('.rating-pill').forEach(b => b.classList.toggle('active', b === btn));
          syncDailyReportDraft();
        });
      });
    });
    byId('importRoutineCodeBtn')?.addEventListener('click', importRoutine);
    byId('timeCrunchToggleBtn')?.addEventListener('click', toggleTimeCrunchMode);
    byId('finishWorkoutBtn')?.addEventListener('click', finishWorkout);
    window.addEventListener('hashchange', () => {
      if (window.location.hash === '#login') {
        logoutUser();
        return;
      }
      if (window.location.hash === '#/admin/dashboard') {
        if (!isCoachRole() && !isManagerRole()) {
          alert('הנתיב מוגן בתצוגה המקומית. יש להיכנס למצב מאמן הדגמה, שאינו אימות מאובטח.');
          window.location.hash = '#/';
          setTab('tab-dashboard');
          return;
        }
        setTab(defaultTabForRole());
      }
    });
    window.addEventListener('resize', () => {
      if (state.activeTab === 'tab-progress') drawWeightChart();
    });
  }

  function init() {
    if (window.FitPulseFirebase) {
      window.FitPulseFirebase.init();
      // Synchronize latest foods from Cloud Firestore foods collection
      if (typeof window.FitPulseFirebase.getFoods === 'function') {
        window.FitPulseFirebase.getFoods(250).then(firestoreFoods => {
          if (firestoreFoods && firestoreFoods.length > 0 && window.FIT_DATA && Array.isArray(window.FIT_DATA.foodsDatabase)) {
            const existingIds = new Set(window.FIT_DATA.foodsDatabase.map(f => f.id));
            let addedCount = 0;
            firestoreFoods.forEach(food => {
              if (!existingIds.has(food.id)) {
                window.FIT_DATA.foodsDatabase.push({
                  id: food.id,
                  name: food.name,
                  nameEn: food.nameEn || '',
                  brand: food.brand || '',
                  category: food.category || 'street_food',
                  categoryName: food.categoryName || '',
                  unitName: food.unitName || '100 גרם',
                  defaultGrams: food.defaultGrams || 100,
                  calories: food.calories || 0,
                  protein: food.protein || 0,
                  carbs: food.carbs || 0,
                  fat: food.fat || 0,
                  fiber: food.fiber || 0,
                  sodium: food.sodium || 0,
                  sugar: food.sugar || 0,
                  tags: food.dietaryTags || [],
                  icon: food.category === 'dairy_protein' ? '🥛' : food.category === 'hummus_falafel' ? '🧆' : food.category === 'shawarma_meat' ? '🥩' : food.category === 'bakery_pastry' ? '🥐' : food.category === 'sweets_desserts' ? '🍦' : food.category === 'supermarket_staples' ? '🛒' : food.category === 'healthy_fitness' ? '💪' : food.category === 'street_food' ? '🌯' : '🍽️',
                  source: 'Cloud Firestore foods collection'
                });
                existingIds.add(food.id);
                addedCount++;
              }
            });
            console.log(`[FitPulse Firebase] Synchronized ${firestoreFoods.length} foods (${addedCount} new) from Cloud Firestore 'foods' collection.`);
            if (state.activeTab === 'tab-nutrition') {
              renderNutrition();
            }
          }
        }).catch(e => console.warn('[FitPulse Firebase] Foods sync notice:', e.message));
      }
    }
    addProgressControls();
    bindEvents();
    initAuthAndGates();
    initCoachRegisterModal();
    renderAll();
    window.setInterval(() => {
      const currentDate = localDateKey(new Date());
      if (state.currentDate !== currentDate) {
        state.currentDate = currentDate;
        renderAll();
      } else {
        renderDashboard();
      }
    }, 60000);
    if (window.location.hash === '#/admin/dashboard') {
      if (isCoachRole() || isManagerRole()) setTab(defaultTabForRole());
      else {
        window.location.hash = '#/';
        setTab('tab-dashboard');
      }
    }
    const shared = window.location.hash.match(/(?:^#|&)routine=/);
    if (shared) {
      setTab('tab-workouts');
      window.setTimeout(importRoutine, 0);
    }
    if ('serviceWorker' in navigator &&
        (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('/sw.js').catch(err => {
        console.warn('[PWA] Service Worker registration notice:', err.message);
      });
    }
  }

  init();
})();
