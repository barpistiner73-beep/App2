const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./database');
const admin = require('firebase-admin');
const { makeHandler: makeFoodRouteHandler } = require('./api/foodRoutes');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'fitnessnutritionapp-ab381';
if (!admin.apps.length) {
  // Verifying ID tokens only needs the project id (Google's public keys are
  // fetched over HTTPS), so this works on Render without a service account.
  // Set FIREBASE_CHECK_REVOKED=true only if GOOGLE_APPLICATION_CREDENTIALS is configured.
  admin.initializeApp({ projectId: FIREBASE_PROJECT_ID });
}
const CHECK_REVOKED = String(process.env.FIREBASE_CHECK_REVOKED || '').toLowerCase() === 'true';

// Managers recognised by a verified email address (signature-checked token +
// email_verified). Matches the manager email in firestore.rules.
const MANAGER_EMAILS = new Set(
  String(process.env.MANAGER_EMAILS || 'liorworkout7@gmail.com')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
);

// CORS: only the Firebase Hosting site and local development may call the API.
const ALLOWED_ORIGINS = new Set([
  'https://fitnessnutritionapp-ab381.web.app',
  'https://fitnessnutritionapp-ab381.firebaseapp.com',
  ...String(process.env.CORS_EXTRA_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean)
]);
const LOCAL_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

function isAllowedOrigin(origin) {
  return Boolean(origin) && (ALLOWED_ORIGINS.has(origin) || LOCAL_ORIGIN_RE.test(origin));
}

function corsHeaders(req) {
  const origin = req && req.headers ? req.headers.origin : undefined;
  if (!isAllowedOrigin(origin)) return { 'Vary': 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin'
  };
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    ...corsHeaders(res.req)
  });
  res.end(JSON.stringify(data));
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) { // 5MB limit
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

// Background task: Auto-close past open daily reports every 10 minutes
const autoCloseInterval = setInterval(() => {
  try {
    db.autoClosePastReports();
  } catch (err) {
    console.error('[Server] Auto-close background error:', err.message);
  }
}, 10 * 60 * 1000);
if (typeof autoCloseInterval.unref === 'function') autoCloseInterval.unref();

// Firebase ID token verification.
// verifyIdToken checks the RS256 signature against Google's public keys, plus
// exp, iat, aud, iss and sub. checkRevoked=true also rejects tokens of users
// who were disabled or signed out everywhere (costs one Auth lookup per call).
async function verifyAuthToken(req) {
  const authHeader = req.headers['authorization'] || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  try {
    const decoded = await admin.auth().verifyIdToken(token, CHECK_REVOKED);
    return {
      uid: decoded.uid,
      email: decoded.email || null,
      emailVerified: decoded.email_verified === true,
      name: decoded.name || null,
      claims: decoded,
      // Raw token: the food routes forward it to the Firestore REST API so that
      // firestore.rules are evaluated as this user (see api/firestoreRest.js).
      token
    };
  } catch (err) {
    console.warn('[Server Auth] Token rejected:', err.code || err.message);
    return null;
  }
}

function findUserByUid(uid) {
  const users = Array.isArray(db.data.users) ? db.data.users : [];
  return users.find(u => u.id === uid || u.userId === uid) || null;
}

// Builds the caller's identity from a verified token. Role comes only from a
// custom claim (set with the Admin SDK) or from the server's own user record,
// never from the request body or from unsigned token fields.
async function getAuthContext(req) {
  const auth = await verifyAuthToken(req);
  if (!auth) return null;
  const profile = findUserByUid(auth.uid);
  const status = String(profile?.status || '').toLowerCase();
  const blocked = ['suspended', 'rejected', 'disabled'].includes(status);
  const profileRole = String(profile?.role || '').toLowerCase();
  const isManager = !blocked && (
    (auth.emailVerified && auth.email && MANAGER_EMAILS.has(String(auth.email).toLowerCase())) ||
    auth.claims.admin === true ||
    auth.claims.role === 'manager' ||
    (['manager', 'admin'].includes(profileRole) && status === 'active')
  );
  const isCoach = !blocked && (isManager || (db.isVerifiedActiveCoach({ ...profile, isPublicVisible: true, isDiscoverable: true }) === true));
  return {
    uid: auth.uid,
    email: auth.email,
    name: auth.name || profile?.name || null,
    profile,
    blocked,
    isManager,
    isCoach,
    idToken: auth.token,
    // Legacy demo records map a login to a client_N trainee id.
    ownTraineeIds: [auth.uid, profile?.traineeId].filter(Boolean)
  };
}

function hasActiveTrainership(coachId, traineeId) {
  const list = Array.isArray(db.data.trainerships) ? db.data.trainerships : [];
  return list.some(t => t.trainerId === coachId && t.traineeId === traineeId && t.status === 'active');
}

function isSelf(ctx, traineeId) {
  return Boolean(ctx && traineeId && ctx.ownTraineeIds.includes(traineeId));
}

// Trainee themselves, a manager, or a coach with an active trainership.
function canAccessTrainee(ctx, traineeId) {
  if (!ctx || !traineeId) return false;
  return isSelf(ctx, traineeId) || ctx.isManager || (ctx.isCoach && hasActiveTrainership(ctx.uid, traineeId));
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function requireUser(req) {
  const ctx = await getAuthContext(req);
  if (!ctx) throw new HttpError(401, 'Authentication required');
  if (ctx.blocked) throw new HttpError(403, 'Account is not active');
  return ctx;
}
async function requireCoach(req) {
  const ctx = await requireUser(req);
  if (!ctx.isCoach) throw new HttpError(403, 'Coach account required');
  return ctx;
}
async function requireManager(req) {
  const ctx = await requireUser(req);
  if (!ctx.isManager) throw new HttpError(403, 'Manager account required');
  return ctx;
}
function assertTraineeAccess(ctx, traineeId) {
  if (!canAccessTrainee(ctx, traineeId)) throw new HttpError(403, 'No access to this trainee');
}
function assertParty(ctx, coachId, traineeId) {
  if (ctx.isManager) return;
  if (ctx.uid === coachId || isSelf(ctx, traineeId)) return;
  throw new HttpError(403, 'Not a party to this relationship');
}

// Barcode lookup, personal food library and admin food approval (api/foodRoutes.js).
const handleFoodRoutes = makeFoodRouteHandler({ HttpError, sendJson, parseJsonBody, requireUser, requireManager });

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, 'http://localhost');
  const query = parsedUrl.searchParams;
  const pathname = parsedUrl.pathname;
  const method = req.method;

  // Handle CORS preflight
  if (method === 'OPTIONS') {
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Vary': 'Origin' });
      res.end('CORS origin not allowed');
      return;
    }
    res.writeHead(204, corsHeaders(req));
    res.end();
    return;
  }

  // --- API Routes ---
  if (pathname.startsWith('/api/')) {
    try {
      // GET /api/health (Cloud Run / Hosting health check)
      if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, {
          success: true,
          status: 'ok',
          service: 'fitpulse-api',
          port: PORT,
          timestamp: new Date().toISOString()
        });
      }

      if (await handleFoodRoutes(req, res, pathname, method, query)) return;

      // GET /api/coaches (Discoverable coaches with role === 'coach' or isTrainer === true)
      if (pathname === '/api/coaches' && method === 'GET') {
        await requireUser(req);
        const searchQuery = (query.get('query') || query.get('search') || '').trim();
        const coaches = db.getDiscoverableCoaches(searchQuery);
        return sendJson(res, 200, { success: true, count: coaches.length, coaches });
      }

      // POST /api/coach/visibility (Toggle coach public discoverability)
      if (pathname === '/api/coach/visibility' && method === 'POST') {
        const ctx = await requireCoach(req);
        const body = await parseJsonBody(req);
        const coachId = ctx.uid;
        const isPublicVisible = body.isPublicVisible !== undefined ? body.isPublicVisible : body.isDiscoverable;
        if (!coachId) {
          return sendJson(res, 400, { success: false, error: 'מזהה מאמן נדרש.' });
        }
        try {
          const updated = db.setCoachVisibility(coachId, isPublicVisible);
          return sendJson(res, 200, { success: true, isPublicVisible: updated.isPublicVisible });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // POST /api/coach/request-connection or /api/connection-requests (Submit connection request)
      if ((pathname === '/api/coach/request-connection' || pathname === '/api/connection-requests') && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireUser(req);
        const traineeId = ctx.uid;
        const coachId = body.coachId;

        if (!traineeId || !coachId) {
          return sendJson(res, 400, { success: false, error: 'יש לציין מזהה מתאמן ומאמן.' });
        }
        if (traineeId === coachId) {
          return sendJson(res, 400, { success: false, error: 'לא ניתן לשלוח בקשת חיבור לעצמך.' });
        }

        try {
          const reqDoc = db.createCoachingRequest({
            traineeId,
            coachId,
            traineeDisplayName: body.traineeDisplayName || ctx.name || 'מתאמן',
            coachDisplayName: body.coachDisplayName || 'מאמן',
            initiatedBy: 'trainee'
          });
          return sendJson(res, 201, { success: true, request: reqDoc, message: 'בקשת החיבור נשלחה בהצלחה וממתינה לאישור המאמן.' });
        } catch (cErr) {
          return sendJson(res, 400, { success: false, error: cErr.message });
        }
      }

      // GET /api/coach/connection-requests or /api/connection-requests (View connection requests)
      if ((pathname === '/api/coach/connection-requests' || pathname === '/api/connection-requests') && method === 'GET') {
        const ctx = await requireUser(req);
        let traineeId = query.get('traineeId');
        let coachId = query.get('coachId');
        if (!traineeId && !coachId) {
          if (ctx.isCoach) coachId = ctx.uid;
          else traineeId = ctx.uid;
        }
        if (!ctx.isManager && coachId !== ctx.uid && !isSelf(ctx, traineeId)) {
          throw new HttpError(403, 'You can only list your own requests');
        }
        const requests = db.getCoachingRequests({ traineeId, coachId });
        return sendJson(res, 200, { success: true, count: requests.length, requests });
      }

      // POST /api/coach/respond-connection or /api/connection-requests/respond (Approve/Reject connection request)
      if ((pathname === '/api/coach/respond-connection' || pathname === '/api/connection-requests/respond') && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireUser(req);
        const responderId = ctx.uid;
        const { requestId, coachId, traineeId, accept } = body;
        const existing = (db.data.coachingRequests || []).find(r =>
          r.id === requestId || r.requestId === requestId || (r.traineeId === traineeId && r.coachId === coachId));
        if (!existing) throw new HttpError(404, 'Request not found');
        const expectedResponder = (existing.initiatedBy || 'trainee') === 'coach' ? existing.traineeId : existing.coachId;
        if (!ctx.isManager && responderId !== expectedResponder) {
          throw new HttpError(403, 'Only the other side of the request can respond');
        }

        try {
          const result = db.respondToCoachingRequest({
            requestId,
            coachId,
            traineeId,
            accept: Boolean(accept),
            responderId
          });
          return sendJson(res, 200, { success: true, ...result });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // POST /api/coach/request-permissions or /api/permission-requests
      if ((pathname === '/api/coach/request-permissions' || pathname === '/api/permission-requests') && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireCoach(req);
        const coachId = ctx.uid;
        const { traineeId, requestedCategories, coachDisplayName, traineeEmail } = body;
        if (!coachId || !traineeId) {
          return sendJson(res, 400, { success: false, error: 'coachId and traineeId are required' });
        }
        try {
          const reqDoc = db.createPermissionRequest({ coachId, traineeId, requestedCategories, coachDisplayName, traineeEmail });
          return sendJson(res, 201, { success: true, request: reqDoc, message: 'בקשת ההרשאה נשלחה בהצלחה למתאמן.' });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // GET /api/trainee/tasks
      if (pathname === '/api/trainee/tasks' && method === 'GET') {
        const ctx = await requireUser(req);
        const traineeId = query.get('traineeId') || ctx.uid;
        assertTraineeAccess(ctx, traineeId);
        const tasks = db.getPendingTasks({ traineeId });
        return sendJson(res, 200, { success: true, tasks });
      }

      // POST /api/coach/tasks
      if (pathname === '/api/coach/tasks' && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireCoach(req);
        const coachId = ctx.uid;
        const { traineeId, type, title } = body;
        assertTraineeAccess(ctx, traineeId);
        try {
          const task = db.createCoachTask({ coachId, traineeId, type, title });
          return sendJson(res, 201, { success: true, task });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // POST /api/trainee/tasks/complete
      if (pathname === '/api/trainee/tasks/complete' && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireUser(req);
        const traineeId = body.traineeId && isSelf(ctx, body.traineeId) ? body.traineeId : ctx.uid;
        const { taskId } = body;
        const completed = db.completeTask({ taskId, traineeId });
        return sendJson(res, 200, { success: Boolean(completed), task: completed });
      }

      // GET /api/coach/permission-requests or /api/permission-requests
      if ((pathname === '/api/coach/permission-requests' || pathname === '/api/permission-requests') && method === 'GET') {
        const ctx = await requireUser(req);
        let traineeId = query.get('traineeId');
        let coachId = query.get('coachId');
        if (!traineeId && !coachId) {
          if (ctx.isCoach) coachId = ctx.uid;
          else traineeId = ctx.uid;
        }
        if (!ctx.isManager && coachId !== ctx.uid && !isSelf(ctx, traineeId)) {
          throw new HttpError(403, 'You can only list your own requests');
        }
        const requests = db.getPermissionRequests({ coachId, traineeId });
        return sendJson(res, 200, { success: true, count: requests.length, requests });
      }

      // POST /api/trainee/respond-permissions or /api/permission-requests/respond
      if ((pathname === '/api/trainee/respond-permissions' || pathname === '/api/permission-requests/respond') && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireUser(req);
        const responderId = ctx.uid;
        const { requestId, coachId, categoryDecisions, grantedCategories } = body;
        // Only the trainee grants access to their own data.
        const traineeId = body.traineeId && isSelf(ctx, body.traineeId) ? body.traineeId : ctx.uid;
        const pending = (db.data.coachingPermissionRequests || []).find(r =>
          r.id === requestId || r.requestId === requestId || (r.coachId === coachId && r.traineeId === traineeId));
        if (!pending || !isSelf(ctx, pending.traineeId)) {
          throw new HttpError(403, 'Only the trainee can answer this permission request');
        }
        try {
          const result = db.respondToPermissionRequest({
            requestId,
            coachId,
            traineeId,
            categoryDecisions: categoryDecisions || grantedCategories,
            responderId
          });
          return sendJson(res, 200, { success: true, ...result });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // GET /api/coach/permission-scope
      if (pathname === '/api/coach/permission-scope' && method === 'GET') {
        const ctx = await requireUser(req);
        const coachId = query.get('coachId');
        const traineeId = query.get('traineeId');
        assertParty(ctx, coachId, traineeId);
        const scope = db.getPermissionScope({ coachId, traineeId });
        return sendJson(res, 200, { success: true, scope });
      }

      // GET /api/coach/nutrition-goal
      if (pathname === '/api/coach/nutrition-goal' && method === 'GET') {
        const ctx = await requireUser(req);
        const coachId = query.get('coachId') || ctx.uid;
        const traineeId = query.get('traineeId') || ctx.uid;
        assertParty(ctx, coachId, traineeId);
        const goal = db.getNutritionGoal({ coachId, traineeId });
        return sendJson(res, 200, { success: true, goal });
      }

      // POST /api/coach/nutrition-goal
      if (pathname === '/api/coach/nutrition-goal' && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireCoach(req);
        const coachId = ctx.uid;
        const { traineeId, targets } = body;
        assertTraineeAccess(ctx, traineeId);
        try {
          const goal = db.saveNutritionGoal({ coachId, traineeId, targets: targets || body });
          return sendJson(res, 200, { success: true, goal });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }

      // GET /api/coach/weekly-plan
      if (pathname === '/api/coach/weekly-plan' && method === 'GET') {
        const ctx = await requireUser(req);
        const coachId = query.get('coachId') || ctx.uid;
        const traineeId = query.get('traineeId') || ctx.uid;
        assertParty(ctx, coachId, traineeId);
        const plans = db.getWeeklyPlan({ coachId, traineeId });
        return sendJson(res, 200, { success: true, plans });
      }

      // POST /api/coach/weekly-plan
      if (pathname === '/api/coach/weekly-plan' && method === 'POST') {
        const body = await parseJsonBody(req);
        const ctx = await requireCoach(req);
        const coachId = ctx.uid;
        const { traineeId, plan } = body;
        assertTraineeAccess(ctx, traineeId);
        try {
          const savedPlan = db.saveWeeklyPlan({ coachId, traineeId, plan: plan || body });
          return sendJson(res, 200, { success: true, plan: savedPlan });
        } catch (err) {
          return sendJson(res, 400, { success: false, error: err.message });
        }
      }
      // GET /api/trainees
      if (pathname === '/api/trainees' && method === 'GET') {
        const ctx = await requireCoach(req);
        const trainees = db.getTrainees().filter(t => ctx.isManager || hasActiveTrainership(ctx.uid, t.id));
        return sendJson(res, 200, { success: true, trainees });
      }

      // POST /api/trainees/create (Coach registers a new trainee)
      if (pathname === '/api/trainees/create' && method === 'POST') {
        await requireCoach(req);
        const body = await parseJsonBody(req);
        if (!body.name) {
          return sendJson(res, 400, { success: false, error: 'Trainee name is required' });
        }
        const created = db.createTrainee(body);
        return sendJson(res, 201, { success: true, trainee: created });
      }

      // --- User & Pending Approval API Routes ---
      // GET /api/users/pending (Fetch all pending trainer & trainee approvals)
      if (pathname === '/api/users/pending' && method === 'GET') {
        await requireManager(req);
        const pendingUsers = db.getPendingApprovals();
        return sendJson(res, 200, { success: true, count: pendingUsers.length, pendingUsers });
      }

      // GET /api/users/status?userId=...&email=... (User checking approval status)
      if (pathname === '/api/users/status' && method === 'GET') {
        const ctx = await requireUser(req);
        const identifier = query.get('userId') || query.get('email') || ctx.uid;
        const isOwn = identifier === ctx.uid || (ctx.email && identifier.toLowerCase() === ctx.email.toLowerCase());
        if (!isOwn && !ctx.isManager) {
          throw new HttpError(403, 'You can only check your own status');
        }
        const user = db.getUserByIdOrEmail(identifier);
        return sendJson(res, 200, { success: true, user });
      }

      // POST /api/users/register (Submit registration for manager approval)
      if (pathname === '/api/users/register' && method === 'POST') {
        const ctx = await requireUser(req);
        const body = await parseJsonBody(req);
        if (!ctx.email) {
          return sendJson(res, 400, { success: false, error: 'Account has no email address' });
        }
        // Identity comes from the verified token, so nobody can register over
        // someone else's record by sending their id or email.
        const user = db.registerUser({ ...body, id: ctx.uid, userId: ctx.uid, email: ctx.email });
        return sendJson(res, 201, { success: true, user });
      }

      // POST /api/users/approve (Manager approves trainer or trainee)
      if (pathname === '/api/users/approve' && method === 'POST') {
        const ctx = await requireManager(req);
        const body = await parseJsonBody(req);
        if (!body.userId) {
          return sendJson(res, 400, { success: false, error: 'userId is required' });
        }
        const approved = db.approveUser(body.userId, ctx.uid);
        return sendJson(res, 200, { success: true, user: approved });
      }

      // POST /api/users/reject (Manager rejects user)
      if (pathname === '/api/users/reject' && method === 'POST') {
        const ctx = await requireManager(req);
        const body = await parseJsonBody(req);
        if (!body.userId) {
          return sendJson(res, 400, { success: false, error: 'userId is required' });
        }
        const rejected = db.rejectUser(body.userId, body.reason);
        return sendJson(res, 200, { success: true, user: rejected });
      }

      // POST /api/users/status (Manager updates user status e.g. cancel rejection, suspend, active)
      if (pathname === '/api/users/status' && method === 'POST') {
        const ctx = await requireManager(req);
        const body = await parseJsonBody(req);
        if (!body.userId || !body.status) {
          return sendJson(res, 400, { success: false, error: 'userId and status are required' });
        }
        const updated = db.setUserStatus(body.userId, body.status, ctx.uid);
        return sendJson(res, 200, { success: true, user: updated });
      }

      // POST /api/users/role (Manager updates user role e.g. trainee <-> coach)
      if (pathname === '/api/users/role' && method === 'POST') {
        const ctx = await requireManager(req);
        const body = await parseJsonBody(req);
        if (!body.userId || !body.role) {
          return sendJson(res, 400, { success: false, error: 'userId and role are required' });
        }
        const updated = db.setUserRole(body.userId, body.role, ctx.uid);
        return sendJson(res, 200, { success: true, user: updated });
      }

      // GET /api/users (Manager user directory)
      if (pathname === '/api/users' && method === 'GET') {
        await requireManager(req);
        const role = query.get('role') || null;
        const status = query.get('status') || null;
        const users = db.getUsers({ role, status });
        return sendJson(res, 200, { success: true, users });
      }

      // GET /api/system/status (App Manager system & Firebase monitor)
      if (pathname === '/api/system/status' && method === 'GET') {
        await requireManager(req);
        const trainees = db.getTrainees();
        const reportsCount = Object.keys(db.data.dailyReports || {}).length;
        const auditLogs = db.getAuditLogs(30);
        return sendJson(res, 200, {
          success: true,
          system: {
            status: 'online',
            environment: 'production',
            uptimeSeconds: Math.round(process.uptime()),
            nodeVersion: process.version,
            serverPort: PORT
          },
          firebase: {
            projectId: 'fitnessnutritionapp-ab381',
            region: 'me-west1 (Tel Aviv)',
            firestoreStatus: 'connected',
            authStatus: 'active',
            authProviders: ['emailPassword', 'googleSignIn'],
            hostingUrl: 'https://fitnessnutritionapp-ab381.web.app'
          },
          database: {
            traineesCount: trainees.length,
            totalReportsLogged: reportsCount,
            storageType: 'per-trainee-folders',
            storagePath: 'data/trainees/'
          },
          auditLogs
        });
      }

      // POST /api/system/log (Client logs an activity)
      if (pathname === '/api/system/log' && method === 'POST') {
        const ctx = await requireUser(req);
        const body = await parseJsonBody(req);
        const log = db.logActivity(body.type || 'INFO', body.description || '', { ...(body.meta || {}), actorUid: ctx.uid });
        return sendJson(res, 200, { success: true, log });
      }

      // GET /api/reports?traineeId=...&days=14&startDate=...&endDate=...
      if (pathname === '/api/reports' && method === 'GET') {
        const ctx = await requireUser(req);
        const traineeId = query.get('traineeId') || ctx.uid;
        assertTraineeAccess(ctx, traineeId);
        const days = query.get('days') ? parseInt(query.get('days'), 10) : 14;
        const startDate = query.get('startDate') || null;
        const endDate = query.get('endDate') || null;

        const reports = db.getReports(traineeId, { days, startDate, endDate });
        return sendJson(res, 200, { success: true, traineeId, count: reports.length, reports });
      }

      // GET /api/reports/monthly?traineeId=...&month=YYYY-MM
      if (pathname === '/api/reports/monthly' && method === 'GET') {
        const ctx = await requireUser(req);
        const traineeId = query.get('traineeId') || ctx.uid;
        assertTraineeAccess(ctx, traineeId);
        const month = query.get('month') || new Date().toISOString().substring(0, 7);
        const monthData = db.getMonthlyReports(traineeId, month);
        return sendJson(res, 200, { success: true, ...monthData });
      }

      // GET /api/trainees/:traineeId/stats
      const statsMatch = pathname.match(/^\/api\/trainees\/([a-zA-Z0-9_\-]+)\/stats$/);
      if (statsMatch && method === 'GET') {
        const traineeId = statsMatch[1];
        assertTraineeAccess(await requireUser(req), traineeId);
        const stats = db.getTraineeStats(traineeId);
        if (!stats) {
          return sendJson(res, 404, { success: false, error: 'Stats not found for trainee' });
        }
        return sendJson(res, 200, { success: true, stats });
      }

      // GET /api/reports/:traineeId/:date
      const reportMatch = pathname.match(/^\/api\/reports\/([a-zA-Z0-9_\-]+)\/([0-9]{4}-[0-9]{2}-[0-9]{2})$/);
      if (reportMatch && method === 'GET') {
        const traineeId = reportMatch[1];
        assertTraineeAccess(await requireUser(req), traineeId);
        const date = reportMatch[2];
        const report = db.getReport(traineeId, date);
        if (!report) {
          return sendJson(res, 404, { success: false, error: 'Report not found' });
        }
        return sendJson(res, 200, { success: true, report });
      }

      // POST /api/reports/save (Auto-save / draft update)
      if (pathname === '/api/reports/save' && method === 'POST') {
        const body = await parseJsonBody(req);
        const traineeId = body?.traineeId || body?.userId || body?.report?.traineeId;
        const date = body?.date || body?.report?.date;
        if (!traineeId || !date) {
          return sendJson(res, 400, { success: false, error: 'Missing traineeId or date' });
        }
        // Only the trainee writes their own daily report.
        if (!isSelf(await requireUser(req), traineeId)) {
          throw new HttpError(403, 'You can only edit your own reports');
        }
        const reportData = body.report || body;
        reportData.traineeId = traineeId;
        reportData.date = date;
        const saved = db.saveReport(reportData);
        return sendJson(res, 200, { success: true, report: saved });
      }

      // POST /api/reports/finalize (Manual end-of-day submit)
      if (pathname === '/api/reports/finalize' && method === 'POST') {
        const body = await parseJsonBody(req);
        const traineeId = body?.traineeId || body?.userId || body?.report?.traineeId;
        const date = body?.date || body?.report?.date;
        if (!traineeId || !date) {
          return sendJson(res, 400, { success: false, error: 'Missing traineeId or date' });
        }
        // Only the trainee writes their own daily report.
        if (!isSelf(await requireUser(req), traineeId)) {
          throw new HttpError(403, 'You can only edit your own reports');
        }
        const reportData = body.report || body;
        const finalized = db.finalizeReport(traineeId, date, reportData);
        return sendJson(res, 200, { success: true, report: finalized });
      }

      // POST /api/reports/feedback (Coach feedback)
      if (pathname === '/api/reports/feedback' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body.traineeId || !body.date) {
          return sendJson(res, 400, { success: false, error: 'Missing traineeId or date' });
        }
        const ctx = await requireCoach(req);
        assertTraineeAccess(ctx, body.traineeId);
        const updated = db.addCoachFeedback(body.traineeId, body.date, body);
        return sendJson(res, 200, { success: true, report: updated });
      }

      // POST /api/auto-close
      if (pathname === '/api/auto-close' && method === 'POST') {
        await requireManager(req);
        db.autoClosePastReports();
        return sendJson(res, 200, { success: true, message: 'Past reports auto-closed successfully' });
      }

      // --- Israeli Culinary & Food Database Endpoints ---
      // GET /api/foods?query=...&category=...
      if (pathname === '/api/foods' && method === 'GET') {
        const searchQuery = (query.get('query') || '').trim().toLowerCase();
        const category = query.get('category') || 'all';
        const catalogPath = path.join(__dirname, 'data', 'israeli_culinary_database', 'foods_catalog.json');
        let foodsList = [];
        try {
          if (fs.existsSync(catalogPath)) {
            foodsList = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
          }
        } catch (e) {
          console.error('[Server Foods API] Error loading catalog:', e.message);
        }

        const filtered = foodsList.filter(food => {
          const catMatches = category === 'all' || food.category === category;
          if (!catMatches) return false;
          if (!searchQuery) return true;
          const searchable = [food.name, food.nameEn, food.brand, food.categoryName, ...(food.dietaryTags || [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return searchable.includes(searchQuery);
        });

        return sendJson(res, 200, { success: true, count: filtered.length, totalCatalog: foodsList.length, foods: filtered });
      }

      // POST /api/foods (Add new food item)
      // Only managers write the central catalog (same rule as Firestore foods/).
      if (pathname === '/api/foods' && method === 'POST') {
        const ctx = await requireManager(req);
        const body = await parseJsonBody(req);
        if (!body.name || body.calories === undefined) {
          return sendJson(res, 400, { success: false, error: 'Food name and calories are required' });
        }
        const catalogPath = path.join(__dirname, 'data', 'israeli_culinary_database', 'foods_catalog.json');
        let foodsList = [];
        try {
          if (fs.existsSync(catalogPath)) {
            foodsList = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
          }
        } catch (e) {}

        const newFood = {
          id: body.id || `il_custom_${Date.now()}`,
          name: body.name,
          nameEn: body.nameEn || '',
          brand: body.brand || '',
          category: body.category || 'supermarket_staples',
          categoryName: body.categoryName || '',
          unitName: body.unitName || '100 גרם',
          defaultGrams: Number(body.defaultGrams || 100),
          calories: Number(body.calories || 0),
          protein: Number(body.protein || 0),
          carbs: Number(body.carbs || 0),
          fat: Number(body.fat || 0),
          fiber: Number(body.fiber || 0),
          sodium: Number(body.sodium || 0),
          sugar: Number(body.sugar || 0),
          dietaryTags: Array.isArray(body.dietaryTags) ? body.dietaryTags : (body.tags || []),
          locationType: body.locationType || '',
          region: body.region || '',
          address: body.address || '',
          verified: Boolean(body.verified),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        const existingIdx = foodsList.findIndex(f => f.id === newFood.id);
        if (existingIdx >= 0) foodsList[existingIdx] = newFood;
        else foodsList.unshift(newFood);

        fs.writeFileSync(catalogPath, JSON.stringify(foodsList, null, 2), 'utf8');
        return sendJson(res, 201, { success: true, food: newFood });
      }

      return sendJson(res, 404, { success: false, error: 'API endpoint not found' });
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { success: false, error: err.message });
      }
      console.error('[Server API Error]', err);
      return sendJson(res, 500, { success: false, error: 'Internal server error' });
    }
  }

  // --- Static File Serving (Strictly public/ only, private .json & source files blocked) ---
  let reqPath = pathname;
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 Bad Request');
    return;
  }
  if (reqPath === '/' || reqPath === '') {
    reqPath = '/index.html';
  }

  const normalizedPosix = reqPath.replace(/\\/g, '/');
  const blockedPrivatePaths = [
    '/server.js',
    '/database.js',
    '/organize-trainees-data.js',
    '/package.json',
    '/package-lock.json',
    '/firebase.json',
    '/firestore.rules',
    '/firestore.indexes.json',
    '/skills-lock.json',
    '/run-server.bat'
  ];
  const lowerPosix = normalizedPosix.toLowerCase();
  const hasDotSegment = lowerPosix.split('/').some(seg => seg.startsWith('.') && seg.length > 1);
  const isBlockedJson = lowerPosix.endsWith('.json') && lowerPosix !== '/manifest.json';
  const isBlockedDir = lowerPosix.startsWith('/data/trainees/') ||
    lowerPosix === '/data/fitpulse_db.json' ||
    lowerPosix.startsWith('/test/') ||
    lowerPosix.startsWith('/backend/') ||
    lowerPosix.startsWith('/scripts/');

  if (hasDotSegment || blockedPrivatePaths.includes(lowerPosix) || isBlockedJson || isBlockedDir) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  const safeSuffix = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '').replace(/^[\/\\]+/, '');
  const resolvedPublic = path.resolve(PUBLIC_DIR);
  const filePath = path.resolve(resolvedPublic, safeSuffix);

  if (filePath !== resolvedPublic && !filePath.startsWith(resolvedPublic + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = lowerPosix === '/manifest.json'
      ? 'application/manifest+json; charset=utf-8'
      : (MIME_TYPES[ext] || 'application/octet-stream');

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });

    const readStream = fs.createReadStream(filePath);
    readStream.pipe(res);
  });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`FitPulse server with Daily Reports API running at http://${HOST}:${PORT}`);
  });
}

module.exports = { server, PUBLIC_DIR };
