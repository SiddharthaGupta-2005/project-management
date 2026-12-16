# Project Camp Frontend

A React + Vite frontend designed for **Project Camp Backend**, with full support for authentication, role-based access control (`admin`, `project_admin`, `member`), project management, Kanban & list task views, subtasks, file attachments, and project notes.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment (optional):**
   ```bash
   cp .env.example .env
   ```
   By default, Vite proxies `/api` and `/images` to `http://localhost:8000`, matching `project-camp-backend`.

3. **Run the dev server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`.

## Demo Workspace Mode

Want to preview the UI immediately without starting MongoDB or the backend? Click **Open Demo Workspace** on the sign-in screen. You can also switch your active project role (`admin`, `project_admin`, `member`) inside demo mode to see the permission matrix in action.

## Features Mapped to Backend API

- **Auth:** Register, Login, Logout, Current User, Change Password, Forgot/Reset Password, Email Verification & Resend, Automatic Access Token Refresh
- **Projects:** List user projects with member counts, Create, Update, Delete
- **Members:** List team roster, Invite by email, Update role, Remove member
- **Tasks & Subtasks:** Board (Kanban) & List views, status filtering, Create/Edit/Delete tasks, multi-file attachments (`multipart/form-data`), Subtask checklists with role-aware editing
- **Notes:** Editorial note list & detail reader with Admin CRUD controls
- **System Health:** Live backend status indicator in the sidebar via `/api/v1/healthcheck/`
