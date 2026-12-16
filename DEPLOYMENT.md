# Project Camp — Production Deployment & Client Handoff Runbook

This guide covers deploying **Project Camp** to production using either:
1. **Option A — Single-Host VPS with Docker Compose** (recommended for self-hosted deployments with bundled MongoDB, Nginx reverse proxy, and persistent Docker volumes).
2. **Option B — Managed Split Hosting (Vercel + Render / Railway + MongoDB Atlas)** (recommended for managed cloud scaling).

---

## 1. Prerequisites & Secret Generation

Before deploying to any environment, generate cryptographically strong, independent secrets for access and refresh JWTs (minimum 64 hex characters / 256 bits):

```bash
node -e "console.log('ACCESS_TOKEN_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('REFRESH_TOKEN_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

> **Startup validation:** The backend (`src/index.js`) validates `MONGODB_URI`, `ACCESS_TOKEN_SECRET`, and `REFRESH_TOKEN_SECRET` on boot and exits immediately with code `1` if any are missing or blank.

---

## 2. Production Environment Variables

### Backend Runtime Variables

| Variable | Required | Default / Example | Notes |
|---|---|---|---|
| `NODE_ENV` | Yes | `production` | Enables strict SMTP error surfacing and production cookie defaults. |
| `PORT` | No | `8000` | Express listening port inside the container/service. |
| `TRUST_PROXY` | Yes | `1` | Hop count behind reverse proxy (`1` for Render/Railway/Nginx; `2` if Cloudflare + Nginx). Required for `express-rate-limit` and `req.protocol`. |
| `MONGODB_URI` | Yes | `mongodb://mongo:27017/projectcamp` or Atlas SRV URI | MongoDB connection string. |
| `CORS_ORIGIN` | Yes | `https://app.example.com` | Comma-separated allowed origins (no trailing slash). Must match exact frontend origin when `credentials: true`. |
| `ACCESS_TOKEN_SECRET` | Yes | *(64+ char random hex)* | JWT signing secret for short-lived access tokens. |
| `ACCESS_TOKEN_EXPIRY` | No | `1d` | Access token TTL (e.g. `15m`, `1d`). |
| `REFRESH_TOKEN_SECRET` | Yes | *(64+ char random hex)* | Independent JWT signing secret for refresh tokens (hashed with SHA-256 in DB). |
| `REFRESH_TOKEN_EXPIRY` | No | `10d` | Refresh token TTL. |
| `COOKIE_SAME_SITE` | Yes | `lax` (same-origin) / `none` (cross-origin) | Set `lax` when frontend & `/api/` share a domain; set `none` for split hosting (Vercel + Render). |
| `COOKIE_SECURE` | Yes | `true` | Must be `true` in production HTTPS (and is forced `true` when `COOKIE_SAME_SITE=none`). Set `false` only for local HTTP testing. |
| `COOKIE_DOMAIN` | No | *(empty)* | Optional parent domain (e.g., `.example.com`) when sharing cookies across subdomains. |
| `UPLOAD_DIR` | No | `/app/public/images` | Directory for task attachment storage. Point to a persistent mounted volume. |
| `SMTP_HOST` | Yes | `smtp.resend.com` / `smtp.postmarkapp.com` | SMTP server host (`MAILTRAP_SMTP_HOST` also supported as fallback). |
| `SMTP_PORT` | Yes | `587` (or `465`) | SMTP port (`MAILTRAP_SMTP_PORT` fallback). |
| `SMTP_USER` | Yes | *(provider username)* | SMTP auth username (`MAILTRAP_SMTP_USER` fallback). |
| `SMTP_PASS` | Yes | *(provider API key/password)* | SMTP auth password (`MAILTRAP_SMTP_PASS` fallback). |
| `SMTP_SECURE` | No | `false` (for `587` STARTTLS) / `true` (for `465` TLS) | Explicit TLS toggle. |
| `MAIL_FROM` | Yes | `Project Camp <no-reply@example.com>` | Verified sender address matching your SPF/DKIM domain. |
| `FORGOT_PASSWORD_REDIRECT_URL` | Yes | `https://app.example.com/reset-password` | Frontend SPA route base for password reset emails (`/:token` is appended). |
| `EMAIL_VERIFICATION_REDIRECT_URL` | Yes | `https://app.example.com/verify-email` | Frontend SPA route base for email verification links (`/:token` is appended). |
| `AUTH_RATE_LIMIT_WINDOW_MS` | No | `900000` | Auth limiter window in ms (default 15 minutes). |
| `AUTH_RATE_LIMIT_MAX` | No | `30` | Max requests per IP per window on `/api/v1/auth`. |
| `API_RATE_LIMIT_WINDOW_MS` | No | `900000` | Baseline API limiter window in ms (default 15 minutes). |
| `API_RATE_LIMIT_MAX` | No | `300` | Max requests per IP per window on `/api/v1` (excludes `/auth` and `/healthcheck`). |

### Frontend Build-Time Variables (`VITE_*`)

> Vite bakes `VITE_*` variables into the static bundle at **build time** (`npm run build` / `docker build --build-arg`). Changing them requires rebuilding the frontend image/deployment.

| Variable | Docker Compose Default | Vercel / Split-Host Production | Notes |
|---|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | `https://api.example.com/api/v1` | Same-origin `/api/v1` when proxied by Nginx; full backend URL on Vercel. |
| `VITE_ENABLE_DEMO` | `false` | `false` | Keeps **"Try the demo workspace"** hidden in production builds. |
| `VITE_AUTH_MODE` | `cookie` | `cookie` (or `hybrid`) | `cookie` relies strictly on `HttpOnly` cookies (no `localStorage` tokens). Use `hybrid` only if third-party cookies are blocked in a split-domain setup. |
| `FRONTEND_PORT` | `8080` | N/A | Host port mapped to Nginx port `80` in `docker-compose.yml`. |

---

## 3. Option A — VPS Deployment with Docker Compose

`docker-compose.yml` orchestrates three services with healthchecks and named volumes:
- `mongo` (`mongo:7`) with `mongo_data:/data/db`
- `backend` (`backend/Dockerfile`, non-root `node` user, port `8000` internal) with `uploads_data:/app/public/images`
- `frontend` (`frontend/Dockerfile` -> `nginx:1.27-alpine`, port `${FRONTEND_PORT:-8080}:80`) serving the built SPA, setting `client_max_body_size 30m`, and proxying `/api/` to `http://backend:8000` (without proxying `/images/`)

### Step-by-step Setup

1. **Provision the VPS** (Ubuntu 24.04 LTS, >= 2 vCPU / 2 GB RAM) and install Docker Engine + Docker Compose v2 plugin.
2. **Clone the repository** and create a root `.env` file (never commit `.env`):

```bash
git clone <your-repo-url> project-camp
cd project-camp
cat <<'EOF' > .env
NODE_ENV=production
FRONTEND_PORT=8080
TRUST_PROXY=1

# Replace with your real production domain
CORS_ORIGIN=https://app.example.com
FORGOT_PASSWORD_REDIRECT_URL=https://app.example.com/reset-password
EMAIL_VERIFICATION_REDIRECT_URL=https://app.example.com/verify-email

# Same-origin Nginx proxy: use lax + secure=true behind HTTPS TLS proxy
COOKIE_SAME_SITE=lax
COOKIE_SECURE=true

# MongoDB (bundled service)
MONGODB_URI=mongodb://mongo:27017/projectcamp

# Generate with node crypto.randomBytes(48).toString('hex')
ACCESS_TOKEN_SECRET=REPLACE_WITH_GENERATED_ACCESS_SECRET
ACCESS_TOKEN_EXPIRY=1d
REFRESH_TOKEN_SECRET=REPLACE_WITH_GENERATED_REFRESH_SECRET
REFRESH_TOKEN_EXPIRY=10d

# Production SMTP
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=REPLACE_WITH_SMTP_USER
SMTP_PASS=REPLACE_WITH_SMTP_PASS
MAIL_FROM=Project Camp <no-reply@example.com>

# Frontend build args
VITE_API_BASE_URL=/api/v1
VITE_ENABLE_DEMO=false
VITE_AUTH_MODE=cookie
EOF
```

> **Local HTTP Smoke Test Note:** If testing Docker Compose locally on `http://localhost:8080` without HTTPS, temporarily set `CORS_ORIGIN=http://localhost:8080`, `FORGOT_PASSWORD_REDIRECT_URL=http://localhost:8080/reset-password`, `EMAIL_VERIFICATION_REDIRECT_URL=http://localhost:8080/verify-email`, and `COOKIE_SECURE=false`.

3. **Build and start the stack**:

```bash
docker compose up -d --build
docker compose ps
```

Verify all three services report `(healthy)`.

4. **Terminate TLS with a Host Reverse Proxy (Caddy or Nginx)**:
   Expose ports `80` and `443` publicly via Caddy (automatic Let's Encrypt) or Nginx + Certbot forwarding to `http://127.0.0.1:8080`. Example `Caddyfile`:

```caddyfile
app.example.com {
    request_body {
        max_size 30MB
    }
    reverse_proxy 127.0.0.1:8080
}
```

   If using a host proxy in front of the `frontend` Nginx container (`client -> Caddy/Host Nginx -> Docker frontend Nginx -> Docker backend`), set `TRUST_PROXY=2` in `.env` so Express resolves the real client IP through both hops.

---

## 4. Option B — Managed Split Hosting (Vercel + Render / Railway)

### 4.1 Backend on Render or Railway

1. Create a Web Service pointing to the `backend/` directory (either via `backend/Dockerfile` or Node 22 native runtime with `npm ci --omit=dev` and `npm start`).
2. **Attach a Persistent Disk** mounted at `/app/public/images` (e.g., Render Disk, 10 GB+) and set `UPLOAD_DIR=/app/public/images`.
   - **Critical:** Container filesystems on Render/Railway are ephemeral and wipe on every redeploy. Without a persistent disk mounted at `UPLOAD_DIR`, uploaded task attachments will return `404` after a deploy or restart.
3. Configure environment variables in the platform dashboard:
   - `NODE_ENV=production`
   - `TRUST_PROXY=1`
   - `MONGODB_URI=<MongoDB Atlas SRV URI>`
   - `CORS_ORIGIN=https://app.example.com` (your Vercel custom domain)
   - `COOKIE_SAME_SITE=none`
   - `COOKIE_SECURE=true`
   - `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `SMTP_*`, `MAIL_FROM`
   - `FORGOT_PASSWORD_REDIRECT_URL=https://app.example.com/reset-password`
   - `EMAIL_VERIFICATION_REDIRECT_URL=https://app.example.com/verify-email`
4. Set the platform **Health Check Path** to `/api/v1/healthcheck/`.

### 4.2 Frontend on Vercel

1. Import the repository into Vercel and set **Root Directory** to `frontend`.
   - `frontend/vercel.json` is already configured with `rewrites` (`"/(.*)" -> "/index.html"`) so direct visits and page reloads on `/verify-email/:token`, `/reset-password/:token`, and unknown paths resolve to the React SPA.
2. Framework Preset: **Vite** (`npm run build`, output directory `dist`).
3. Set Vercel Environment Variables (Production):
   - `VITE_API_BASE_URL=https://api.example.com/api/v1`
   - `VITE_ENABLE_DEMO=false`
   - `VITE_AUTH_MODE=cookie` (use `hybrid` only if supporting browsers that block cross-site cookies without a shared custom domain; for best security, map `app.example.com` to Vercel and `api.example.com` to Render, and optionally set `COOKIE_DOMAIN=.example.com` with `COOKIE_SAME_SITE=lax`).
4. Deploy and confirm `CORS_ORIGIN` on the backend matches the exact `https://` Vercel domain (no trailing slash).

---

## 5. HTTPS, CORS & `COOKIE_SAME_SITE` Configuration

| Topology | Frontend Origin | API URL | `COOKIE_SAME_SITE` | `COOKIE_SECURE` | `TRUST_PROXY` |
|---|---|---|---|---|---|
| VPS Docker Compose behind HTTPS proxy | `https://app.example.com` | `/api/v1` | `lax` | `true` | `1` (or `2` with double proxy) |
| Vercel + Render on **different** domains | `https://app.vercel.app` | `https://api.onrender.com/api/v1` | `none` | `true` | `1` |
| Vercel + Render on **subdomains** (`app.example.com` + `api.example.com`) | `https://app.example.com` | `https://api.example.com/api/v1` | `lax` (with `COOKIE_DOMAIN=.example.com`) or `none` | `true` | `1` |
| Local Docker Compose HTTP test | `http://localhost:8080` | `/api/v1` | `lax` | `false` | `1` |

> Browsers reject `SameSite=None` cookies unless `Secure=true` over HTTPS. Ensure `TRUST_PROXY` is set so Express trusts `X-Forwarded-Proto: https`.

---

## 6. MongoDB Atlas Setup, Backups & Legacy Index Migration

### 6.1 Dropping the Legacy `projects.name_1` Unique Index

Earlier versions of Project Camp enforced a global `unique: true` index (`name_1`) on the `projects` collection, preventing different tenants/users from creating projects with the same name. The schema now uses a compound unique index `{ name: 1, createdBy: 1 }`.

**If upgrading an existing database**, Mongoose creates the new compound index automatically, **but does not drop the old `name_1` index**. Drop it once via `mongosh`:

```javascript
// Connect to your production database first:
// mongosh "$MONGODB_URI"

db.projects.getIndexes();
db.projects.dropIndex("name_1");
db.projects.getIndexes();
// Confirm only _id_ and name_1_createdBy_1 remain
```

### 6.2 Backup & Recovery

- **MongoDB Atlas (M10+):** Enable Continuous Cloud Backup with point-in-time recovery and daily snapshots in a secondary region. For Atlas M0/Flex tiers, schedule automated `mongodump` exports to encrypted object storage (S3/R2):
  ```bash
  mongodump --uri="$MONGODB_URI" --archive="projectcamp-$(date +%F).gz" --gzip
  ```
- **VPS Docker Compose (`mongo_data` + `uploads_data`):** Back up both MongoDB and attachment files together on a cron schedule:
  ```bash
  # MongoDB logical backup
  docker compose exec -T mongo mongodump --db projectcamp --archive --gzip > "backup-mongo-$(date +%F).gz"

  # Persistent attachments volume backup
  docker run --rm -v project-management_uploads_data:/data:ro -v "$PWD":/backup alpine \
    tar czf "/backup/backup-uploads-$(date +%F).tar.gz" -C /data .
  ```
  *(Verify the exact volume name prefix with `docker volume ls`.)*

---

## 7. SMTP & DNS Deliverability Setup (SPF, DKIM, DMARC)

In production (`NODE_ENV=production`), `backend/src/utils/mail.js` surfaces SMTP connection/authentication errors rather than failing silently, so registration and password-reset flows depend on valid SMTP configuration.

1. Use a transactional SMTP provider (Postmark, Resend, Amazon SES, Brevo, or Mailgun) and verify your sending domain (e.g., `example.com`).
2. Add the required DNS records at your DNS registrar:
   - **SPF (`TXT` on `@` or mail subdomain):** Authorize your SMTP provider, e.g.:
     `v=spf1 include:spf.resend.com ~all`
   - **DKIM (`TXT` or `CNAME` selectors provided by your SMTP host):** Enables cryptographic message signing.
   - **DMARC (`TXT` on `_dmarc`):** Start with monitoring and tighten after verification:
     `v=DMARC1; p=quarantine; rua=mailto:dmarc@example.com; adkim=r; aspf=r;`
3. Ensure `MAIL_FROM` uses an address on the verified domain (e.g., `no-reply@example.com`).

---

## 8. Post-Deploy Smoke Verification Checklist

Run the following checks immediately after deploying:

1. **API Healthcheck & Security Headers:**
   ```bash
   curl -i https://app.example.com/api/v1/healthcheck/
   ```
   - Expect `HTTP/2 200`, `"database":"connected"`, `"status":"OK"`.
   - Confirm `helmet` headers (`X-Content-Type-Options: nosniff`, `Strict-Transport-Security` over HTTPS, etc.) and absence of `X-Powered-By`.

2. **Attachment Exposure Check (Must Be Closed):**
   ```bash
   curl -i https://app.example.com/images/test.png
   ```
   - Expect `404` (or SPA fallback HTML if routed via frontend) — **never** a direct static file listing or `200` image response.
   - Unauthenticated `GET /api/v1/tasks/<projectId>/attachments/<filename>` must return `401`.

3. **Frontend Production Build & Demo Gating:**
   - Open `https://app.example.com` in an incognito browser.
   - Confirm **"Try the demo workspace"** button is **not** rendered.
   - Confirm the favicon loads and there are no console/network errors.

4. **SPA Deep-Link & 404 Routing:**
   - Directly load `https://app.example.com/non-existent-route` -> confirms the custom `"404 — Page not found"` view renders cleanly.
   - Directly load `https://app.example.com/reset-password/test-token` -> confirms the Reset Password screen renders (not a host 404).

5. **End-to-End Account, Project & Attachment Flow:**
   - Register a new user -> confirm verification email arrives -> click the verification link (`/verify-email/:token`) -> sign in.
   - Attempt signing in with an unverified account -> confirm `403` with resend guidance.
   - Create a project -> create a task with an attachment -> click **Open** on the attachment in the task drawer -> confirm authenticated download succeeds (`200`).
   - *(Docker/Render disk check)* Restart the backend container/service -> click **Open** on the same attachment again -> confirm the file persists across restarts.
