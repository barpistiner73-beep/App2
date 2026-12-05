/**
 * Barcode lookup, personal food library and admin food-approval routes.
 *
 *   GET  /api/foods/barcode/:code            signed-in user   catalog -> personal -> Open Food Facts -> USDA
 *   GET  /api/foods/personal                 signed-in user   own users/{uid}/personalFoods
 *   POST /api/foods/personal                 signed-in user   save to personalFoods (+ pending foodRequests)
 *   GET  /api/food-requests/mine             signed-in user   own requests and their status
 *   GET  /api/food-requests?status=pending   manager          review queue
 *   POST /api/food-requests/:id/approve      manager          writes foods/{barcode}, marks request approved
 *   POST /api/food-requests/:id/reject       manager          marks request rejected (personal copy is kept)
 *   POST /api/food-requests/:id/resubmit     requester        edits a rejected request and sends it back to pending
 *
 * Firestore access uses the caller's own ID token (see api/firestoreRest.js), so
 * firestore.rules enforce the same permissions a second time.
 */
const crypto = require('crypto');
const { FirestoreRest, FirestoreRestError, SERVER_TIME } = require('./firestoreRest');
const { lookupExternal } = require('./externalFoods');
const { normalizeBarcode, validateFoodRecord, perServing } = require('../src/foodRecord');

const REQUEST_STATUSES = ['pending', 'approved', 'rejected'];
const MAX_RESUBMITS = 5;
const LOOKUPS_PER_MINUTE = Number(process.env.BARCODE_LOOKUPS_PER_MINUTE) || 30;

// Simple per-user limiter for external lookups (protects the free API quotas).
const lookupHits = new Map();
function allowLookup(uid) {
  const now = Date.now();
  const recent = (lookupHits.get(uid) || []).filter(t => now - t < 60000);
  if (recent.length >= LOOKUPS_PER_MINUTE) { lookupHits.set(uid, recent); return false; }
  recent.push(now);
  lookupHits.set(uid, recent);
  if (lookupHits.size > 5000) lookupHits.delete(lookupHits.keys().next().value);
  return true;
}

function withPerServing(food) {
  return food ? { ...food, perServing: perServing(food) } : food;
}

function docOut(doc) {
  return doc ? { id: doc.id, ...doc.data } : null;
}

/** Converts a catalog document (approved, legacy crowdsourced or flat catalog) to the record shape. */
function catalogDocToRecord(doc, gtin) {
  const data = doc.data || {};
  const checked = validateFoodRecord({ ...data, barcode: data.barcode && /^\d+$/.test(String(data.barcode)) ? data.barcode : gtin });
  const base = checked.ok ? checked.food : { ...data, barcode: gtin };
  return { id: doc.id, ...base, verified: data.verified !== false, status: data.status || 'approved' };
}

function makeHandler({ HttpError, sendJson, parseJsonBody, requireUser, requireManager, fetchImpl }) {
  function fs(ctx) {
    if (!ctx.idToken) throw new HttpError(401, 'Authentication required');
    return new FirestoreRest(ctx.idToken, { fetchImpl });
  }

  function mapFirestoreError(err) {
    if (!(err instanceof FirestoreRestError)) return err;
    if (err.status === 403) {
      console.warn('[FoodRoutes] Firestore denied:', err.message.slice(0, 500));
      return new HttpError(403, 'Firestore rules denied this operation');
    }
    if (err.status === 409 || err.code === 'ALREADY_EXISTS' || err.code === 'FAILED_PRECONDITION' || err.code === 'ABORTED') {
      return new HttpError(409, 'The data changed in the meantime. Refresh and try again.');
    }
    if (err.status === 503) return new HttpError(503, 'Firestore is temporarily unavailable');
    console.error('[FoodRoutes] Firestore error', err.status, err.code, err.message);
    return new HttpError(502, 'Firestore request failed');
  }

  async function run(fn) {
    try { return await fn(); } catch (err) { throw mapFirestoreError(err); }
  }

  // --- GET /api/foods/barcode/:code ---------------------------------------
  async function barcodeLookup(req, res, code, query) {
    const ctx = await requireUser(req);
    const bc = normalizeBarcode(code);
    if (!bc.ok) return sendJson(res, 400, { success: false, error: bc.error, code: 'invalid_barcode' });
    const db = fs(ctx);

    // Steps 1 + 2 in one round trip: central catalog, then the user's own library.
    const catalogPaths = bc.candidates.map(c => `foods/${c}`);
    const personalPaths = bc.candidates.map(c => `users/${ctx.uid}/personalFoods/${c}`);
    const docs = await run(() => db.getMany([...catalogPaths, ...personalPaths]));
    const catalogDoc = catalogPaths.map(p => docs.get(p)).find(Boolean);
    if (catalogDoc) {
      return sendJson(res, 200, { success: true, barcode: bc.gtin, status: 'catalog', source: 'catalog', food: withPerServing(catalogDocToRecord(catalogDoc, bc.gtin)) });
    }
    const personalDoc = personalPaths.map(p => docs.get(p)).find(Boolean);
    if (personalDoc) {
      return sendJson(res, 200, { success: true, barcode: bc.gtin, status: 'personal', source: 'personal', food: withPerServing(docOut(personalDoc)) });
    }

    // Step 3: free external databases (server side).
    if (query.get('external') === '0') {
      return sendJson(res, 200, { success: true, barcode: bc.gtin, status: 'not_found', manualEntry: true, externalErrors: [] });
    }
    if (!allowLookup(ctx.uid)) {
      return sendJson(res, 429, { success: false, error: 'Too many lookups. Wait a minute and try again.', code: 'rate_limited', barcode: bc.gtin, manualEntry: true });
    }
    const ext = await lookupExternal(bc.gtin);
    if (ext.status === 'found') {
      return sendJson(res, 200, {
        success: true,
        barcode: bc.gtin,
        status: 'external',
        source: ext.source,
        complete: ext.complete,
        food: withPerServing(ext.food || ext.draft),
        warnings: ext.warnings,
        externalErrors: ext.errors,
        manualEntry: !ext.complete
      });
    }
    return sendJson(res, 200, {
      success: true,
      barcode: bc.gtin,
      status: 'not_found',
      source: null,
      manualEntry: true,
      externalErrors: ext.errors
    });
  }

  // --- GET /api/foods/personal ---------------------------------------------
  async function listPersonal(req, res) {
    const ctx = await requireUser(req);
    const docs = await run(() => fs(ctx).query(`users/${ctx.uid}`, 'personalFoods', { orderBy: [['updatedAt', 'DESCENDING']], limit: 200 }));
    return sendJson(res, 200, { success: true, count: docs.length, foods: docs.map(d => withPerServing(docOut(d))) });
  }

  // --- POST /api/foods/personal --------------------------------------------
  async function savePersonal(req, res) {
    const ctx = await requireUser(req);
    const body = await parseJsonBody(req);
    const checked = validateFoodRecord(body.food || body);
    if (!checked.ok) return sendJson(res, 400, { success: false, error: checked.error, field: checked.field, code: 'invalid_food' });
    const food = checked.food;
    const submit = body.submitForReview !== false;
    const db = fs(ctx);

    const personalId = food.barcode || `m_${crypto.randomBytes(10).toString('hex')}`;
    const requestId = `${personalId}_${ctx.uid}`;
    const personalPath = `users/${ctx.uid}/personalFoods/${personalId}`;
    const requestPath = `foodRequests/${requestId}`;
    const paths = [personalPath, requestPath];
    if (food.barcode) paths.push(`foods/${food.barcode}`);
    const existing = await run(() => db.getMany(paths));

    if (food.barcode && existing.get(`foods/${food.barcode}`)) {
      return sendJson(res, 409, {
        success: false, code: 'in_catalog', error: 'המוצר כבר קיים במאגר המאושר.',
        food: withPerServing(catalogDocToRecord(existing.get(`foods/${food.barcode}`), food.barcode))
      });
    }
    if (existing.get(personalPath)) {
      return sendJson(res, 409, {
        success: false, code: 'already_saved', error: 'המוצר כבר שמור במאגר האישי שלך.',
        food: withPerServing(docOut(existing.get(personalPath)))
      });
    }
    const existingRequest = existing.get(requestPath);
    const requestStatus = !submit ? 'none' : (existingRequest ? existingRequest.data.status : 'pending');

    const personalDoc = {
      ...food,
      userId: ctx.uid,
      requestId: submit ? requestId : null,
      requestStatus,
      catalogFoodId: null,
      reviewNote: '',
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME
    };
    const ops = [{ type: 'create', path: personalPath, data: personalDoc, serverTime: ['createdAt', 'updatedAt'] }];
    let requestDoc = null;
    if (submit && !existingRequest) {
      requestDoc = {
        status: 'pending',
        requestedBy: ctx.uid,
        requesterName: String(ctx.name || '').slice(0, 100),
        requesterEmail: String(ctx.email || '').slice(0, 200),
        barcode: food.barcode,
        personalFoodId: personalId,
        product: food,
        createdAt: SERVER_TIME,
        updatedAt: SERVER_TIME
      };
      ops.push({ type: 'create', path: requestPath, data: requestDoc, serverTime: ['createdAt', 'updatedAt'] });
    }
    await run(() => db.commit(ops));
    return sendJson(res, 201, {
      success: true,
      warnings: checked.warnings,
      personalFood: withPerServing({ id: personalId, ...personalDoc, createdAt: undefined, updatedAt: undefined }),
      request: submit ? { id: requestId, status: requestStatus, created: Boolean(requestDoc) } : null
    });
  }

  // --- GET /api/food-requests[/mine] ---------------------------------------
  async function listRequests(req, res, query, mine) {
    const ctx = mine ? await requireUser(req) : await requireManager(req);
    const status = query.get('status') || (mine ? '' : 'pending');
    if (status && !REQUEST_STATUSES.includes(status)) return sendJson(res, 400, { success: false, error: 'Unknown status' });
    const where = [];
    if (mine) where.push(['requestedBy', 'EQUAL', ctx.uid]);
    if (status) where.push(['status', 'EQUAL', status]);
    const limit = Math.min(Number(query.get('limit')) || 100, 200);
    const docs = await run(() => fs(ctx).query('', 'foodRequests', { where, orderBy: [['createdAt', 'DESCENDING']], limit }));
    return sendJson(res, 200, {
      success: true,
      count: docs.length,
      requests: docs.map(d => {
        const out = docOut(d);
        out.product = withPerServing(out.product);
        return out;
      })
    });
  }

  async function loadPendingRequest(db, requestId) {
    const doc = await run(() => db.get(`foodRequests/${requestId}`));
    if (!doc) throw new HttpError(404, 'Food request not found');
    if (doc.data.status !== 'pending') throw new HttpError(409, `Request is already ${doc.data.status}`);
    return doc;
  }

  async function linkPersonalFood(db, request, fields) {
    const { requestedBy, personalFoodId } = request.data;
    if (!requestedBy || !personalFoodId) return false;
    try {
      await db.commit([{
        type: 'update',
        path: `users/${requestedBy}/personalFoods/${personalFoodId}`,
        data: fields,
        serverTime: ['updatedAt']
      }]);
      return true;
    } catch (err) {
      // The user may have deleted their copy; the decision itself is already saved.
      console.warn('[FoodRoutes] Could not update personal food link:', err.message);
      return false;
    }
  }

  // --- POST /api/food-requests/:id/approve ---------------------------------
  async function approve(req, res, requestId) {
    const ctx = await requireManager(req);
    const body = await parseJsonBody(req);
    const db = fs(ctx);
    const request = await loadPendingRequest(db, requestId);
    const merged = validateFoodRecord({ ...(request.data.product || {}), ...(body.product || {}) });
    if (!merged.ok) return sendJson(res, 400, { success: false, error: merged.error, field: merged.field, code: 'invalid_food' });
    const food = merged.food;
    const note = String(body.note || '').trim().slice(0, 500);
    const foodId = food.barcode || `req_${requestId}`.slice(0, 300);
    const foodPath = `foods/${foodId}`;
    const existingFood = await run(() => db.get(foodPath));

    const catalogDoc = {
      ...food,
      category: 'scanned',
      categoryName: 'מוצר מאושר',
      verified: true,
      status: 'approved',
      requestId,
      approvedBy: ctx.uid,
      createdBy: request.data.requestedBy,
      approvedAt: SERVER_TIME,
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME
    };
    const ops = [];
    if (existingFood && existingFood.data.status === 'approved') {
      // Re-approval of a barcode already in the catalog: keep its original creator/creation time.
      const { createdAt, createdBy, ...rest } = catalogDoc;
      ops.push({ type: 'update', path: foodPath, data: rest, serverTime: ['approvedAt', 'updatedAt'], updateTime: existingFood.updateTime });
    } else {
      ops.push({ type: 'set', path: foodPath, data: catalogDoc, serverTime: ['approvedAt', 'createdAt', 'updatedAt'] });
    }
    ops.push({
      type: 'update',
      path: `foodRequests/${requestId}`,
      data: { status: 'approved', product: food, barcode: food.barcode, reviewedBy: ctx.uid, reviewNote: note, approvedFoodId: foodId },
      serverTime: ['reviewedAt', 'updatedAt'],
      updateTime: request.updateTime
    });
    await run(() => db.commit(ops));
    const personalFoodLinked = await linkPersonalFood(db, request, { requestStatus: 'approved', catalogFoodId: foodId, reviewNote: note });
    return sendJson(res, 200, {
      success: true,
      requestId,
      status: 'approved',
      foodId,
      replacedExisting: Boolean(existingFood),
      personalFoodLinked,
      warnings: merged.warnings,
      food: withPerServing({ id: foodId, ...food })
    });
  }

  // --- POST /api/food-requests/:id/reject ----------------------------------
  async function reject(req, res, requestId) {
    const ctx = await requireManager(req);
    const body = await parseJsonBody(req);
    const db = fs(ctx);
    const request = await loadPendingRequest(db, requestId);
    const note = String(body.note || '').trim().slice(0, 500);
    await run(() => db.commit([{
      type: 'update',
      path: `foodRequests/${requestId}`,
      data: { status: 'rejected', reviewedBy: ctx.uid, reviewNote: note },
      serverTime: ['reviewedAt', 'updatedAt'],
      updateTime: request.updateTime
    }]));
    const personalFoodLinked = await linkPersonalFood(db, request, { requestStatus: 'rejected', reviewNote: note });
    return sendJson(res, 200, { success: true, requestId, status: 'rejected', personalFoodLinked });
  }

  // --- POST /api/food-requests/:id/resubmit (requester) -----------------
  async function resubmit(req, res, requestId) {
    const ctx = await requireUser(req);
    const body = await parseJsonBody(req);
    const db = fs(ctx);
    if (!requestId.endsWith(`_${ctx.uid}`)) throw new HttpError(404, 'Food request not found');
    const request = await run(() => db.get(`foodRequests/${requestId}`));
    if (!request || request.data.requestedBy !== ctx.uid) throw new HttpError(404, 'Food request not found');
    if (request.data.status !== 'rejected') throw new HttpError(409, `Only rejected requests can be resubmitted (this one is ${request.data.status})`);
    const count = Number(request.data.resubmitCount) || 0;
    if (count >= MAX_RESUBMITS) throw new HttpError(409, 'This request was resubmitted too many times');
    const checked = validateFoodRecord({ ...(request.data.product || {}), ...(body.product || {}) });
    if (!checked.ok) return sendJson(res, 400, { success: false, error: checked.error, field: checked.field, code: 'invalid_food' });
    const food = checked.food;
    if ((food.barcode || null) !== (request.data.barcode || null)) {
      return sendJson(res, 400, { success: false, error: 'אי אפשר לשנות את הברקוד בשליחה חוזרת.', field: 'barcode', code: 'barcode_locked' });
    }
    const personalPath = `users/${ctx.uid}/personalFoods/${request.data.personalFoodId}`;
    const personal = await run(() => db.get(personalPath));
    const ops = [{
      type: 'update',
      path: `foodRequests/${requestId}`,
      data: {
        status: 'pending',
        product: food,
        reviewNote: '',
        previousReviewNote: String(request.data.reviewNote || '').slice(0, 500),
        resubmitCount: count + 1
      },
      serverTime: ['resubmittedAt', 'updatedAt'],
      updateTime: request.updateTime
    }];
    if (personal) {
      ops.push({
        type: 'update',
        path: personalPath,
        // If the manager's outcome stamp never reached the personal copy, only its values change.
        data: personal.data.requestStatus === 'rejected' ? { ...food, requestStatus: 'pending', reviewNote: '' } : { ...food },
        serverTime: ['updatedAt'],
        updateTime: personal.updateTime
      });
    }
    await run(() => db.commit(ops));
    return sendJson(res, 200, {
      success: true,
      requestId,
      status: 'pending',
      resubmitCount: count + 1,
      warnings: checked.warnings,
      personalFoodUpdated: Boolean(personal),
      food: withPerServing({ id: request.data.personalFoodId, ...food })
    });
  }

  /** Returns true when the route was handled. */
  return async function handleFoodRoutes(req, res, pathname, method, query) {
    let m;
    if ((m = pathname.match(/^\/api\/foods\/barcode\/([^/]{1,40})$/)) && method === 'GET') {
      await barcodeLookup(req, res, decodeURIComponent(m[1]), query); return true;
    }
    if (pathname === '/api/foods/personal' && method === 'GET') { await listPersonal(req, res); return true; }
    if (pathname === '/api/foods/personal' && method === 'POST') { await savePersonal(req, res); return true; }
    if (pathname === '/api/food-requests/mine' && method === 'GET') { await listRequests(req, res, query, true); return true; }
    if (pathname === '/api/food-requests' && method === 'GET') { await listRequests(req, res, query, false); return true; }
    if ((m = pathname.match(/^\/api\/food-requests\/([A-Za-z0-9_\-]{1,200})\/(approve|reject|resubmit)$/)) && method === 'POST') {
      if (m[2] === 'approve') await approve(req, res, m[1]);
      else if (m[2] === 'reject') await reject(req, res, m[1]);
      else await resubmit(req, res, m[1]);
      return true;
    }
    return false;
  };
}

module.exports = { makeHandler, catalogDocToRecord };
