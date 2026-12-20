import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import app from "../../src/app.js";
import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import { Task } from "../../src/models/task.models.js";
import { ProjectNote } from "../../src/models/note.models.js";
import { parsePagination } from "../../src/utils/api-response.js";
import {
  emailVerificationMailgenContent,
  forgotPasswordMailgenContent,
  sendEmail,
} from "../../src/utils/mail.js";
import {
  extractFilenameFromAttachmentUrl,
  deleteFilesFromDisk,
} from "../../src/utils/storage.js";
import {
  clearMongoCollections,
  snapshotUploadDir,
  startMemoryMongo,
  startTestSmtpServer,
  stopMemoryMongo,
} from "./helpers.js";

describe("OWASP ASVS defensive audit: input validation, DB queries, file storage, and mail transport", () => {
  let mongo;
  let smtp;
  let uploads;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    smtp = await startTestSmtpServer();
    uploads = snapshotUploadDir();
  });

  beforeEach(async () => {
    await clearMongoCollections();
    smtp.clear();
    process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
    process.env.MAILTRAP_SMTP_PORT = String(smtp.port);
    process.env.MAILTRAP_SMTP_USER = "test-user";
    process.env.MAILTRAP_SMTP_PASS = "test-pass";
    process.env.MAIL_FROM = "security-test@projectcamp.local";
  });

  afterEach(() => {
    uploads.cleanupNewFiles();
  });

  afterAll(async () => {
    uploads.cleanupNewFiles();
    await smtp.close();
    await stopMemoryMongo(mongo);
  });

  async function seedProjectWithAdminAndOutsider() {
    const admin = await User.create({
      email: "secadmin@example.com",
      username: "secadmin",
      password: "Password123",
      isEmailVerified: true,
    });
    const member = await User.create({
      email: "secmember@example.com",
      username: "secmember",
      password: "Password123",
      isEmailVerified: true,
    });
    const outsider = await User.create({
      email: "secoutsider@example.com",
      username: "secoutsider",
      password: "Password123",
      isEmailVerified: true,
    });

    const project = await Project.create({
      name: "Security Audit Project",
      createdBy: admin._id,
    });
    await ProjectMember.create([
      { project: project._id, user: admin._id, role: "admin" },
      { project: project._id, user: member._id, role: "member" },
    ]);

    return {
      admin,
      member,
      outsider,
      project,
      adminToken: admin.generateAccessToken(),
      memberToken: member.generateAccessToken(),
      outsiderToken: outsider.generateAccessToken(),
    };
  }

  describe("1. Input validation, type checks, NoSQL sanitization, and Mongoose query safety", () => {
    it("rejects non-string/operator types across auth, project, task, subtask, and note payloads (400/422)", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      const taskRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ title: "Seed Task" });
      expect(taskRes.status).toBe(201);
      const taskId = taskRes.body.data._id;

      const cases = [
        [
          "post",
          "/api/v1/auth/register",
          { email: { $ne: "" }, username: ["evil"], password: 123456 },
          422,
        ],
        [
          "post",
          "/api/v1/auth/login",
          { email: { $gt: "" }, password: { $ne: "" } },
          422,
        ],
        [
          "post",
          "/api/v1/auth/forgot-password",
          { email: ["a@example.com"] },
          422,
        ],
        [
          "post",
          "/api/v1/projects",
          { name: { $ne: "p" }, description: ["arr"] },
          422,
        ],
        [
          "post",
          `/api/v1/projects/${project._id}/members`,
          { email: { $regex: ".*" }, role: "member" },
          422,
        ],
        [
          "post",
          `/api/v1/tasks/${project._id}`,
          { title: { $ne: "" }, status: ["todo"], assignedTo: { $ne: "" } },
          422,
        ],
        [
          "post",
          `/api/v1/tasks/${project._id}/t/${taskId}/subtasks`,
          { title: 12345 },
          422,
        ],
        [
          "post",
          `/api/v1/notes/${project._id}`,
          { content: { $where: "1==1" } },
          422,
        ],
      ];

      for (const [method, url, payload, expectedStatus] of cases) {
        const res = await request(app)
          [method](url)
          .set("Authorization", `Bearer ${adminToken}`)
          .send(payload);
        expect(res.status, `${method.toUpperCase()} ${url}`).toBe(expectedStatus);
        expect(res.body.success).toBe(false);
      }
    });

    it("rejects malformed ObjectId path params across projects, tasks, subtasks, and notes (400)", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      const badIds = [
        ["get", "/api/v1/projects/not-an-id"],
        ["get", "/api/v1/tasks/not-an-id"],
        ["get", `/api/v1/tasks/${project._id}/t/bad-task-id`],
        ["put", `/api/v1/tasks/${project._id}/st/bad-subtask-id`],
        ["delete", `/api/v1/tasks/${project._id}/st/bad-subtask-id`],
        ["get", `/api/v1/notes/${project._id}/n/bad-note-id`],
        ["put", `/api/v1/projects/${project._id}/members/bad-user-id`],
        ["delete", `/api/v1/projects/${project._id}/members/bad-user-id`],
      ];

      for (const [method, url] of badIds) {
        const res = await request(app)
          [method](url)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ title: "valid", content: "valid", newRole: "member" });
        expect(res.status, `${method.toUpperCase()} ${url}`).toBe(400);
        expect(res.body.success).toBe(false);
      }
    });

    it("runs sanitizeRequest after Multer on multipart routes and validates resend-email-verification", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      const multipartProbe = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title[$ne]", "1")
        .field("description", "valid");
      expect(multipartProbe.status).toBe(422);

      // Post-multer sanitizeRequest strips bracket-object keys before validation/controller
      const reqMock = {
        body: { title: "Safe", extra: { $ne: "bad", "nested.dot": "bad" } },
        params: {},
        query: {},
      };
      const { sanitizeRequest } = await import(
        "../../src/middlewares/sanitize.middleware.js"
      );
      sanitizeRequest(reqMock, {}, () => {});
      expect(reqMock.body.extra.$ne).toBeUndefined();
      expect(reqMock.body.extra["nested.dot"]).toBeUndefined();

      // POST /api/v1/auth/resend-email-verification rejects malformed email with 422
      const invalidEmailResend = await request(app)
        .post("/api/v1/auth/resend-email-verification")
        .send({ email: "not-a-valid-email" });
      expect(invalidEmailResend.status).toBe(422);
    });

    it("rejects falsy non-string assignedTo, blocks non-member task assignment (400), and requires strict booleans for isCompleted", async () => {
      const { admin, adminToken, outsider, project } =
        await seedProjectWithAdminAndOutsider();

      // 1. Non-string falsy assignedTo is rejected (422)
      const falsyBoolAssignee = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ title: "Falsy Assignee", assignedTo: false });
      expect(falsyBoolAssignee.status).toBe(422);

      // 2. Non-member user ID cannot be assigned to a task (400)
      const nonMemberAssign = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          title: "Cross-tenant Assignee",
          assignedTo: outsider._id.toString(),
        });
      expect(nonMemberAssign.status).toBe(400);

      // Valid project member succeeds (201)
      const memberAssign = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          title: "Member Assignee",
          assignedTo: admin._id.toString(),
        });
      expect(memberAssign.status).toBe(201);

      // 3. Subtask isCompleted validator enforces strict booleans (422 on "1")
      const subRes = await request(app)
        .post(
          `/api/v1/tasks/${project._id}/t/${memberAssign.body.data._id}/subtasks`
        )
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ title: "Subtask strict bool check" });
      expect(subRes.status).toBe(201);

      const strBoolUpdate = await request(app)
        .put(`/api/v1/tasks/${project._id}/st/${subRes.body.data._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ isCompleted: "1" });
      expect(strBoolUpdate.status).toBe(422);
    });

    it("enforces max length bounds across string fields and Multer fieldSize limit on multipart routes", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      const hugeJsonRes = await request(app)
        .post(`/api/v1/notes/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ content: "A".repeat(20 * 1024) });
      expect(hugeJsonRes.status).toBe(413);

      // Over 5000 chars rejected by validator (422) / over 16KB rejected by Multer fieldSize (400)
      const overMaxFieldRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Max Length Task")
        .field("description", "B".repeat(6000));
      expect(overMaxFieldRes.status).toBe(422);

      const hugeMultipartField = "B".repeat(32 * 1024);
      const multipartRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Large Description Task")
        .field("description", hugeMultipartField);
      expect(multipartRes.status).toBe(400);
    });
  });

  describe("2. Pagination bounds (negative, zero, malformed, huge page/limit)", () => {
    it("clamps negative/zero/over-limit bounds via parsePagination and observes MongoDB behavior on unbounded huge page", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      await Task.create({
        title: "Pagination Probe Task",
        project: project._id,
        assignedBy: new mongoose.Types.ObjectId(),
      });
      await ProjectNote.create({
        content: "Pagination Probe Note",
        project: project._id,
        createdBy: new mongoose.Types.ObjectId(),
      });

      // Unit checks on parsePagination behavior
      expect(parsePagination({ page: "-5", limit: "-10" })).toEqual({
        page: 1,
        limit: 1,
        skip: 0,
      });
      expect(parsePagination({ page: "0", limit: "0" })).toEqual({
        page: 1,
        limit: 1,
        skip: 0,
      });
      expect(parsePagination({ page: "100000000000000000000", limit: "999999" })).toEqual({
        page: 10000,
        limit: 100,
        skip: 999900,
      });

      // Negative, zero, and out-of-range page/limit HTTP params are rejected with 422
      for (const endpoint of [
        "/api/v1/projects",
        `/api/v1/projects/${project._id}/members`,
        `/api/v1/tasks/${project._id}`,
        `/api/v1/notes/${project._id}`,
      ]) {
        const negRes = await request(app)
          .get(`${endpoint}?page=-5&limit=-20`)
          .set("Authorization", `Bearer ${adminToken}`);
        expect(negRes.status).toBe(422);

        const zeroRes = await request(app)
          .get(`${endpoint}?page=0&limit=0`)
          .set("Authorization", `Bearer ${adminToken}`);
        expect(zeroRes.status).toBe(422);

        const hugeLimitRes = await request(app)
          .get(`${endpoint}?page=1&limit=999999`)
          .set("Authorization", `Bearer ${adminToken}`);
        expect(hugeLimitRes.status).toBe(422);

        const hugePageRes = await request(app)
          .get(`${endpoint}?page=100000000000000000000&limit=100`)
          .set("Authorization", `Bearer ${adminToken}`);
        expect(hugePageRes.status).toBe(422);
      }
    });
  });

  describe("3. Multer limits, MIME/extension checks, filename sanitization, path traversal, and cleanup", () => {
    it("rejects disallowed MIME types, >5MB oversized uploads, and >5 files without leaving orphaned files in public/images", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      // 1. Disallowed MIME type
      for (const [filename, contentType] of [
        ["script.html", "text/html"],
        ["diagram.svg", "image/svg+xml"],
        ["archive.zip", "application/zip"],
        ["binary.exe", "application/x-msdownload"],
      ]) {
        const res = await request(app)
          .post(`/api/v1/tasks/${project._id}`)
          .set("Authorization", `Bearer ${adminToken}`)
          .field("title", `Blocked ${filename}`)
          .attach("attachments", Buffer.from("blocked-content"), {
            filename,
            contentType,
          });
        expect(res.status).toBe(400);
        expect(res.body.message).toContain("Unsupported file type");
      }

      // 2. Oversized file (> 5 MB)
      const overLimitBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41);
      const oversizedRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Oversized Upload")
        .attach("attachments", overLimitBuffer, {
          filename: "oversized.txt",
          contentType: "text/plain",
        });
      expect(oversizedRes.status).toBe(400);
      expect(oversizedRes.body.message).toContain("File too large");

      // 3. Mixed valid file + invalid MIME file cleans up the earlier valid file
      const mixedRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Mixed Upload")
        .attach("attachments", Buffer.from("valid first file"), {
          filename: "first-valid.txt",
          contentType: "text/plain",
        })
        .attach("attachments", Buffer.from("invalid second file"), {
          filename: "second-bad.html",
          contentType: "text/html",
        });
      expect(mixedRes.status).toBe(400);

      // Verify zero test files remained in public/images
      const remaining = fs
        .readdirSync(uploads.uploadDir)
        .filter((f) => f !== ".gitkeep");
      expect(remaining).toHaveLength(0);
    });

    it("validates extension parity and magic-bytes, and prevents same-millisecond filename collisions via UUID prefix", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      // 1. Disguised dangerous extension (.html) with allowed Content-Type is rejected (400)
      const disguisedExtRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Disguised Extension")
        .attach("attachments", Buffer.from("<html><body>test</body></html>"), {
          filename: "disguised.html",
          contentType: "image/png",
        });
      expect(disguisedExtRes.status).toBe(400);

      // 2. Spoofed extension + Content-Type with HTML magic bytes instead of PNG header is rejected (400) and cleaned from disk
      const spoofedMagicRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Spoofed Magic Bytes")
        .attach("attachments", Buffer.from("<html><body>test</body></html>"), {
          filename: "disguised.png",
          contentType: "image/png",
        });
      expect(spoofedMagicRes.status).toBe(400);
      expect(
        fs
          .readdirSync(uploads.uploadDir)
          .filter((f) => f !== ".gitkeep")
      ).toHaveLength(0);

      // 3. Identical filenames in the same millisecond get distinct UUIDs and do not overwrite each other
      vi.spyOn(Date, "now").mockReturnValue(1735000000000);
      const collisionRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Collision Task")
        .attach("attachments", Buffer.from("first-content"), {
          filename: "same.txt",
          contentType: "text/plain",
        })
        .attach("attachments", Buffer.from("second-content"), {
          filename: "same.txt",
          contentType: "text/plain",
        });
      expect(collisionRes.status).toBe(201);
      const urls = collisionRes.body.data.attachments.map((a) => a.url);
      expect(urls[0]).not.toBe(urls[1]);
      expect(
        fs
          .readdirSync(uploads.uploadDir)
          .filter((f) => /^1735000000000-[0-9a-f-]+-same\.txt$/.test(f))
      ).toHaveLength(2);
    });

    it("blocks unauthenticated, non-member, and path traversal attempts on authenticated attachment download and storage helpers", async () => {
      const { adminToken, memberToken, outsiderToken, project } =
        await seedProjectWithAdminAndOutsider();

      const createRes = await request(app)
        .post(`/api/v1/tasks/${project._id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Download Protection")
        .attach("attachments", Buffer.from("confidential attachment"), {
          filename: "secret-doc.txt",
          contentType: "text/plain",
        });
      expect(createRes.status).toBe(201);
      const attachmentUrl = createRes.body.data.attachments[0].url;
      const savedFilename = decodeURIComponent(
        attachmentUrl.split("/attachments/").pop()
      );

      // Unauthenticated -> 401
      const unauth = await request(app).get(attachmentUrl);
      expect(unauth.status).toBe(401);

      // Non-member -> 403 (also note 403 vs 404 project-existence oracle vs non-existent projectId)
      const nonMember = await request(app)
        .get(attachmentUrl)
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(nonMember.status).toBe(403);

      const nonExistentProjectId = new mongoose.Types.ObjectId().toString();
      const missingProj = await request(app)
        .get(`/api/v1/tasks/${nonExistentProjectId}/attachments/${savedFilename}`)
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(missingProj.status).toBe(404);

      // Path traversal / invalid filename payloads -> 400 or 404 (never 200)
      const traversalPayloads = [
        "..%2F..%2Fpackage.json",
        "..%5C..%5Cpackage.json",
        "foo..bar.txt",
        "%2e%2e",
        ".hidden%00.txt",
        "sub%2Ffile.txt",
      ];
      for (const payload of traversalPayloads) {
        const res = await request(app)
          .get(`/api/v1/tasks/${project._id}/attachments/${payload}`)
          .set("Authorization", `Bearer ${memberToken}`);
        expect(res.status, `Payload ${payload}`).toBe(400);
      }

      // Cross-project attachment filename access -> 404 (must belong to task inside projectId)
      const project2Res = await request(app)
        .post("/api/v1/projects")
        .set("Authorization", `Bearer ${outsiderToken}`)
        .send({ name: "Outsider Own Project" });
      expect(project2Res.status).toBe(201);
      const crossProjectGet = await request(app)
        .get(
          `/api/v1/tasks/${project2Res.body.data._id}/attachments/${savedFilename}`
        )
        .set("Authorization", `Bearer ${outsiderToken}`);
      expect(crossProjectGet.status).toBe(404);

      // Member succeeds with nosniff and attachment disposition for text/plain
      const okDownload = await request(app)
        .get(attachmentUrl)
        .set("Authorization", `Bearer ${memberToken}`);
      expect(okDownload.status).toBe(200);
      expect(okDownload.headers["x-content-type-options"]).toBe("nosniff");
      expect(okDownload.headers["content-disposition"]).toBe(
        `attachment; filename="${savedFilename}"`
      );

      // Storage helper extractFilenameFromAttachmentUrl only inspects the final `/` segment:
      // URL-encoded traversal, backslashes, and `.` / `..` are rejected, while `../../etc/passwd` yields `passwd`
      // (deleteFilesFromDisk still confines unlinking to uploadDir via path.resolve).
      expect(extractFilenameFromAttachmentUrl("../../etc/passwd")).toBe("passwd");
      expect(extractFilenameFromAttachmentUrl("..%2fpackage.json")).toBeNull();
      expect(extractFilenameFromAttachmentUrl("sub\\file.txt")).toBeNull();
      expect(extractFilenameFromAttachmentUrl(".")).toBeNull();
      expect(extractFilenameFromAttachmentUrl("..")).toBeNull();

      // deleteFilesFromDisk ignores traversal entries and preserves outside files
      const sentinelOutside = path.resolve("package.json");
      expect(fs.existsSync(sentinelOutside)).toBe(true);
      await deleteFilesFromDisk(["../../package.json", "..%2fpackage.json"]);
      expect(fs.existsSync(sentinelOutside)).toBe(true);
    });

    it("cleans up disk files on updateTask 404/400 errors and task/project deletion", async () => {
      const { adminToken, project } = await seedProjectWithAdminAndOutsider();

      // updateTask on non-existent task cleans up uploaded file
      const missingTaskId = new mongoose.Types.ObjectId().toString();
      const update404 = await request(app)
        .put(`/api/v1/tasks/${project._id}/t/${missingTaskId}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Missing Task")
        .attach("attachments", Buffer.from("should-be-cleaned"), {
          filename: "orphan-404.txt",
          contentType: "text/plain",
        });
      expect(update404.status).toBe(404);
      expect(
        fs.readdirSync(uploads.uploadDir).some((f) => f.includes("orphan-404"))
      ).toBe(false);

      // updateTask on invalid taskId cleans up uploaded file
      const update400 = await request(app)
        .put(`/api/v1/tasks/${project._id}/t/invalid-id`)
        .set("Authorization", `Bearer ${adminToken}`)
        .field("title", "Bad ID Task")
        .attach("attachments", Buffer.from("should-be-cleaned"), {
          filename: "orphan-400.txt",
          contentType: "text/plain",
        });
      expect(update400.status).toBe(400);
      expect(
        fs.readdirSync(uploads.uploadDir).some((f) => f.includes("orphan-400"))
      ).toBe(false);
    });
  });

  describe("4. Email transport error handling, Host header injection, and recipient/subject sanitization", () => {
    it("throws on SMTP failure or missing host in production and swallows errors in non-production", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      // Staging & production fail closed on SMTP failure
      process.env.NODE_ENV = "staging";
      process.env.MAILTRAP_SMTP_HOST = "127.0.0.1";
      process.env.MAILTRAP_SMTP_PORT = "1"; // closed port

      await expect(
        sendEmail({
          email: "staging@example.com",
          subject: "Test",
          mailgenContent: emailVerificationMailgenContent(
            "staging",
            "http://localhost:5173/verify/abc"
          ),
        })
      ).rejects.toThrow();
      expect(errorSpy).toHaveBeenCalled();

      // Development mode logs & swallows transient SMTP errors cleanly
      process.env.NODE_ENV = "development";
      await expect(
        sendEmail({
          email: "dev@example.com",
          subject: "Test",
          mailgenContent: emailVerificationMailgenContent(
            "dev",
            "http://localhost:5173/verify/abc"
          ),
        })
      ).resolves.toBeUndefined();

      // Production: missing SMTP host throws
      process.env.NODE_ENV = "production";
      delete process.env.SMTP_HOST;
      delete process.env.MAILTRAP_SMTP_HOST;

      await expect(
        sendEmail({
          email: "prod@example.com",
          subject: "Prod Verify",
          mailgenContent: forgotPasswordMailgenContent(
            "prod",
            "http://localhost:5173/reset/abc"
          ),
        })
      ).rejects.toThrow("SMTP host is not configured");
    });

    it("rolls back created user and returns sanitized 503 when SMTP fails in production on register", async () => {
      process.env.NODE_ENV = "production";
      process.env.EMAIL_VERIFICATION_REDIRECT_URL =
        "https://app.example.com/verify-email";
      delete process.env.SMTP_HOST;
      delete process.env.MAILTRAP_SMTP_HOST;
      vi.spyOn(console, "error").mockImplementation(() => {});

      const regRes = await request(app).post("/api/v1/auth/register").send({
        email: "orphaned@example.com",
        username: "orphaneduser",
        password: "Password123",
      });

      expect(regRes.status).toBe(503);
      expect(regRes.body.message).not.toContain("SMTP host");

      // Rolled back cleanly so no orphaned unverified account remains in DB
      const persisted = await User.findOne({ email: "orphaned@example.com" });
      expect(persisted).toBeNull();
    });

    it("prevents Host header injection in verification/reset emails when redirect env vars are unset", async () => {
      delete process.env.EMAIL_VERIFICATION_REDIRECT_URL;
      delete process.env.FORGOT_PASSWORD_REDIRECT_URL;

      await User.create({
        email: "hostvictim@example.com",
        username: "hostvictim",
        password: "Password123",
        isEmailVerified: true,
      });

      const forgotRes = await request(app)
        .post("/api/v1/auth/forgot-password")
        .set("Host", "untrusted.attacker.test")
        .send({ email: "hostvictim@example.com" });

      expect(forgotRes.status).toBe(200);
      expect(smtp.messages).toHaveLength(1);
      expect(smtp.messages[0].decoded).not.toContain("untrusted.attacker.test");
      expect(smtp.messages[0].decoded).toContain(
        "http://localhost:5173/reset-password/"
      );
    });

    it("enforces single-recipient email validation, rejects CRLF subject injection, and escapes Mailgen username HTML", async () => {
      await expect(
        sendEmail({
          email: ["first@example.com", "second@example.com"],
          subject: "Valid Subject",
          mailgenContent: emailVerificationMailgenContent(
            "ananya",
            "http://localhost:5173/verify/tok"
          ),
        })
      ).rejects.toThrow("Recipient email must be a single string address");

      await expect(
        sendEmail({
          email: "first@example.com",
          subject: "Line1\r\nBcc: injected@example.com",
          mailgenContent: emailVerificationMailgenContent(
            "ananya",
            "http://localhost:5173/verify/tok"
          ),
        })
      ).rejects.toThrow("Email subject contains invalid characters");

      await sendEmail({
        email: "safe@example.com",
        subject: "Verify account",
        mailgenContent: emailVerificationMailgenContent(
          '<a href="https://untrusted.example.test">click</a>',
          "http://localhost:5173/verify/tok"
        ),
      });

      expect(smtp.messages).toHaveLength(1);
      const msg = smtp.messages[0];
      expect(msg.to).toHaveLength(1);
      expect(msg.decoded).not.toContain('<a href="https://untrusted.example.test">');
      expect(msg.decoded).toContain("&lt;a href=");
    });
  });
});
