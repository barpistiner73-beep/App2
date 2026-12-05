/**
 * Minimal Firestore REST client that acts AS THE SIGNED-IN USER.
 *
 * The Render API has no service account (firebase-admin is only used to verify ID
 * tokens), so the food routes forward the caller's own Firebase ID token to the
 * Firestore REST API. firestore.rules are therefore enforced on every read/write the
 * server makes, on top of the server's own role checks.
 *
 * FIRESTORE_EMULATOR_HOST (e.g. 127.0.0.1:8089) points it at the local emulator for tests.
 */
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'fitnessnutritionapp-ab381';
const DATABASE_ID = process.env.FIRESTORE_DATABASE_ID || '(default)';
const REQUEST_TIMEOUT_MS = Number(process.env.FIRESTORE_REST_TIMEOUT_MS) || 10000;

function baseUrl() {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  const origin = emulator ? `http://${emulator}` : 'https://firestore.googleapis.com';
  return `${origin}/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
}
function docName(path) {
  return `projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents/${path}`;
}

class FirestoreRestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Value encoding
// ---------------------------------------------------------------------------
const SERVER_TIME = Symbol('serverTime');

function encodeValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === 'object') return { mapValue: { fields: encodeFields(v) } };
  throw new Error(`Cannot encode value of type ${typeof v}`);
}
function encodeFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === SERVER_TIME || v === undefined) continue;
    fields[k] = encodeValue(v);
  }
  return fields;
}
function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('referenceValue' in v) return v.referenceValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('bytesValue' in v) return v.bytesValue;
  return null;
}
function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}
function decodeDocument(doc) {
  if (!doc || !doc.name) return null;
  const parts = doc.name.split('/documents/')[1] || '';
  const segs = parts.split('/');
  return {
    id: segs[segs.length - 1],
    path: parts,
    updateTime: doc.updateTime,
    data: decodeFields(doc.fields)
  };
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------
class FirestoreRest {
  constructor(idToken, { fetchImpl } = {}) {
    if (!idToken) throw new Error('FirestoreRest needs the caller ID token');
    this.idToken = idToken;
    this.fetch = fetchImpl || globalThis.fetch;
  }

  async request(method, url, body) {
    let res;
    try {
      res = await this.fetch(url, {
        method,
        headers: { 'Authorization': `Bearer ${this.idToken}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
    } catch (err) {
      throw new FirestoreRestError(503, 'UNAVAILABLE', `Firestore is unreachable: ${err.message}`);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    if (!res.ok) {
      const errObj = Array.isArray(json) ? json[0]?.error : json?.error;
      throw new FirestoreRestError(res.status, errObj?.status || 'UNKNOWN', errObj?.message || `Firestore HTTP ${res.status}`);
    }
    return json;
  }

  /** Reads many documents in one round trip. Returns Map(path -> decoded doc | null). */
  async getMany(paths) {
    const unique = [...new Set(paths)];
    const out = new Map(unique.map(p => [p, null]));
    if (!unique.length) return out;
    const result = await this.request('POST', `${baseUrl()}:batchGet`, { documents: unique.map(docName) });
    for (const entry of Array.isArray(result) ? result : []) {
      if (entry.found) {
        const d = decodeDocument(entry.found);
        if (d) out.set(d.path, d);
      }
    }
    return out;
  }

  async get(path) {
    try {
      return decodeDocument(await this.request('GET', `${baseUrl()}/${path}`));
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  }

  /**
   * parentPath '' for root collections, or e.g. 'users/abc' for sub-collections.
   * where: [[field, op, value]] with op in EQUAL, ...; orderBy: [[field, 'DESCENDING']]
   */
  async query(parentPath, collectionId, { where = [], orderBy = [], limit } = {}) {
    const structuredQuery = { from: [{ collectionId }] };
    if (where.length) {
      const filters = where.map(([field, op, value]) => ({
        fieldFilter: { field: { fieldPath: field }, op, value: encodeValue(value) }
      }));
      structuredQuery.where = filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } };
    }
    if (orderBy.length) {
      structuredQuery.orderBy = orderBy.map(([field, direction]) => ({ field: { fieldPath: field }, direction: direction || 'ASCENDING' }));
    }
    if (limit) structuredQuery.limit = limit;
    const url = parentPath ? `${baseUrl()}/${parentPath}:runQuery` : `${baseUrl()}:runQuery`;
    const result = await this.request('POST', url, { structuredQuery });
    return (Array.isArray(result) ? result : []).filter(r => r.document).map(r => decodeDocument(r.document));
  }

  /**
   * Atomic multi-document write.
   * op: { type: 'set'|'create'|'update', path, data, mask?: [fields], serverTime?: [fields],
   *       updateTime?: string (optimistic concurrency) }
   * 'create' fails if the document exists; 'update' fails if it does not.
   */
  async commit(ops) {
    const writes = ops.map(op => {
      const fields = encodeFields(op.data || {});
      const w = { update: { name: docName(op.path), fields } };
      if (op.type === 'update') {
        const mask = op.mask || Object.keys(op.data || {}).filter(k => op.data[k] !== SERVER_TIME);
        w.updateMask = { fieldPaths: mask };
        w.currentDocument = op.updateTime ? { updateTime: op.updateTime } : { exists: true };
      } else if (op.type === 'create') {
        w.currentDocument = { exists: false };
      }
      if (op.serverTime && op.serverTime.length) {
        w.updateTransforms = op.serverTime.map(fieldPath => ({ fieldPath, setToServerValue: 'REQUEST_TIME' }));
      }
      return w;
    });
    return this.request('POST', `${baseUrl()}:commit`, { writes });
  }
}

module.exports = {
  FirestoreRest,
  FirestoreRestError,
  SERVER_TIME,
  encodeValue,
  decodeValue,
  decodeDocument,
  baseUrl
};
