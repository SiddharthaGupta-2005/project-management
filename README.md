# Project Camp — Full-Stack Project Management

A collaborative full-stack project management application built with **Node.js, Express, MongoDB (Mongoose)** and **React + Vite**, featuring JWT authentication, email verification & password recovery, project-scoped role-based access control (`admin`, `project_admin`, `member`), Kanban/list tasks, subtasks, file attachments, and project notes.

---

## Repository Structure

```text
.
├── backend/                  # Express + Mongoose REST API (port 8000)
│   ├── src/                  # Controllers, middlewares, models, routes, utils, validators
│   └── tests/                # Vitest unit & Supertest + MongoMemoryServer integration tests
├── frontend/                 # React 18 + Vite client app (port 5173)
│   ├── src/                  # API client, offline demo engine, AuthContext, pages, components
│   └── tests/                # Vitest + Testing Library unit & DOM bootstrap tests
├── e2e/                      # Playwright full-stack browser E2E suite
│   ├── start-backend-harness.mjs
│   └── tests/
└── .github/
    ├── workflows/ci.yml      # GitHub Actions CI pipeline
    └── pull_request_template.md
```

Detailed module docs:
- [Backend Documentation](backend/README.md)
- [Frontend Documentation](frontend/README.md)

---

## Quick Start

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Fill in MONGODB_URI, JWT secrets, and SMTP credentials in .env
npm run dev
```
The API listens on `http://localhost:8000` by default (`/api/v1/healthcheck/`).

### 2. Frontend
```bash
cd frontend
npm install
# Optional: cp .env.example .env (Vite proxies /api and /images to localhost:8000 by default)
npm run dev
```
Open `http://localhost:5173`. You can also click **Try the demo workspace** on the sign-in page to explore all roles without a live database.

---

## Automated Tests & Build

### Backend
```bash
cd backend
npm test                  # Unit tests (Vitest)
npm run test:integration  # Integration tests (Supertest, MongoMemoryServer, Multer, local SMTP, entrypoint)
```

### Frontend
```bash
cd frontend
npm test                  # Unit & DOM bootstrap tests (Vitest + jsdom + Testing Library)
npm run build             # Production bundle build (Vite)
```

### Cross-App E2E (Playwright)
```bash
cd e2e
npm install
npx playwright install chromium
npm test                  # Runs real Chrome against live Vite + Express + MongoMemoryServer + local SMTP
```

---

## Security & Git Hygiene
- Real `.env` files, private keys/certificates (`*.pem`, `*.key`, `*.crt`, `*.p12`), `node_modules/`, uploaded files in `backend/public/images/*`, and build/test output artifacts are excluded via `.gitignore`.
- Always copy `.env.example` rather than committing credentials.
