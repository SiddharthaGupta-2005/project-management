# OWASP ASVS Defensive Security Audit Report

**Repository:** `project-management` (Project Camp)  
**Audit Scope:** Backend (`backend/src/**`), Frontend (`frontend/src/**`, `frontend/index.html`), Packaging & Infrastructure (`Dockerfile`, `nginx.conf`, `vercel.json`, `docker-compose.yml`, `.dockerignore`), and Dependencies (`npm audit`)  
**Audit Posture:** Strictly Read-Only on production source and packaging files (`git diff --name-only` is empty)

---

## 1. Executive Summary & Triage Counts

| Severity | Verified Findings |
| :--- | :---: |
| **Critical** | **0** |
| **High** | **10** |
| **Medium** | **13** |
| **Low** | **6** |
| **Total (Deduplicated)** | **29** |

### Workspace Integrity & Hygiene Verification
- **Production files unmodified:** Verified via `git diff --name-only` (empty) and `git status --short` (only the 4 newly added defensive negative test files and this report were added; `backend/src/**`, `frontend/src/**`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/vercel.json`, `docker-compose.yml`, and `.dockerignore` files remain untouched).
- **Upload directory clean:** Verified `backend/public/images` contains only `.gitkeep` (0 bytes) before and after all test executions.

---

## 2. Verification Test & Audit Execution Summary

All commands were executed sequentially by the triage verifier against the repository state:

| Scope | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| Backend Dependency Audit | `npm audit --audit-level=high` (`backend/`) | **PASS (exit 0)** | 0 critical, 0 high, 7 moderate (5 prod in `mailgen@2.0.38 -> juice@8.1.0 -> cheerio -> css-what`; 2 dev-only in `nodemon -> minimatch`; verified via `npm audit --omit=dev` -> 5 moderate) |
| Backend Unit Tests | `npm test` (`backend/`) | **138 / 138 passed** | 19 test files passed, 0 failed, 0 skipped |
| Backend Integration & Security Tests | `npm run test:integration` (`backend/`) | **68 / 68 passed** | 6 test files passed, 0 failed, 0 skipped (`security-auth.test.js`: 15/15, `security-input-storage.test.js`: 14/14, `security-headers-cors.test.js`: 11/11, plus 28 existing integration tests) |
| Frontend Dependency Audit | `npm audit` (`frontend/`) | **PASS (exit 0)** | 0 vulnerabilities |
| Frontend Unit & Security Tests | `npm test` (`frontend/`) | **102 / 102 passed** | 19 test files passed, 0 failed, 0 skipped (`tests/security-frontend.test.jsx`: 14/14) |
| Frontend Production Build | `npm run build` (`frontend/`) | **PASS (exit 0)** | `vite build` succeeded (48 modules transformed) |

---

## 3. Verified Defensive Controls (Confirmed Holding Up)

The following security controls were independently verified in source code and validated by negative tests:

1. **JWT Signature & Malformed Token Rejection:** `verifyJWT` (`backend/src/middlewares/auth.middleware.js:8-35`) rejects missing, malformed, expired, wrong-secret, `alg:none`, cross-secret refresh-as-access, non-ObjectId, and deleted-user tokens with `401` (`security-auth.test.js:166-239`).
2. **Email Verification Gate & One-Time Temporary Tokens:** `loginUser` (`backend/src/controllers/auth.controllers.js:178-183`) blocks unverified users (`403`); `verifyEmail` (`L236-271`) and `resetForgotPassword` (`L407-434`) store SHA-256 hashes of 20-byte CSPRNG tokens (`user.models.js:97-106`), enforce expiry (`$gt: Date.now()`), and clear tokens on single use (`400` on replay) (`security-auth.test.js:241-312, 368-395`).
3. **Hashed Refresh Token Rotation & Revocation:** `auth.controllers.js:15-55, 321-366` hashes refresh tokens with SHA-256 before persistence, compares digests with `crypto.timingSafeEqual`, rotates tokens on refresh, and clears DB `refreshToken` on logout, password change, and password reset (`401` on reuse) (`security-auth.test.js:287-309, 314-403`).
4. **Multi-Tenant Project Isolation, RBAC Boundaries, & Mass-Assignment Filtering:** `validateProjectPermission` (`auth.middleware.js:62-90`) enforces membership (`404`) and project-scoped role checks (`403` across `admin`, `project_admin`, and `member`) across projects, members, tasks, subtasks, and notes; controllers explicitly destructure writable fields and ignore server-owned fields (`_id`, `createdBy`, `assignedBy`, `project`, `isEmailVerified`, `attachments` in JSON body, `isCompleted` on subtask creation) (`security-auth.test.js:407-798`).
5. **Last-Admin Protection (Functional Check):** `addMemberToProject` (`project.controllers.js:265-276`), `updateMemberRole` (`L392-403`), and `deleteMember` (`L448-456`) block demoting or removing the last remaining `admin` (`400`) (`security-auth.test.js:675-691`).
6. **JSON/URLencoded Sanitization & Zero User-Controlled Regex:** `sanitizeRequest` (`sanitize.middleware.js:1-60`) recursively strips `$`-prefixed, `.`-containing, and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) on JSON/URLencoded inputs; `validators/index.js` enforces `.isString()` on validated fields (`422`); grep across `backend/src/**` confirmed zero user-controlled `RegExp` or `$regex` queries (`security-input-storage.test.js:112-181`).
7. **ObjectId Validation on Route Params:** `validateProjectPermission` (`auth.middleware.js:66-68`) and controller `mongoose.Types.ObjectId.isValid(...)` guards reject malformed `projectId`, `taskId`, `subTaskId`, `noteId`, and `userId` with `400` (`security-input-storage.test.js:183-205`).
8. **Attachment Path Traversal Containment & Disk Cleanup:** `getTaskAttachment` (`task.controllers.js:282-289, 331-335`) and `deleteFilesFromDisk` (`storage.js:48-80`) block URL-encoded traversal, backslashes, `..`, and outside-`uploadDir` paths and emit `X-Content-Type-Options: nosniff`; Multer rejects `>5 MB`, `>5` files, and disallowed MIME types (`text/html`, `image/svg+xml`, `application/zip`, `.exe`), cleaning up earlier valid files in the same multipart request and cleaning up on `validate`, `createTask`, `updateTask`, `deleteTask`, and `deleteProject` (`security-input-storage.test.js:378-433, 475-595`).
9. **Express Helmet Headers & Default `trust proxy: false`:** `app.js:31-37` disables `X-Powered-By` and sets Helmet headers (`nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, HSTS, and CSP `default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'self'`); default `TRUST_PROXY=false` resists `X-Forwarded-For` rate-limit spoofing (`security-headers-cors.test.js:54-78`; `security-auth.test.js:802-870`).
10. **React JSX Escaping, `VITE_AUTH_MODE=cookie`, & Route Safety:** Zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, or `new Function` sinks in `frontend/src/**` and `frontend/index.html`; React escapes user content across `App.jsx`, `TasksView.jsx`, `NotesView.jsx`, and `ErrorBoundary.jsx`; `VITE_AUTH_MODE=cookie` avoids `localStorage` (`client.js:24-38`); `isDemoEnabled` (`AuthPage.jsx:5-9`) disables demo mode when `PROD=true` unless `VITE_ENABLE_DEMO="true"`; `parseAppRoute` (`App.jsx:8-25`) rejects protocol-relative, `javascript:`, and query-redirect routes as `not_found`; `frontend/nginx.conf` does not proxy `/images/`; `backend/Dockerfile:18` runs `USER node` (`security-frontend.test.jsx:40-166, 473-490, 510-566, 632-635`; `security-headers-cors.test.js:359-361`).

---

## 4. Verified Findings (Ranked by Severity)

### High Severity

#### [H-01] Active `accessToken` JWTs Are Not Revoked on Logout, Password Change, or Password Reset
- **Files & Lines:** `backend/src/models/user.models.js:74-84`, `backend/src/middlewares/auth.middleware.js:18-28`, `backend/src/controllers/auth.controllers.js:212-226, 407-434, 436-453`
- **Missing / Flawed Check:** `logoutUser`, `resetForgotPassword`, and `changeCurrentPassword` clear `user.refreshToken = ""` in MongoDB, while `generateAccessToken()` issues stateless JWTs (default `1d` expiry) with no `tokenVersion` or `passwordChangedAt` claim, and `verifyJWT` never checks token revocation or password-change timestamp against `iat`. Any captured `accessToken` (e.g., via `Authorization: Bearer`) remains accepted (`200`) after logout or password change/reset.
- **Covering Negative Test:** `backend/tests/integration/security-auth.test.js:874-948` (`[SECURITY GAP] accessToken remains valid (200 instead of 401) after logout, change-password, and reset-password`).
- **Recommended Defensive Remediation:** Add `tokenVersion` (incremented atomically on logout, password change, and password reset) and `passwordChangedAt` on `User`; embed `tokenVersion` in `generateAccessToken()` and reject mismatches or tokens with `iat * 1000 < passwordChangedAt` in `verifyJWT`; shorten `ACCESS_TOKEN_EXPIRY` (e.g., `15m`).

#### [H-02] Cross-Tenant `assignedTo` IDOR, External User PII Disclosure, and Validator Falsy Bypass
- **Files & Lines:** `backend/src/controllers/task.controllers.js:48, 67-100 (L85-87), 117-134, 204-247 (L228-232)`, `backend/src/validators/index.js:198-204, 233-239`
- **Missing / Flawed Check:** `createTask` and `updateTask` accept any valid 24-hex `assignedTo` ObjectId without checking `ProjectMember` membership in `projectId`. `getTasks` and `getTaskById` then populate `email`, `username`, `fullName`, and `avatar` of external non-member users (`201`/`200`). Additionally, `createTaskValidator` and `updateTaskValidator` use `.optional({ values: "falsy" })`, skipping `.isString()`/`.isMongoId()` when `assignedTo` is `false`, `0`, or `null`.
- **Covering Negative Tests:** `backend/tests/integration/security-auth.test.js:950-988` (`[SECURITY GAP] createTask and updateTask allow assigning tasks to non-member users and leak external user PII`) and `backend/tests/integration/security-input-storage.test.js:235-262`.
- **Recommended Defensive Remediation:** Replace `.optional({ values: "falsy" })` with `.optional({ values: "undefined" })` (explicitly handling `""` or `null` for unassigning), and verify `await ProjectMember.exists({ project: projectObjectId, user: assignedToObjectId })` in both `createTask` and `updateTask` (calling `cleanupRequestFilesSync(req)` and throwing `400` if the user is not a project member).

#### [H-03] Host Header Injection in Verification and Password-Reset Emails
- **Files & Lines:** `backend/src/controllers/auth.controllers.js:109-111, 301-303, 383-385`, `backend/src/index.js:10-14`, `frontend/nginx.conf:3, 30`
- **Missing / Flawed Check:** When `EMAIL_VERIFICATION_REDIRECT_URL` or `FORGOT_PASSWORD_REDIRECT_URL` is unset (neither is checked in `REQUIRED_ENV_VARS` in `index.js:10-14`), `registerUser`, `resendEmailVerification`, and `forgotPasswordRequest` build token links from untrusted `${req.protocol}://${req.get("host")}`. Compounded by `frontend/nginx.conf:3, 30` (`server_name _;` forwarding `Host $host`), an attacker can poison reset/verification links to steal one-time tokens.
- **Covering Negative Tests:** `backend/tests/integration/security-auth.test.js:990-1024`, `backend/tests/integration/security-input-storage.test.js:657-678`, and `frontend/tests/security-frontend.test.jsx:642`.
- **Recommended Defensive Remediation:** Require explicit `EMAIL_VERIFICATION_REDIRECT_URL` and `FORGOT_PASSWORD_REDIRECT_URL` (or an allowlisted `APP_PUBLIC_URL` validated at startup in `index.js`) and never derive email links from `req.get("host")`. Configure explicit `server_name` values in `nginx.conf` and drop unrecognized `Host` headers.

#### [H-04] Unchecked File Extensions & Magic Bytes on Upload + Unbounded Multipart Form Fields
- **Files & Lines:** `backend/src/middlewares/multer.middleware.js:6-17, 33-45, 50-53`, `backend/src/app.js:40-41`
- **Missing / Flawed Check:** `fileFilter` trusts only the client-supplied `file.mimetype` header, allowing dangerous extensions (`.html`, `.exe`, `.svg`) uploaded with `Content-Type: image/png` to be stored on disk (`201`) with their original extension. Moreover, Multer `limits` specifies only `fileSize` and `files`, omitting `fieldSize`, `fields`, and `parts`, which allows multipart text fields (`description`, `title`) to bypass `app.js:40-41`'s `16kb` JSON/urlencoded limit (32 KB `description` accepted `201`).
- **Covering Negative Tests:** `backend/tests/integration/security-input-storage.test.js:280-300, 435-449`.
- **Recommended Defensive Remediation:** Enforce an extension allowlist paired with strict MIME-to-extension parity, verify file signatures/magic bytes on disk before committing task records (removing rejected files cleanly), and set explicit Multer limits (`fieldSize: 16 * 1024`, `fields: 20`, `parts: 30`).

#### [H-05] Unsafe Frontend Attachment Blob Execution (`window.open` Without MIME Allowlist) & Credential Forwarding to External URLs
- **Files & Lines:** `frontend/src/api/client.js:13-22, 150-164`, `frontend/src/components/TaskDetailDrawer.jsx:150-191`, `frontend/src/api/demoData.js:310-316, 354-361`
- **Missing / Flawed Check:** `resolveApiUrl` returns absolute external URLs unchanged, and `fetchAttachmentBlob` sends `Authorization: Bearer <accessToken>` and `credentials: "include"` to whatever URL is passed. Furthermore, `TaskDetailDrawer` opens `blob:` URLs and fetched blobs (`text/html`, `image/svg+xml`) via `window.open(objectUrl, "_blank", "noopener,noreferrer")` without checking `blob.type` against a safe inline allowlist, executing active HTML/SVG in the application's same origin.
- **Covering Negative Test:** `frontend/tests/security-frontend.test.jsx:244-369`.
- **Recommended Defensive Remediation:** Restrict `fetchAttachmentBlob` to same-origin or `API_BASE` `/api/v1/tasks/.../attachments/...` paths (rejecting external URLs); allow inline `window.open` only for safe raster image types (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) and force `<a download>` for all other MIME types; validate file types/sizes in `demoData.js`.

#### [H-06] Permissive `TRUST_PROXY=true` Allows `X-Forwarded-For` Rate-Limit Bypass & Missing Per-Account Auth Throttling
- **Files & Lines:** `backend/src/app.js:15-26, 32, 62-63`, `backend/src/middlewares/rate-limit.middleware.js:4-34`
- **Missing / Flawed Check:** `parseTrustProxy("true")` sets `app.set("trust proxy", true)`, causing `express-rate-limit` to emit `ERR_ERL_PERMISSIVE_TRUST_PROXY` and key solely on spoofable `X-Forwarded-For` headers (4 requests bypass `limit: 2`). Additionally, `authLimiter` applies a shared `30` req/15m IP-only bucket across all `/api/v1/auth/*` routes with no per-account/email throttling on `/login`, `/forgot-password`, `/reset-password`, or `/resend-email-verification`.
- **Covering Negative Test:** `backend/tests/integration/security-auth.test.js:1134-1160` (`[SECURITY GAP] TRUST_PROXY=true allows rate-limit bypass via X-Forwarded-For spoofing on real app.js`) and `858-870`.
- **Recommended Defensive Remediation:** Reject or refuse boolean `"true"` in `parseTrustProxy` (require explicit hop count like `1`, loopback, or trusted proxy CIDR list); add stricter per-IP + per-account/email rate limiters on login, password reset, and verification endpoints.

#### [H-07] Missing HTTP Security Headers in `frontend/nginx.conf`, `frontend/vercel.json`, and `frontend/index.html`
- **Files & Lines:** `frontend/nginx.conf:1-47 (esp. L37-41)`, `frontend/vercel.json:1-8`, `frontend/index.html:1-23`
- **Missing / Flawed Check:** Static SPA hosting configs omit `Content-Security-Policy`, `X-Frame-Options` (or CSP `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy` (important because `/verify-email/:token` and `/reset-password/:token` carry secret tokens in URL paths), `Permissions-Policy`, and `server_tokens off`. Note that `nginx.conf:37-41` defines `add_header Cache-Control` inside `location /assets/`, which drops server-level `add_header` directives in Nginx unless repeated.
- **Covering Negative Test:** `frontend/tests/security-frontend.test.jsx:616-649`.
- **Recommended Defensive Remediation:** Add `server_tokens off;` and strict security headers (`Content-Security-Policy` accounting for self + Google Fonts in `index.html`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`) across both `server` and `location` blocks in `nginx.conf` and in `vercel.json` `headers`.

#### [H-08] Production Error Handler Leaks Raw Internal & Mongoose Error Messages
- **Files & Lines:** `backend/src/middlewares/error.middleware.js:10-26`, `backend/src/controllers/auth.controllers.js:113-120`
- **Missing / Flawed Check:** Although `errorHandler` hides `stack` outside `NODE_ENV=development` (`L22`), it passes `err.message` verbatim in JSON responses for non-`ApiError` 500s (e.g., filesystem paths `/app/secrets/...`, SMTP configuration errors in `registerUser`) and raw `mongoose.Error` details even when `NODE_ENV=production`. It also does not clamp `statusCode` to `400..599`.
- **Covering Negative Tests:** `backend/tests/integration/security-headers-cors.test.js:110-132` (`[GAP] leaks raw internal 500 Error and Mongoose Error messages in NODE_ENV=production`) and `backend/tests/integration/security-input-storage.test.js:636-655`.
- **Recommended Defensive Remediation:** In production, log full internal error details server-side, clamp `statusCode` to `400..599`, return generic `"Internal server error"` for unhandled 5xx/non-`ApiError` failures, and normalize `mongoose.Error` validation/cast errors into safe messages.

#### [H-09] Permissive Production `CORS_ORIGIN` Fallback and Acceptance of `Origin: null` with `credentials: true`
- **Files & Lines:** `backend/src/app.js:46-59`, `backend/src/index.js:10-14`
- **Missing / Flawed Check:** `CORS_ORIGIN` is not required at startup (`index.js:10-14`). When unset (or ignored via ESM import order in M-01), `app.js:46-50` falls back to `"http://localhost:5173"` with `credentials: true` in production (allowing local `localhost:5173` origins to make credentialed cross-origin requests to prod, though arbitrary external origins like `https://evil.example.com` do not receive their own origin echoed). Additionally, `CORS_ORIGIN` fails to reject `"null"` (letting `Origin: null`—e.g., from sandboxed iframes—receive `Access-Control-Allow-Origin: null` with `credentials: true`), `"*"`, or trailing slashes.
- **Covering Negative Test:** `backend/tests/integration/security-headers-cors.test.js:294-334`.
- **Recommended Defensive Remediation:** Require explicit, valid `http(s)` origins in `CORS_ORIGIN` when `NODE_ENV=production` (failing closed at startup if missing, `"*"`, `"null"`, or malformed/trailing-slash).

#### [H-10] `COOKIE_SECURE=false` Allowed in Production and Defaulted in `docker-compose.yml`
- **Files & Lines:** `backend/src/controllers/auth.controllers.js:62-67`, `docker-compose.yml:25, 35`
- **Missing / Flawed Check:** `docker-compose.yml` defaults `NODE_ENV:-production` alongside `COOKIE_SECURE:-false`, and `getCookieOptions` lets `COOKIE_SECURE="false"` suppress the `Secure` attribute on `HttpOnly` auth cookies even when `NODE_ENV=production`.
- **Covering Negative Tests:** `backend/tests/integration/security-headers-cors.test.js:196-228, 376-381`.
- **Recommended Defensive Remediation:** Default `COOKIE_SECURE` to `true` for HTTPS production deployments (separating a local plain-HTTP dev compose override if needed) and warn or enforce `Secure=true` in `NODE_ENV=production` unless an explicit local-HTTP opt-in is used.

---

### Medium Severity

#### [M-01] ESM Import Order Evaluates `app.js` and Rate Limiters Before `dotenv.config()`
- **Files & Lines:** `backend/src/index.js:1-8`, `backend/src/app.js:32, 46-50`, `backend/src/middlewares/rate-limit.middleware.js:6-7, 22-23, 33-34`
- **Missing / Flawed Check:** In ES Modules, static `import` declarations are hoisted before module-body execution (`dotenv.config()` at lines 6-8). Consequently, `.env`-configured `TRUST_PROXY`, `CORS_ORIGIN`, `AUTH_RATE_LIMIT_*`, and `API_RATE_LIMIT_*` are `undefined` when `app.js` and `rate-limit.middleware.js` initialize at import time (affecting `.env`-based runs; runtime-injected container env vars are unaffected).
- **Covering Negative Test:** Static code inspection verified (no dedicated `.env` bootstrap test currently exercises ESM import ordering).
- **Recommended Defensive Remediation:** Replace `import dotenv from "dotenv"` + `dotenv.config()` with `import "dotenv/config"` as the very first import in `backend/src/index.js`, or evaluate env-dependent config inside factory functions called after `dotenv.config()`.

#### [M-02] Missing JWT `algorithms` Pinning, `tokenType`/`iss`/`aud` Claims, Bare Token Parsing, and Raw `401` Error Messages
- **Files & Lines:** `backend/src/middlewares/auth.middleware.js:11, 18-19, 33, 40, 47-48`, `backend/src/controllers/auth.controllers.js:330, 335, 364`, `backend/src/models/user.models.js:74-95`
- **Missing / Flawed Check:** `jwt.verify` omits `{ algorithms: ["HS256"], issuer, audience }` (accepting `HS512`); access and refresh JWTs lack `tokenType`, `iss`, and `aud` claims; `.replace("Bearer ", "")` accepts bare tokens without a `Bearer ` prefix; `User.findById(decodedToken?._id)` runs before `ObjectId.isValid` checking; and `catch` blocks return raw `error?.message` on `401`.
- **Covering Negative Test:** `backend/tests/integration/security-auth.test.js:1026-1046` (HS512 & bare token) and `188-238` (non-ObjectId `_id` `401`).
- **Recommended Defensive Remediation:** Pin `{ algorithms: ["HS256"], issuer, audience }` in `jwt.sign`/`jwt.verify`, add and verify explicit `tokenType` (`"access"` vs `"refresh"`), parse `Authorization` strictly with `/^Bearer\s+(.+)$/`, validate `ObjectId.isValid(decodedToken?._id)`, and return static `"Invalid access token"` / `"Invalid refresh token"` messages.

#### [M-03] Missing Validation on `/resend-email-verification` & Token Params, Unverified `refreshAccessToken`, Account Enumeration, and `ApiResponse(400)` in `200`
- **Files & Lines:** `backend/src/routes/auth.routes.js:33, 37-39, 52-54`, `backend/src/controllers/auth.controllers.js:169-176, 273-293, 335-345, 372-374, 400`
- **Missing / Flawed Check:** `POST /resend-email-verification` has no `express-validator` middleware (`"not-a-valid-email"` hits MongoDB and returns `404` instead of `422`) and allows unauthenticated verification-email spam without per-email cooldown; `:verificationToken` and `:resetToken` params lack hex/length validators; `refreshAccessToken` mints tokens even when `user.isEmailVerified === false`; `loginUser`, `forgotPasswordRequest`, and `resendEmailVerification` leak account existence/verification state (`404` vs `401`/`409`/`200`); and `forgotPasswordRequest:400` passes `new ApiResponse(400, {}, ...)` (`success: false`) inside an HTTP `200` JSON body.
- **Covering Negative Tests:** `backend/tests/integration/security-auth.test.js:1048-1095` and `backend/tests/integration/security-input-storage.test.js:227-232`.
- **Recommended Defensive Remediation:** Add email validation + per-email cooldown on `/resend-email-verification`, validate 40-char hex token params, enforce `user.isEmailVerified` in `refreshAccessToken`, fix `new ApiResponse(200, ...)` in `forgotPasswordRequest`, and standardize anti-enumeration responses on login/forgot-password/resend endpoints.

#### [M-04] `sanitizeRequest` Executes Before Route Matching (`req.params`) and Before Multer Multipart Parsing
- **Files & Lines:** `backend/src/app.js:42`, `backend/src/middlewares/sanitize.middleware.js:46-60`, `backend/src/routes/task.routes.js:39, 57`
- **Missing / Flawed Check:** Mounting `sanitizeRequest` globally at `app.js:42` runs when `req.params` is still `{}` and before `upload.array("attachments", 5)` parses `multipart/form-data` into `req.body`, leaving multipart bracketed keys (e.g., `extra[$ne]`) unsanitized.
- **Covering Negative Test:** `backend/tests/integration/security-input-storage.test.js:207-226`.
- **Recommended Defensive Remediation:** Apply `sanitizeRequest` immediately after `upload.array(...)` on multipart routes (and on parameterized routers if needed) in addition to global middleware.

#### [M-05] Unbounded `page` Crashes MongoDB `$skip` (`500`), `limit=0` Quirk, and Unpaginated Members/Subtasks
- **Files & Lines:** `backend/src/utils/api-response.js:13-21`, `backend/src/controllers/project.controllers.js:83, 305-366`, `backend/src/controllers/task.controllers.js:51, 155-186`, `backend/src/controllers/note.controllers.js:30`
- **Missing / Flawed Check:** `parsePagination` caps `limit` (`1..100`, though `limit=0` evaluates `0 || 50 -> 50`), but leaves `page` uncapped—passing `?page=100000000000000000000` causes a `500` error in `getProjects` `$skip`. `getProjectMembers` and `getTaskById` subtask lookups have no pagination bounds.
- **Covering Negative Test:** `backend/tests/integration/security-input-storage.test.js:303-374`.
- **Recommended Defensive Remediation:** Validate `query("page")` (`1..10000`) and `query("limit")` (`1..100`) with `express-validator` (`422`), clamp `MAX_PAGE` inside `parsePagination` using `Number.isFinite` rather than `|| 50`, and add pagination/caps for members and subtasks.

#### [M-06] Missing String `max` Length Bounds, Non-Strict `isBoolean`, and Missing `runValidators` on Updates
- **Files & Lines:** `backend/src/validators/index.js:9-303 (esp. L274-277)`, `backend/src/controllers/project.controllers.js:278-292, 405-412`, `backend/src/controllers/note.controllers.js:100-107`
- **Missing / Flawed Check:** No validator enforces `.isLength({ max })` on text fields (`name`, `description`, `title`, `content`, `fullName`, `email`, `username`); `isCompleted` lacks `{ strict: true }` (accepting `"1"`/`"0"` strings); and `findOneAndUpdate` calls in `addMemberToProject`, `updateMemberRole`, and `updateNote` omit `runValidators: true`.
- **Covering Negative Test:** `backend/tests/integration/security-input-storage.test.js:263-300`.
- **Recommended Defensive Remediation:** Enforce domain-appropriate `.isLength({ max })` caps across all validators, use `.isBoolean({ strict: true })`, and set `runValidators: true` on all `findOneAndUpdate` calls.

#### [M-07] Same-Millisecond Upload Filename Collisions, Missing Length Cap, and Trailing-Dot Handling
- **Files & Lines:** `backend/src/middlewares/multer.middleware.js:23-30`
- **Missing / Flawed Check:** Disk filenames use `${Date.now()}-${baseName}${ext}` without random entropy, causing concurrent same-millisecond uploads with the same filename to collide/overwrite each other and share a single disk path across attachments; `baseName` is uncapped in length; and trailing dots (e.g., `"a."`) leave a trailing `.` that NTFS strips on Windows.
- **Covering Negative Test:** `backend/tests/integration/security-input-storage.test.js:450-473`.
- **Recommended Defensive Remediation:** Prefix filenames with `crypto.randomUUID()`, truncate sanitized `baseName` (e.g., `<= 100` chars), and strip or reject trailing dots in extensions.

#### [M-08] Mailgen Unescaped HTML in `username`, Unvalidated `sendEmail` Recipients/Timeouts, Silent Non-Prod Swallowing, and Non-Atomic User Persistence
- **Files & Lines:** `backend/src/utils/mail.js:9, 21-69, 71-108`, `backend/src/validators/index.js:17-26`, `backend/src/controllers/auth.controllers.js:94-120, 376-394`
- **Missing / Flawed Check:** `username` lacks a character allowlist (allowing HTML like `<a href="...">` to render unescaped in Mailgen+`juice` emails); `sendEmail` accepts multi-recipient arrays without rejecting multiple recipients or newlines, lacks SMTP socket timeouts, and uses raw `CORS_ORIGIN` (unsplit if comma-separated) in `product.link`; non-`production` envs (e.g., `staging`) silently swallow SMTP failures while returning `200`/`201`; and `registerUser` persists the unverified `User` before `sendEmail()`, leaving orphaned accounts (`409` lockout) on production SMTP failure. (Note: negative test confirmed Nodemailer folds Subject CRLF rather than injecting headers.)
- **Covering Negative Test:** `backend/tests/integration/security-input-storage.test.js:598-701`.
- **Recommended Defensive Remediation:** Restrict `username` to `/^[a-z0-9_-]+$/`, HTML-escape Mailgen template inputs, validate single-recipient email & reject CR/LF in `sendEmail`, configure SMTP timeouts, fail closed outside explicit `test`/`development` mail sinks, and wrap/roll back `User.create` when `sendEmail` fails.

#### [M-09] Default `VITE_AUTH_MODE="hybrid"` Persists Tokens in `localStorage`
- **Files & Lines:** `frontend/src/api/client.js:9-11, 24-38`, `frontend/.env.example:8`
- **Missing / Flawed Check:** Outside Docker/CI builds that pass `VITE_AUTH_MODE=cookie`, `getAuthMode()` defaults to `"hybrid"`, storing `pc_access_token` and `pc_refresh_token` in `localStorage` where any XSS could exfiltrate both tokens.
- **Covering Negative Test:** `frontend/tests/security-frontend.test.jsx:492-506`.
- **Recommended Defensive Remediation:** Default `getAuthMode()` and `frontend/.env.example` to `"cookie"`, keeping `"hybrid"` strictly opt-in for cross-origin local development.

#### [M-10] Unvalidated Route Tokens (`..`), Unencoded Path Interpolation in `endpoints.js`, and Token Exposure in `window.location.pathname`
- **Files & Lines:** `frontend/src/App.jsx:14-22`, `frontend/src/api/endpoints.js:18, 22`, `frontend/src/pages/AuthPage.jsx:23-46`
- **Missing / Flawed Check:** `parseAppRoute` accepts `".."` or arbitrary non-slash segments as `token`, `endpoints.js` interpolates `${token}` raw without `encodeURIComponent`, and `AuthPage` does not call `clearTokenRoute()` when verifying on mount—leaving the verification token in `window.location.pathname`.
- **Covering Negative Tests:** `frontend/tests/security-frontend.test.jsx:568-612`.
- **Recommended Defensive Remediation:** Enforce strict token format validation (`/^[a-f0-9]{40}$/i` or strict slug) in `parseAppRoute`, wrap dynamic path parameters in `encodeURIComponent(...)` in `endpoints.js`, and invoke `clearTokenRoute()` immediately after reading `routeToken` on mount.

#### [M-11] Cookie Scoping (`refreshToken` `Path=/`, No `Max-Age`) & Missing `clearCookie` on Password Change/Reset
- **Files & Lines:** `backend/src/controllers/auth.controllers.js:69-74, 428, 447`
- **Missing / Flawed Check:** `refreshToken` uses `Path=/` (transmitted on every API route instead of only `/api/v1/auth`) and omits `maxAge`/`expires`; additionally, `resetForgotPassword` and `changeCurrentPassword` do not call `res.clearCookie("accessToken", ...)` / `res.clearCookie("refreshToken", ...)` when invalidating sessions.
- **Covering Negative Tests:** `backend/tests/integration/security-headers-cors.test.js:155-165, 230-248`.
- **Recommended Defensive Remediation:** Scope `refreshToken` cookie to `path: "/api/v1/auth"`, align `maxAge` with token lifetimes, and call `clearCookie` for both auth cookies in `changeCurrentPassword` and `resetForgotPassword`.

#### [M-12] Container & Compose Hardening Gaps (Frontend Nginx `root`, Unauthenticated MongoDB, Missing `cap_drop`, Global `30m` Body Cap)
- **Files & Lines:** `frontend/Dockerfile:21-31`, `docker-compose.yml:2-86`, `frontend/nginx.conf:9`
- **Missing / Flawed Check:** `frontend/Dockerfile` Stage 2 (`nginx:1.27-alpine`) runs as `root` with no `USER` directive; `docker-compose.yml` runs `mongo:7` without authentication (`MONGO_INITDB_ROOT_USERNAME`/`PASSWORD`), omits `cap_drop: [ALL]` and `security_opt: ["no-new-privileges:true"]`; and `nginx.conf:9` sets `client_max_body_size 30m;` globally instead of scoping it to `/api/v1/tasks/`.
- **Covering Negative Tests:** `frontend/tests/security-frontend.test.jsx:650-652` and `backend/tests/integration/security-headers-cors.test.js:376-381` (Mongo auth & Nginx body-size scoping verified via static inspection).
- **Recommended Defensive Remediation:** Switch frontend runtime to `nginxinc/nginx-unprivileged:1.27-alpine` (or add non-root `USER nginx`), enable MongoDB authentication, add `cap_drop: [ALL]` + `no-new-privileges:true` in `docker-compose.yml`, and restrict `client_max_body_size 30m;` to task upload locations (defaulting to `1m` or `64k` elsewhere).

#### [M-13] Backend Production Dependency Vulnerabilities (`mailgen` -> `juice` -> `cheerio` -> `css-what`)
- **Files & Lines:** `backend/package.json:35`, `backend/package-lock.json`
- **Missing / Flawed Check:** `npm audit --omit=dev` reports **5 moderate** vulnerabilities in production dependencies (`mailgen@2.0.38 -> juice@8.1.0 -> cheerio -> cheerio-select/css-select -> css-what` 2.0.0–8.0.0: `GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942`, `GHSA-9j36-46c5-8qff`), plus **2 moderate** dev-only vulnerabilities in `nodemon -> minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-c859-jr93-m5j4`).
- **Covering Check:** `npm audit --audit-level=high` and `npm audit --omit=dev` in `backend/`.
- **Recommended Defensive Remediation:** Run `npm audit fix` (or replace/upgrade `mailgen`/`juice` and `nodemon`) and verify `npm audit --omit=dev` reports 0 vulnerabilities; keep user-controlled strings out of Mailgen CSS/selector contexts.

---

### Low Severity

#### [L-01] `getTaskAttachment` Project Existence Oracle (`403` vs `404`), Memory Scan, `.` Filename Regex, Symlink Check, and Inline Serving Hygiene
- **Files & Lines:** `backend/src/routes/task.routes.js:45-47`, `backend/src/controllers/task.controllers.js:282-347`, `backend/src/utils/storage.js:14-46, 63-66`
- **Missing / Flawed Check:** `getTaskAttachment` omits `validateProjectPermission` and queries `Project.findById` (`404`) before `ProjectMember.findOne` (`403`), creating a project-ID existence oracle; loads all project tasks with attachments into JS memory instead of querying MongoDB directly; regex `/^[a-zA-Z0-9._-]+$/` matches `"."` past line 284; `path.resolve` lacks `fs.realpathSync` symlink containment; `extractFilenameFromAttachmentUrl` only validates the final `/` segment (though `deleteFilesFromDisk:63-66` still confines unlinks to `uploadDir`); and `L338-340` treats `application/pdf` and `image/*` as `inline` without `CSP: sandbox` (SVG is already blocked on upload by `multer.middleware.js`, so inline `image/*` is latent defense-in-depth).
- **Covering Negative Tests:** `backend/tests/integration/security-auth.test.js:1097-1110` and `backend/tests/integration/security-input-storage.test.js:497-508, 548-561` (remaining edges verified via static inspection).
- **Recommended Defensive Remediation:** Apply `validateProjectPermission(AvailableUserRoles)` to the attachment route, query matching attachments directly in MongoDB, reject `.`/`..` and verify `fs.realpathSync` containment, validate full URL prefix in `extractFilenameFromAttachmentUrl`, and serve attachments with `Content-Disposition: attachment` or `Content-Security-Policy: sandbox` for PDFs and non-raster images.

#### [L-02] Case-Sensitive `apiLimiter.skip` Causes Asymmetric Rate Limiting on `/api/v1/AUTH/*`
- **Files & Lines:** `backend/src/middlewares/rate-limit.middleware.js:26-27`
- **Missing / Flawed Check:** `req.path.startsWith("/auth") || req.path.startsWith("/healthcheck")` is case-sensitive, while Express routing is case-insensitive, causing `/api/v1/AUTH/login` to be counted against both `apiLimiter` and `authLimiter`.
- **Covering Negative Test:** `backend/tests/integration/security-auth.test.js:1112-1132`.
- **Recommended Defensive Remediation:** Normalize `req.path.toLowerCase()` inside `apiLimiter.skip`.

#### [L-03] Password `.trim()` Mismatch Between Registration and Login/Reset & Missing Bcrypt 72-Byte Limit
- **Files & Lines:** `backend/src/validators/index.js:27-34, 57-61, 67-78, 97-103`
- **Missing / Flawed Check:** `userRegisterValidator` applies `.trim()` to `password`, whereas `userLoginValidator`, `userChangeCurrentPasswordValidator`, and `userResetForgotPasswordValidator` do not (causing silent login failures for passwords with leading/trailing spaces). None enforce bcrypt's 72-byte input cap.
- **Covering Negative Test:** Static code inspection verified.
- **Recommended Defensive Remediation:** Remove `.trim()` from registration `password` and enforce `.isLength({ min: 6, max: 72 })` (and `Buffer.byteLength(val, "utf8") <= 72`) consistently across all password validators.

#### [L-04] Last-Admin Check-Then-Act TOCTOU, Non-Atomic `deleteProject`, Uncapped Task Attachments, and Missing `errorHandler` Upload Cleanup
- **Files & Lines:** `backend/src/controllers/project.controllers.js:214-233, 265-276, 392-412, 448-461`, `backend/src/controllers/task.controllers.js:233-235`, `backend/src/middlewares/error.middleware.js:5-26`
- **Missing / Flawed Check:** Last-admin checks use separate `countDocuments` + `findOneAndUpdate`/`findOneAndDelete` queries without a MongoDB transaction or atomic guard; `deleteProject` deletes the `Project` document before child collections without a transaction; `updateTask` imposes no total attachment cap per task; and `errorHandler` does not call `cleanupRequestFilesSync(req)` on unexpected post-Multer exceptions.
- **Covering Negative Test:** Static code inspection verified.
- **Recommended Defensive Remediation:** Wrap last-admin mutations and cascade `deleteProject` in MongoDB transactions (or atomic checks), cap total attachments per task, and call `cleanupRequestFilesSync(req)` inside `errorHandler`.

#### [L-05] Sub-Context `.dockerignore` Omissions & Writable `/app` Directory in `backend/Dockerfile`
- **Files & Lines:** `backend/.dockerignore:1-26`, `frontend/.dockerignore:1-24`, `backend/Dockerfile:13`
- **Missing / Flawed Check:** Unlike root `.dockerignore`, `backend/.dockerignore` and `frontend/.dockerignore` omit nested `**/.env`, `**/.env.*`, `*.pem`, and `*.key` exclusions if built directly from sub-contexts. In `backend/Dockerfile:13`, `chown -R node:node /app` makes application source writable by the runtime `node` user.
- **Covering Negative Tests:** `backend/tests/integration/security-headers-cors.test.js:372-375` and `frontend/tests/security-frontend.test.jsx:654-657` (`backend/Dockerfile:13` verified via static inspection).
- **Recommended Defensive Remediation:** Add `**/.env`, `**/.env.*`, `*.pem`, and `*.key` to both sub-context `.dockerignore` files, and `chown` only `/app/public/images` to `node:node` in `backend/Dockerfile`.

#### [L-06] Minor Frontend & Express Hygiene (`isDemoEnabled` Case-Sensitivity / Bundle Inclusion, Query Strings in `getFileNameFromUrl`, and 404 Path Reflection)
- **Files & Lines:** `frontend/src/pages/AuthPage.jsx:5-9`, `frontend/src/api/endpoints.js:2`, `frontend/src/utils/format.js:34-41`, `backend/src/app.js:81-83`
- **Missing / Flawed Check:** `isDemoEnabled` checks `"true"`/`"false"` case-sensitively (`VITE_ENABLE_DEMO="FALSE"` returns `true` when `PROD=false`, though `PROD=true` remains `false`) and `demoData.js` is statically bundled via `endpoints.js:2` even when disabled; `getFileNameFromUrl` retains `?query` strings (`doc.pdf?dl=1`); and `app.js:82` reflects `req.originalUrl` in the JSON 404 message.
- **Covering Negative Tests:** `frontend/tests/security-frontend.test.jsx:183-186, 520-523` and `backend/tests/integration/security-headers-cors.test.js:134-138`.
- **Recommended Defensive Remediation:** Normalize `.toLowerCase()` in `isDemoEnabled` and lazy-load `demoData.js` only when enabled, strip `[?#]` segments in `getFileNameFromUrl`, and return static `"Route not found"` on 404s.

---

## 5. Triage Deduplication & Scope Notes

- **Deduplicated Across Auditors:** `assignedTo` cross-tenant IDOR + falsy validator bypass (`auth` + `input-storage` -> **H-02**); Host header injection + Nginx `server_name _` forwarding (`auth` + `input-storage` + `frontend-infra` -> **H-03**); production error disclosure (`frontend-infra` + `input-storage` -> **H-08**); `/resend-email-verification` validation (`auth` + `input-storage` -> **M-03**); `clearCookie` omissions (`auth` + `frontend-infra` -> **M-11**); password `.trim()`/72-byte cap (`auth` + `input-storage` -> **L-03**); attachment download oracle + inline serving (`auth` + `input-storage` + `frontend-infra` -> **L-01**); container/Compose hardening (`frontend-infra` -> **M-12**).
- **Refined Claims:** Confirmed that unset `CORS_ORIGIN` emits static `http://localhost:5173` (not arbitrary caller origins), whereas `"null"` in `CORS_ORIGIN` does echo `Origin: null` with `credentials: true` (**H-09**); confirmed Nodemailer folds Subject CRLF instead of injecting headers (**M-08**); and downgraded `task.controllers.js:339` inline `image/*` serving to latent defense-in-depth inside **L-01** because `multer.middleware.js` already blocks `image/svg+xml`.
