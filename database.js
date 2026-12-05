/**
 * FitPulse - Database & Reporting Engine
 * Manages trainees, historical daily reports, precise timestamping, and auto-closing.
 */

const fs = require('fs');
const path = require('path');

// Private runtime data (gitignored). FITPULSE_DATA_DIR lets tests use a temp copy.
const DATA_DIR = process.env.FITPULSE_DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'fitpulse_db.json');
// Single write/read location for per-trainee files: data/trainees/<id>/
//   current_stats.json and history <id>/<YYYY-MM>.json
const TRAINEES_DIR = path.join(DATA_DIR, 'trainees');

function traineeDir(traineeId) {
  const id = String(traineeId || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    throw new Error(`Invalid trainee id: ${id.slice(0, 40)}`);
  }
  return path.join(TRAINEES_DIR, id);
}

function formatDateKey(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatTimeString(d) {
  return d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });
}

class FitPulseDatabase {
  constructor() {
    this.data = {
      trainees: [],
      dailyReports: {}, // Keyed by `${traineeId}_${date}`
      users: [],
      auditLogs: [],
      coachingRequests: [],
      trainerships: [],
      coachingPermissionRequests: [],
      permissionScopes: []
    };
    this.init();
  }

  loadFromTraineeFolders() {
    const traineesDir = TRAINEES_DIR;
    if (!fs.existsSync(traineesDir)) return false;

    const traineeDirs = fs.readdirSync(traineesDir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);

    if (!traineeDirs.length) return false;

    const loadedTrainees = [];
    const loadedReports = {};

    traineeDirs.forEach(tId => {
      const traineeFolder = path.join(traineesDir, tId);
      const statsFile = path.join(traineeFolder, 'current_stats.json');
      
      let tObj = { id: tId, name: tId };
      if (fs.existsSync(statsFile)) {
        try {
          const stats = JSON.parse(fs.readFileSync(statsFile, 'utf8'));
          tObj = {
            id: stats.traineeId || tId,
            name: stats.name || tId,
            avatar: stats.avatar || '',
            age: stats.profile?.age || 25,
            gender: stats.profile?.gender || 'other',
            weight: stats.profile?.currentWeightKg || 70,
            height: stats.profile?.heightCm || 175,
            targetCalories: stats.targets?.dailyCalories || 2400,
            targetProtein: stats.targets?.dailyProteinGrams || 160,
            targetWaterMl: stats.targets?.dailyWaterMl || 3000,
            targetSleepHours: stats.targets?.dailySleepHours || 8,
            assignedRoutine: stats.activeRoutine?.name || '',
            notes: stats.activeRoutine?.focus || ''
          };
        } catch (e) {}
      }
      loadedTrainees.push(tObj);

      // Find history folder (e.g. "history client_1")
      const historySubfolders = fs.readdirSync(traineeFolder, { withFileTypes: true })
        .filter(d => d.isDirectory() && d.name.startsWith('history'))
        .map(d => d.name);

      historySubfolders.forEach(hName => {
        const historyPath = path.join(traineeFolder, hName);
        const monthFiles = fs.readdirSync(historyPath).filter(f => f.endsWith('.json'));

        monthFiles.forEach(mFile => {
          try {
            const mData = JSON.parse(fs.readFileSync(path.join(historyPath, mFile), 'utf8'));
            const reports = Array.isArray(mData.reports) ? mData.reports : (Array.isArray(mData) ? mData : []);
            reports.forEach(r => {
              const key = `${r.traineeId || tId}_${r.date}`;
              loadedReports[key] = r;
            });
          } catch (e) {}
        });
      });
    });

    if (loadedTrainees.length && Object.keys(loadedReports).length) {
      this.data.trainees = loadedTrainees;
      this.data.dailyReports = loadedReports;
      console.log(`[Database] Loaded ${loadedTrainees.length} trainees and ${Object.keys(loadedReports).length} reports from per-trainee folder structure.`);
      return true;
    }
    return false;
  }

  init() {
    const loadedFromFolders = this.loadFromTraineeFolders();
    if (!loadedFromFolders) {
      if (fs.existsSync(DB_FILE)) {
        try {
          const raw = fs.readFileSync(DB_FILE, 'utf8');
          this.data = JSON.parse(raw);
          console.log(`[Database] Loaded ${Object.keys(this.data.dailyReports || {}).length} daily reports from disk.`);
        } catch (err) {
          console.error('[Database] Error reading DB file, reinitializing with seed:', err.message);
          this.seedInitialData();
        }
      } else {
        console.log('[Database] No existing DB found. Seeding initial data with 14-day history...');
        this.seedInitialData();
      }
    } else {
      // If loaded from folders, still read DB_FILE for users and auditLogs
      if (fs.existsSync(DB_FILE)) {
        try {
          const raw = fs.readFileSync(DB_FILE, 'utf8');
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.users) && parsed.users.length) {
            this.data.users = parsed.users;
          }
          if (Array.isArray(parsed.auditLogs) && parsed.auditLogs.length) {
            this.data.auditLogs = parsed.auditLogs;
          }
          if (Array.isArray(parsed.coachingRequests)) this.data.coachingRequests = parsed.coachingRequests;
          if (Array.isArray(parsed.trainerships)) this.data.trainerships = parsed.trainerships;
          if (Array.isArray(parsed.coachingPermissionRequests)) this.data.coachingPermissionRequests = parsed.coachingPermissionRequests;
          if (Array.isArray(parsed.permissionScopes)) this.data.permissionScopes = parsed.permissionScopes;
        } catch (e) {}
      }
    }

    if (!Array.isArray(this.data.users) || !this.data.users.length) {
      this.seedSystemUsers();
    }

    // Run auto-close on startup
    this.autoClosePastReports();
  }

  seedSystemUsers() {
    this.data.users = [
      { id: 'usr_mgr', userId: 'usr_mgr', name: 'מנהל מערכת ראשי', fullName: 'מנהל מערכת ראשי', email: 'manager@fitpulse.com', role: 'manager', isTrainer: true, status: 'active', approvalStatus: 'approved', createdAt: '2026-09-01T00:00:00.000Z' },
      { id: 'usr_coach', userId: 'usr_coach', name: 'מאמן ראשי', fullName: 'מאמן ראשי', email: 'coach@fitpulse.com', role: 'coach', isTrainer: true, status: 'active', approvalStatus: 'approved', isPublicVisible: true, specialty: 'אימון כושר ותזונת ספורט', createdAt: '2026-09-01T00:00:00.000Z' },
      { id: 'usr_c1', userId: 'usr_c1', name: 'דניאל כהן', fullName: 'דניאל כהן', email: 'daniel@fitpulse.com', role: 'trainee', isTrainer: false, traineeId: 'client_1', routine: 'Push-Pull-Legs 4D', status: 'active', approvalStatus: 'approved', createdAt: '2026-09-01T00:00:00.000Z' },
      { id: 'usr_c2', userId: 'usr_c2', name: 'שירה לוי', fullName: 'שירה לוי', email: 'shira@fitpulse.com', role: 'trainee', isTrainer: false, traineeId: 'client_2', routine: 'Upper / Lower 4D', status: 'active', approvalStatus: 'approved', createdAt: '2026-09-05T00:00:00.000Z' },
      { id: 'usr_c3', userId: 'usr_c3', name: 'רון אברהם', fullName: 'רון אברהם', email: 'ron@fitpulse.com', role: 'trainee', isTrainer: false, traineeId: 'client_3', routine: 'Full Body 3D', status: 'active', approvalStatus: 'approved', createdAt: '2026-09-10T00:00:00.000Z' },
      { id: 'usr_c4', userId: 'usr_c4', name: 'יעל שטרן', fullName: 'יעל שטרן', email: 'yael@fitpulse.com', role: 'trainee', isTrainer: false, traineeId: 'client_4', routine: 'Glutes & Legs Focus', status: 'active', approvalStatus: 'approved', createdAt: '2026-09-12T00:00:00.000Z' }
    ];
    this.save();
  }

  save() {
    try {
      const tmpFile = `${DB_FILE}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmpFile, DB_FILE);
      return true;
    } catch (err) {
      console.error('[Database] Failed to write database to disk:', err.message);
      return false;
    }
  }

  /**
   * Automatically closes/finalizes reports from past days that were left in 'draft'.
   */
  autoClosePastReports() {
    const today = formatDateKey(new Date());
    let closedCount = 0;

    for (const key of Object.keys(this.data.dailyReports)) {
      const report = this.data.dailyReports[key];
      if (report && report.date < today && report.status === 'draft') {
        report.status = 'auto_closed';
        report.finalizedAt = `${report.date}T23:59:59.000Z`;
        report.updatedAt = new Date().toISOString();
        report.autoClosedNote = 'הדוח נסגר אוטומטית בחצות בסוף היום ונשמר במסד הנתונים.';
        closedCount++;
        this.saveReportToMonthlyFile(report);
      }
    }

    if (closedCount > 0) {
      console.log(`[Database] Auto-closed ${closedCount} open daily reports from previous days.`);
      this.save();
    }
  }

  seedInitialData() {
    this.data.trainees = [
      {
        id: 'client_1',
        name: 'דניאל כהן',
        avatar: 'דכ',
        age: 28,
        gender: 'male',
        weight: 82.0,
        height: 181,
        targetCalories: 2400,
        targetProtein: 175,
        targetCarbs: 240,
        targetFat: 70,
        targetWaterMl: 3000,
        targetSleepHours: 8.0,
        assignedRoutine: 'Push-Pull-Legs 4D',
        notes: 'מתאמן לקראת חיטוב ועלייה במסת שריר נקייה'
      },
      {
        id: 'client_2',
        name: 'שירה לוי',
        avatar: 'של',
        age: 25,
        gender: 'female',
        weight: 61.5,
        height: 167,
        targetCalories: 1850,
        targetProtein: 130,
        targetCarbs: 190,
        targetFat: 55,
        targetWaterMl: 2500,
        targetSleepHours: 8.0,
        assignedRoutine: 'Upper / Lower 4D',
        notes: 'דגש על פלג גוף תחתון ושיפור כוח בסיסי'
      },
      {
        id: 'client_3',
        name: 'רון אברהם',
        avatar: 'רא',
        age: 32,
        gender: 'male',
        weight: 89.2,
        height: 179,
        targetCalories: 2600,
        targetProtein: 190,
        targetCarbs: 270,
        targetFat: 75,
        targetWaterMl: 3200,
        targetSleepHours: 7.5,
        assignedRoutine: 'Full Body 3D',
        notes: 'יעדי ירידה באחוזי שומן ושימור מסת שריר'
      },
      {
        id: 'client_4',
        name: 'יעל שטרן',
        avatar: 'יש',
        age: 29,
        gender: 'female',
        weight: 58.0,
        height: 164,
        targetCalories: 1900,
        targetProtein: 135,
        targetCarbs: 200,
        targetFat: 55,
        targetWaterMl: 2600,
        targetSleepHours: 8.5,
        assignedRoutine: 'Glutes & Legs Focus',
        notes: 'אימונים מתקדמים והעלאת צריכת חלבון'
      }
    ];

    this.data.dailyReports = {};

    // Generate 14 days of historical reports for trainees
    const now = new Date();
    for (let dayOffset = 14; dayOffset >= 0; dayOffset--) {
      const reportDateObj = new Date(now.getTime() - dayOffset * 24 * 60 * 60 * 1000);
      const dateStr = formatDateKey(reportDateObj);
      const isToday = dayOffset === 0;

      // Seed client_1 (Daniel Cohen)
      this.createSeededReportForClient1(dateStr, reportDateObj, isToday, dayOffset);

      // Seed client_2 (Shira Levi)
      this.createSeededReportForClient2(dateStr, reportDateObj, isToday, dayOffset);
    }

    this.save();
  }

  createSeededReportForClient1(dateStr, dateObj, isToday, dayOffset) {
    const reportKey = `client_1_${dateStr}`;
    const weightTrend = 82.8 - (14 - dayOffset) * 0.06;
    const isWorkoutDay = dayOffset % 4 !== 3; // 3 days on, 1 day off
    const workoutTypes = ['Push Session (דחיפה)', 'Pull Session (משיכה)', 'Legs & Core (רגליים וליבה)'];
    const workoutName = workoutTypes[dayOffset % 3];

    const meals = [
      {
        id: `meal_${dateStr}_1`,
        loggedAt: `${dateStr}T08:15:22.000Z`,
        time: '08:15',
        name: 'שיבולת שועל עם חלבון ופירות יער',
        amount: 80,
        unitName: 'גרם',
        calories: 430,
        protein: 36,
        carbs: 58,
        fat: 7,
        source: 'FoodData Central'
      },
      {
        id: `meal_${dateStr}_2`,
        loggedAt: `${dateStr}T13:20:45.000Z`,
        time: '13:20',
        name: 'חזה עוף צלוי עם אורז בסמטי ושעועית ירוקה',
        amount: 220,
        unitName: 'גרם',
        calories: 680,
        protein: 64,
        carbs: 72,
        fat: 12,
        source: 'FoodData Central'
      },
      {
        id: `meal_${dateStr}_3`,
        loggedAt: `${dateStr}T16:45:10.000Z`,
        time: '16:45',
        name: 'יוגורט פרו 20 גרם חלבון + בננה ושקדים',
        amount: 200,
        unitName: 'גרם',
        calories: 340,
        protein: 26,
        carbs: 42,
        fat: 9,
        source: 'FoodData Central'
      }
    ];

    if (!isToday || new Date().getHours() >= 20) {
      meals.push({
        id: `meal_${dateStr}_4`,
        loggedAt: `${dateStr}T20:30:15.000Z`,
        time: '20:30',
        name: 'סלמון בתנור, בטטה אפויה וסלט ירוק',
        amount: 200,
        unitName: 'גרם',
        calories: 720,
        protein: 48,
        carbs: 54,
        fat: 28,
        source: 'FoodData Central'
      });
    }

    const totalCals = meals.reduce((s, m) => s + m.calories, 0);
    const totalProt = meals.reduce((s, m) => s + m.protein, 0);
    const totalCarb = meals.reduce((s, m) => s + m.carbs, 0);
    const totalFat = meals.reduce((s, m) => s + m.fat, 0);

    const workouts = [];
    if (isWorkoutDay && (!isToday || new Date().getHours() >= 19)) {
      workouts.push({
        id: `wo_${dateStr}_1`,
        routineId: 'session_push',
        name: workoutName,
        startedAt: `${dateStr}T18:15:00.000Z`,
        completedAt: `${dateStr}T19:10:00.000Z`,
        time: '18:15',
        durationMinutes: 55,
        completedSets: 18,
        totalSets: 18,
        totalVolume: 6420,
        difficulty: 8,
        notes: dayOffset % 2 === 0 ? 'אנרגיה מעולה באימון, עליה במשקל בבנץ׳ פרס' : 'אימון אינטנסיבי וממוקד',
        exercises: [
          {
            name: 'Barbell Bench Press',
            exerciseId: 'ex_bench_press',
            sets: [
              { setNumber: 1, weight: 80, reps: 8, completed: true, time: '18:22' },
              { setNumber: 2, weight: 82.5, reps: 8, completed: true, time: '18:25' },
              { setNumber: 3, weight: 85, reps: 7, completed: true, time: '18:29' },
              { setNumber: 4, weight: 85, reps: 6, completed: true, time: '18:33' }
            ]
          },
          {
            name: 'Incline Dumbbell Press',
            exerciseId: 'ex_incline_db_press',
            sets: [
              { setNumber: 1, weight: 30, reps: 10, completed: true, time: '18:40' },
              { setNumber: 2, weight: 32, reps: 9, completed: true, time: '18:44' },
              { setNumber: 3, weight: 32, reps: 8, completed: true, time: '18:48' }
            ]
          },
          {
            name: 'Cable Lateral Raise',
            exerciseId: 'ex_cable_lateral_raise',
            sets: [
              { setNumber: 1, weight: 12.5, reps: 15, completed: true, time: '18:55' },
              { setNumber: 2, weight: 12.5, reps: 14, completed: true, time: '18:58' },
              { setNumber: 3, weight: 15, reps: 12, completed: true, time: '19:02' }
            ]
          }
        ]
      });
    }

    const status = isToday ? 'draft' : (dayOffset % 7 === 5 ? 'auto_closed' : 'finalized');

    this.data.dailyReports[reportKey] = {
      id: reportKey,
      traineeId: 'client_1',
      date: dateStr,
      status,
      createdAt: `${dateStr}T08:00:00.000Z`,
      updatedAt: `${dateStr}T21:30:00.000Z`,
      finalizedAt: status === 'draft' ? null : `${dateStr}T21:45:00.000Z`,
      metrics: {
        morningWeightKg: Number(weightTrend.toFixed(2)),
        sleepHours: 7.5 + (dayOffset % 3) * 0.4,
        sleepQuality: 8 + (dayOffset % 3),
        waterMl: 2900 + (dayOffset % 4) * 200,
        steps: 9200 + (dayOffset % 5) * 800,
        energyLevel: 4 + (dayOffset % 2),
        hungerLevel: 2,
        stressLevel: 2,
        digestion: 'good',
        traineeNotes: dayOffset === 1
          ? 'הרגיש מעולה היום, הקפדתי על שתיית מים מלאה ושעות שינה.'
          : (dayOffset === 3 ? 'משקל בוקר בירידה עקבית, הרגשת קלילות באימון.' : 'הכל לפי התוכנית ללא חריגות.')
      },
      nutrition: {
        totalCalories: totalCals,
        totalProtein: totalProt,
        totalCarbs: totalCarb,
        totalFat: totalFat,
        totalFiber: 32,
        totalSodium: 2100,
        targetCalories: 2400,
        targetProtein: 175,
        meals
      },
      workouts,
      coachFeedback: dayOffset > 2 ? {
        reviewed: true,
        reviewedAt: `${dateStr}T22:15:00.000Z`,
        notes: 'עבודה מצוינת! התקדמות מעולה במשקלי העבודה ובשמירה על מאזן הקלוריות והחלבון.',
        coachRating: 5
      } : null
    };
  }

  createSeededReportForClient2(dateStr, dateObj, isToday, dayOffset) {
    const reportKey = `client_2_${dateStr}`;
    const weightTrend = 62.0 - (14 - dayOffset) * 0.04;
    const isWorkoutDay = dayOffset % 2 === 0;

    const meals = [
      {
        id: `meal_c2_${dateStr}_1`,
        loggedAt: `${dateStr}T08:30:00.000Z`,
        time: '08:30',
        name: 'קערת אסאי עם גרנולה וסקופ חלבון',
        amount: 250,
        unitName: 'גרם',
        calories: 420,
        protein: 28,
        carbs: 52,
        fat: 10,
        source: 'FoodData Central'
      },
      {
        id: `meal_c2_${dateStr}_2`,
        loggedAt: `${dateStr}T13:00:00.000Z`,
        time: '13:00',
        name: 'טופו מוקפץ עם קינואה וירקות אסייתיים',
        amount: 280,
        unitName: 'גרם',
        calories: 540,
        protein: 38,
        carbs: 60,
        fat: 16,
        source: 'FoodData Central'
      },
      {
        id: `meal_c2_${dateStr}_3`,
        loggedAt: `${dateStr}T19:45:00.000Z`,
        time: '19:45',
        name: 'חביתת 3 ביצים, לחם כוסמין, אבוקדו וסלט',
        amount: 200,
        unitName: 'גרם',
        calories: 520,
        protein: 34,
        carbs: 38,
        fat: 22,
        source: 'FoodData Central'
      }
    ];

    const totalCals = meals.reduce((s, m) => s + m.calories, 0);
    const totalProt = meals.reduce((s, m) => s + m.protein, 0);
    const totalCarb = meals.reduce((s, m) => s + m.carbs, 0);
    const totalFat = meals.reduce((s, m) => s + m.fat, 0);

    const workouts = [];
    if (isWorkoutDay) {
      workouts.push({
        id: `wo_c2_${dateStr}_1`,
        routineId: 'session_legs',
        name: 'Lower Body & Glutes (רגליים וישבן)',
        startedAt: `${dateStr}T17:30:00.000Z`,
        completedAt: `${dateStr}T18:25:00.000Z`,
        time: '17:30',
        durationMinutes: 55,
        completedSets: 16,
        totalSets: 16,
        totalVolume: 5120,
        difficulty: 8,
        notes: 'אימון חזק, דגש על טכניקה בסקוואט והיפ ת׳ראסט',
        exercises: [
          {
            name: 'Barbell Hip Thrust',
            exerciseId: 'ex_hip_thrust',
            sets: [
              { setNumber: 1, weight: 90, reps: 10, completed: true, time: '17:38' },
              { setNumber: 2, weight: 100, reps: 10, completed: true, time: '17:42' },
              { setNumber: 3, weight: 105, reps: 8, completed: true, time: '17:46' }
            ]
          },
          {
            name: 'Bulgarian Split Squat',
            exerciseId: 'ex_bulgarian_split_squat',
            sets: [
              { setNumber: 1, weight: 16, reps: 10, completed: true, time: '17:54' },
              { setNumber: 2, weight: 18, reps: 10, completed: true, time: '17:58' },
              { setNumber: 3, weight: 18, reps: 8, completed: true, time: '18:02' }
            ]
          }
        ]
      });
    }

    const status = isToday ? 'draft' : 'finalized';

    this.data.dailyReports[reportKey] = {
      id: reportKey,
      traineeId: 'client_2',
      date: dateStr,
      status,
      createdAt: `${dateStr}T08:00:00.000Z`,
      updatedAt: `${dateStr}T21:00:00.000Z`,
      finalizedAt: status === 'draft' ? null : `${dateStr}T21:15:00.000Z`,
      metrics: {
        morningWeightKg: Number(weightTrend.toFixed(2)),
        sleepHours: 8.0,
        sleepQuality: 9,
        waterMl: 2500,
        steps: 10500,
        energyLevel: 5,
        hungerLevel: 2,
        stressLevel: 2,
        digestion: 'good',
        traineeNotes: 'מרגישה התקדמות יפה בהיפ ת׳ראסט ושיפור בהתאוששות.'
      },
      nutrition: {
        totalCalories: totalCals,
        totalProtein: totalProt,
        totalCarbs: totalCarb,
        totalFat: totalFat,
        totalFiber: 29,
        totalSodium: 1800,
        targetCalories: 1850,
        targetProtein: 130,
        meals
      },
      workouts,
      coachFeedback: dayOffset > 2 ? {
        reviewed: true,
        reviewedAt: `${dateStr}T22:00:00.000Z`,
        notes: 'כל הכבוד על ההתמדה והעלייה במשקלים ברגליים!',
        coachRating: 5
      } : null
    };
  }

  // --- API Methods ---

  getTrainees() {
    return this.data.trainees || [];
  }

  getTrainee(id) {
    return this.data.trainees.find(t => t.id === id) || null;
  }

  createTrainee(traineeData) {
    const id = traineeData.id || `client_${Date.now()}`;
    const name = traineeData.name || 'מתאמן חדש';
    const email = traineeData.email || `${id}@fitpulse.com`;

    const newTrainee = {
      id,
      name,
      email,
      avatar: traineeData.avatar || name.slice(0, 2),
      age: parseInt(traineeData.age, 10) || 25,
      gender: traineeData.gender || 'male',
      weight: parseFloat(traineeData.weight) || 75.0,
      height: parseInt(traineeData.height, 10) || 175,
      targetCalories: parseInt(traineeData.targetCalories, 10) || 2400,
      targetProtein: parseInt(traineeData.targetProtein, 10) || 160,
      targetCarbs: parseInt(traineeData.targetCarbs, 10) || 220,
      targetFat: parseInt(traineeData.targetFat, 10) || 65,
      targetWaterMl: parseInt(traineeData.targetWaterMl, 10) || 3000,
      targetSleepHours: parseFloat(traineeData.targetSleepHours) || 8.0,
      assignedRoutine: traineeData.assignedRoutine || 'תוכנית מותאמת אישית',
      notes: traineeData.notes || 'מתאמן חדש שצורף על ידי המאמן',
      createdAt: new Date().toISOString()
    };

    const existingIdx = this.data.trainees.findIndex(t => t.id === id);
    if (existingIdx >= 0) {
      this.data.trainees[existingIdx] = newTrainee;
    } else {
      this.data.trainees.push(newTrainee);
    }

    const traineeFolders = [traineeDir(id)];

    traineeFolders.forEach(dir => {
      const historyDir = path.join(dir, `history ${id}`);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(historyDir)) fs.mkdirSync(historyDir, { recursive: true });

      const currentStats = {
        traineeId: id,
        name,
        email,
        avatar: newTrainee.avatar,
        profile: {
          age: newTrainee.age,
          gender: newTrainee.gender,
          heightCm: newTrainee.height,
          currentWeightKg: newTrainee.weight,
          startingWeightKg: newTrainee.weight,
          targetWeightKg: parseFloat((newTrainee.weight - 3.0).toFixed(1))
        },
        targets: {
          dailyCalories: newTrainee.targetCalories,
          dailyProteinGrams: newTrainee.targetProtein,
          dailyCarbsGrams: newTrainee.targetCarbs,
          dailyFatGrams: newTrainee.targetFat,
          dailyWaterMl: newTrainee.targetWaterMl,
          dailySleepHours: newTrainee.targetSleepHours
        },
        activeRoutine: {
          name: newTrainee.assignedRoutine,
          focus: newTrainee.notes
        },
        activityMetrics: {
          totalReportsLogged: 0,
          totalWorkoutsCompleted: 0,
          complianceRate: '100%',
          latestCheckInDate: null
        },
        createdAt: newTrainee.createdAt,
        updatedAt: newTrainee.createdAt
      };

      fs.writeFileSync(path.join(dir, 'current_stats.json'), JSON.stringify(currentStats, null, 2), 'utf8');
    });

    this.save();
    this.logActivity('USER_CREATED', `נרשם מתאמן חדש: ${name} (${email}) ע"י המאמן`);
    return newTrainee;
  }

  logActivity(type, description, meta = {}) {
    if (!this.data.auditLogs) this.data.auditLogs = [];
    const event = {
      id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      type,
      description,
      meta,
      timestamp: new Date().toISOString()
    };
    this.data.auditLogs.unshift(event);
    if (this.data.auditLogs.length > 100) this.data.auditLogs.pop();
    this.save();
    return event;
  }

  getAuditLogs(limit = 50) {
    if (!this.data.auditLogs || !this.data.auditLogs.length) {
      // Seed initial audit logs if empty
      this.data.auditLogs = [
        { id: 'log_init_1', type: 'SYSTEM_BOOT', description: 'מערכת FitPulse ושרת Firebase הופעלו בהצלחה', timestamp: new Date(Date.now() - 3600000).toISOString() },
        { id: 'log_init_2', type: 'FIRESTORE_CONNECTED', description: 'חיבור תקין למסד Cloud Firestore באזור me-west1', timestamp: new Date(Date.now() - 3000000).toISOString() },
        { id: 'log_init_3', type: 'AUTH_READY', description: 'ספק אימות Firebase Auth מוגדר ופעיל (אימייל וסיסמה)', timestamp: new Date(Date.now() - 2500000).toISOString() }
      ];
    }
    return this.data.auditLogs.slice(0, limit);
  }

  /**
   * Returns reports for a specific trainee filtered by date range or days count (default 14).
   */
  getReports(traineeId, { days = 14, startDate = null, endDate = null } = {}) {
    this.autoClosePastReports();

    const tId = String(traineeId || '').trim();
    let list = Object.values(this.data.dailyReports).filter(r => {
      if (!r) return false;
      if (r.traineeId === tId || r.userId === tId) return true;
      if (tId === 'client_1' && (r.traineeId === 'usr_c1' || r.userId === 'usr_c1')) return true;
      if (tId === 'usr_c1' && (r.traineeId === 'client_1' || r.userId === 'client_1')) return true;
      return false;
    });

    if (startDate) {
      list = list.filter(r => r.date >= startDate);
    }
    if (endDate) {
      list = list.filter(r => r.date <= endDate);
    }
    if (!startDate && !endDate && days > 0) {
      const cutoff = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
      const cutoffKey = formatDateKey(cutoff);
      list = list.filter(r => r.date >= cutoffKey);
    }

    // Sort descending by date (most recent first)
    list.sort((a, b) => b.date.localeCompare(a.date));
    return list;
  }

  getReport(traineeId, date) {
    this.autoClosePastReports();
    const key = `${traineeId}_${date}`;
    return this.data.dailyReports[key] || null;
  }

  /**
   * Saves or creates a daily report (auto-save or draft sync).
   */
  saveReport(reportData) {
    if (!reportData || (!reportData.traineeId && !reportData.userId) || !reportData.date) {
      throw new Error('Report data must include traineeId and date');
    }

    const traineeId = reportData.traineeId || reportData.userId;
    const key = `${traineeId}_${reportData.date}`;
    const existing = this.data.dailyReports[key] || {};
    const nowIso = new Date().toISOString();

    const rawMetrics = { ...(existing.metrics || {}), ...(reportData.metrics || {}) };
    const rawCheckIn = { ...(existing.checkIn || {}), ...(reportData.checkIn || {}) };

    const harmonizedCheckIn = {
      morningWeight: rawMetrics.morningWeightKg ?? rawCheckIn.morningWeight ?? null,
      waterLiters: rawMetrics.waterMl ? (rawMetrics.waterMl / 1000) : (rawCheckIn.waterLiters ?? null),
      sleepHours: rawMetrics.sleepHours ?? rawCheckIn.sleepHours ?? 7.5,
      sleepQuality: rawMetrics.sleepQuality ?? rawCheckIn.sleepQuality ?? 8,
      steps: rawMetrics.steps ?? rawCheckIn.steps ?? 9000,
      digestion: rawMetrics.digestion ?? rawCheckIn.digestion ?? 'good',
      energyLevel: rawMetrics.energyLevel ?? rawCheckIn.energyLevel ?? 4,
      hungerLevel: rawMetrics.hungerLevel ?? rawCheckIn.hungerLevel ?? 2,
      stressLevel: rawMetrics.stressLevel ?? rawCheckIn.stressLevel ?? 2,
      notes: rawMetrics.traineeNotes ?? rawCheckIn.notes ?? ''
    };
    const harmonizedMetrics = {
      morningWeightKg: rawCheckIn.morningWeight ?? rawMetrics.morningWeightKg ?? null,
      waterMl: rawCheckIn.waterLiters ? (rawCheckIn.waterLiters * 1000) : (rawMetrics.waterMl ?? 2500),
      sleepHours: rawCheckIn.sleepHours ?? rawMetrics.sleepHours ?? 7.5,
      sleepQuality: rawCheckIn.sleepQuality ?? rawMetrics.sleepQuality ?? 8,
      steps: rawCheckIn.steps ?? rawMetrics.steps ?? 9000,
      digestion: rawCheckIn.digestion ?? rawMetrics.digestion ?? 'good',
      energyLevel: rawCheckIn.energyLevel ?? rawMetrics.energyLevel ?? 4,
      hungerLevel: rawCheckIn.hungerLevel ?? rawMetrics.hungerLevel ?? 2,
      stressLevel: rawCheckIn.stressLevel ?? rawMetrics.stressLevel ?? 2,
      traineeNotes: rawCheckIn.notes ?? rawMetrics.traineeNotes ?? ''
    };

    const merged = {
      ...existing,
      ...reportData,
      id: key,
      traineeId,
      userId: reportData.userId || existing.userId || traineeId,
      coachId: reportData.coachId || existing.coachId || null,
      date: reportData.date,
      status: reportData.status || existing.status || 'draft',
      createdAt: existing.createdAt || reportData.createdAt || nowIso,
      updatedAt: nowIso,
      finalizedAt: reportData.status === 'finalized'
        ? (reportData.finalizedAt || existing.finalizedAt || nowIso)
        : (reportData.finalizedAt || existing.finalizedAt || null),
      checkIn: harmonizedCheckIn,
      metrics: harmonizedMetrics,
      nutrition: {
        ...(existing.nutrition || {}),
        ...(reportData.nutrition || {})
      },
      workouts: Array.isArray(reportData.workouts) ? reportData.workouts : (existing.workouts || [])
    };

    this.data.dailyReports[key] = merged;
    this.save();
    this.saveReportToMonthlyFile(merged);
    return merged;
  }

  /**
   * Manually finalizes and closes a daily report.
   */
  finalizeReport(traineeId, date, reportData = null) {
    const key = `${traineeId}_${date}`;
    if (reportData && (reportData.metrics || reportData.checkIn || reportData.nutrition || reportData.workouts)) {
      return this.saveReport({
        ...reportData,
        traineeId,
        date,
        status: 'finalized',
        finalizedAt: reportData.finalizedAt || new Date().toISOString()
      });
    }

    const existing = this.data.dailyReports[key];
    const nowIso = new Date().toISOString();

    if (!existing) {
      // Create empty finalized report
      return this.saveReport({
        traineeId,
        date,
        status: 'finalized',
        finalizedAt: nowIso
      });
    }

    existing.status = 'finalized';
    existing.finalizedAt = existing.finalizedAt || nowIso;
    existing.updatedAt = nowIso;
    this.save();
    this.saveReportToMonthlyFile(existing);
    return existing;
  }

  /**
   * Adds or updates coach feedback for a specific daily report.
   */
  addCoachFeedback(traineeId, date, feedback) {
    const key = `${traineeId}_${date}`;
    const existing = this.data.dailyReports[key];
    if (!existing) {
      throw new Error(`Report not found for trainee ${traineeId} on date ${date}`);
    }

    existing.coachFeedback = {
      reviewed: true,
      reviewedAt: new Date().toISOString(),
      notes: feedback.notes || '',
      coachRating: feedback.coachRating || 5
    };
    existing.updatedAt = new Date().toISOString();
    this.save();
    this.saveReportToMonthlyFile(existing);
    return existing;
  }

  /**
   * Saves a daily report into its corresponding monthly file inside history {trainee}/
   */
  saveReportToMonthlyFile(report) {
    try {
      const traineeId = report.traineeId;
      const month = report.date.substring(0, 7); // e.g. "2026-10"

      const targetDirs = [path.join(traineeDir(traineeId), `history ${traineeId}`)];

      targetDirs.forEach(dir => {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const monthFile = path.join(dir, `${month}.json`);

        let payload = {
          traineeId,
          month,
          totalReports: 0,
          reports: []
        };

        if (fs.existsSync(monthFile)) {
          try {
            payload = JSON.parse(fs.readFileSync(monthFile, 'utf8'));
            if (!Array.isArray(payload.reports)) payload.reports = [];
          } catch (e) {}
        }

        const idx = payload.reports.findIndex(r => r.date === report.date || r.id === report.id);
        if (idx >= 0) {
          payload.reports[idx] = report;
        } else {
          payload.reports.push(report);
        }

        payload.reports.sort((a, b) => a.date.localeCompare(b.date));
        payload.totalReports = payload.reports.length;

        fs.writeFileSync(monthFile, JSON.stringify(payload, null, 2), 'utf8');
      });

      this.updateTraineeCurrentStats(traineeId);
    } catch (err) {
      console.warn('[Database] Error saving to monthly file:', err.message);
    }
  }

  /**
   * Updates current_stats.json for a trainee based on latest activity
   */
  updateTraineeCurrentStats(traineeId) {
    try {
      const trainee = this.getTrainee(traineeId);
      if (!trainee) return;

      const reports = Object.values(this.data.dailyReports)
        .filter(r => r.traineeId === traineeId)
        .sort((a, b) => b.date.localeCompare(a.date));

      const latestReport = reports[0];
      const totalWorkouts = reports.reduce((acc, r) => acc + (r.workouts?.length || 0), 0);

      const targetDirs = [traineeDir(traineeId)];

      targetDirs.forEach(dir => {
        fs.mkdirSync(path.join(dir, `history ${traineeId}`), { recursive: true });
        const statsFile = path.join(dir, 'current_stats.json');

        const updated = {
          traineeId,
          name: trainee.name,
          email: trainee.email || '',
          avatar: trainee.avatar,
          profile: {
            age: trainee.age,
            gender: trainee.gender,
            heightCm: trainee.height,
            currentWeightKg: latestReport?.checkIn?.morningWeight || latestReport?.metrics?.morningWeightKg || trainee.weight,
            targetWeightKg: trainee.targetWeight || parseFloat((trainee.weight - 4.0).toFixed(1))
          },
          targets: {
            dailyCalories: trainee.targetCalories,
            dailyProteinGrams: trainee.targetProtein,
            dailyCarbsGrams: trainee.targetCarbs,
            dailyFatGrams: trainee.targetFat,
            dailyWaterMl: trainee.targetWaterMl,
            dailySleepHours: trainee.targetSleepHours
          },
          activeRoutine: {
            name: trainee.assignedRoutine,
            focus: trainee.notes
          },
          activityMetrics: {
            totalReportsLogged: reports.length,
            totalWorkoutsCompleted: totalWorkouts,
            latestCheckInDate: latestReport?.date || null,
            latestCheckInStatus: latestReport?.status || null
          },
          updatedAt: new Date().toISOString()
        };

        fs.writeFileSync(statsFile, JSON.stringify(updated, null, 2), 'utf8');
      });
    } catch (err) {
      console.warn('[Database] Error updating trainee stats:', err.message);
    }
  }

  /**
   * Retrieves reports from a specific monthly file inside history {trainee}/
   */
  getMonthlyReports(traineeId, month) {
    let monthFile = null;
    try {
      if (/^\d{4}-\d{2}$/.test(String(month))) monthFile = path.join(traineeDir(traineeId), `history ${traineeId}`, `${month}.json`);
    } catch (e) {}
    if (monthFile && fs.existsSync(monthFile)) {
      try {
        return JSON.parse(fs.readFileSync(monthFile, 'utf8'));
      } catch (e) {}
    }
    // In-memory fallback
    const reports = Object.values(this.data.dailyReports)
      .filter(r => r.traineeId === traineeId && r.date.startsWith(month))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      traineeId,
      month,
      totalReports: reports.length,
      reports
    };
  }

  /**
   * Retrieves current_stats.json for a trainee
   */
  getTraineeStats(traineeId) {
    let statsFile = null;
    try { statsFile = path.join(traineeDir(traineeId), 'current_stats.json'); } catch (e) {}
    if (statsFile && fs.existsSync(statsFile)) {
      try {
        return JSON.parse(fs.readFileSync(statsFile, 'utf8'));
      } catch (e) {}
    }
    return null;
  }

  // =========================================================================
  // USER ACCOUNT & PENDING APPROVAL MANAGEMENT
  // =========================================================================

  getUsers(filter = {}) {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    return this.data.users.filter(u => {
      if (filter.role && filter.role !== 'all' && u.role !== filter.role) return false;
      if (filter.status && u.status !== filter.status) return false;
      return true;
    });
  }

  getPendingApprovals() {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    return this.data.users.filter(u => u.status === 'pending_approval' || u.approvalStatus === 'pending');
  }

  getUserByIdOrEmail(identifier) {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const lower = String(identifier || '').trim().toLowerCase();
    return this.data.users.find(u =>
      (u.id && u.id.toLowerCase() === lower) ||
      (u.userId && u.userId.toLowerCase() === lower) ||
      (u.email && u.email.toLowerCase() === lower)
    ) || null;
  }

  registerUser(userData) {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const uid = userData.id || userData.userId || `usr_${Date.now()}`;
    const email = (userData.email || '').trim();
    const isTrainer = userData.isTrainer === true || userData.role === 'coach';
    const role = isTrainer ? 'coach' : 'trainee';
    const fullName = (userData.name || userData.fullName || email.split('@')[0] || 'משתמש חדש').trim();

    const existingIndex = this.data.users.findIndex(u =>
      (u.id && u.id === uid) ||
      (u.userId && u.userId === uid) ||
      (email && u.email && u.email.toLowerCase() === email.toLowerCase())
    );

    const userDoc = {
      id: uid,
      userId: uid,
      name: fullName,
      fullName: fullName,
      email: email,
      isTrainer,
      role,
      status: 'pending_approval',
      approvalStatus: 'pending',
      avatar: userData.avatar || userData.profileImageUrl || (fullName.slice(0, 2)),
      profileImageUrl: userData.profileImageUrl || userData.avatar || null,
      specialty: userData.specialty || '',
      selfTraining: userData.selfTraining !== false,
      targetCalories: Number(userData.targetCalories) || 2200,
      targetProtein: Number(userData.targetProtein) || 160,
      targetWater: Number(userData.targetWater) || 3000,
      createdAt: userData.createdAt || new Date().toISOString()
    };

    if (existingIndex >= 0) {
      this.data.users[existingIndex] = { ...this.data.users[existingIndex], ...userDoc };
    } else {
      this.data.users.push(userDoc);
    }
    this.save();
    this.logActivity('USER_REGISTRATION_SUBMITTED', `הוגשה בקשת הרשמה (${isTrainer ? 'מאמן' : 'מתאמן'}): ${fullName} (${email}) - ממתין לאישור מנהל`, { userId: uid, role, email });
    return userDoc;
  }

  approveUser(userId, managerId = 'usr_mgr') {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const user = this.data.users.find(u =>
      (u.id && u.id === userId) ||
      (u.userId && u.userId === userId) ||
      (u.email && u.email.toLowerCase() === String(userId).toLowerCase())
    );
    if (!user) {
      throw new Error(`משתמש (${userId}) לא נמצא במסד הנתונים.`);
    }

    user.status = 'active';
    user.approvalStatus = 'approved';
    user.approvedAt = new Date().toISOString();
    user.approvedBy = managerId;

    // If coach: provision self-training relation and ensure public visibility
    if (user.isTrainer || user.role === 'coach') {
      user.isPublicVisible = true;
      user.specialty = user.specialty || 'אימון כושר ותזונת ספורט';
      this.initSelfTrainership(user.id || user.userId);
    }

    // If trainee: provision initial trainee folder if needed
    if (!user.isTrainer && user.role === 'trainee') {
      const traineeId = user.id || user.userId;
      const traineeName = user.name || user.fullName || 'מתאמן חדש';
      if (!traineeId) throw new Error(`למשתמש (${userId}) חסר מזהה מתאמן תקין.`);
      const tIndex = this.data.trainees.findIndex(t => t.id === traineeId);
      const traineeObj = {
        id: traineeId,
        name: traineeName,
        email: user.email || '',
        avatar: user.avatar || traineeName.slice(0, 2),
        age: 26,
        gender: 'other',
        weight: 70,
        height: 175,
        targetCalories: user.targetCalories || 2200,
        targetProtein: user.targetProtein || 160,
        targetCarbs: 220,
        targetFat: 65,
        targetWaterMl: user.targetWater || 3000,
        targetSleepHours: 8,
        assignedRoutine: 'Full Body 3D',
        notes: 'חשבון מתאמן חדש מאושר'
      };
      if (tIndex >= 0) {
        this.data.trainees[tIndex] = { ...this.data.trainees[tIndex], ...traineeObj };
      } else {
        this.data.trainees.push(traineeObj);
      }
      this.updateTraineeCurrentStats(traineeId);
    }

    this.save();
    this.logActivity('USER_APPROVED', `אושר חשבון משתמש חדש (${user.isTrainer ? 'מאמן' : 'מתאמן'}): ${user.name} (${user.email}) ע"י מנהל מערכת`, { userId: user.id, role: user.role });
    return user;
  }

  rejectUser(userId, reason = 'לא אושר על ידי מנהל מערכת') {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const user = this.data.users.find(u =>
      (u.id && u.id === userId) ||
      (u.userId && u.userId === userId) ||
      (u.email && u.email.toLowerCase() === String(userId).toLowerCase())
    );
    if (!user) {
      throw new Error(`משתמש (${userId}) לא נמצא במסד הנתונים.`);
    }
    user.status = 'rejected';
    user.approvalStatus = 'rejected';
    user.rejectedReason = reason;
    this.save();
    this.logActivity('USER_REJECTED', `נדחתה בקשת הרשמה (${user.id}) ע"י מנהל מערכת: ${reason}`);
    return user;
  }

  setUserStatus(userId, status, managerId = 'usr_mgr') {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const user = this.data.users.find(u =>
      (u.id && u.id === userId) ||
      (u.userId && u.userId === userId) ||
      (u.email && u.email.toLowerCase() === String(userId).toLowerCase())
    );
    if (!user) {
      throw new Error(`משתמש (${userId}) לא נמצא במסד הנתונים.`);
    }
    user.status = status;
    if (status === 'active') {
      user.approvalStatus = 'approved';
      user.approvedAt = new Date().toISOString();
      user.approvedBy = managerId;
    } else if (status === 'rejected') {
      user.approvalStatus = 'rejected';
    }
    this.save();
    this.logActivity('USER_STATUS_CHANGED', `עודכן סטטוס משתמש ${userId} ל-${status}`, { userId, status });
    return user;
  }

  setUserRole(userId, role, managerId = 'usr_mgr') {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const user = this.data.users.find(u =>
      (u.id && u.id === userId) ||
      (u.userId && u.userId === userId) ||
      (u.email && u.email.toLowerCase() === String(userId).toLowerCase())
    );
    if (!user) {
      throw new Error(`משתמש (${userId}) לא נמצא במסד הנתונים.`);
    }
    user.role = role;
    user.isTrainer = role === 'coach';
    if (user.isTrainer) {
      user.status = 'active';
      user.approvalStatus = 'approved';
      user.approved = true;
      user.isPublicVisible = true;
      user.isDiscoverable = true;
      user.specialty = user.specialty || 'אימון כושר ותזונת ספורט';
      this.initSelfTrainership(userId);
    }
    this.save();
    this.logActivity('USER_ROLE_CHANGED', `שונה תפקיד משתמש ${userId} ל-${role}`, { userId, role });
    return user;
  }

  initSelfTrainership(userId) {
    if (!Array.isArray(this.data.trainerships)) this.data.trainerships = [];
    const relationId = `${userId}_${userId}`;
    const existing = this.data.trainerships.find(t => t.relationId === relationId);
    if (!existing) {
      this.data.trainerships.push({
        relationId,
        trainerId: userId,
        traineeId: userId,
        status: 'active',
        permissions: {
          canViewSleep: true,
          canViewNutrition: true,
          canViewWorkouts: true,
          canViewDailyLogs: true
        },
        createdAt: new Date().toISOString()
      });
      this.save();
    }
  }

  setCoachVisibility(userId, isPublicVisible) {
    if (!Array.isArray(this.data.users)) this.data.users = [];
    const user = this.data.users.find(u => u.id === userId || u.userId === userId);
    if (!user) {
      throw new Error('מאמן לא נמצא.');
    }
    user.isPublicVisible = Boolean(isPublicVisible);
    return user;
  }

  isVerifiedActiveCoach(u) {
    if (!u || typeof u !== 'object') return false;
    const role = String(u.role || '').trim().toLowerCase();
    if (role === 'trainee' || role === 'manager' || role === 'admin') return false;
    const isCoachRole = role === 'coach' || role === 'trainer' || (!role && u.isTrainer === true);
    if (!isCoachRole) return false;

    const status = String(u.status || '').trim().toLowerCase();
    const approvalStatus = String(u.approvalStatus || '').trim().toLowerCase();
    if (['pending_approval', 'pending', 'rejected', 'suspended', 'disabled'].includes(status)) return false;
    if (['pending', 'rejected'].includes(approvalStatus)) return false;
    if (u.approved === false) return false;

    const isActiveStatus = status === 'active' || status === 'approved' || (!status && approvalStatus === 'approved');
    if (!isActiveStatus) return false;

    if (u.isPublicVisible === false || u.isDiscoverable === false) return false;
    return true;
  }

  getDiscoverableCoaches(searchQuery = '') {
    if (!Array.isArray(this.data.users)) return [];
    const query = String(searchQuery || '').trim().toLowerCase();
    return this.data.users
      .filter(u => this.isVerifiedActiveCoach(u))
      .map(u => ({
        id: u.id || u.userId,
        userId: u.id || u.userId,
        name: u.fullName || u.name || 'מאמן',
        displayName: u.fullName || u.name || 'מאמן',
        email: u.email || '',
        specialty: u.specialty || 'אימון כושר ותזונת ספורט',
        role: 'coach',
        status: u.status || 'active',
        approvalStatus: u.approvalStatus || 'approved',
        approved: u.approved !== false,
        isTrainer: true,
        isPublicVisible: u.isPublicVisible !== false,
        isDiscoverable: u.isDiscoverable !== false
      }))
      .filter(u => {
        if (!query) return true;
        const haystack = `${u.name} ${u.displayName} ${u.specialty} ${u.email}`.toLowerCase();
        return haystack.includes(query);
      });
  }

  createCoachingRequest({ traineeId, coachId, traineeDisplayName, coachDisplayName, initiatedBy = 'trainee' }) {
    if (!traineeId || !coachId) throw new Error('מזהה מתאמן ומאמן נדרשים.');
    if (traineeId === coachId) throw new Error('לא ניתן לשלוח בקשת חיבור לעצמך.');
    if (!Array.isArray(this.data.coachingRequests)) this.data.coachingRequests = [];
    if (!Array.isArray(this.data.trainerships)) this.data.trainerships = [];

    // Check existing active relationship
    const activeRel = this.data.trainerships.find(t =>
      t.trainerId === coachId && t.traineeId === traineeId && t.status === 'active'
    );
    if (activeRel) {
      throw new Error('אתם כבר מחוברים למאמן זה.');
    }

    // Check existing pending request
    const pendingReq = this.data.coachingRequests.find(r =>
      r.traineeId === traineeId && r.coachId === coachId && r.status === 'pending'
    );
    if (pendingReq) {
      throw new Error('כבר נשלחה בקשת חיבור למאמן זה והיא ממתינה לאישור.');
    }

    const reqId = `${traineeId}_${coachId}`;
    const newReq = {
      id: reqId,
      requestId: reqId,
      traineeId,
      coachId,
      traineeDisplayName: traineeDisplayName || 'מתאמן',
      coachDisplayName: coachDisplayName || 'מאמן',
      initiatedBy,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.data.coachingRequests.push(newReq);
    this.save();
    this.logActivity('COACH_CONNECTION_REQUESTED', `בקשת חיבור חדשה: ${traineeDisplayName} אל ${coachDisplayName}`, { traineeId, coachId });
    return newReq;
  }

  getCoachingRequests({ traineeId, coachId } = {}) {
    if (!Array.isArray(this.data.coachingRequests)) return [];
    return this.data.coachingRequests.filter(r => {
      if (traineeId && r.traineeId !== traineeId) return false;
      if (coachId && r.coachId !== coachId) return false;
      return true;
    });
  }

  respondToCoachingRequest({ requestId, coachId, traineeId, accept, responderId }) {
    if (!Array.isArray(this.data.coachingRequests)) this.data.coachingRequests = [];
    if (!Array.isArray(this.data.trainerships)) this.data.trainerships = [];

    let req = this.data.coachingRequests.find(r =>
      (r.id === requestId || r.requestId === requestId || (r.traineeId === traineeId && r.coachId === coachId))
    );
    if (!req) {
      req = {
        id: requestId || `${traineeId}_${coachId}`,
        requestId: requestId || `${traineeId}_${coachId}`,
        coachId,
        traineeId,
        status: 'pending',
        initiatedBy: 'trainee',
        createdAt: new Date().toISOString()
      };
      this.data.coachingRequests.push(req);
    }
    const initiatedBy = req.initiatedBy || 'trainee';
    const targetResponder = initiatedBy === 'coach' ? req.traineeId : req.coachId;
    const isCoachOrManager = Array.isArray(this.data.users) && this.data.users.some(u => (u.id === responderId || u.userId === responderId) && (u.isTrainer || u.role === 'coach' || u.role === 'manager' || u.role === 'admin'));
    if (responderId && responderId !== targetResponder && responderId !== req.coachId && responderId !== req.traineeId && responderId !== coachId && !isCoachOrManager) {
      throw new Error('אין הרשאה להשיב לבקשת חיבור זו.');
    }

    req.status = accept ? 'accepted' : 'rejected';
    req.updatedAt = new Date().toISOString();

    let relation = null;
    if (accept) {
      const relId = `${req.coachId}_${req.traineeId}`;
      relation = this.data.trainerships.find(t => t.trainerId === req.coachId && t.traineeId === req.traineeId);
      if (!relation) {
        relation = {
          relationId: relId,
          id: relId,
          trainerId: req.coachId,
          traineeId: req.traineeId,
          status: 'active',
          permissions: {
            canViewSleep: false,
            canViewNutrition: false,
            canViewWorkouts: false,
            canViewDailyLogs: false
          },
          createdAt: new Date().toISOString()
        };
        this.data.trainerships.push(relation);
      } else {
        relation.status = 'active';
        relation.updatedAt = new Date().toISOString();
      }
    }

    this.save();
    this.logActivity('COACH_CONNECTION_RESPONDED', `בקשת חיבור עודכנה ל-${req.status}: מאמן ${req.coachId}, מתאמן ${req.traineeId}`, { requestId, accept });
    return { success: true, request: req, relation };
  }

  createPermissionRequest({ coachId, traineeId, requestedCategories, coachDisplayName, traineeEmail }) {
    if (!coachId || !traineeId) throw new Error('מזהה מאמן ומזהה מתאמן נדרשים.');
    if (!Array.isArray(requestedCategories) || !requestedCategories.length) {
      throw new Error('יש לבחור לפחות קטגוריית מידע אחת.');
    }
    const allowed = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    const validCategories = requestedCategories.filter(c => allowed.includes(c));
    if (!validCategories.length) throw new Error('נבחרו קטגוריות הרשאה לא תקינות.');

    if (!Array.isArray(this.data.coachingPermissionRequests)) this.data.coachingPermissionRequests = [];
    const reqId = `${coachId}_${traineeId}`;
    let req = this.data.coachingPermissionRequests.find(r => r.id === reqId || (r.coachId === coachId && r.traineeId === traineeId));
    
    // Check existing scope so already approved categories stay approved!
    const existingScope = this.getPermissionScope({ coachId, traineeId });
    const categoryStatuses = {};
    validCategories.forEach(c => {
      if (existingScope?.status === 'active' && existingScope.categories?.[c] === true) {
        categoryStatuses[c] = 'approved';
      } else {
        categoryStatuses[c] = 'pending';
      }
    });

    if (req) {
      req.requestedCategories = Array.from(new Set([...(req.requestedCategories || []), ...validCategories]));
      req.categoryStatuses = { ...(req.categoryStatuses || {}), ...categoryStatuses };
      req.status = 'pending';
      req.coachDisplayName = coachDisplayName || req.coachDisplayName || 'מאמן';
      if (traineeEmail) req.traineeEmail = traineeEmail;
      req.updatedAt = new Date().toISOString();
    } else {
      req = {
        id: reqId,
        requestId: reqId,
        coachId,
        traineeId,
        traineeEmail: traineeEmail || null,
        coachDisplayName: coachDisplayName || 'מאמן',
        requestedCategories: validCategories,
        categoryStatuses,
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this.data.coachingPermissionRequests.push(req);
    }
    this.save();
    this.logActivity('COACH_PERMISSION_REQUESTED', `בקשת הרשאות חדשה ממאמן ${coachId} למתאמן ${traineeId}`, { coachId, traineeId, categories: validCategories });
    return req;
  }

  getPermissionRequests({ coachId, traineeId } = {}) {
    if (!Array.isArray(this.data.coachingPermissionRequests)) return [];
    const candidateIds = Array.isArray(traineeId)
      ? traineeId
      : (typeof traineeId === 'string' ? traineeId.split(',').map(s => s.trim()).filter(Boolean) : null);

    return this.data.coachingPermissionRequests.filter(r => {
      if (coachId && r.coachId !== coachId) return false;
      if (candidateIds && candidateIds.length) {
        const matchesTrainee = candidateIds.includes(r.traineeId);
        const matchesEmail = r.traineeEmail && candidateIds.includes(r.traineeEmail);
        if (!matchesTrainee && !matchesEmail) return false;
      }
      return true;
    });
  }

  createCoachTask({ coachId, traineeId, type, title }) {
    if (!Array.isArray(this.data.pendingTasks)) this.data.pendingTasks = [];
    const task = {
      id: 'task_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      coachId,
      traineeId,
      type: type || 'custom',
      title: title || 'משימת מאמן',
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    this.data.pendingTasks.push(task);
    this.save();
    return task;
  }

  getPendingTasks({ traineeId, coachId } = {}) {
    if (!Array.isArray(this.data.pendingTasks)) return [];
    const candidateIds = Array.isArray(traineeId)
      ? traineeId
      : (typeof traineeId === 'string' ? traineeId.split(',').map(s => s.trim()).filter(Boolean) : null);

    return this.data.pendingTasks.filter(t => {
      if (t.status !== 'pending') return false;
      if (coachId && t.coachId !== coachId) return false;
      if (candidateIds && candidateIds.length && !candidateIds.includes(t.traineeId)) return false;
      return true;
    });
  }

  completeTask({ taskId, traineeId, type }) {
    if (!Array.isArray(this.data.pendingTasks)) return null;
    const candidateIds = Array.isArray(traineeId)
      ? traineeId
      : (typeof traineeId === 'string' ? traineeId.split(',').map(s => s.trim()).filter(Boolean) : null);

    const task = this.data.pendingTasks.find(t => {
      if (t.status !== 'pending') return false;
      if (taskId && t.id !== taskId) return false;
      if (type && t.type !== type) return false;
      if (candidateIds && candidateIds.length && !candidateIds.includes(t.traineeId)) return false;
      return true;
    });

    if (task) {
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
      this.save();
      return task;
    }
    return null;
  }

  respondToPermissionRequest({ requestId, coachId, traineeId, categoryDecisions, responderId }) {
    if (!Array.isArray(this.data.coachingPermissionRequests)) this.data.coachingPermissionRequests = [];
    if (!Array.isArray(this.data.permissionScopes)) this.data.permissionScopes = [];

    const scopeId = `${coachId}_${traineeId}`;
    let req = this.data.coachingPermissionRequests.find(r =>
      r.id === requestId || r.requestId === requestId || (r.coachId === coachId && r.traineeId === traineeId)
    );

    let scope = this.data.permissionScopes.find(s => s.id === scopeId || (s.coachId === coachId && s.traineeId === traineeId));
    if (!scope) {
      scope = {
        id: scopeId,
        scopeId,
        coachId,
        traineeId,
        requestId: req ? req.id : scopeId,
        categories: {
          nutrition_logs: false,
          workout_history: false,
          body_metrics: false,
          sleep_logs: false,
          daily_reports: false
        },
        status: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this.data.permissionScopes.push(scope);
    }

    const allowed = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    if (Array.isArray(categoryDecisions)) {
      allowed.forEach(cat => {
        if (!req || !req.requestedCategories || req.requestedCategories.includes(cat)) {
          scope.categories[cat] = categoryDecisions.includes(cat);
          if (req && req.categoryStatuses) req.categoryStatuses[cat] = categoryDecisions.includes(cat) ? 'approved' : 'rejected';
        }
      });
    } else if (categoryDecisions && typeof categoryDecisions === 'object') {
      Object.entries(categoryDecisions).forEach(([cat, val]) => {
        if (allowed.includes(cat)) {
          const isApproved = val === true || val === 'approved' || val === 'true';
          scope.categories[cat] = isApproved;
          if (req) {
            if (!req.categoryStatuses) req.categoryStatuses = {};
            req.categoryStatuses[cat] = isApproved ? 'approved' : 'rejected';
          }
        }
      });
    }

    scope.updatedAt = new Date().toISOString();
    scope.status = 'active';

    if (req) {
      req.updatedAt = new Date().toISOString();
      req.respondedAt = new Date().toISOString();
      const anyApproved = Object.values(scope.categories).some(Boolean);
      const allResolved = (req.requestedCategories || []).every(c => req.categoryStatuses?.[c] && req.categoryStatuses[c] !== 'pending');
      req.status = anyApproved ? (allResolved ? 'accepted' : 'partially_accepted') : 'rejected';
    }

    this.save();
    this.logActivity('COACH_PERMISSION_RESPONDED', `המתאמן השיב לבקשת הרשאות: מאמן ${coachId}, מתאמן ${traineeId}`, { coachId, traineeId, scope: scope.categories });
    return { success: true, scope, request: req };
  }

  getPermissionScope({ coachId, traineeId }) {
    if (!Array.isArray(this.data.permissionScopes)) return null;
    const scope = this.data.permissionScopes.find(s => s.id === `${coachId}_${traineeId}` || (s.coachId === coachId && s.traineeId === traineeId));
    return scope || null;
  }

  getNutritionGoal({ coachId, traineeId }) {
    if (!Array.isArray(this.data.nutritionGoals)) return null;
    const candidateIds = Array.isArray(traineeId)
      ? traineeId
      : (typeof traineeId === 'string' ? traineeId.split(',').map(s => s.trim()).filter(Boolean) : null);

    const goal = this.data.nutritionGoals.find(g => {
      if (candidateIds && candidateIds.length && !candidateIds.includes(g.traineeId)) return false;
      if (coachId && g.trainerId && g.trainerId !== coachId) return false;
      return true;
    });
    return goal || null;
  }

  saveNutritionGoal({ coachId, traineeId, targets }) {
    if (!Array.isArray(this.data.nutritionGoals)) this.data.nutritionGoals = [];
    const goalId = `${coachId}_${traineeId}`;
    let goal = this.data.nutritionGoals.find(g => g.id === goalId || (g.trainerId === coachId && g.traineeId === traineeId));
    const now = new Date().toISOString();
    if (!goal) {
      goal = {
        id: goalId,
        goalId,
        trainerId: coachId,
        traineeId,
        targetCalories: Number(targets.targetCalories) || 2200,
        targetProteinGrams: Number(targets.targetProteinGrams || targets.targetProtein) || 160,
        targetCarbsGrams: Number(targets.targetCarbsGrams || targets.targetCarbs) || 250,
        targetFatsGrams: Number(targets.targetFatsGrams || targets.targetFats) || 70,
        startDate: now,
        isActive: true,
        updatedAt: now
      };
      this.data.nutritionGoals.push(goal);
    } else {
      goal.targetCalories = Number(targets.targetCalories) || goal.targetCalories;
      goal.targetProteinGrams = Number(targets.targetProteinGrams || targets.targetProtein) || goal.targetProteinGrams;
      goal.targetCarbsGrams = Number(targets.targetCarbsGrams || targets.targetCarbs) || goal.targetCarbsGrams;
      goal.targetFatsGrams = Number(targets.targetFatsGrams || targets.targetFats) || goal.targetFatsGrams;
      goal.isActive = true;
      goal.updatedAt = now;
    }
    this.save();
    return goal;
  }

  getWeeklyPlan({ coachId, traineeId }) {
    if (!Array.isArray(this.data.workoutTemplates)) return [];
    const candidateIds = Array.isArray(traineeId)
      ? traineeId
      : (typeof traineeId === 'string' ? traineeId.split(',').map(s => s.trim()).filter(Boolean) : null);

    return this.data.workoutTemplates.filter(p => {
      if (candidateIds && candidateIds.length && !candidateIds.includes(p.assignedToId)) return false;
      if (coachId && p.creatorId && p.creatorId !== coachId) return false;
      return true;
    });
  }

  saveWeeklyPlan({ coachId, traineeId, plan }) {
    if (!Array.isArray(this.data.workoutTemplates)) this.data.workoutTemplates = [];
    const planId = plan.id || `coach_${Date.now()}`;
    const now = new Date().toISOString();
    let existing = this.data.workoutTemplates.find(p => p.id === planId);
    if (!existing) {
      existing = {
        id: planId,
        templateId: planId,
        creatorId: coachId,
        assignedToId: traineeId,
        name: plan.name || 'אימון שבועי',
        title: plan.name || plan.title || 'אימון שבועי',
        description: plan.description || plan.subtitle || '',
        scheduledDay: plan.scheduledDay ?? 0,
        exercises: plan.exercises || [],
        durationMinutes: plan.durationMinutes || 45,
        createdAt: now,
        updatedAt: now
      };
      this.data.workoutTemplates.push(existing);
    } else {
      existing.name = plan.name || existing.name;
      existing.title = plan.name || plan.title || existing.title;
      existing.description = plan.description ?? existing.description;
      existing.scheduledDay = plan.scheduledDay ?? existing.scheduledDay;
      existing.exercises = plan.exercises || existing.exercises;
      existing.updatedAt = now;
    }
    this.save();
    return existing;
  }

}

module.exports = new FitPulseDatabase();
