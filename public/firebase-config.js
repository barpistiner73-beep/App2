/**
 * FitPulse - Firebase Configuration & Cloud Database Integration
 * Project: fitnessnutritionapp-ab381
 */

// 1. Firebase Web App Configuration
const firebaseConfig = {
  apiKey: "AIzaSyBmZ55Vlmy7pUeY3AV4K1XjbWWvxbAb7hE",
  authDomain: "fitnessnutritionapp-ab381.firebaseapp.com",
  projectId: "fitnessnutritionapp-ab381",
  storageBucket: "fitnessnutritionapp-ab381.firebasestorage.app",
  messagingSenderId: "389126781153",
  appId: "1:389126781153:web:e412cf6337b50da177dfa0",
  measurementId: "G-J225BZ94H2"
};

// 2. FitPulse Firebase Service Layer (Real-time Firestore Sync)
const FitPulseFirebase = {
  isConfigured: false,
  db: null,
  auth: null,
  analytics: null,
  unsubscribers: [],

  resolveApiBaseUrl() {
    if (typeof window !== 'undefined') {
      const globalBase = String(window.FITPULSE_API_BASE_URL || '').trim();
      if (globalBase) return globalBase.replace(/\/+$/, '');
      if (typeof document !== 'undefined') {
        const meta = document.querySelector('meta[name="fitpulse-api-base-url"]');
        const metaBase = String(meta?.getAttribute('content') || '').trim();
        if (metaBase) return metaBase.replace(/\/+$/, '');
      }
    }
    return '';
  },

  apiUrl(path) {
    const cleanPath = String(path || '').startsWith('/') ? String(path) : `/${String(path || '')}`;
    const base = this.resolveApiBaseUrl();
    return base ? `${base}${cleanPath}` : cleanPath;
  },

  isManagerEmail(email) {
    const lower = String(email || '').trim().toLowerCase();
    if (!lower) return false;
    // UI hint only. Real manager access is enforced by firestore.rules and the API.
    return lower === 'manager@fitpulse.com' ||
      lower === 'liorworkout7@gmail.com';
  },

  init() {
    if (!firebaseConfig.apiKey || firebaseConfig.apiKey.includes("YOUR_API_KEY")) {
      console.info("[FitPulse Firebase] Missing API key. Operating in local mode.");
      this.isConfigured = false;
      return false;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(firebaseConfig);
      }
      this.db = firebase.firestore();
      this.auth = firebase.auth();
      if (typeof firebase.analytics === 'function') {
        try { this.analytics = firebase.analytics(); } catch (e) { /* ignore analytics on file/local */ }
      }
      this.isConfigured = true;
      console.log(`[FitPulse Firebase] Connected to Cloud Firestore (${firebaseConfig.projectId})!`);

      // Attempt offline persistence
      this.db.enablePersistence({ synchronizeTabs: true }).catch(err => {
        if (err.code === 'failed-precondition') {
          console.warn('[FitPulse Firebase] Offline persistence failed: Multiple tabs open');
        } else if (err.code === 'unimplemented') {
          console.warn('[FitPulse Firebase] Offline persistence not supported by this browser');
        }
      });

      // Check and seed initial data if needed
      this.checkAndSeedInitialData();

      return true;
    } catch (err) {
      console.error("[FitPulse Firebase] Initialization error:", err);
      this.isConfigured = false;
      return false;
    }
  },

  // Auth methods
  async signIn(email, password) {
    if (!this.isConfigured || !this.auth) return null;
    try {
      const userCredential = await this.auth.signInWithEmailAndPassword(email, password);
      try {
        const profile = await this.getLoginProfile(userCredential.user);
        const restriction = this.getAccountLoginRestriction(profile);
        if (restriction) {
          const error = new Error(restriction.message);
          error.code = restriction.code;
          throw error;
        }
      } catch (error) {
        await this.auth.signOut();
        throw error;
      }
      this.logAudit('USER_LOGIN', `התחברות משתמש: ${email}`);
      return userCredential;
    } catch (err) {
      console.warn("[FitPulse Firebase] Sign in error:", err.message);
      throw err;
    }
  },

  async signInWithGoogle() {
    if (!this.isConfigured || !this.auth) {
      throw new Error("Firebase Auth אינו מוגדר או מאותחל");
    }
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.addScope('profile');
      provider.addScope('email');
      provider.setCustomParameters({ prompt: 'select_account' });

      const userCredential = await this.auth.signInWithPopup(provider);
      const user = userCredential.user;

      // 1. Check if user already exists in 'users' collection by Auth UID
      let profile = await this.getLoginProfile(user);

      // 2. Fallback check by email in 'users'
      if (!profile && user.email) {
        try {
          const snapshot = await this.db.collection('users')
            .where('email', '==', user.email)
            .limit(1)
            .get();
          if (!snapshot.empty) {
            profile = snapshot.docs[0].data();
          }
        } catch (e) {
          console.warn("[FitPulse Firebase] Email lookup notice:", e.message);
        }
      }

      // If user DOES NOT exist in the database, check if recognized system manager first
      if (!profile) {
        if (this.isManagerEmail(user.email)) {
          const mgrProfile = {
            userId: user.uid,
            id: user.uid,
            fullName: user.displayName || 'מנהל מערכת ראשי',
            name: user.displayName || 'מנהל מערכת ראשי',
            email: user.email,
            role: 'manager',
            isTrainer: true,
            status: 'active',
            approvalStatus: 'approved',
            profileImageUrl: user.photoURL || null
          };
          this.logAudit('USER_LOGIN_GOOGLE', `כניסת מנהל מערכת עם Google: ${user.email} (${user.uid})`);
          return { user, profile: mgrProfile, isNewUser: false, isPendingApproval: false };
        }
        return { user, profile: null, isNewUser: true, isPendingApproval: false };
      }

      if (this.isManagerEmail(user.email)) {
        profile = {
          ...profile,
          role: 'manager',
          isTrainer: true,
          status: 'active',
          approvalStatus: 'approved'
        };
      }

      // Strict Auth Guard: Immediately reject or suspend user and terminate session
      if (profile.status === 'rejected' || profile.approvalStatus === 'rejected') {
        await this.auth.signOut();
        const error = new Error('בקשת הגישה שלך נדחתה על ידי מנהל המערכת. לא ניתן להתחבר.');
        error.code = 'fitpulse/account-rejected';
        throw error;
      }

      if (profile.status === 'suspended' || profile.status === 'disabled') {
        await this.auth.signOut();
        const error = new Error('חשבונך הושעה על ידי מנהל המערכת. לא ניתן להתחבר.');
        error.code = 'fitpulse/account-suspended';
        throw error;
      }

      // Check if user account requires / is waiting for system manager approval
      if (profile.status === 'pending_approval' || profile.approvalStatus === 'pending') {
        this.logAudit('USER_LOGIN_PENDING', `כניסת משתמש הממתין לאישור מנהל: ${user.email} (${user.uid})`);
        return { user, profile, isNewUser: false, isPendingApproval: true };
      }

      this.logAudit('USER_LOGIN_GOOGLE', `כניסת משתמש קיים עם Google: ${user.email} (${user.uid})`);
      return { user, profile, isNewUser: false, isPendingApproval: false };
    } catch (err) {
      console.warn("[FitPulse Firebase] Google Sign-In error:", err.message);
      throw err;
    }
  },

  async getLoginProfile(user) {
    let profile = null;
    if (this.db) {
      try {
        const snapshot = await this.db.collection('users').doc(user.uid).get();
        if (snapshot.exists) profile = snapshot.data();
      } catch (e) {}
    }
    if (!profile) {
      profile = await this.getUserProfile(user.uid);
    }
    if (this.isManagerEmail(user?.email)) {
      return {
        ...(profile || {}),
        userId: user.uid,
        id: user.uid,
        fullName: profile?.fullName || user.displayName || 'מנהל מערכת ראשי',
        email: user.email,
        role: 'manager',
        isTrainer: true,
        status: 'active',
        approvalStatus: 'approved'
      };
    }
    return profile;
  },

  getAccountLoginRestriction(profile) {
    if (!profile) {
      return {
        code: 'fitpulse/account-profile-missing',
        message: 'לא נמצא פרופיל משתמש מאושר. יש להשלים הרשמה או לפנות למנהל המערכת.'
      };
    }
    if (profile.status === 'rejected' || profile.approvalStatus === 'rejected') {
      return {
        code: 'fitpulse/account-rejected',
        message: 'בקשת הגישה שלך נדחתה על ידי מנהל המערכת. לא ניתן להתחבר.'
      };
    }
    if (profile.status === 'suspended' || profile.status === 'disabled') {
      return {
        code: 'fitpulse/account-suspended',
        message: 'חשבונך הושעה על ידי מנהל המערכת. לא ניתן להתחבר.'
      };
    }
    if (profile.status === 'pending_approval' || profile.approvalStatus === 'pending') {
      return {
        code: 'fitpulse/account-pending',
        message: 'חשבונך ממתין לאישור מנהל המערכת.'
      };
    }
    return null;
  },

  // Complete Onboarding & Account Registration for Google or newly signing up users
  // Note: Per requirements, both Trainee and Trainer accounts require System Manager permission.
  async completeUserRegistration(user, regData) {
    const uid = user.uid || user.id;

    // Strict Auth Guard: check if existing user account is rejected or suspended
    try {
      const existingProfile = await this.getLoginProfile(user);
      if (existingProfile && (existingProfile.status === 'rejected' || existingProfile.approvalStatus === 'rejected' || existingProfile.status === 'suspended' || existingProfile.status === 'disabled')) {
        await this.signOut();
        const restriction = this.getAccountLoginRestriction(existingProfile);
        const error = new Error(restriction?.message || 'בקשת הגישה שלך נדחתה על ידי מנהל המערכת. לא ניתן להתחבר.');
        error.code = restriction?.code || 'fitpulse/account-rejected';
        throw error;
      }
    } catch (guardErr) {
      if (guardErr.code?.startsWith('fitpulse/account-')) throw guardErr;
    }

    const domain = (typeof window !== 'undefined' && window.FitPulseDomain) || {};
    const role = typeof domain.normalizeRole === 'function'
      ? domain.normalizeRole(regData.role)
      : (regData.role === 'manager' || regData.role === 'admin' ? 'manager'
        : (regData.role === 'coach' || regData.role === 'trainer' || regData.role === 'trainer_admin' ? 'coach' : 'trainee'));
    const isTrainer = typeof domain.roleImpliesTrainer === 'function'
      ? domain.roleImpliesTrainer(role)
      : (role === 'coach' || role === 'manager');
    const fullName = (regData.fullName || user.displayName || user.email.split('@')[0] || 'משתמש חדש').trim().slice(0, 100);
    const email = user.email;
    const now = (typeof firebase !== 'undefined' && firebase.firestore?.FieldValue?.serverTimestamp)
      ? firebase.firestore.FieldValue.serverTimestamp()
      : new Date().toISOString();

    // 1. Unified User Document
    const userDoc = {
      userId: uid,
      id: uid,
      fullName,
      name: fullName,
      email,
      isTrainer,
      role,
      status: 'pending_approval',
      approvalStatus: 'pending',
      specialty: regData.specialty || '',
      selfTraining: regData.selfTraining !== false,
      targetCalories: Number(regData.targetCalories) || 2200,
      targetProtein: Number(regData.targetProtein) || 160,
      targetWater: Number(regData.targetWater) || 3000,
      createdAt: now
    };

    const photoUrl = regData.profileImageUrl || user.photoURL;
    if (photoUrl && typeof photoUrl === 'string' && photoUrl.startsWith('http')) {
      userDoc.profileImageUrl = photoUrl.slice(0, 1000);
      userDoc.avatar = photoUrl.slice(0, 1000);
    }

    // 2. Persist to Firestore if configured
    if (this.isConfigured && this.db) {
      try {
        const firestorePayload = {
          userId: uid,
          fullName,
          email,
          isTrainer,
          role: userDoc.role,
          status: 'pending_approval',
          approvalStatus: 'pending',
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        if (userDoc.profileImageUrl) {
          firestorePayload.profileImageUrl = userDoc.profileImageUrl;
        }
        await this.db.collection('users').doc(uid).set(firestorePayload);
      } catch (err) {
        console.warn("[FitPulse Firebase] Firestore user doc write notice:", err.message);
      }
    }

    // 3. Persist to Server backend (guarantees manager can see and approve even across browser restarts)
    try {
      await fetch('/api/users/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userDoc)
      });
    } catch (sErr) {
      console.warn("[FitPulse Firebase] Server pending registration notice:", sErr.message);
    }

    // 4. Save to localStorage for instant client recovery
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      const filtered = localPending.filter(u => u.userId !== uid && u.id !== uid && u.email !== email);
      filtered.push({ ...userDoc, createdAt: new Date().toISOString() });
      localStorage.setItem('fitpulse_pending_users', JSON.stringify(filtered));
    } catch (lErr) {}

    // 5. If Trainee: register initial clean trainee profile card
    if (!isTrainer && this.isConfigured && this.db) {
      const traineeDoc = {
        id: uid,
        traineeId: uid,
        uid: uid,
        name: fullName,
        email,
        role: 'trainee',
        avatar: userDoc.profileImageUrl || fullName.slice(0, 2),
        targetCalories: Number(regData.targetCalories) || 2200,
        targetProtein: Number(regData.targetProtein) || 160,
        targetWaterMl: Number(regData.targetWater) || 3000,
        targetSleepHours: Number(regData.targetSleep) || 8,
        createdAt: new Date().toISOString()
      };
      try {
        await this.db.collection('trainees').doc(uid).set(traineeDoc, { merge: true });
      } catch (err) {
        console.warn("[FitPulse Firebase] Trainees collection notice:", err.message);
      }
    }

    this.logAudit('USER_REGISTRATION_SUBMITTED', `הוגשה בקשת הרשמת משתמש חדש (${isTrainer ? 'מאמן' : 'מתאמן'}): ${email} (${uid}) - ממתין לאישור מנהל`);
    return {
      userId: uid,
      id: uid,
      fullName,
      email,
      isTrainer,
      role: userDoc.role,
      status: 'pending_approval',
      approvalStatus: 'pending',
      profileImageUrl: userDoc.profileImageUrl || null
    };
  },

  // Manager: Fetch all user registrations awaiting approval (Cloud + Server + Local)
  async getPendingApprovals() {
    const listMap = new Map();

    // 1. Fetch from Server API
    try {
      const res = await fetch('/api/users/pending');
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.pendingUsers)) {
          data.pendingUsers.forEach(u => {
            const key = u.id || u.userId || u.email;
            if (key) listMap.set(key, u);
          });
        }
      }
    } catch (sErr) {
      console.warn("[FitPulse Firebase] Could not fetch server pending users:", sErr.message);
    }

    // 2. Fetch from Cloud Firestore if available
    if (this.isConfigured && this.db) {
      try {
        const snap = await this.db.collection('users')
          .where('status', '==', 'pending_approval')
          .get();
        snap.forEach(doc => {
          const d = doc.data();
          const key = d.userId || d.id || d.email;
          if (key && !listMap.has(key)) {
            listMap.set(key, d);
          }
        });
      } catch (err) {
        console.warn("[FitPulse Firebase] Firestore pending query notice:", err.message);
      }
    }

    // 3. Merge with localStorage pending
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      if (Array.isArray(localPending)) {
        localPending.forEach(u => {
          const key = u.userId || u.id || u.email;
          if (key && (u.status === 'pending_approval' || u.approvalStatus === 'pending') && !listMap.has(key)) {
            listMap.set(key, u);
          }
        });
      }
    } catch (e) {}

    return Array.from(listMap.values());
  },

  // Manager: Approve user registration (activates account and creates self-coaching if trainer)
  async approveUser(userId) {
    const managerUid = this.auth?.currentUser?.uid || 'usr_mgr';
    let approvedUser = null;

    // 1. Approve on Server API
    try {
      const res = await fetch('/api/users/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, managerId: managerUid })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.user) {
          approvedUser = data.user;
        }
      }
    } catch (sErr) {
      console.warn("[FitPulse Firebase] Server approve notice:", sErr.message);
    }

    // 2. Approve on Cloud Firestore
    if (this.isConfigured && this.db) {
      try {
        const userRef = this.db.collection('users').doc(userId);
        const snap = await userRef.get();
        if (snap.exists) {
          const userData = snap.data();
          const now = firebase.firestore.FieldValue.serverTimestamp();
          await userRef.update({
            status: 'active',
            approvalStatus: 'approved',
            approvedAt: now,
            approvedBy: managerUid
          });

          // If Trainer: ensure self-training relation is provisioned
          if (userData.isTrainer) {
            const selfRelId = `${userId}_${userId}`;
            try {
              await this.db.collection('trainerships').doc(selfRelId).set({
                relationId: selfRelId,
                trainerId: userId,
                traineeId: userId,
                status: 'active',
                permissions: {
                  canViewSleep: true,
                  canViewNutrition: true,
                  canViewWorkouts: true,
                  canViewDailyLogs: true
                },
                createdAt: now
              }, { merge: true });
            } catch (tErr) {
              console.warn("[FitPulse Firebase] Self-training relation notice:", tErr.message);
            }
          }
          if (!approvedUser) approvedUser = { ...userData, status: 'active', approvalStatus: 'approved' };
        }
      } catch (fbErr) {
        console.warn("[FitPulse Firebase] Firestore approve notice:", fbErr.message);
      }
    }

    // 3. Update localStorage
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      const updated = localPending.map(u => (u.userId === userId || u.id === userId) ? { ...u, status: 'active', approvalStatus: 'approved' } : u);
      localStorage.setItem('fitpulse_pending_users', JSON.stringify(updated));
    } catch (e) {}

    this.logAudit('USER_APPROVED', `אושר חשבון משתמש חדש (${approvedUser?.isTrainer ? 'מאמן' : 'מתאמן'}): ${approvedUser?.fullName || approvedUser?.email || userId} ע"י מנהל מערכת`);
    return approvedUser || { userId, status: 'active', approvalStatus: 'approved' };
  },

  // Manager: Reject user registration
  async rejectUser(userId, reason = 'לא אושר על ידי מנהל מערכת') {
    // 1. Server reject
    try {
      await fetch('/api/users/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, reason })
      });
    } catch (e) {}

    // 2. Firestore reject
    if (this.isConfigured && this.db) {
      try {
        const userRef = this.db.collection('users').doc(userId);
        await userRef.update({
          status: 'rejected',
          approvalStatus: 'rejected'
        });
      } catch (fbErr) {
        console.warn("[FitPulse Firebase] Firestore reject notice:", fbErr.message);
      }
    }

    // 3. Local storage reject
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      const updated = localPending.map(u => (u.userId === userId || u.id === userId) ? { ...u, status: 'rejected', approvalStatus: 'rejected' } : u);
      localStorage.setItem('fitpulse_pending_users', JSON.stringify(updated));
    } catch (e) {}

    this.logAudit('USER_REJECTED', `נדחה חשבון (${userId}) ע"י מנהל מערכת: ${reason}`);
    return true;
  },

  isManagerSession() {
    if (typeof window !== 'undefined') {
      const sessionUser = (window.FitPulseState && window.FitPulseState.currentUser) ||
        (typeof state !== 'undefined' && state?.currentUser) ||
        JSON.parse(sessionStorage.getItem('fitpulse_auth_session') || localStorage.getItem('fitpulse_auth_session') || 'null');
      if (sessionUser && (['manager', 'admin'].includes(sessionUser.role) || this.isManagerEmail(sessionUser.email))) {
        return true;
      }
    }
    if (this.auth?.currentUser?.email && this.isManagerEmail(this.auth.currentUser.email)) {
      return true;
    }
    return false;
  },

  async verifyManagerPermission() {
    if (this.isManagerSession()) return true;
    if (this.auth?.currentUser) {
      const actorUid = this.auth.currentUser.uid;
      if (this.isManagerEmail(this.auth.currentUser.email)) {
        return true;
      }
      if (this.db) {
        try {
          const actorProfile = await this.db.collection('users').doc(actorUid).get();
          if (actorProfile.exists && this.isActiveManagerProfile(actorProfile.data())) {
            return true;
          }
        } catch (e) {}
      }
      try {
        const token = await this.auth.currentUser.getIdTokenResult();
        if (['manager', 'admin'].includes(token?.claims?.role) || token?.claims?.manager === true || token?.claims?.admin === true) {
          return true;
        }
      } catch (e) {}
    }
    return false;
  },

  async setUserRole(userId, role) {
    const validRoles = ['trainee', 'coach'];
    if (!userId || !validRoles.includes(role)) throw new Error('תפקיד המשתמש אינו תקין.');

    const canManageRoles = await this.verifyManagerPermission();
    if (!canManageRoles) {
      throw new Error('רק מנהל מערכת פעיל יכול לשנות תפקידי משתמשים.');
    }

    let updatedUser = null;
    const isCoach = role === 'coach';

    // 1. Sync to server backend
    try {
      const res = await fetch('/api/users/role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, role })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.user) updatedUser = data.user;
      }
    } catch (sErr) {
      console.warn("[FitPulse Firebase] Server role update notice:", sErr.message);
    }

    // 2. Sync to Cloud Firestore if available
    if (this.isConfigured && this.db) {
      try {
        const profileRef = this.db.collection('users').doc(userId);
        const profile = await profileRef.get();
        if (profile.exists) {
          const profileData = profile.data() || {};
          const coachUpdates = {
            role,
            isTrainer: isCoach,
            ...(isCoach ? {
              status: 'active',
              approvalStatus: 'approved',
              approved: true,
              isPublicVisible: true,
              isDiscoverable: true,
              specialty: profileData.specialty || 'אימון כושר ותזונת ספורט',
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            } : {
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            })
          };
          await profileRef.update(coachUpdates);

          if (isCoach) {
            // Provision coachDirectory entry
            const coachName = profileData.displayName || profileData.fullName || profileData.name || 'מאמן FitPulse';
            await this.db.collection('coachDirectory').doc(userId).set({
              coachId: userId,
              displayName: coachName,
              isDiscoverable: true,
              isPublicVisible: true,
              specialty: profileData.specialty || 'אימון כושר ותזונת ספורט',
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true }).catch(cdErr => console.warn('[FitPulse Firebase] coachDirectory provision notice:', cdErr.message));

            // Provision self-training trainership
            const selfRelId = `${userId}_${userId}`;
            await this.db.collection('trainerships').doc(selfRelId).set({
              relationId: selfRelId,
              trainerId: userId,
              traineeId: userId,
              status: 'active',
              permissions: {
                canViewSleep: true,
                canViewNutrition: true,
                canViewWorkouts: true,
                canViewDailyLogs: true
              },
              createdAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true }).catch(trErr => console.warn('[FitPulse Firebase] trainership provision notice:', trErr.message));
          }

          if (!updatedUser) updatedUser = { ...profileData, ...coachUpdates, role, isTrainer: isCoach };
        }
      } catch (fbErr) {
        console.warn("[FitPulse Firebase] Firestore role update notice:", fbErr.message);
      }
    }

    // 3. Update localStorage pending
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      const updated = localPending.map(u => (u.userId === userId || u.id === userId) ? {
        ...u,
        role,
        isTrainer: isCoach,
        ...(isCoach ? { status: 'active', approvalStatus: 'approved', approved: true, isPublicVisible: true, isDiscoverable: true } : {})
      } : u);
      localStorage.setItem('fitpulse_pending_users', JSON.stringify(updated));
    } catch (e) {}

    this.logAudit('USER_ROLE_CHANGED', `שונה תפקיד משתמש ${userId} ל-${role}`, { userId, newRole: role });
    return updatedUser || {
      userId,
      role,
      isTrainer: isCoach,
      ...(isCoach ? { status: 'active', approvalStatus: 'approved', approved: true, isPublicVisible: true, isDiscoverable: true } : {})
    };
  },

  async setUserStatus(userId, status) {
    if (!userId || !['active', 'suspended', 'rejected'].includes(status)) {
      throw new Error('סטטוס המשתמש אינו תקין.');
    }

    const canManageUsers = await this.verifyManagerPermission();
    if (!canManageUsers) throw new Error('רק מנהל מערכת פעיל יכול לעדכן סטטוס משתמשים.');

    let updatedUser = null;

    // 1. Sync to server backend
    try {
      const res = await fetch('/api/users/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, status })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.user) updatedUser = data.user;
      }
    } catch (sErr) {
      console.warn("[FitPulse Firebase] Server status update notice:", sErr.message);
    }

    // 2. Sync to Cloud Firestore if available
    if (this.isConfigured && this.db) {
      try {
        const profileRef = this.db.collection('users').doc(userId);
        const profile = await profileRef.get();
        if (profile.exists) {
          const updates = {
            status,
            ...(status === 'active' ? { approvalStatus: 'approved' } : (status === 'rejected' ? { approvalStatus: 'rejected' } : {}))
          };
          await profileRef.update(updates);
          if (!updatedUser) updatedUser = { ...profile.data(), ...updates };
        }
      } catch (fbErr) {
        console.warn("[FitPulse Firebase] Firestore status update notice:", fbErr.message);
      }
    }

    // 3. Update localStorage pending
    try {
      const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
      const updated = localPending.map(u => (u.userId === userId || u.id === userId)
        ? { ...u, status, ...(status === 'active' ? { approvalStatus: 'approved' } : (status === 'rejected' ? { approvalStatus: 'rejected' } : {})) }
        : u
      );
      localStorage.setItem('fitpulse_pending_users', JSON.stringify(updated));
    } catch (e) {}

    this.logAudit('USER_STATUS_CHANGED', `עודכן סטטוס משתמש ${userId} ל-${status}`, { userId, status });
    return updatedUser || { userId, status, ...(status === 'active' ? { approvalStatus: 'approved' } : {}) };
  },

  async listManagedUsers() {
    const canManageUsers = await this.verifyManagerPermission();
    if (!canManageUsers) throw new Error('רק מנהל מערכת פעיל יכול לטעון את רשימת המשתמשים.');

    if (this.isConfigured && this.db) {
      try {
        const snapshot = await this.db.collection('users').get();
        return snapshot.docs.map(doc => {
          const profile = doc.data();
          return {
            ...profile,
            id: doc.id,
            name: profile.fullName || profile.name || profile.email || doc.id
          };
        });
      } catch (err) {
        console.warn("[FitPulse Firebase] listManagedUsers firestore notice:", err.message);
      }
    }
    return [];
  },

  async getUserProfile(uid) {
    let profile = null;

    // 1. Firestore profile check
    if (this.isConfigured && this.db) {
      try {
        const doc = await this.db.collection('users').doc(uid).get();
        if (doc.exists) {
          profile = doc.data();
        }
      } catch (e) {
        console.warn("[FitPulse Firebase] Error fetching user profile from Firestore:", e.message);
      }
    }

    // 2. Server status check
    if (!profile || profile.status === 'pending_approval') {
      try {
        const res = await fetch(`/api/users/status?userId=${encodeURIComponent(uid)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.user) {
            profile = { ...profile, ...data.user };
          }
        }
      } catch (sErr) {}
    }

    // 3. LocalStorage check
    if (!profile || profile.status === 'pending_approval') {
      try {
        const localPending = JSON.parse(localStorage.getItem('fitpulse_pending_users') || '[]');
        const found = localPending.find(u => u.userId === uid || u.id === uid);
        if (found) {
          profile = { ...profile, ...found };
        }
      } catch (lErr) {}
    }

    return profile;
  },

  async signOut() {
    if (!this.isConfigured || !this.auth) return;
    try {
      await this.auth.signOut();
    } catch (err) {
      console.warn("[FitPulse Firebase] Sign out error:", err.message);
    }
  },

  onAuthStateChanged(callback) {
    if (!this.isConfigured || !this.auth) return () => {};
    return this.auth.onAuthStateChanged(callback);
  },

  subscribeUserProfile(uid, callback, onError) {
    if (!this.isConfigured || !this.db || this.currentUid() !== uid) {
      throw new Error('לא ניתן לעקוב אחר פרופיל משתמש שאינו המשתמש המחובר.');
    }
    return this.db.collection('users').doc(uid).onSnapshot(snapshot => {
      callback(snapshot.exists ? snapshot.data() : null);
    }, onError);
  },

  // Coach creates a new trainee in Firebase Auth without logging out the coach
  async registerNewTraineeAuth(email, password, traineeData) {
    if (!this.isConfigured) return null;
    let secondaryApp = null;
    try {
      const appName = `TraineeReg_${Date.now()}`;
      secondaryApp = firebase.initializeApp(firebaseConfig, appName);
      const userCredential = await secondaryApp.auth().createUserWithEmailAndPassword(email, password);
      const uid = userCredential.user.uid;

      if (this.db) {
        const now = firebase.firestore.FieldValue.serverTimestamp();

        // 1. Unified users/{userId} collection
        const userRef = secondaryApp.firestore().collection('users').doc(uid);
        await userRef.set({
          userId: uid,
          fullName: traineeData.name,
          email: email,
          role: 'trainee',
          isTrainer: false,
          // Firestore rules only allow self-created profiles as pending; a manager approves them.
          status: 'pending_approval',
          approvalStatus: 'pending',
          createdAt: now
        }, { merge: true });

        // Trainees must initiate and approve every coach relationship separately.
        // Legacy compatibility records
        const traineeDoc = {
          ...traineeData,
          uid,
          email,
          role: 'trainee',
          createdAt: new Date().toISOString()
        };
        await this.db.collection('trainees').doc(traineeData.id || uid).set(traineeDoc, { merge: true });
      }

      this.logAudit('USER_REGISTERED', `נרשם מתאמן חדש: ${traineeData.name} (${email}) ע"י המאמן`);
      return { uid, email };
    } catch (err) {
      console.error("[FitPulse Firebase] Error registering trainee auth:", err);
      throw err;
    } finally {
      if (secondaryApp) {
        try { await secondaryApp.delete(); } catch (e) {}
      }
    }
  },

  // Audit and system logging in Firestore
  async logAudit(type, description, meta = {}) {
    if (!this.isConfigured || !this.db) return;
    try {
      const doc = {
        type,
        description,
        meta,
        timestamp: new Date().toISOString()
      };
      await this.db.collection('auditLogs').add(doc);
    } catch (err) {
      // non-critical
    }
  },

  // Subscribe to live audit logs for App Manager
  subscribeToAuditLogs(onUpdate) {
    if (!this.isConfigured || !this.db) return null;
    try {
      const unsub = this.db.collection('auditLogs')
        .orderBy('timestamp', 'desc')
        .limit(40)
        .onSnapshot(snapshot => {
          const logs = [];
          snapshot.forEach(d => logs.push({ id: d.id, ...d.data() }));
          onUpdate(logs);
        }, err => {
          console.warn("[FitPulse Firebase] Audit logs subscription notice:", err.message);
        });
      this.unsubscribers.push(unsub);
      return unsub;
    } catch (e) {
      return null;
    }
  },

  // Save or update daily report draft in Firestore with local/server fallback
  async saveReportDraft(report) {
    if (!report || !report.traineeId || !report.date) return false;
    const docId = report.id || `${report.traineeId}_${report.date}`;

    // Harmonize metrics and checkIn
    const rawMetrics = report.metrics || {};
    const rawCheckIn = report.checkIn || {};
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

    const payload = {
      ...report,
      id: docId,
      traineeId: report.traineeId,
      userId: report.userId || this.currentUid() || report.traineeId,
      date: report.date,
      status: report.status || 'draft',
      checkIn: harmonizedCheckIn,
      metrics: harmonizedMetrics,
      updatedAt: new Date().toISOString()
    };
    if (report.coachId) payload.coachId = report.coachId;

    // Dual-write to local storage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const stored = JSON.parse(window.localStorage.getItem('fitpulse_daily_reports') || '{}');
        stored[docId] = payload;
        window.localStorage.setItem('fitpulse_daily_reports', JSON.stringify(stored));
      }
    } catch (e) {}

    // Dual-write to database.js
    if (typeof window !== 'undefined' && window.FitPulseDatabase && typeof window.FitPulseDatabase.saveReport === 'function') {
      try {
        window.FitPulseDatabase.saveReport(payload);
      } catch (e) {}
    }

    if (!this.isConfigured || !this.db) return true;
    try {
      await this.db.collection('dailyReports').doc(docId).set(payload, { merge: true });
      return true;
    } catch (err) {
      console.error("[FitPulse Firebase] Error saving report:", err);
      return false;
    }
  },

  // Finalize daily report (supports passing docId or full report object)
  async finalizeReport(docIdOrReport, maybeReport) {
    const report = (typeof docIdOrReport === 'object' && docIdOrReport) ? docIdOrReport : (maybeReport || null);
    const docId = typeof docIdOrReport === 'string' ? docIdOrReport : (report?.id || `${report?.traineeId}_${report?.date}`);

    const nowIso = new Date().toISOString();
    let payload = null;
    if (report) {
      const rawMetrics = report.metrics || {};
      const rawCheckIn = report.checkIn || {};
      payload = {
        ...report,
        id: docId,
        traineeId: report.traineeId,
        userId: report.userId || this.currentUid() || report.traineeId,
        date: report.date,
        status: 'finalized',
        finalizedAt: report.finalizedAt || nowIso,
        updatedAt: nowIso,
        checkIn: {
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
        },
        metrics: {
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
        }
      };
      if (report.coachId) payload.coachId = report.coachId;
    } else {
      payload = {
        status: 'finalized',
        finalizedAt: nowIso,
        updatedAt: nowIso
      };
    }

    // Local Storage dual-update
    try {
      if (typeof window !== 'undefined' && window.localStorage && docId) {
        const stored = JSON.parse(window.localStorage.getItem('fitpulse_daily_reports') || '{}');
        stored[docId] = { ...(stored[docId] || {}), ...payload };
        window.localStorage.setItem('fitpulse_daily_reports', JSON.stringify(stored));
      }
    } catch (e) {}

    // Database.js dual-update
    if (typeof window !== 'undefined' && window.FitPulseDatabase && typeof window.FitPulseDatabase.saveReport === 'function' && payload.traineeId && payload.date) {
      try {
        window.FitPulseDatabase.saveReport(payload);
      } catch (e) {}
    }

    if (!this.isConfigured || !this.db || !docId) return true;
    try {
      await this.db.collection('dailyReports').doc(docId).set(payload, { merge: true });
      return true;
    } catch (err) {
      console.error("[FitPulse Firebase] Error finalizing report:", err);
      return false;
    }
  },

  // Get a single daily report from Firestore
  async getReport(traineeId, date) {
    if (!this.isConfigured || !this.db || !traineeId || !date) return null;
    try {
      const docId = `${traineeId}_${date}`;
      const doc = await this.db.collection('dailyReports').doc(docId).get();
      if (doc.exists) return doc.data();

      // Query fallback
      const snap = await this.db.collection('dailyReports')
        .where('traineeId', '==', traineeId)
        .where('date', '==', date)
        .limit(1)
        .get();
      if (!snap.empty) return snap.docs[0].data();
      return null;
    } catch (err) {
      console.warn("[FitPulse Firebase] Error getting daily report from Firestore:", err.message);
      return null;
    }
  },

  // Save coach feedback
  async saveCoachFeedback(docId, feedback) {
    if (!this.isConfigured || !this.db) return false;
    try {
      await this.db.collection('dailyReports').doc(docId).update({
        coachFeedback: {
          ...feedback,
          updatedAt: new Date().toISOString()
        }
      });
      return true;
    } catch (err) {
      console.error("[FitPulse Firebase] Error saving coach feedback:", err);
      return false;
    }
  },

  // Real-time subscription to a trainee's daily reports (no composite index needed)
  subscribeToTraineeReports(traineeId, daysLimit, onUpdate, onError) {
    if (!this.isConfigured || !this.db || !traineeId) return null;

    const candidateIds = Array.isArray(traineeId) ? traineeId : [traineeId];
    if (traineeId === 'client_1' && !candidateIds.includes('usr_c1')) candidateIds.push('usr_c1');
    if (traineeId === 'usr_c1' && !candidateIds.includes('client_1')) candidateIds.push('client_1');

    let query;
    if (candidateIds.length === 1) {
      query = this.db.collection('dailyReports').where('traineeId', '==', candidateIds[0]);
    } else {
      query = this.db.collection('dailyReports').where('traineeId', 'in', candidateIds.slice(0, 10));
    }

    const unsub = query.onSnapshot(snapshot => {
      const reports = [];
      snapshot.forEach(doc => {
        reports.push(doc.data());
      });
      // Sort client-side descending by date (safest, no composite index needed)
      reports.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      const limit = daysLimit === 'all' ? reports.length : (parseInt(daysLimit, 10) || 14);
      onUpdate(reports.slice(0, limit));
    }, err => {
      console.error("[FitPulse Firebase] Reports subscription error:", err);
      if (typeof onError === 'function') onError(err);
    });

    this.unsubscribers.push(unsub);
    return unsub;
  },

  // Fetch or subscribe to Trainees roster
  subscribeToTrainees(onUpdate) {
    if (!this.isConfigured || !this.db) return null;

    const unsub = this.db.collection('trainees').onSnapshot(async snapshot => {
      if (snapshot.empty) {
        console.log("[FitPulse Firebase] Trainees collection empty. Seeding initial roster...");
        await this.seedInitialTrainees();
        return;
      }
      const trainees = [];
      snapshot.forEach(doc => {
        trainees.push(doc.data());
      });
      onUpdate(trainees);
    }, err => {
      console.error("[FitPulse Firebase] Trainees subscription error:", err);
    });

    this.unsubscribers.push(unsub);
    return unsub;
  },

  // Check and seed initial trainees & 14 days of reports if Firestore is clean
  async checkAndSeedInitialData() {
    if (!this.isConfigured || !this.db) return;
    try {
      const snap = await this.db.collection('trainees').limit(1).get();
      if (snap.empty) {
        await this.seedInitialTrainees();
        await this.seedHistoricalReports();
      }
    } catch (err) {
      console.warn("[FitPulse Firebase] Check initial data notice:", err.message);
    }
  },

  async seedInitialTrainees() {
    const trainees = [
      { id: "client_1", name: "דניאל כהן", age: 28, weight: 78.4, targetCalories: 2400, targetProtein: 160, targetWaterMl: 3000, activeWorkout: "Push A - חזה וכתפיים", hasWorkedOutToday: true },
      { id: "client_2", name: "שירה לוי", age: 25, weight: 61.2, targetCalories: 1850, targetProtein: 125, targetWaterMl: 2500, activeWorkout: "Lower Body Focus", hasWorkedOutToday: true },
      { id: "client_3", name: "יונתן ברק", age: 34, weight: 84.0, targetCalories: 2650, targetProtein: 180, targetWaterMl: 3200, activeWorkout: "Upper Power", hasWorkedOutToday: false },
      { id: "client_4", name: "מאיה אברהם", age: 30, weight: 57.8, targetCalories: 1950, targetProtein: 130, targetWaterMl: 2400, activeWorkout: "Glutes & Core", hasWorkedOutToday: true },
      { id: "client_5", name: "איתי גולדשטיין", age: 22, weight: 72.5, targetCalories: 2800, targetProtein: 190, targetWaterMl: 3500, activeWorkout: "Push Heavy", hasWorkedOutToday: false }
    ];

    const batch = this.db.batch();
    for (const t of trainees) {
      const ref = this.db.collection('trainees').doc(t.id);
      batch.set(ref, t);
    }
    await batch.commit();
    console.log("[FitPulse Firebase] Initial trainees seeded to Firestore.");
  },

  async seedHistoricalReports() {
    const batch = this.db.batch();
    const now = new Date();

    for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
      const d = new Date(now.getTime() - dayOffset * 24 * 60 * 60 * 1000);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateStr = `${year}-${month}-${day}`;

      const isToday = dayOffset === 0;
      const status = isToday ? 'draft' : 'finalized';
      const weight = (78.4 + (dayOffset * 0.08) - (dayOffset % 2 === 0 ? 0.15 : 0)).toFixed(1);
      const docId = `client_1_${dateStr}`;

      const report = {
        id: docId,
        traineeId: "client_1",
        date: dateStr,
        status: status,
        createdAt: `${dateStr}T07:15:00.000Z`,
        finalizedAt: isToday ? null : `${dateStr}T21:45:00.000Z`,
        checkIn: {
          morningWeight: parseFloat(weight),
          waterLiters: isToday ? 2.2 : (2.5 + (dayOffset % 3) * 0.3),
          sleepHours: isToday ? 7.5 : (6.5 + (dayOffset % 4) * 0.5),
          sleepQuality: 4,
          steps: 9000 + (dayOffset * 450) % 3500,
          digestion: 5,
          hungerLevel: 3,
          energyLevel: 4,
          stressLevel: 2,
          notes: isToday ? 'מרגיש מצוין ורענן לקראת האימון.' : 'היה יום עמוס בעבודה אך עמדתי בכל יעדי התזונה.'
        },
        nutrition: {
          totalCalories: 2350,
          targetCalories: 2400,
          totalProtein: 165,
          targetProtein: 160,
          meals: [
            { id: `m1_${dayOffset}`, name: "חביתת 3 ביצים, לחם כפרי וטחינה", calories: 520, protein: 32, time: "08:15", loggedAt: `${dateStr}T08:15:00.000Z` },
            { id: `m2_${dayOffset}`, name: "חזה עוף מוקפץ עם אורז בסמטי ושעועית ירוקה", calories: 740, protein: 55, time: "13:20", loggedAt: `${dateStr}T13:20:00.000Z` },
            { id: `m3_${dayOffset}`, name: "יוגורט פרו 20 גרם חלבון עם בננה ואגוזי מלך", calories: 340, protein: 24, time: "17:10", loggedAt: `${dateStr}T17:10:00.000Z` },
            { id: `m4_${dayOffset}`, name: "פילה סלמון בתנור, בטטה קלויה וסלט קצוץ", calories: 750, protein: 54, time: "20:30", loggedAt: `${dateStr}T20:30:00.000Z` }
          ]
        },
        workouts: dayOffset % 2 === 0 ? [{
          planName: "Push A - חזה וכתפיים",
          durationMinutes: 52,
          startedAt: `${dateStr}T18:00:00.000Z`,
          completedAt: `${dateStr}T18:52:00.000Z`,
          time: "18:00",
          exercises: [
            { name: "לחיצת חזה במוט (Bench Press)", sets: [{ weight: 80, reps: 8, completed: true }, { weight: 80, reps: 8, completed: true }, { weight: 82.5, reps: 6, completed: true }] },
            { name: "לחיצת כתפיים בדאמבלים בישיבה", sets: [{ weight: 24, reps: 10, completed: true }, { weight: 24, reps: 9, completed: true }, { weight: 26, reps: 8, completed: true }] }
          ]
        }] : [],
        coachFeedback: dayOffset > 1 ? {
          reviewed: true,
          reviewedAt: `${dateStr}T22:30:00.000Z`,
          notes: "עבודה מעולה על הדחיפה! שים לב לשמור על קצב ירידה מבוקר בסט השלישי של הבנץ'.",
          coachRating: 5
        } : null
      };

      const ref = this.db.collection('dailyReports').doc(docId);
      batch.set(ref, report);
    }

    await batch.commit();
    console.log("[FitPulse Firebase] Initial 14-day history seeded to Firestore.");
  },

  // -------------------------------------------------------------------------
  // Foods Collection Service Methods
  // -------------------------------------------------------------------------
  async getFoods(limitCount = 200) {
    if (!this.isConfigured || !this.db) return [];
    try {
      const snap = await this.db.collection('foods').limit(limitCount).get();
      const list = [];
      snap.forEach(doc => {
        list.push({ id: doc.id, ...doc.data() });
      });
      return list;
    } catch (err) {
      console.warn("[FitPulse Firebase] getFoods notice:", err.message);
      return [];
    }
  },

  async searchFirestoreFoods(queryText = '', category = 'all') {
    if (!this.isConfigured || !this.db) return [];
    try {
      let ref = this.db.collection('foods');
      if (category && category !== 'all') {
        ref = ref.where('category', '==', category);
      }
      const snap = await ref.limit(100).get();
      const results = [];
      const q = (queryText || '').trim().toLowerCase();
      snap.forEach(doc => {
        const data = doc.data();
        const searchable = [data.name, data.nameEn, data.brand, data.categoryName, ...(data.dietaryTags || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!q || searchable.includes(q)) {
          results.push({ id: doc.id, ...data });
        }
      });
      return results;
    } catch (err) {
      console.warn("[FitPulse Firebase] searchFirestoreFoods notice:", err.message);
      return [];
    }
  },

  async addFood(food) {
    if (!this.isConfigured || !this.db) return null;
    try {
      const docId = food.id || `il_custom_${Date.now()}`;
      const payload = {
        name: food.name,
        nameEn: food.nameEn || '',
        brand: food.brand || '',
        category: food.category || 'supermarket_staples',
        categoryName: food.categoryName || '',
        unitName: food.unitName || '100 גרם',
        defaultGrams: Number(food.defaultGrams || 100),
        calories: Number(food.calories || 0),
        protein: Number(food.protein || 0),
        carbs: Number(food.carbs || 0),
        fat: Number(food.fat || 0),
        fiber: Number(food.fiber || 0),
        sodium: Number(food.sodium || 0),
        sugar: Number(food.sugar || 0),
        dietaryTags: Array.isArray(food.dietaryTags) ? food.dietaryTags : (food.tags || []),
        locationType: food.locationType || '',
        region: food.region || '',
        address: food.address || '',
        verified: Boolean(food.verified),
        createdAt: food.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await this.db.collection('foods').doc(docId).set(payload, { merge: true });
      return { id: docId, ...payload };
    } catch (err) {
      console.error("[FitPulse Firebase] addFood error:", err);
      throw err;
    }
  },

  currentUid() {
    return this.auth?.currentUser?.uid || null;
  },

  async getIdToken(forceRefresh = false) {
    if (!this.auth?.currentUser) return null;
    return await this.auth.currentUser.getIdToken(forceRefresh);
  },

  async getAuthenticatedUser() {
    if (!this.auth) throw new Error('Firebase Auth אינו זמין.');
    if (this.auth.currentUser) return this.auth.currentUser;
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      let settled = false;
      const finish = (user, error) => {
        if (settled) return;
        settled = true;
        unsubscribe();
        if (error) reject(error);
        else if (user) resolve(user);
        else reject(new Error('יש להתחבר למערכת כדי לבצע פעולה זו.'));
      };
      const listener = this.auth.onAuthStateChanged(
        user => finish(user),
        error => finish(null, error)
      );
      unsubscribe = listener;
      if (settled) unsubscribe();
    });
  },

  isActiveManagerProfile(profile) {
    return Boolean(profile && ['manager', 'admin'].includes(profile.role) &&
      (!profile.status || profile.status === 'active') &&
      (!profile.approvalStatus || profile.approvalStatus === 'approved'));
  },

  async foodDocumentId(barcode) {
    const value = String(barcode || '').trim();
    if (/^\d{8,14}$/.test(value)) return value;
    if (!/^https:\/\/\S+$/i.test(value) || !globalThis.crypto?.subtle || !globalThis.TextEncoder) {
      throw new Error('קוד המוצר אינו תקין או שאין תמיכה מאובטחת בקישורי מוצר בדפדפן.');
    }
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    const hex = [...new Uint8Array(digest)]
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('');
    return `url_${hex}`;
  },

  async getFoodByBarcode(barcode) {
    if (!this.isConfigured || !this.db || !barcode) return null;
    try {
      const snap = await this.db.collection('foods').doc(await this.foodDocumentId(barcode)).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...snap.data() };
    } catch (err) {
      console.warn("[FitPulse Firebase] getFoodByBarcode notice:", err.message);
      throw err;
    }
  },

  async createCrowdsourcedFoodAndLog(food, grams, logDate) {
    if (!this.isConfigured || !this.db) {
      throw new Error('Firestore אינו זמין. לא ניתן לשמור למאגר השיתופי.');
    }
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי לתרום מוצר למאגר השיתופי.');
    const barcode = String(food.barcode || '').trim();
    if (!Number.isFinite(grams) || grams <= 0 || grams > 10000) {
      throw new Error('כמות הגרמים אינה תקינה.');
    }
    const foodRef = this.db.collection('foods').doc(await this.foodDocumentId(barcode));
    const logRef = this.db.collection('users').doc(uid).collection('foodLogs').doc();
    const payload = {
      barcode,
      name: String(food.name || '').trim(),
      brand: String(food.brand || '').trim(),
      servingSize: String(food.servingSize || '100g').trim() || '100g',
      macrosPer100g: {
        calories: Number(food.macrosPer100g.calories),
        protein: Number(food.macrosPer100g.protein),
        carbs: Number(food.macrosPer100g.carbs),
        fats: Number(food.macrosPer100g.fats),
        saturatedFats: Number(food.macrosPer100g.saturatedFats),
        transFats: Number(food.macrosPer100g.transFats)
      },
      micronutrients: {
        sodium: Number(food.micronutrients.sodium),
        potassium: Number(food.micronutrients.potassium),
        calcium: Number(food.micronutrients.calcium),
        iron: Number(food.micronutrients.iron),
        vitaminC: Number(food.micronutrients.vitaminC)
      },
      fattyAcids: {
        omega3: Number(food.fattyAcids.omega3),
        omega6: Number(food.fattyAcids.omega6)
      },
      source: food.source === 'scraped' ? 'scraped' : 'manual',
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      createdBy: uid
    };
    return this.db.runTransaction(async transaction => {
      const snapshot = await transaction.get(foodRef);
      const selectedFood = snapshot.exists
        ? { id: snapshot.id, ...snapshot.data() }
        : { id: foodRef.id, ...payload };
      const macros = selectedFood.macrosPer100g || selectedFood;
      const micros = selectedFood.micronutrients || {};
      const fattyAcids = selectedFood.fattyAcids || {};
      const multiplier = grams / 100;
      transaction.set(logRef, {
        foodLogId: logRef.id,
        userId: uid,
        logDate: String(logDate),
        foodId: selectedFood.id,
        name: selectedFood.name,
        grams,
        calories: Number(macros.calories) * multiplier,
        protein: Number(macros.protein) * multiplier,
        carbs: Number(macros.carbs) * multiplier,
        fat: Number(macros.fats ?? macros.fat) * multiplier,
        saturatedFats: Number(macros.saturatedFats || 0) * multiplier,
        transFats: Number(macros.transFats || 0) * multiplier,
        sodium: Number(micros.sodium || selectedFood.sodium || 0) * multiplier,
        potassium: Number(micros.potassium || selectedFood.potassium || 0) * multiplier,
        calcium: Number(micros.calcium || 0) * multiplier,
        iron: Number(micros.iron || 0) * multiplier,
        vitaminC: Number(micros.vitaminC || 0) * multiplier,
        omega3: Number(fattyAcids.omega3 || selectedFood.omega3 || 0) * multiplier,
        omega6: Number(fattyAcids.omega6 || selectedFood.omega6 || 0) * multiplier,
        source: selectedFood.source || 'food catalog',
        loggedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      if (!snapshot.exists) transaction.set(foodRef, payload);
      return { food: selectedFood, created: !snapshot.exists };
    }).catch(error => {
      console.error('[FitPulse Firebase] Could not save shared food and meal:', error);
      throw error;
    });
  },

  async addPersonalFoodLog(entry) {
    if (!this.isConfigured || !this.db) return null;
    const uid = this.currentUid();
    if (!uid) return null;
    const ref = this.db.collection('users').doc(uid).collection('foodLogs').doc();
    const payload = {
      foodLogId: ref.id,
      userId: uid,
      logDate: String(entry.logDate),
      foodId: entry.foodId || null,
      name: String(entry.name || '').trim(),
      grams: Number(entry.grams),
      calories: Number(entry.calories),
      protein: Number(entry.protein || 0),
      carbs: Number(entry.carbs || 0),
      fat: Number(entry.fat || 0),
      saturatedFats: Number(entry.saturatedFats || 0),
      transFats: Number(entry.transFats || 0),
      sodium: Number(entry.sodium || 0),
      potassium: Number(entry.potassium || 0),
      calcium: Number(entry.calcium || 0),
      iron: Number(entry.iron || 0),
      vitaminC: Number(entry.vitaminC || 0),
      omega3: Number(entry.omega3 || 0),
      omega6: Number(entry.omega6 || 0),
      source: String(entry.source || 'personal-diary').slice(0, 300),
      loggedAt: firebase.firestore.Timestamp.now()
    };
    await ref.set(payload);
    return { id: ref.id, ...payload };
  },

  isVerifiedActiveCoach(record, options = {}) {
    if (!record || typeof record !== 'object') return false;
    const fromDirectory = Boolean(options.fromDirectory);
    const role = String(record.role || '').trim().toLowerCase();
    if (role === 'trainee' || role === 'manager' || role === 'admin') return false;
    const isCoach = fromDirectory
      ? (!role || role === 'coach' || role === 'trainer' || record.isTrainer === true)
      : (role === 'coach' || role === 'trainer' || (!role && record.isTrainer === true));
    if (!isCoach) return false;

    const status = String(record.status || '').trim().toLowerCase();
    const approvalStatus = String(record.approvalStatus || '').trim().toLowerCase();
    if (['pending_approval', 'pending', 'rejected', 'suspended', 'disabled'].includes(status)) return false;
    if (['pending', 'rejected'].includes(approvalStatus)) return false;
    if (record.approved === false) return false;

    if (!fromDirectory) {
      const isActiveStatus = status === 'active' || status === 'approved' || (!status && approvalStatus === 'approved');
      if (!isActiveStatus) return false;
      if (record.isPublicVisible === false || record.isDiscoverable === false) return false;
    } else {
      const explicitVisible = record.isDiscoverable === true || record.isPublicVisible === true;
      if (!explicitVisible || record.isPublicVisible === false || record.isDiscoverable === false) return false;
    }
    return true;
  },

  async listCoaches(searchText = '') {
    const search = String(searchText || '').trim().toLocaleLowerCase();
    const filterAndDedupe = (list) => {
      const rawCoaches = (list || []).filter(c => this.isVerifiedActiveCoach(c, { fromDirectory: Boolean(c._fromDirectory) }));
      rawCoaches.sort((a, b) => {
        if ((b.priority || 0) !== (a.priority || 0)) return (b.priority || 0) - (a.priority || 0);
        const aAuth = a.id && a.id.length >= 20 && !a.id.startsWith('usr_');
        const bAuth = b.id && b.id.length >= 20 && !b.id.startsWith('usr_');
        if (bAuth !== aAuth) return bAuth ? 1 : -1;
        if (Boolean(b.email) !== Boolean(a.email)) return b.email ? 1 : -1;
        return 0;
      });
      const uniqueCoaches = new Map();
      const seenUids = new Set();
      const seenEmails = new Set();
      const seenNames = new Set();
      for (const coach of rawCoaches) {
        const cid = coach.id;
        const normEmail = String(coach.email || '').trim().toLowerCase();
        const normName = String(coach.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (!cid || seenUids.has(cid)) continue;
        if (normEmail && seenEmails.has(normEmail)) continue;
        if (normName && seenNames.has(normName)) continue;
        seenUids.add(cid);
        if (normEmail) seenEmails.add(normEmail);
        if (normName) seenNames.add(normName);
        uniqueCoaches.set(cid, coach);
      }
      return [...uniqueCoaches.values()].filter(coach => {
        if (!search) return true;
        const haystack = `${coach.name} ${coach.displayName} ${coach.specialty || ''} ${coach.email || ''}`.toLowerCase();
        return haystack.includes(search);
      });
    };

    if (!this.isConfigured || !this.db || !this.currentUid()) {
      try {
        const token = await this.getIdToken().catch(() => null);
        const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
        const res = await fetch(this.apiUrl(`/api/coaches?query=${encodeURIComponent(searchText || '')}`), { headers }).catch(() => null);
        if (res && res.ok) {
          const data = await res.json();
          if (data && data.success && Array.isArray(data.coaches)) {
            return filterAndDedupe(data.coaches);
          }
        }
      } catch (e) {}
      throw new Error('יש להתחבר כדי לטעון את מדריך המאמנים.');
    }

    const rawCoaches = [];
    const disqualifiedUserIds = new Set();

    // 1. Query users collection strictly for active coaches (role == 'coach' AND status == 'active')
    try {
      const activeCoachSnap = await this.db.collection('users')
        .where('role', '==', 'coach')
        .where('status', '==', 'active')
        .limit(100)
        .get()
        .catch(e => {
          console.warn("[FitPulse Firebase] users active coach query notice:", e.message);
          return { docs: [] };
        });

      const seenUserDocs = new Set();
      activeCoachSnap.docs.forEach(doc => {
        if (seenUserDocs.has(doc.id)) return;
        seenUserDocs.add(doc.id);
        const data = doc.data() || {};
        if (!this.isVerifiedActiveCoach(data)) {
          disqualifiedUserIds.add(doc.id);
          return;
        }
        const name = String(data.fullName || data.name || data.displayName || 'מאמן').trim();
        rawCoaches.push({
          id: doc.id,
          userId: doc.id,
          coachId: doc.id,
          name,
          displayName: name,
          email: String(data.email || '').trim().toLowerCase(),
          specialty: data.specialty || 'אימון כושר ותזונת ספורט',
          role: 'coach',
          status: data.status || 'active',
          approvalStatus: data.approvalStatus || 'approved',
          approved: data.approved !== false,
          isTrainer: true,
          isPublicVisible: true,
          isDiscoverable: true,
          priority: 3
        });
      });
    } catch (err) {
      console.warn("[FitPulse Firebase] Error querying users for coaches:", err.message);
    }

    // 2. Also check coachDirectory for explicit opt-in discoverable listings
    try {
      const directory = this.db.collection('coachDirectory');
      const [discoverable, legacyVisible] = await Promise.all([
        directory.where('isDiscoverable', '==', true).limit(100).get().catch(() => ({ docs: [] })),
        directory.where('isPublicVisible', '==', true).limit(100).get().catch(() => ({ docs: [] }))
      ]);
      const seenDirDocs = new Set();
      [...discoverable.docs, ...legacyVisible.docs].forEach(doc => {
        if (seenDirDocs.has(doc.id)) return;
        seenDirDocs.add(doc.id);
        const data = doc.data() || {};
        const coachUid = data.coachId || data.userId || doc.id;
        if (disqualifiedUserIds.has(coachUid)) return;
        if (!this.isVerifiedActiveCoach(data, { fromDirectory: true })) return;
        const name = String(data.displayName || data.fullName || data.name || 'מאמן').trim();
        rawCoaches.push({
          id: coachUid,
          userId: coachUid,
          coachId: coachUid,
          name,
          displayName: name,
          email: String(data.email || '').trim().toLowerCase(),
          specialty: data.specialty || 'אימון כושר ותזונת ספורט',
          role: data.role || 'coach',
          status: data.status || 'active',
          approvalStatus: data.approvalStatus || 'approved',
          approved: data.approved !== false,
          isTrainer: true,
          isPublicVisible: true,
          isDiscoverable: true,
          _fromDirectory: true,
          priority: 2
        });
      });
    } catch (e) {}

    // 3. Fallback/merge with local server /api/coaches (strictly filtered by database.js)
    try {
      const token = await this.getIdToken().catch(() => null);
      const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
      const res = await fetch(this.apiUrl(`/api/coaches?query=${encodeURIComponent(searchText || '')}`), { headers }).catch(() => null);
      if (res && res.ok) {
        const data = await res.json();
        if (data && data.success && Array.isArray(data.coaches)) {
          data.coaches.forEach(c => {
            const cid = c.id || c.userId;
            if (!cid || disqualifiedUserIds.has(cid)) return;
            if (!this.isVerifiedActiveCoach(c)) return;
            const name = String(c.name || c.displayName || 'מאמן').trim();
            rawCoaches.push({
              id: cid,
              userId: cid,
              coachId: cid,
              name,
              displayName: name,
              email: String(c.email || '').trim().toLowerCase(),
              specialty: c.specialty || 'אימון כושר ותזונת ספורט',
              role: 'coach',
              status: c.status || 'active',
              approvalStatus: c.approvalStatus || 'approved',
              approved: c.approved !== false,
              isTrainer: true,
              isPublicVisible: true,
              isDiscoverable: true,
              priority: 1
            });
          });
        }
      }
    } catch (apiErr) {}

    return filterAndDedupe(rawCoaches);
  },

  async setCoachDirectoryListing(isDiscoverable, displayName) {
    if (!this.isConfigured || !this.db) {
      const authUser = this.auth?.currentUser;
      const uid = authUser?.uid || this.currentUid();
      const isVisible = Boolean(isDiscoverable);
      if (window.FitPulseDatabase) {
        try { window.FitPulseDatabase.setCoachVisibility(uid, isVisible); } catch (e) {}
      }
      return { success: true, isPublicVisible: isVisible, isDiscoverable: isVisible };
    }

    const user = await this.getAuthenticatedUser();
    const uid = user.uid;
    const isVisible = Boolean(isDiscoverable);
    const resolvedName = String(displayName || user.displayName || user.email?.split('@')[0] || 'מאמן').trim().slice(0, 100) || 'מאמן';

    let userWriteSucceeded = false;
    let dirWriteSucceeded = false;
    let userWriteError = null;
    let dirWriteError = null;

    // 1. Update own profile document's isPublicVisible & isDiscoverable fields in users collection
    try {
      await this.db.collection('users').doc(uid).update({
        isPublicVisible: isVisible,
        isDiscoverable: isVisible
      });
      userWriteSucceeded = true;
    } catch (userErr) {
      console.warn("[FitPulse Firebase] User doc update notice:", userErr.message);
      if (userErr.code === 'not-found' || userErr.message?.includes('No document to update') || userErr.message?.includes('NOT_FOUND')) {
        try {
          await this.db.collection('users').doc(uid).set({
            userId: uid,
            fullName: resolvedName,
            email: user.email || '',
            isTrainer: true,
            role: 'coach',
            status: 'active',
            approvalStatus: 'approved',
            isPublicVisible: isVisible,
            isDiscoverable: isVisible,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          userWriteSucceeded = true;
        } catch (setErr) {
          userWriteError = setErr;
          console.warn("[FitPulse Firebase] User doc create notice:", setErr.message);
        }
      } else {
        userWriteError = userErr;
      }
    }

    // 2. Update coachDirectory/{uid} document
    try {
      await this.db.collection('coachDirectory').doc(uid).set({
        coachId: uid,
        displayName: resolvedName,
        isDiscoverable: isVisible,
        isPublicVisible: isVisible,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
      dirWriteSucceeded = true;
    } catch (cdErr) {
      dirWriteError = cdErr;
      console.warn("[FitPulse Firebase] coachDirectory update notice:", cdErr.message);
    }

    // 3. Keep backend server in sync
    try {
      const token = await user.getIdToken?.().catch(() => null);
      await fetch('/api/coach/visibility', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ coachId: uid, isPublicVisible: isVisible, isDiscoverable: isVisible })
      });
    } catch (apiErr) {}

    // If both writes failed, throw a descriptive, polite Hebrew error
    if (!userWriteSucceeded && !dirWriteSucceeded) {
      const primaryErr = userWriteError || dirWriteError;
      if (primaryErr?.message?.includes('Missing or insufficient permissions') || primaryErr?.code === 'permission-denied') {
        throw new Error('שגיאת הרשאה: לא ניתן לעדכן את החשיפה הציבורית. יש לוודא שהחשבון מוגדר ומאושר כמאמן.');
      }
      throw new Error(`שגיאה בעדכון הגדרת החשיפה: ${primaryErr?.message || 'אנא נסו שוב.'}`);
    }

    return { success: true, isPublicVisible: isVisible, isDiscoverable: isVisible };
  },

  async setCoachVisibility(isPublicVisible) {
    const user = await this.getAuthenticatedUser();
    return this.setCoachDirectoryListing(isPublicVisible, user.displayName);
  },

  async getOwnCoachDirectoryListing() {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) {
      const authUser = this.auth?.currentUser;
      const userUid = authUser?.uid || uid;
      if (window.FitPulseDatabase) {
        try {
          const user = window.FitPulseDatabase.data.users?.find(u => u.id === userUid || u.userId === userUid);
          if (user) return { isPublicVisible: user.isPublicVisible !== false, isDiscoverable: user.isPublicVisible !== false };
        } catch (e) {}
      }
      return null;
    }
    try {
      const userSnap = await this.db.collection('users').doc(uid).get();
      if (userSnap.exists && (userSnap.data()?.isPublicVisible !== undefined || userSnap.data()?.isDiscoverable !== undefined)) {
        return userSnap.data();
      }
    } catch (e) {}
    try {
      const snapshot = await this.db.collection('coachDirectory').doc(uid).get();
      return snapshot.exists ? snapshot.data() : null;
    } catch (e) {
      return null;
    }
  },

  async requestCoachConnection(coachId, traineeDisplayName, coachDisplayName) {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי לבקש חיבור למאמן.');
    if (!coachId || coachId === uid) throw new Error('לא ניתן לשלוח בקשת חיבור לעצמך.');

    let firestoreSuccess = false;
    let firestoreError = null;

    const reqId = `${uid}_${coachId}`;
    const relId = `${coachId}_${uid}`;

    // 1. Direct Firestore write
    if (this.isConfigured && this.db) {
      try {
        try {
          const existingRel = await this.db.collection('trainerships').doc(relId).get();
          if (existingRel.exists && existingRel.data()?.status === 'active') {
            throw new Error('אתם כבר מחוברים למאמן זה.');
          }
        } catch (relErr) {
          if (relErr.message?.includes('כבר מחוברים')) throw relErr;
        }

        const requestRef = this.db.collection('coachingRequests').doc(reqId);
        const profileRef = this.db.collection('coachTraineeProfiles').doc(relId);

        const requestData = {
          id: reqId,
          requestId: reqId,
          coachId,
          traineeId: uid,
          traineeDisplayName: String(traineeDisplayName || 'מתאמן').trim().slice(0, 100),
          coachDisplayName: String(coachDisplayName || 'מאמן').trim().slice(0, 100),
          initiatedBy: 'trainee',
          status: 'pending',
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        };

        try {
          const batch = this.db.batch();
          batch.set(requestRef, requestData, { merge: true });
          batch.set(profileRef, {
            coachId,
            traineeId: uid,
            displayName: String(traineeDisplayName || 'מתאמן').trim().slice(0, 100),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
          await batch.commit();
          firestoreSuccess = true;
        } catch (bErr) {
          console.warn('[FitPulse Firebase] Batch request notice, falling back to single set:', bErr.message);
          await requestRef.set(requestData, { merge: true });
          firestoreSuccess = true;
        }
      } catch (err) {
        console.warn('[FitPulse Firebase] Firestore requestCoachConnection notice:', err.message);
        firestoreError = err;
      }
    }

    // 2. Dual-sync with backend API endpoint
    let serverSuccess = false;
    try {
      const token = await this.getIdToken().catch(() => null);
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch('/api/coach/request-connection', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requestId: reqId,
          coachId,
          traineeId: uid,
          traineeDisplayName: String(traineeDisplayName || 'מתאמן').trim().slice(0, 100),
          coachDisplayName: String(coachDisplayName || 'מאמן').trim().slice(0, 100)
        })
      });
      if (res.ok) serverSuccess = true;
    } catch (sErr) {
      console.warn('[FitPulse Firebase] Server connection request notice:', sErr.message);
    }

    // 3. Fallback to localStorage and database.js
    try {
      const localReqs = JSON.parse(localStorage.getItem('fitpulse_coaching_requests') || '[]');
      const filtered = localReqs.filter(r => r.id !== reqId && r.requestId !== reqId);
      filtered.push({
        id: reqId,
        requestId: reqId,
        coachId,
        traineeId: uid,
        traineeDisplayName: String(traineeDisplayName || 'מתאמן').trim().slice(0, 100),
        coachDisplayName: String(coachDisplayName || 'מאמן').trim().slice(0, 100),
        initiatedBy: 'trainee',
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      localStorage.setItem('fitpulse_coaching_requests', JSON.stringify(filtered));
    } catch (e) {}

    if (typeof window !== 'undefined' && window.FitPulseDatabase) {
      try {
        window.FitPulseDatabase.createCoachingRequest({
          requestId: reqId,
          traineeId: uid,
          coachId,
          traineeDisplayName: String(traineeDisplayName || 'מתאמן').trim().slice(0, 100),
          coachDisplayName: String(coachDisplayName || 'מאמן').trim().slice(0, 100),
          initiatedBy: 'trainee'
        });
      } catch (e) {}
    }

    if (!firestoreSuccess && !serverSuccess && firestoreError && !firestoreError.message?.includes('Missing or insufficient permissions')) {
      throw firestoreError;
    }

    this.logAudit('COACH_CONNECTION_REQUESTED', `נשלחה בקשת חיבור למאמן ${coachId}`, { coachId, traineeId: uid });
    return { success: true };
  },

  async requestTraineeConnection(traineeId, coachDisplayName) {
    const coachId = this.currentUid();
    const normalizedId = String(traineeId || '').trim();
    if (!this.isConfigured || !this.db || !coachId) throw new Error('יש להתחבר כמאמן כדי לשלוח בקשת חיבור.');
    if (!normalizedId || normalizedId.length > 128 || normalizedId.includes('/') || normalizedId === coachId) {
      throw new Error('יש להזין מזהה משתמש תקין של המתאמן.');
    }
    const requestRef = this.db.collection('coachingRequests').doc(`${normalizedId}_${coachId}`);
    await requestRef.set({
      id: `${normalizedId}_${coachId}`,
      requestId: `${normalizedId}_${coachId}`,
      coachId,
      traineeId: normalizedId,
      traineeDisplayName: `מתאמן ${normalizedId.slice(0, 6)}`,
      coachDisplayName: String(coachDisplayName || '').trim().slice(0, 100) || 'מאמן',
      initiatedBy: 'coach',
      status: 'pending',
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    return requestRef.id;
  },

  async getCoachConnectionRequests() {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי לטעון בקשות חיבור.');
    const requestsMap = new Map();

    // 1. Fetch from Firestore
    if (this.isConfigured && this.db) {
      try {
        const snapshot = await this.db.collection('coachingRequests').where('coachId', '==', uid).get();
        snapshot.docs.forEach(doc => {
          requestsMap.set(doc.id, { id: doc.id, requestId: doc.id, ...doc.data() });
        });
      } catch (e) {
        console.warn('[FitPulse Firebase] Error fetching coach requests from Firestore:', e.message);
      }
    }

    // 2. Dual-load from local server backend
    try {
      const token = await this.getIdToken().catch(() => null);
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/coach/connection-requests?coachId=${encodeURIComponent(uid)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.requests)) {
          data.requests.forEach(r => {
            const rid = r.id || r.requestId || `${r.traineeId}_${r.coachId}`;
            if (!requestsMap.has(rid)) {
              requestsMap.set(rid, { id: rid, ...r });
            } else {
              const existing = requestsMap.get(rid);
              requestsMap.set(rid, { ...existing, ...r });
            }
          });
        }
      }
    } catch (e) {
      console.warn('[FitPulse Firebase] Error fetching coach requests from server:', e.message);
    }

    // 3. Dual-load from localStorage
    try {
      const localReqs = JSON.parse(localStorage.getItem('fitpulse_coaching_requests') || '[]');
      localReqs.filter(r => r.coachId === uid).forEach(r => {
        const rid = r.id || r.requestId || `${r.traineeId}_${r.coachId}`;
        if (!requestsMap.has(rid)) {
          requestsMap.set(rid, { id: rid, ...r });
        }
      });
    } catch (e) {}

    // 4. Dual-load from database.js if present
    if (typeof window !== 'undefined' && window.FitPulseDatabase?.data?.coachingRequests) {
      try {
        window.FitPulseDatabase.data.coachingRequests.filter(r => r.coachId === uid).forEach(r => {
          const rid = r.id || r.requestId || `${r.traineeId}_${r.coachId}`;
          if (!requestsMap.has(rid)) {
            requestsMap.set(rid, { id: rid, ...r });
          }
        });
      } catch (e) {}
    }

    return Array.from(requestsMap.values());
  },

  subscribeToCoachConnectionRequests(onUpdate, onError) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return () => {};
    try {
      return this.db.collection('coachingRequests')
        .where('coachId', '==', uid)
        .onSnapshot(snapshot => {
          const reqs = snapshot.docs.map(doc => ({ id: doc.id, requestId: doc.id, ...doc.data() }));
          if (typeof onUpdate === 'function') onUpdate(reqs);
        }, err => {
          console.warn('[FitPulse Firebase] coach requests snapshot notice:', err.message);
          if (typeof onError === 'function') onError(err);
        });
    } catch (e) {
      console.warn('[FitPulse Firebase] subscribeToCoachConnectionRequests failed:', e.message);
      return () => {};
    }
  },

  async getTraineeConnectionRequests() {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי לטעון בקשות חיבור.');
    const requestsMap = new Map();

    // 1. Fetch from Firestore
    if (this.isConfigured && this.db) {
      try {
        const snapshot = await this.db.collection('coachingRequests').where('traineeId', '==', uid).get();
        snapshot.docs.forEach(doc => {
          requestsMap.set(doc.id, { id: doc.id, requestId: doc.id, ...doc.data() });
        });
      } catch (e) {
        console.warn('[FitPulse Firebase] Error fetching trainee requests from Firestore:', e.message);
      }
    }

    // 2. Dual-load from local server backend
    try {
      const token = await this.getIdToken().catch(() => null);
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/coach/connection-requests?traineeId=${encodeURIComponent(uid)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.requests)) {
          data.requests.forEach(r => {
            const rid = r.id || r.requestId || `${r.traineeId}_${r.coachId}`;
            if (!requestsMap.has(rid)) {
              requestsMap.set(rid, { id: rid, ...r });
            }
          });
        }
      }
    } catch (e) {}

    return Array.from(requestsMap.values());
  },

  subscribeToTraineeConnectionRequests(onUpdate, onError) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return () => {};
    try {
      return this.db.collection('coachingRequests')
        .where('traineeId', '==', uid)
        .onSnapshot(snapshot => {
          const reqs = snapshot.docs.map(doc => ({ id: doc.id, requestId: doc.id, ...doc.data() }));
          if (typeof onUpdate === 'function') onUpdate(reqs);
        }, err => {
          console.warn('[FitPulse Firebase] trainee requests snapshot notice:', err.message);
          if (typeof onError === 'function') onError(err);
        });
    } catch (e) {
      console.warn('[FitPulse Firebase] subscribeToTraineeConnectionRequests failed:', e.message);
      return () => {};
    }
  },

  async respondToCoachConnection(requestId, coachId, traineeId, accept, traineeDisplayName = '') {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי להשיב לבקשת חיבור.');

    let firestoreSuccess = false;
    let firestoreError = null;

    const actualCoachId = coachId || uid;
    const actualTraineeId = traineeId;
    const relationId = `${actualCoachId}_${actualTraineeId}`;
    const reqId = requestId || `${actualTraineeId}_${actualCoachId}`;

    // 1. Direct Firestore writes
    if (this.isConfigured && this.db) {
      try {
        const requestRef = this.db.collection('coachingRequests').doc(reqId);
        const trainershipRef = this.db.collection('trainerships').doc(relationId);

        const batch = this.db.batch();
        batch.set(requestRef, {
          id: reqId,
          requestId: reqId,
          coachId: actualCoachId,
          traineeId: actualTraineeId,
          status: accept ? 'accepted' : 'rejected',
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        }, { merge: true });

        if (accept) {
          const trainershipData = {
            id: relationId,
            relationId,
            trainerId: actualCoachId,
            traineeId: actualTraineeId,
            status: 'active',
            permissions: {
              canViewSleep: false,
              canViewNutrition: false,
              canViewWorkouts: false,
              canViewDailyLogs: false
            },
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          };
          batch.set(trainershipRef, trainershipData, { merge: true });

          if (traineeDisplayName) {
            batch.set(this.db.collection('coachTraineeProfiles').doc(relationId), {
              coachId: actualCoachId,
              traineeId: actualTraineeId,
              displayName: String(traineeDisplayName).trim().slice(0, 100),
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
          }
        }

        await batch.commit();
        firestoreSuccess = true;
      } catch (err) {
        console.warn("[FitPulse Firebase] Firestore batch respondToCoachConnection warning:", err.message);
        firestoreError = err;

        // Try individual fallback writes
        try {
          const requestRef = this.db.collection('coachingRequests').doc(reqId);
          await requestRef.set({
            status: accept ? 'accepted' : 'rejected',
            updatedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });

          if (accept) {
            const trainershipRef = this.db.collection('trainerships').doc(relationId);
            await trainershipRef.set({
              id: relationId,
              relationId,
              trainerId: actualCoachId,
              traineeId: actualTraineeId,
              status: 'active',
              permissions: {
                canViewSleep: false,
                canViewNutrition: false,
                canViewWorkouts: false,
                canViewDailyLogs: false
              },
              createdAt: firebase.firestore.FieldValue.serverTimestamp(),
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });

            if (traineeDisplayName) {
              await this.db.collection('coachTraineeProfiles').doc(relationId).set({
                coachId: actualCoachId,
                traineeId: actualTraineeId,
                displayName: String(traineeDisplayName).trim().slice(0, 100),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
              }, { merge: true }).catch(() => {});
            }
          }
          firestoreSuccess = true;
        } catch (indErr) {
          console.warn("[FitPulse Firebase] Firestore individual fallback warning:", indErr.message);
          if (!firestoreError) firestoreError = indErr;
        }
      }
    }

    // 2. Dual-sync with backend API endpoint
    let serverSuccess = false;
    try {
      const token = await this.getIdToken().catch(() => null);
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch('/api/coach/respond-connection', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requestId: reqId,
          coachId: actualCoachId,
          traineeId: actualTraineeId,
          accept: Boolean(accept),
          responderId: uid
        })
      });

      if (response.ok) {
        serverSuccess = true;
      }
    } catch (serverErr) {
      console.warn("[FitPulse Firebase] Server respondToCoachConnection notice:", serverErr.message);
    }

    // 3. Fallback to localStorage & database.js
    try {
      const localTrainerships = JSON.parse(localStorage.getItem('fitpulse_trainerships') || '[]');
      const filtered = localTrainerships.filter(t => t.relationId !== relationId && t.id !== relationId);
      if (accept) {
        filtered.push({
          id: relationId,
          relationId,
          trainerId: actualCoachId,
          traineeId: actualTraineeId,
          status: 'active',
          permissions: {
            canViewSleep: false,
            canViewNutrition: false,
            canViewWorkouts: false,
            canViewDailyLogs: false
          },
          traineeDisplayName: traineeDisplayName || `מתאמן ${actualTraineeId.slice(0, 6)}`,
          updatedAt: new Date().toISOString()
        });
      }
      localStorage.setItem('fitpulse_trainerships', JSON.stringify(filtered));

      const localReqs = JSON.parse(localStorage.getItem('fitpulse_coaching_requests') || '[]');
      const updatedReqs = localReqs.map(r => (r.id === reqId || r.requestId === reqId) ? { ...r, status: accept ? 'accepted' : 'rejected' } : r);
      localStorage.setItem('fitpulse_coaching_requests', JSON.stringify(updatedReqs));
    } catch (e) {}

    if (typeof window !== 'undefined' && window.FitPulseDatabase) {
      try {
        window.FitPulseDatabase.respondToCoachingRequest({
          requestId: reqId,
          coachId: actualCoachId,
          traineeId: actualTraineeId,
          accept: Boolean(accept),
          responderId: uid
        });
      } catch (e) {}
    }

    // Only throw if neither Firestore nor server worked and it was a non-permission error
    if (!firestoreSuccess && !serverSuccess && firestoreError && !firestoreError.message?.includes('Missing or insufficient permissions')) {
      throw firestoreError;
    }

    this.logAudit('COACH_CONNECTION_RESPONDED', `בקשת חיבור עודכנה ל-${accept ? 'אישור' : 'דחייה'} עבור מתאמן ${actualTraineeId}`, {
      requestId: reqId,
      coachId: actualCoachId,
      traineeId: actualTraineeId,
      accept
    });

    return { success: true };
  },

  async getActiveCoachConnections() {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כדי לטעון מתאמנים מחוברים.');
    const connectionsMap = new Map();

    // 1. Load from Firestore
    if (this.isConfigured && this.db) {
      try {
        const snapshot = await this.db.collection('trainerships')
          .where('trainerId', '==', uid)
          .where('status', '==', 'active')
          .get();
        await Promise.all(snapshot.docs
          .filter(doc => doc.data().traineeId !== uid)
          .map(async doc => {
            const relation = doc.data();
            let profile = null;
            try {
              const pDoc = await this.db.collection('coachTraineeProfiles').doc(`${uid}_${relation.traineeId}`).get();
              if (pDoc.exists) profile = pDoc.data();
            } catch (e) {}
            connectionsMap.set(relation.traineeId, {
              id: relation.traineeId,
              name: profile?.displayName || `מתאמן ${relation.traineeId.slice(0, 6)}`,
              avatar: profile?.profileImageUrl || profile?.photoURL || profile?.avatar || null,
              relationId: doc.id
            });
          }));
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] Firestore getActiveCoachConnections notice:', fsErr.message);
      }
    }

    // 2. Dual-load from local server / localStorage
    try {
      const list = await this.listMyTrainerships();
      list.filter(l => l.trainerId === uid && l.status === 'active' && l.traineeId !== uid).forEach(l => {
        if (!connectionsMap.has(l.traineeId)) {
          connectionsMap.set(l.traineeId, {
            id: l.traineeId,
            name: l.traineeDisplayName || `מתאמן ${l.traineeId.slice(0, 6)}`,
            relationId: l.relationId || l.id || `${l.trainerId}_${l.traineeId}`
          });
        }
      });
    } catch (e) {}

    return Array.from(connectionsMap.values());
  },

  async getCoachWeeklyPlan(traineeId) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId) {
      throw new Error('יש לבחור מתאמן כדי לטעון תוכנית שבועית.');
    }

    // 1. Try Firestore
    if (this.isConfigured && this.db && coachId) {
      try {
        const snapshot = await this.db.collection('workoutTemplates')
          .where('creatorId', '==', coachId)
          .get();
        const templates = snapshot.docs.filter(doc => doc.data().assignedToId === traineeId);
        if (templates.length) {
          return Promise.all(templates.map(async doc => {
            let exercises = [];
            try {
              const exerciseSnapshot = await doc.ref.collection('exercises').get();
              exercises = exerciseSnapshot.docs
                .map(item => ({ ...item.data(), id: item.id }))
                .sort((left, right) => Number(left.orderIndex || 0) - Number(right.orderIndex || 0))
                .map(item => ({
                  exerciseId: item.exerciseId || item.id,
                  preferredExerciseId: item.exerciseId || item.id,
                  exerciseName: item.exerciseName,
                  sets: Number(item.targetSets) || 3,
                  reps: Number(item.targetReps) || 10,
                  weight: Number(item.targetWeight) || 0
                }));
            } catch (exErr) {
              exercises = doc.data().exercises || [];
            }
            return {
              id: doc.id,
              name: doc.data().title || doc.data().name || 'אימון שבועי',
              description: doc.data().description || '',
              scheduledDay: doc.data().scheduledDay ?? 0,
              exercises,
              durationMinutes: doc.data().durationMinutes || 45
            };
          }));
        }
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] getCoachWeeklyPlan Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      const res = await fetch(`/api/coach/weekly-plan?coachId=${encodeURIComponent(coachId)}&traineeId=${encodeURIComponent(traineeId)}`, {
        headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.plans) && data.plans.length) {
          return data.plans;
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const demoAssignments = JSON.parse(window.localStorage.getItem('fitpulse_demo_assignments') || '{}');
        if (Array.isArray(demoAssignments[traineeId]) && demoAssignments[traineeId].length) {
          return demoAssignments[traineeId];
        }
        const templates = JSON.parse(window.localStorage.getItem('fitpulse_workout_templates') || '[]');
        const matching = templates.filter(p => p.assignedToId === traineeId && (!coachId || p.creatorId === coachId));
        if (matching.length) return matching;
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getWeeklyPlan === 'function') {
        const dbPlans = dbInstance.getWeeklyPlan({ coachId, traineeId });
        if (Array.isArray(dbPlans) && dbPlans.length) return dbPlans;
      }
    } catch (dErr) {}

    return [];
  },

  async saveCoachWorkoutPlan(traineeId, plan) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId) {
      throw new Error('יש לבחור מתאמן כדי לשמור אימון.');
    }
    if (!plan || !String(plan.name || '').trim() || !Array.isArray(plan.exercises) ||
        plan.exercises.length < 1 || plan.exercises.length > 50) {
      throw new Error('תוכנית האימון אינה תקינה.');
    }
    const templateId = String(plan.id || `coach-${Date.now()}`);

    // 1. Try Firestore
    let firestoreSuccess = false;
    if (this.isConfigured && this.db && coachId) {
      try {
        const templateRef = this.db.collection('workoutTemplates').doc(templateId);
        const existing = await templateRef.get();
        const batch = this.db.batch();
        const templateData = {
          templateId,
          creatorId: coachId,
          assignedToId: traineeId,
          title: String(plan.name).trim().slice(0, 100),
          description: String(plan.subtitle || plan.description || '').trim().slice(0, 1000),
          scheduledDay: plan.scheduledDay ?? 0,
          updatedAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
        };
        if (existing.exists) {
          batch.update(templateRef, templateData);
          const oldExercises = await templateRef.collection('exercises').get();
          oldExercises.docs.forEach(doc => {
            const index = Number(doc.id.slice('exercise-'.length));
            if (!doc.id.startsWith('exercise-') || !Number.isInteger(index) || index >= plan.exercises.length) {
              batch.delete(doc.ref);
            }
          });
        } else {
          batch.set(templateRef, {
            ...templateData,
            createdAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
          });
        }
        plan.exercises.forEach((exercise, index) => {
          const exerciseId = `exercise-${index}`;
          batch.set(templateRef.collection('exercises').doc(exerciseId), {
            exerciseId: String(exercise.exerciseId || exercise.preferredExerciseId || exerciseId).slice(0, 100),
            templateId,
            exerciseName: String(exercise.exerciseName || exercise.name || exercise.exerciseId || 'Exercise').slice(0, 100),
            targetSets: Number(exercise.sets) || 3,
            targetReps: String(exercise.reps || '10'),
            targetWeight: Number(exercise.weight) || 0,
            notes: '',
            orderIndex: index
          });
        });
        await batch.commit();
        firestoreSuccess = true;
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] saveCoachWorkoutPlan Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      await fetch('/api/coach/weekly-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ coachId, traineeId, plan: { ...plan, id: templateId } })
      });
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const assignments = JSON.parse(window.localStorage.getItem('fitpulse_demo_assignments') || '{}');
        const traineeAssignments = Array.isArray(assignments[traineeId]) ? assignments[traineeId] : [];
        const idx = traineeAssignments.findIndex(item => item.id === templateId || item.id === plan.sourceRoutineId);
        const savedItem = { ...plan, id: templateId, assignedToId: traineeId, creatorId: coachId };
        if (idx >= 0) traineeAssignments[idx] = savedItem;
        else traineeAssignments.push(savedItem);
        assignments[traineeId] = traineeAssignments;
        window.localStorage.setItem('fitpulse_demo_assignments', JSON.stringify(assignments));
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.saveWeeklyPlan === 'function') {
        dbInstance.saveWeeklyPlan({ coachId, traineeId, plan: { ...plan, id: templateId } });
      }
    } catch (dErr) {}

    return { ...plan, id: templateId };
  },

  async getCoachNutritionGoal(traineeId) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId) {
      throw new Error('יש לבחור מתאמן כדי לטעון יעדים.');
    }

    // 1. Try Firestore
    if (this.isConfigured && this.db && coachId) {
      try {
        const snapshot = await this.db.collection('nutritionGoals').doc(`${coachId}_${traineeId}`).get();
        if (snapshot.exists) return snapshot.data();

        // Also check by traineeId query
        const querySnap = await this.db.collection('nutritionGoals')
          .where('traineeId', '==', traineeId)
          .where('isActive', '==', true)
          .limit(1)
          .get();
        if (!querySnap.empty) return querySnap.docs[0].data();
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] getCoachNutritionGoal Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      const res = await fetch(`/api/coach/nutrition-goal?coachId=${encodeURIComponent(coachId)}&traineeId=${encodeURIComponent(traineeId)}`, {
        headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.goal) return data.goal;
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localGoals = JSON.parse(window.localStorage.getItem('fitpulse_nutrition_goals') || '{}');
        const goal = localGoals[`${coachId}_${traineeId}`] || localGoals[traineeId];
        if (goal) return goal;
        const demoTargets = JSON.parse(window.localStorage.getItem('fitpulse_demo_nutrition_targets') || '{}');
        if (demoTargets[traineeId]) {
          const t = demoTargets[traineeId];
          return {
            targetCalories: t.targetCalories,
            targetProteinGrams: t.targetProtein || t.targetProteinGrams,
            targetCarbsGrams: t.targetCarbs || t.targetCarbsGrams,
            targetFatsGrams: t.targetFats || t.targetFatsGrams
          };
        }
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getNutritionGoal === 'function') {
        const dbGoal = dbInstance.getNutritionGoal({ coachId, traineeId });
        if (dbGoal) return dbGoal;
      }
    } catch (dErr) {}

    return null;
  },

  async saveCoachNutritionGoal(traineeId, targets) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId) {
      throw new Error('יש לבחור מתאמן כדי לשמור יעדים.');
    }
    const values = {
      targetCalories: Number(targets.targetCalories),
      targetProteinGrams: Number(targets.targetProteinGrams ?? targets.targetProtein ?? 0),
      targetCarbsGrams: Number(targets.targetCarbsGrams ?? targets.targetCarbs ?? 0),
      targetFatsGrams: Number(targets.targetFatsGrams ?? targets.targetFats ?? 0)
    };
    if (!Number.isFinite(values.targetCalories) || values.targetCalories <= 0 || values.targetCalories > 15000 ||
        !Number.isFinite(values.targetProteinGrams) || values.targetProteinGrams < 0 || values.targetProteinGrams > 1000 ||
        !Number.isFinite(values.targetCarbsGrams) || values.targetCarbsGrams < 0 || values.targetCarbsGrams > 2000 ||
        !Number.isFinite(values.targetFatsGrams) || values.targetFatsGrams < 0 || values.targetFatsGrams > 1000) {
      throw new Error('יש להזין יעדים תזונתיים תקינים.');
    }

    // 1. Try Firestore
    let firestoreSuccess = false;
    if (this.isConfigured && this.db && coachId) {
      try {
        const ref = this.db.collection('nutritionGoals').doc(`${coachId}_${traineeId}`);
        const existing = await ref.get();
        await ref.set({
          goalId: ref.id,
          traineeId,
          trainerId: coachId,
          ...values,
          startDate: existing.exists ? existing.data().startDate : ((window.firebase?.firestore?.Timestamp?.now) ? window.firebase.firestore.Timestamp.now() : new Date().toISOString()),
          isActive: true
        });
        firestoreSuccess = true;
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] saveCoachNutritionGoal Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      await fetch('/api/coach/nutrition-goal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ coachId, traineeId, targets: values })
      });
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localGoals = JSON.parse(window.localStorage.getItem('fitpulse_nutrition_goals') || '{}');
        localGoals[`${coachId}_${traineeId}`] = {
          goalId: `${coachId}_${traineeId}`,
          traineeId,
          trainerId: coachId,
          ...values,
          updatedAt: new Date().toISOString()
        };
        window.localStorage.setItem('fitpulse_nutrition_goals', JSON.stringify(localGoals));

        const demoTargets = JSON.parse(window.localStorage.getItem('fitpulse_demo_nutrition_targets') || '{}');
        demoTargets[traineeId] = {
          targetCalories: values.targetCalories,
          targetProtein: values.targetProteinGrams,
          targetCarbs: values.targetCarbsGrams,
          targetFats: values.targetFatsGrams
        };
        window.localStorage.setItem('fitpulse_demo_nutrition_targets', JSON.stringify(demoTargets));
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.saveNutritionGoal === 'function') {
        dbInstance.saveNutritionGoal({ coachId, traineeId, targets: values });
      }
    } catch (dErr) {}

    return { goalId: `${coachId}_${traineeId}`, traineeId, trainerId: coachId, ...values };
  },

  async createCoachPermissionRequest(traineeId, requestedCategories, coachDisplayName, traineeEmail) {
    const uid = this.currentUid();
    if (!uid) throw new Error('יש להתחבר כמאמן כדי לבקש גישה לנתונים.');
    if (!Array.isArray(requestedCategories) || !requestedCategories.length) {
      throw new Error('יש לבחור לפחות קטגוריית מידע אחת.');
    }
    const allowed = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    const validCategories = requestedCategories.filter(category => allowed.includes(category));
    if (!validCategories.length) {
      throw new Error('נבחרו קטגוריות הרשאה לא תקינות.');
    }

    const reqId = `${uid}_${traineeId}`;
    const existingScope = await this.getCoachPermissionScope(uid, traineeId);
    const categoryStatuses = {};
    validCategories.forEach(c => {
      // Preserve already approved categories unless explicitly re-requested
      if (existingScope?.status === 'active' && existingScope.categories?.[c] === true) {
        categoryStatuses[c] = 'approved';
      } else {
        categoryStatuses[c] = 'pending';
      }
    });

    const reqDoc = {
      id: reqId,
      requestId: reqId,
      coachId: uid,
      traineeId,
      traineeEmail: traineeEmail || null,
      coachDisplayName: String(coachDisplayName || '').trim().slice(0, 100) || 'מאמן',
      requestedCategories: validCategories,
      categoryStatuses,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    let firestoreSuccess = false;
    let firestoreError = null;
    if (this.isConfigured && this.db) {
      try {
        const ref = this.db.collection('coachingPermissionRequests').doc(reqId);
        await ref.set({
          coachId: uid,
          traineeId,
          coachDisplayName: reqDoc.coachDisplayName,
          requestedCategories: validCategories,
          categoryStatuses,
          status: 'pending',
          createdAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString(),
          updatedAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
        });
        firestoreSuccess = true;
      } catch (err) {
        firestoreError = err;
        console.warn('[FitPulse Firebase] createCoachPermissionRequest Firestore write error:', err.message);
      }
    }

    // Server API Sync
    let serverSuccess = false;
    try {
      const token = await this.getIdToken();
      const res = await fetch('/api/coach/request-permissions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          coachId: uid,
          traineeId,
          requestedCategories: validCategories,
          coachDisplayName: reqDoc.coachDisplayName
        })
      });
      if (res.ok) serverSuccess = true;
    } catch (sErr) {}

    // Local Storage Fallback
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_permission_requests') || '[]');
        const idx = localList.findIndex(r => r.id === reqId || (r.coachId === uid && r.traineeId === traineeId));
        if (idx >= 0) localList[idx] = { ...localList[idx], ...reqDoc };
        else localList.push(reqDoc);
        window.localStorage.setItem('fitpulse_permission_requests', JSON.stringify(localList));
      }
    } catch (lErr) {}

    // In-memory Database Fallback
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.createPermissionRequest === 'function') {
        dbInstance.createPermissionRequest({
          coachId: uid,
          traineeId,
          requestedCategories: validCategories,
          coachDisplayName: reqDoc.coachDisplayName
        });
      }
    } catch (dErr) {}

    if (!firestoreSuccess && !serverSuccess && firestoreError && !firestoreError.message?.includes('Missing or insufficient permissions')) {
      throw firestoreError;
    }
    return reqId;
  },

  async getCoachPermissionRequests() {
    const uid = this.currentUid();
    if (!uid) return [];
    const requestsMap = new Map();

    // 1. Try Firestore
    if (this.isConfigured && this.db) {
      try {
        const snapshot = await this.db.collection('coachingPermissionRequests').where('coachId', '==', uid).get();
        snapshot.docs.forEach(doc => {
          const data = doc.data();
          requestsMap.set(doc.id, { id: doc.id, ...data });
        });
      } catch (e) {
        console.warn('[FitPulse Firebase] getCoachPermissionRequests Firestore notice:', e.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      const res = await fetch(`/api/coach/permission-requests?coachId=${uid}`, {
        headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.requests)) {
          data.requests.forEach(r => {
            const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
            if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
          });
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_permission_requests') || '[]');
        localList.filter(r => r.coachId === uid).forEach(r => {
          const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
          if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
        });
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getPermissionRequests === 'function') {
        const dbRequests = dbInstance.getPermissionRequests({ coachId: uid });
        (dbRequests || []).forEach(r => {
          const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
          if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
        });
      }
    } catch (dErr) {}

    return Array.from(requestsMap.values());
  },

  async getTraineePermissionRequests(candidateIds) {
    const uid = this.currentUid();
    const ids = Array.from(new Set(
      (Array.isArray(candidateIds) ? candidateIds : (candidateIds ? [candidateIds] : []))
        .concat([uid])
        .filter(Boolean)
    ));
    if (!ids.length) return [];
    const requestsMap = new Map();

    // 1. Try Firestore for each candidate identifier
    if (this.isConfigured && this.db) {
      try {
        await Promise.all(ids.map(async candId => {
          try {
            const snapshot = await this.db.collection('coachingPermissionRequests').where('traineeId', '==', candId).get();
            snapshot.docs.forEach(doc => {
              const data = doc.data();
              const key = doc.id || `${data.coachId}_${data.traineeId}`;
              requestsMap.set(key, { id: doc.id, ...data });
            });
          } catch (e) {}

          if (candId.includes('@')) {
            try {
              const emailSnap = await this.db.collection('coachingPermissionRequests').where('traineeEmail', '==', candId).get();
              emailSnap.docs.forEach(doc => {
                const data = doc.data();
                const key = doc.id || `${data.coachId}_${data.traineeId}`;
                requestsMap.set(key, { id: doc.id, ...data });
              });
            } catch (e) {}
          }
        }));
      } catch (e) {
        console.warn('[FitPulse Firebase] getTraineePermissionRequests Firestore notice:', e.message);
      }
    }

    // 2. Try Server API with candidate IDs
    try {
      const token = await this.getIdToken();
      const res = await fetch(`/api/coach/permission-requests?traineeId=${encodeURIComponent(ids.join(','))}`, {
        headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.requests)) {
          data.requests.forEach(r => {
            const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
            if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
          });
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_permission_requests') || '[]');
        localList.filter(r => ids.includes(r.traineeId) || (r.traineeEmail && ids.includes(r.traineeEmail))).forEach(r => {
          const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
          if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
        });
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getPermissionRequests === 'function') {
        const dbRequests = dbInstance.getPermissionRequests({ traineeId: ids });
        (dbRequests || []).forEach(r => {
          const key = r.id || r.requestId || `${r.coachId}_${r.traineeId}`;
          if (!requestsMap.has(key)) requestsMap.set(key, { id: key, ...r });
        });
      }
    } catch (dErr) {}

    return Array.from(requestsMap.values());
  },

  subscribeToTraineePermissionRequests(onUpdate, onError) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return () => {};
    try {
      return this.db.collection('coachingPermissionRequests')
        .where('traineeId', '==', uid)
        .onSnapshot(snapshot => {
          const reqs = snapshot.docs.map(doc => ({ id: doc.id, requestId: doc.id, ...doc.data() }));
          if (typeof onUpdate === 'function') onUpdate(reqs);
        }, err => {
          console.warn('[FitPulse Firebase] trainee permission requests snapshot notice:', err.message);
          if (typeof onError === 'function') onError(err);
        });
    } catch (e) {
      console.warn('[FitPulse Firebase] subscribeToTraineePermissionRequests failed:', e.message);
      return () => {};
    }
  },

  async respondToCoachPermissionRequest(requestId, coachId, traineeId, grantedCategories) {
    const uid = this.currentUid();
    const effectiveTraineeId = traineeId || uid;
    const allowed = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    
    // Normalize grantedCategories (array or object)
    const categories = {};
    const categoryStatuses = {};
    if (Array.isArray(grantedCategories)) {
      allowed.forEach(cat => {
        const isGranted = grantedCategories.includes(cat);
        categories[cat] = isGranted;
        categoryStatuses[cat] = isGranted ? 'approved' : 'rejected';
      });
    } else if (grantedCategories && typeof grantedCategories === 'object') {
      allowed.forEach(cat => {
        const val = grantedCategories[cat];
        const isGranted = val === true || val === 'approved' || val === 'true';
        categories[cat] = isGranted;
        categoryStatuses[cat] = isGranted ? 'approved' : 'rejected';
      });
    }

    const anyApproved = Object.values(categories).some(Boolean);
    const overallStatus = anyApproved ? 'accepted' : 'rejected';

    let firestoreSuccess = false;
    let firestoreError = null;
    if (this.isConfigured && this.db) {
      try {
        const batch = this.db.batch();
        const reqDocId = requestId || `${coachId}_${effectiveTraineeId}`;
        const scopeDocId = `${coachId}_${effectiveTraineeId}`;

        const reqRef = this.db.collection('coachingPermissionRequests').doc(reqDocId);
        const scopeRef = this.db.collection('permissionScopes').doc(scopeDocId);

        batch.set(reqRef, {
          coachId,
          traineeId: effectiveTraineeId,
          status: overallStatus,
          categoryStatuses,
          respondedAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
        }, { merge: true });

        batch.set(scopeRef, {
          coachId,
          traineeId: effectiveTraineeId,
          requestId: reqDocId,
          categories,
          status: 'active',
          updatedAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
        }, { merge: true });

        await batch.commit();
        firestoreSuccess = true;
      } catch (err) {
        firestoreError = err;
        console.warn('[FitPulse Firebase] respondToCoachPermissionRequest Firestore write error:', err.message);
      }
    }

    // Server API Sync
    let serverSuccess = false;
    try {
      const token = await this.getIdToken();
      const res = await fetch('/api/trainee/respond-permissions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          requestId: requestId || `${coachId}_${effectiveTraineeId}`,
          coachId,
          traineeId: effectiveTraineeId,
          categoryDecisions: categories,
          responderId: uid
        })
      });
      if (res.ok) serverSuccess = true;
    } catch (sErr) {}

    // Local Storage Sync
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        // Scopes
        const scopes = JSON.parse(window.localStorage.getItem('fitpulse_permission_scopes') || '{}');
        scopes[`${coachId}_${effectiveTraineeId}`] = {
          coachId,
          traineeId: effectiveTraineeId,
          categories,
          status: 'active',
          updatedAt: new Date().toISOString()
        };
        window.localStorage.setItem('fitpulse_permission_scopes', JSON.stringify(scopes));

        // Requests
        const reqList = JSON.parse(window.localStorage.getItem('fitpulse_permission_requests') || '[]');
        const existingReq = reqList.find(r => r.id === requestId || (r.coachId === coachId && r.traineeId === effectiveTraineeId));
        if (existingReq) {
          existingReq.status = overallStatus;
          existingReq.categoryStatuses = { ...(existingReq.categoryStatuses || {}), ...categoryStatuses };
          existingReq.respondedAt = new Date().toISOString();
        }
        window.localStorage.setItem('fitpulse_permission_requests', JSON.stringify(reqList));
      }
    } catch (lErr) {}

    // In-memory Database Fallback
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.respondToPermissionRequest === 'function') {
        dbInstance.respondToPermissionRequest({
          requestId,
          coachId,
          traineeId: effectiveTraineeId,
          categoryDecisions: categories,
          responderId: uid
        });
      }
    } catch (dErr) {}

    if (!firestoreSuccess && !serverSuccess && firestoreError && !firestoreError.message?.includes('Missing or insufficient permissions')) {
      throw firestoreError;
    }
    return { success: true, categories, status: 'active' };
  },

  async respondToCoachPermissionCategory(requestId, coachId, traineeId, category, isApproved) {
    const currentScope = await this.getCoachPermissionScope(coachId, traineeId);
    const categories = { ...(currentScope?.categories || {}) };
    categories[category] = Boolean(isApproved);
    return this.respondToCoachPermissionRequest(requestId, coachId, traineeId, categories);
  },

  async rejectCoachPermissionRequest(requestId, traineeId) {
    const reqs = await this.getTraineePermissionRequests();
    const req = reqs.find(r => r.id === requestId || r.requestId === requestId);
    const coachId = req?.coachId;
    const allowed = ['nutrition_logs', 'workout_history', 'body_metrics', 'sleep_logs', 'daily_reports'];
    const categories = Object.fromEntries(allowed.map(c => [c, false]));
    return this.respondToCoachPermissionRequest(requestId, coachId, traineeId, categories);
  },

  async updateCoachPermissionScope(coachId, traineeId, grantedCategories) {
    return this.respondToCoachPermissionRequest(`${coachId}_${traineeId}`, coachId, traineeId, grantedCategories);
  },

  async createCoachTask(traineeId, type, title) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId || traineeId === coachId || !['weight_check', 'progress_photos', 'check_in', 'custom'].includes(type)) {
      throw new Error('פרטי המשימה או המתאמן אינם תקינים.');
    }
    const normalizedTitle = String(title || '').trim();
    if (!normalizedTitle || normalizedTitle.length > 120) throw new Error('כותרת המשימה חייבת להכיל עד 120 תווים.');
    const taskId = 'task_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

    // 1. Try Firestore
    let firestoreSuccess = false;
    if (this.isConfigured && this.db && coachId) {
      try {
        const ref = this.db.collection('users').doc(traineeId).collection('pendingTasks').doc(taskId);
        await ref.set({
          coachId,
          traineeId,
          type,
          title: normalizedTitle,
          status: 'pending',
          createdAt: (window.firebase?.firestore?.FieldValue?.serverTimestamp) ? window.firebase.firestore.FieldValue.serverTimestamp() : new Date().toISOString()
        });
        firestoreSuccess = true;
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] createCoachTask Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      await fetch('/api/coach/tasks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ coachId, traineeId, type, title: normalizedTitle })
      });
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_pending_tasks') || '[]');
        localList.push({
          id: taskId,
          coachId,
          traineeId,
          type,
          title: normalizedTitle,
          status: 'pending',
          createdAt: new Date().toISOString()
        });
        window.localStorage.setItem('fitpulse_pending_tasks', JSON.stringify(localList));
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.createCoachTask === 'function') {
        dbInstance.createCoachTask({ coachId, traineeId, type, title: normalizedTitle });
      }
    } catch (dErr) {}

    return { id: taskId, coachId, traineeId, type, title: normalizedTitle, status: 'pending' };
  },

  async getMyPendingTasks(candidateIds) {
    const uid = this.currentUid();
    const ids = Array.from(new Set(
      (Array.isArray(candidateIds) ? candidateIds : (candidateIds ? [candidateIds] : []))
        .concat([uid])
        .filter(Boolean)
    ));
    if (!ids.length) return [];
    const tasksMap = new Map();

    // 1. Try Firestore
    if (this.isConfigured && this.db) {
      try {
        await Promise.all(ids.map(async candId => {
          try {
            const snapshot = await this.db.collection('users').doc(candId).collection('pendingTasks')
              .where('status', '==', 'pending')
              .get();
            snapshot.docs.forEach(doc => {
              tasksMap.set(doc.id, { id: doc.id, ...doc.data() });
            });
          } catch (e) {}
        }));
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] getMyPendingTasks Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const res = await fetch(`/api/trainee/tasks?traineeId=${encodeURIComponent(ids.join(','))}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.tasks)) {
          data.tasks.forEach(t => {
            if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
          });
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_pending_tasks') || '[]');
        localList.filter(t => t.status === 'pending' && ids.includes(t.traineeId)).forEach(t => {
          if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
        });
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getPendingTasks === 'function') {
        const dbTasks = dbInstance.getPendingTasks({ traineeId: ids });
        (dbTasks || []).forEach(t => {
          if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
        });
      }
    } catch (dErr) {}

    return Array.from(tasksMap.values());
  },

  subscribeToTraineeTasks(onUpdate, onError) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return () => {};
    try {
      return this.db.collection('users').doc(uid).collection('pendingTasks')
        .where('status', '==', 'pending')
        .onSnapshot(snapshot => {
          const tasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
          if (typeof onUpdate === 'function') onUpdate(tasks);
        }, err => {
          console.warn('[FitPulse Firebase] trainee tasks snapshot notice:', err.message);
          if (typeof onError === 'function') onError(err);
        });
    } catch (e) {
      console.warn('[FitPulse Firebase] subscribeToTraineeTasks failed:', e.message);
      return () => {};
    }
  },

  async getCoachTasks(traineeId) {
    const coachId = this.currentUid() || 'coach_current';
    if (!traineeId) {
      throw new Error('יש לבחור מתאמן כדי לטעון משימות.');
    }
    const tasksMap = new Map();

    // 1. Try Firestore
    if (this.isConfigured && this.db && coachId) {
      try {
        const snapshot = await this.db.collection('users').doc(traineeId).collection('pendingTasks')
          .where('coachId', '==', coachId)
          .get();
        snapshot.docs.forEach(doc => tasksMap.set(doc.id, { id: doc.id, ...doc.data() }));
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] getCoachTasks Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const res = await fetch(`/api/trainee/tasks?traineeId=${encodeURIComponent(traineeId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.tasks)) {
          data.tasks.filter(t => !coachId || t.coachId === coachId).forEach(t => {
            if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
          });
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_pending_tasks') || '[]');
        localList.filter(t => t.traineeId === traineeId && (!coachId || t.coachId === coachId)).forEach(t => {
          if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
        });
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getPendingTasks === 'function') {
        const dbTasks = dbInstance.getPendingTasks({ traineeId, coachId });
        (dbTasks || []).forEach(t => {
          if (!tasksMap.has(t.id)) tasksMap.set(t.id, t);
        });
      }
    } catch (dErr) {}

    return Array.from(tasksMap.values());
  },

  async completeWeightCheckTask(weightKg) {
    const uid = this.currentUid() || (typeof window !== 'undefined' && window.FitPulseAuth?.getUserId?.()) || 'trainee_current';
    if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 500) {
      throw new Error('המשקל חייב להיות בין 20 ל־500 ק״ג.');
    }

    let completedItem = null;

    // 1. Try Firestore
    if (this.isConfigured && this.db && uid) {
      try {
        const tasks = await this.db.collection('users').doc(uid).collection('pendingTasks')
          .where('status', '==', 'pending')
          .where('type', '==', 'weight_check')
          .limit(1)
          .get();
        if (!tasks.empty) {
          const task = tasks.docs[0];
          const metricRef = this.db.collection('users').doc(uid).collection('bodyMetrics').doc();
          const now = (window.firebase?.firestore?.Timestamp?.now) ? window.firebase.firestore.Timestamp.now() : new Date();
          const batch = this.db.batch();
          batch.set(metricRef, {
            userId: uid,
            measuredAt: now,
            weightKg,
            taskIds: [task.id]
          });
          batch.update(task.ref, {
            status: 'completed',
            completedAt: now,
            completionMetricId: metricRef.id
          });
          await batch.commit();
          completedItem = { id: task.id, title: task.data().title, weightKg };
        }
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] completeWeightCheckTask Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      const res = await fetch('/api/trainee/tasks/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ traineeId: uid, type: 'weight_check', weightKg })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.task && !completedItem) {
          completedItem = data.task;
        }
      }
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_pending_tasks') || '[]');
        const task = localList.find(t => t.traineeId === uid && t.type === 'weight_check' && t.status === 'pending');
        if (task) {
          task.status = 'completed';
          task.completedAt = new Date().toISOString();
          task.weightKg = weightKg;
          window.localStorage.setItem('fitpulse_pending_tasks', JSON.stringify(localList));
          if (!completedItem) completedItem = task;
        }
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.completeTask === 'function') {
        const dbResult = dbInstance.completeTask({ traineeId: uid, type: 'weight_check' });
        if (dbResult && !completedItem) completedItem = dbResult;
      }
    } catch (dErr) {}

    return completedItem;
  },

  async completeNonWeightTask(taskId) {
    const uid = this.currentUid() || (typeof window !== 'undefined' && window.FitPulseAuth?.getUserId?.()) || 'trainee_current';
    if (!taskId) {
      throw new Error('לא ניתן להשלים את המשימה ללא מזהה.');
    }

    let completedSuccess = false;

    // 1. Try Firestore
    if (this.isConfigured && this.db && uid) {
      try {
        const ref = this.db.collection('users').doc(uid).collection('pendingTasks').doc(taskId);
        const snapshot = await ref.get();
        if (snapshot.exists && snapshot.data().status === 'pending') {
          await ref.update({
            status: 'completed',
            completedAt: (window.firebase?.firestore?.Timestamp?.now) ? window.firebase.firestore.Timestamp.now() : new Date()
          });
          completedSuccess = true;
        }
      } catch (fsErr) {
        console.warn('[FitPulse Firebase] completeNonWeightTask Firestore notice:', fsErr.message);
      }
    }

    // 2. Try Server API
    try {
      const token = await this.getIdToken();
      const res = await fetch('/api/trainee/tasks/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ taskId, traineeId: uid })
      });
      if (res.ok) completedSuccess = true;
    } catch (sErr) {}

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const localList = JSON.parse(window.localStorage.getItem('fitpulse_pending_tasks') || '[]');
        const task = localList.find(t => t.id === taskId);
        if (task) {
          task.status = 'completed';
          task.completedAt = new Date().toISOString();
          window.localStorage.setItem('fitpulse_pending_tasks', JSON.stringify(localList));
          completedSuccess = true;
        }
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.completeTask === 'function') {
        const dbResult = dbInstance.completeTask({ taskId, traineeId: uid });
        if (dbResult) completedSuccess = true;
      }
    } catch (dErr) {}

    return { success: completedSuccess, taskId };
  },

  async getCoachPermissionScope(coachId, traineeId) {
    if (!coachId || !traineeId) return null;
    const candidateTraineeIds = Array.isArray(traineeId)
      ? traineeId
      : [traineeId];

    // 1. Try Firestore for explicit permissionScopes (never auto-grant without trainee consent)
    if (this.isConfigured && this.db) {
      for (const tId of candidateTraineeIds) {
        try {
          const snapshot = await this.db.collection('permissionScopes').doc(`${coachId}_${tId}`).get();
          if (snapshot.exists) {
            const scope = snapshot.data();
            if (scope && scope.status === 'active') {
              return { id: snapshot.id, ...scope };
            }
          }
        } catch (err) {}
      }
    }

    // 2. Try Server API
    for (const tId of candidateTraineeIds) {
      try {
        const token = await this.getIdToken();
        const res = await fetch(`/api/coach/permission-scope?coachId=${encodeURIComponent(coachId)}&traineeId=${encodeURIComponent(tId)}`, {
          headers: { ...(token ? { 'Authorization': `Bearer ${token}` } : {}) }
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.scope && data.scope.status === 'active') {
            return data.scope;
          }
        }
      } catch (sErr) {}
    }

    // 3. Try LocalStorage
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const scopes = JSON.parse(window.localStorage.getItem('fitpulse_permission_scopes') || '{}');
        for (const tId of candidateTraineeIds) {
          const localScope = scopes[`${coachId}_${tId}`];
          if (localScope && localScope.status === 'active') {
            return localScope;
          }
        }
      }
    } catch (lErr) {}

    // 4. Try Database
    try {
      const dbInstance = (typeof window !== 'undefined' && window.FitPulseDatabase) ? window.FitPulseDatabase : (typeof require !== 'undefined' ? require('./database.js') : null);
      if (dbInstance && typeof dbInstance.getPermissionScope === 'function') {
        for (const tId of candidateTraineeIds) {
          const dbScope = dbInstance.getPermissionScope({ coachId, traineeId: tId });
          if (dbScope && dbScope.status === 'active') {
            return dbScope;
          }
        }
      }
    } catch (dErr) {}

    return {
      coachId,
      traineeId: candidateTraineeIds[0] || traineeId,
      categories: {
        nutrition_logs: false,
        workout_history: false,
        body_metrics: false,
        sleep_logs: false,
        daily_reports: false
      },
      status: 'none'
    };
  },

  subscribeToCoachAccess(coachId, traineeId, onChange, onError) {
    if (!this.isConfigured || !this.db || this.currentUid() !== coachId) {
      throw new Error('אין הרשאה לעקוב אחר הרשאות המתאמן.');
    }
    const relationRef = this.db.collection('trainerships').doc(`${coachId}_${traineeId}`);
    const scopeRef = this.db.collection('permissionScopes').doc(`${coachId}_${traineeId}`);
    let relationUnsubscribe = null;
    let scopeUnsubscribe = null;
    let requestUnsubscribe = null;
    let relation = null;
    let scope = null;
    let permissionRequest = null;
    const publish = () => onChange({
      active: relation?.status === 'active',
      scope,
      request: permissionRequest
    });
    const clearScopeListeners = () => {
      if (scopeUnsubscribe) scopeUnsubscribe();
      if (requestUnsubscribe) requestUnsubscribe();
      scopeUnsubscribe = null;
      requestUnsubscribe = null;
      scope = null;
      permissionRequest = null;
    };
    relationUnsubscribe = relationRef.onSnapshot(snapshot => {
      relation = snapshot.exists ? snapshot.data() : null;
      if (relation?.status !== 'active') {
        clearScopeListeners();
        publish();
        return;
      }
      if (scopeUnsubscribe) return;
      scopeUnsubscribe = scopeRef.onSnapshot(scopeSnapshot => {
        scope = scopeSnapshot.exists ? scopeSnapshot.data() : null;
        if (requestUnsubscribe) requestUnsubscribe();
        requestUnsubscribe = null;
        permissionRequest = null;
        if (scope?.requestId) {
          requestUnsubscribe = this.db.collection('coachingPermissionRequests')
            .doc(scope.requestId)
            .onSnapshot(requestSnapshot => {
              permissionRequest = requestSnapshot.exists ? requestSnapshot.data() : null;
              publish();
            }, reqErr => {
              console.warn('[FitPulse Firebase] permissionRequest listener notice:', reqErr?.message || reqErr);
              publish();
            });
        } else {
          publish();
        }
      }, onError);
    }, onError);
    return () => {
      if (relationUnsubscribe) relationUnsubscribe();
      clearScopeListeners();
    };
  },

  async listMyTrainerships() {
    const uid = this.currentUid();
    if (!uid) return [];
    const byId = new Map();

    // 1. Load from Firestore
    if (this.isConfigured && this.db) {
      try {
        const [asTrainee, asTrainer] = await Promise.all([
          this.db.collection('trainerships').where('traineeId', '==', uid).get().catch(() => ({ docs: [] })),
          this.db.collection('trainerships').where('trainerId', '==', uid).get().catch(() => ({ docs: [] }))
        ]);
        asTrainee.docs.forEach(doc => byId.set(doc.id, { id: doc.id, ...doc.data() }));
        asTrainer.docs.forEach(doc => byId.set(doc.id, { id: doc.id, ...doc.data() }));
      } catch (err) {
        console.warn("[FitPulse Firebase] Could not load cloud trainerships:", err.message);
      }
    }

    // 2. Load from localStorage fallback
    try {
      const localTrainerships = JSON.parse(localStorage.getItem('fitpulse_trainerships') || '[]');
      localTrainerships.forEach(t => {
        if (t.traineeId === uid || t.trainerId === uid) {
          const tid = t.id || t.relationId || `${t.trainerId}_${t.traineeId}`;
          if (!byId.has(tid)) byId.set(tid, { id: tid, ...t });
        }
      });
    } catch (e) {}

    // 3. Load from database.js if present
    if (typeof window !== 'undefined' && window.FitPulseDatabase?.data?.trainerships) {
      try {
        window.FitPulseDatabase.data.trainerships.forEach(t => {
          if (t.traineeId === uid || t.trainerId === uid) {
            const tid = t.id || t.relationId || `${t.trainerId}_${t.traineeId}`;
            if (!byId.has(tid)) byId.set(tid, { id: tid, ...t });
          }
        });
      } catch (e) {}
    }

    return Array.from(byId.values());
  },

  async lookupTraineeByEmail(email) {
    if (!this.isConfigured || !this.db) return null;
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    try {
      const snap = await this.db.collection('trainees').where('email', '==', normalized).limit(1).get();
      if (!snap.empty) {
        const doc = snap.docs[0];
        const data = doc.data() || {};
        return {
          id: data.uid || data.traineeId || data.id || doc.id,
          name: data.name || data.fullName || 'מתאמן',
          email: data.email || normalized
        };
      }
    } catch (err) {
      console.warn("[FitPulse Firebase] lookupTraineeByEmail notice:", err.message);
    }
    return null;
  },

  async getPersonalFoodLogs(limitCount = 250) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return [];
    try {
      const snap = await this.db.collection('users').doc(uid).collection('foodLogs').limit(limitCount).get();
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (err) {
      console.warn('[FitPulse Firebase] getPersonalFoodLogs notice:', err.message);
      return [];
    }
  },

  async addWorkoutLog(workout) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid || !workout) return null;
    try {
      const ref = this.db.collection('workoutLogs').doc();
      const summaryPayload = {
        id: workout.id || ref.id,
        routineId: workout.routineId || null,
        name: String(workout.name || 'אימון').slice(0, 100),
        date: workout.date || null,
        time: workout.time || null,
        durationMinutes: Number(workout.durationMinutes) || 1,
        completedSets: Number(workout.completedSets) || 0,
        totalSets: Number(workout.totalSets) || 0,
        totalVolume: Number(workout.totalVolume) || 0,
        primaryMuscleSetCounts: workout.primaryMuscleSetCounts || {}
      };
      const payload = {
        workoutLogId: ref.id,
        userId: uid,
        templateId: String(workout.routineId || workout.templateId || 'custom').slice(0, 100),
        completedAt: firebase.firestore.Timestamp.now(),
        healthFeelingScore: Math.min(10, Math.max(1, Number(workout.healthFeelingScore) || 8)),
        perceivedExertionRpe: Math.min(10, Math.max(1, Number(workout.perceivedExertionRpe) || 7)),
        completionNotes: JSON.stringify(summaryPayload).slice(0, 2000)
      };
      await ref.set(payload);
      return { id: ref.id, ...payload };
    } catch (err) {
      console.warn('[FitPulse Firebase] addWorkoutLog notice:', err.message);
      return null;
    }
  },

  async getMyWorkoutLogs(limitCount = 100) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return [];
    try {
      const snap = await this.db.collection('workoutLogs').where('userId', '==', uid).limit(limitCount).get();
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (err) {
      console.warn('[FitPulse Firebase] getMyWorkoutLogs notice:', err.message);
      return [];
    }
  },

  async getMyDailyReports(limitCount = 30) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return [];
    try {
      const snap = await this.db.collection('dailyReports').where('traineeId', '==', uid).limit(limitCount).get();
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    } catch (err) {
      console.warn('[FitPulse Firebase] getMyDailyReports notice:', err.message);
      return [];
    }
  },

  async addBodyMetricWeight(weightKg) {
    const uid = this.currentUid();
    const w = Number(weightKg);
    if (!this.isConfigured || !this.db || !uid || !Number.isFinite(w) || w < 20 || w > 500) return null;
    try {
      const ref = this.db.collection('users').doc(uid).collection('bodyMetrics').doc();
      const payload = {
        userId: uid,
        measuredAt: firebase.firestore.Timestamp.now(),
        weightKg: w
      };
      await ref.set(payload);
      return { id: ref.id, ...payload };
    } catch (err) {
      console.warn('[FitPulse Firebase] addBodyMetricWeight notice:', err.message);
      return null;
    }
  },

  async getMyBodyMetrics(limitCount = 60) {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return [];
    try {
      const snap = await this.db.collection('users').doc(uid).collection('bodyMetrics').limit(limitCount).get();
      return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    } catch (err) {
      console.warn('[FitPulse Firebase] getMyBodyMetrics notice:', err.message);
      return [];
    }
  },

  async getMyActiveNutritionGoal() {
    const uid = this.currentUid();
    if (!this.isConfigured || !this.db || !uid) return null;
    try {
      const snap = await this.db.collection('nutritionGoals')
        .where('traineeId', '==', uid)
        .where('isActive', '==', true)
        .limit(5)
        .get();
      if (!snap.empty) return snap.docs[0].data();
      return null;
    } catch (err) {
      console.warn('[FitPulse Firebase] getMyActiveNutritionGoal notice:', err.message);
      return null;
    }
  }

};

// Global export
if (typeof window !== 'undefined') {
  window.FitPulseFirebase = FitPulseFirebase;
}

// API routing + auth for every /api/ call.
// - Relative '/api/...' calls go to the API base URL (Render in production,
//   same origin / localhost:3000 in local development).
// - The signed-in user's Firebase ID token is attached, because the API
//   requires it on every route except /api/health and GET /api/foods.
if (typeof window !== 'undefined' && typeof window.fetch === 'function' && !window.__fitpulseApiFetch) {
  window.__fitpulseApiFetch = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async function (input, init = {}) {
    const rawUrl = typeof input === 'string' ? input : (input && input.url) || '';
    let target = null;
    try {
      const base = FitPulseFirebase.resolveApiBaseUrl();
      const parsed = new URL(rawUrl, window.location.origin);
      const apiOrigin = base ? new URL(base, window.location.origin).origin : window.location.origin;
      if (parsed.pathname.startsWith('/api/') && (parsed.origin === window.location.origin || parsed.origin === apiOrigin)) {
        target = FitPulseFirebase.apiUrl(parsed.pathname + parsed.search);
      }
    } catch (e) { /* not a URL we handle */ }
    if (!target) return nativeFetch(input, init);

    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    if (!headers.has('Authorization')) {
      const token = await FitPulseFirebase.getIdToken().catch(() => null);
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    const options = { ...init, headers };
    if (input instanceof Request) {
      if (!options.method) options.method = input.method;
      if (options.body === undefined && !['GET', 'HEAD'].includes(String(options.method).toUpperCase())) {
        options.body = await input.clone().text();
      }
    }
    return nativeFetch(target, options);
  };
}
