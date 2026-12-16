# Project Camp Backend

**Version:** 1.0.0  
A RESTful API service built with Node.js, Express, and MongoDB (Mongoose) for collaborative project management, featuring JWT authentication, role-based access control (RBAC), task/subtask hierarchies, file attachments, and project notes.

## Tech Stack

- **Runtime & Framework:** Node.js (ESM), Express
- **Database:** MongoDB with Mongoose
- **Authentication & Security:** JWT (access + refresh tokens), `bcryptjs`, `cookie-parser`, `cors`
- **Validation:** `express-validator`
- **File Uploads:** `multer` (stored in `public/images`)
- **Email Notifications:** `nodemailer` + `mailgen`

## Setup & Installation

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Update `.env` with your `MONGODB_URI`, JWT secrets, and SMTP credentials (e.g., Mailtrap).

3. **Run the server:**
   ```bash
   # Development (with nodemon)
   npm run dev

   # Production
   npm start
   ```

## Roles & Permissions

- `admin`: Full project access (update/delete project, manage members, CRUD tasks/subtasks/notes)
- `project_admin`: Create/update/delete tasks and subtasks; view project, members, and notes
- `member`: View project, tasks, and notes; update subtask completion status (`isCompleted`)

## API Endpoints

### Health Check (`/api/v1/healthcheck`)
| Method | Endpoint | Access | Description |
| ------ | -------- | ------ | ----------- |
| GET | `/` | Public | System health status |

### Authentication (`/api/v1/auth`)
| Method | Endpoint | Access | Description |
| ------ | -------- | ------ | ----------- |
| POST | `/register` | Public | Register a new user and send verification email |
| POST | `/login` | Public | Authenticate user and issue JWT tokens |
| POST | `/logout` | Authenticated | Clear refresh token and auth cookies |
| GET | `/current-user` | Authenticated | Fetch authenticated user profile |
| POST | `/change-password` | Authenticated | Change current password |
| POST | `/refresh-token` | Public (Refresh Token) | Rotate access and refresh tokens |
| GET | `/verify-email/:verificationToken` | Public | Verify email address |
| POST | `/forgot-password` | Public | Send password reset email |
| POST | `/reset-password/:resetToken` | Public | Reset password with token |
| POST | `/resend-email-verification` | Authenticated | Resend verification email |

### Projects & Members (`/api/v1/projects`)
| Method | Endpoint | Access | Description |
| ------ | -------- | ------ | ----------- |
| GET | `/` | Authenticated | List user's projects with member count |
| POST | `/` | Authenticated | Create a new project (creator becomes `admin`) |
| GET | `/:projectId` | Member+ | Get project details |
| PUT | `/:projectId` | Admin | Update project details |
| DELETE | `/:projectId` | Admin | Delete project and associated records |
| GET | `/:projectId/members` | Member+ | List project team members |
| POST | `/:projectId/members` | Admin | Add/update project member by email |
| PUT | `/:projectId/members/:userId` | Admin | Update a member's role |
| DELETE | `/:projectId/members/:userId` | Admin | Remove a member from the project |

### Tasks & Subtasks (`/api/v1/tasks`)
| Method | Endpoint | Access | Description |
| ------ | -------- | ------ | ----------- |
| GET | `/:projectId` | Member+ | List tasks in a project |
| POST | `/:projectId` | Admin, Project Admin | Create a task (supports `multipart/form-data` `attachments`) |
| GET | `/:projectId/t/:taskId` | Member+ | Get task details with subtasks |
| PUT | `/:projectId/t/:taskId` | Admin, Project Admin | Update task details, status, or add attachments |
| DELETE | `/:projectId/t/:taskId` | Admin, Project Admin | Delete task and its subtasks |
| POST | `/:projectId/t/:taskId/subtasks` | Admin, Project Admin | Create a subtask |
| PUT | `/:projectId/st/:subTaskId` | Member+ | Update subtask (members may update `isCompleted` only) |
| DELETE | `/:projectId/st/:subTaskId` | Admin, Project Admin | Delete a subtask |

### Project Notes (`/api/v1/notes`)
| Method | Endpoint | Access | Description |
| ------ | -------- | ------ | ----------- |
| GET | `/:projectId` | Member+ | List project notes |
| POST | `/:projectId` | Admin | Create a project note |
| GET | `/:projectId/n/:noteId` | Member+ | Get note details |
| PUT | `/:projectId/n/:noteId` | Admin | Update a note |
| DELETE | `/:projectId/n/:noteId` | Admin | Delete a note |
