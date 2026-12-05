# App2

## Barcode food logging and food approval

Three Firestore collections keep personal, pending and approved foods apart:

| Collection | Who writes | What it holds |
| --- | --- | --- |
| `foods/{barcode}` | managers only | the central catalog: admin-approved items (plus the Israeli catalog) |
| `users/{uid}/personalFoods/{barcode or m_<id>}` | the owner | items the user scanned or entered that are not (yet) approved; usable in the diary at once |
| `foodRequests/{personalFoodId}_{uid}` | user creates (`pending`), manager decides | the approval queue: product, normalized barcode, nutrition, source, requester, timestamps |

All three store the same per-100 g record (`src/foodRecord.js`, mirrored by
`isValidFoodRecordCore` in `firestore.rules`): name, brand, barcode (GTIN-8/13/14,
UPC-A stored with a leading 0), serving size/grams, macros, micronutrients,
omega-3/6, fiber, sugar, source (`openfoodfacts` / `usda` / `manual` / `scraped`).

Lookup (`GET /api/foods/barcode/:code`, signed-in users) normalizes the barcode,
then tries the central catalog, then the user's personal library, then Open Food
Facts, then USDA FoodData Central (branded foods by GTIN). External calls run on
the API server with a 6 s timeout and an in-memory cache; outages are reported
back and the app falls back to manual entry. Saving (`POST /api/foods/personal`)
writes the personal copy and a `pending` request in one batch. Managers review
the queue in the App Manager tab (`GET /api/food-requests`, `POST
/api/food-requests/:id/approve|reject`). Approval writes `foods/{barcode}` and
marks the request approved in one batch; rejection only marks the request, and
the user's personal copy stays.

The API has no service account: the food routes forward the caller's own
Firebase ID token to the Firestore REST API, so `firestore.rules` are enforced on
top of the server's own role checks (`requireUser` / `requireManager`).

Environment (Render): `USDA_API_KEY` (free key from api.data.gov; without it the
shared `DEMO_KEY` is used, which is heavily rate limited). Optional:
`EXTERNAL_FOOD_TIMEOUT_MS` (default 6000), `BARCODE_LOOKUPS_PER_MINUTE` (default 30).

Tests: `npm test` includes `test/verify_barcode_food_lookup.js`. Rules and the
full API flow run against the emulator (needs Java):

    npm i --no-save firebase-tools @firebase/rules-unit-testing firebase
    npx firebase emulators:exec --project demo-check --only firestore "node test/firestore-rules/food-rules.test.mjs firestore.rules"
    npx firebase emulators:exec --project demo-check --only firestore "node test/firestore-rules/food-api.e2e.js"

## Coach connections and consent

Coaches must opt in to `coachDirectory` before appearing in search. Both the
current `isDiscoverable` flag and legacy `isPublicVisible` flag are supported.
A trainee or coach can send a pending request at
`coachingRequests/{traineeId}_{coachId}`; only the recipient can accept it.
Acceptance creates the active `trainerships/{coachId}_{traineeId}` record.
Coach-initiated connection uses the trainee's UID and never searches or exposes
the private `users` directory. Names used for the roster are kept separately
in `coachTraineeProfiles`.

Coaches request categories through
`coachingPermissionRequests/{coachId}_{traineeId}`. Trainee-controlled grants
are stored in `permissionScopes/{coachId}_{traineeId}`. Firestore rules require
both an active relationship and an accepted scope for coach reads of
`nutrition_logs`, `workout_history`, `body_metrics`, `sleep_logs`, and
`daily_reports`. Legacy `dailyReports` contain mixed nutrition, workout, sleep,
and body data, so they require the separately described `daily_reports`
consent. Existing relationships do not grant data access until the trainee
consents.

Coaches can assign pending weigh-in, progress-photo, check-in, or custom tasks
to a connected trainee under `users/{traineeId}/pendingTasks`. Trainees see and
complete non-weigh-in tasks from their dashboard. Saving a valid weight log
completes the first pending weigh-in task atomically with a private
`bodyMetrics` record linked to that task. Task creation requires an active
coach-trainee relationship; task data remains in the trainee's private user
namespace. The task creator can read only their task metadata while the
relationship remains active.

The coach dashboard keeps the selected trainee in a shared selector and divides
management, weekly plans/nutrition targets, activity history, and workout
editing into separate views. Coach-written plans and targets are gated by the
trainee's corresponding consent scope. Manager role changes update the Firestore
profile and the signed-in user's profile listener; Firebase custom claims, if
used by a deployment, are only a fallback when no user profile exists. A
persisted profile takes precedence so stale claims cannot preserve access after
a role change; custom claims must still be updated by trusted server-side code
for deployments that rely on them elsewhere.

Coach accounts can switch between training mode and coaching mode from the
header. The selected mode is stored per account, and navigation and tab panels
are restricted to the pages for the active role and mode. Manager accounts are
restricted to the manager panel.

The Firestore rules are a security prototype. Validate them against the
project's deployed data and review them before production rollout.
## Project layout and deployment

- **Frontend (Firebase Hosting):** edit the root files (`index.html`, `app.js`,
  `data.js`, `firebase-config.js`, `style.css`, `manifest.json`, `sw.js`,
  `icons/`, `src/`). `public/` is the deployable copy: run `npm run sync` to
  copy them (and the food database) into `public/`, then deploy Hosting.
  `npm run check:parity` fails if `public/` has drifted.
- **Backend API (Render):** root `server.js` + `database.js`, started with
  `npm start`, listening on `process.env.PORT || 3000`. Every route except
  `GET /api/health` and `GET /api/foods` needs a Firebase ID token; the browser
  adds it automatically (see the fetch wrapper at the end of
  `firebase-config.js`). CORS allows only the two Firebase Hosting domains and
  `http://localhost:*` / `http://127.0.0.1:*`. Optional env vars:
  `MANAGER_EMAILS` (comma-separated, verified emails only),
  `CORS_EXTRA_ORIGINS`, `FIREBASE_CHECK_REVOKED=true` (needs
  `GOOGLE_APPLICATION_CREDENTIALS`).
- **API base URL:** production uses `https://fitpulse-api-oq3f.onrender.com`
  (the `fitpulse-api-base-url` meta tag in `index.html`). On `localhost` /
  `127.0.0.1` the page calls the local `server.js` on port 3000 instead.
- **Food database:** `data/israeli_culinary_database/foods_catalog.json` is the
  single source. `npm run sync` regenerates `israeli_food_data.js` and
  `index.json` from it and mirrors the folder into `public/`.
- **Private data:** `data/fitpulse_db.json` and `data/trainees/<id>/` are local
  runtime data and are gitignored. Each trainee has one stats file,
  `data/trainees/<id>/current_stats.json`, plus `history <id>/<YYYY-MM>.json`.
  With no data file the server seeds demo data (`client_1`…`client_4`,
  `usr_*`), which is what a fresh Render deploy uses.
- **Checks:** `npm run check:syntax`, `npm test` (tests run on a temporary copy
  of `data/`, never on the real files). Firestore rules tests:
  `test/firestore-rules/rules.test.mjs` (needs the emulator, see the file).
