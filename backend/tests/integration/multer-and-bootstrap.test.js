import fs from "fs";
import net from "net";
import path from "path";
import { spawn } from "child_process";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { User } from "../../src/models/user.models.js";
import { Project } from "../../src/models/project.models.js";
import { ProjectMember } from "../../src/models/projectmember.models.js";
import {
  clearMongoCollections,
  snapshotUploadDir,
  startMemoryMongo,
  stopMemoryMongo,
} from "./helpers.js";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

describe("Multer real disk uploads and backend/src/index.js process bootstrap", () => {
  let mongo;
  let mongoUri;
  let uploads;

  beforeAll(async () => {
    const started = await startMemoryMongo();
    mongo = started.mongo;
    mongoUri = started.uri;
    uploads = snapshotUploadDir();
  });

  beforeEach(async () => {
    await clearMongoCollections();
  });

  afterEach(() => {
    uploads.cleanupNewFiles();
  });

  afterAll(async () => {
    uploads.cleanupNewFiles();
    await stopMemoryMongo(mongo);
  });

  it("writes multipart task attachments to disk, serves them via authenticated route (401/403/200), blocks /images/, and rejects invalid uploads", async () => {
    const admin = await User.create({
      email: "uploader@example.com",
      username: "uploader",
      password: "Password123",
      isEmailVerified: true,
    });
    const member = await User.create({
      email: "projmember@example.com",
      username: "projmember",
      password: "Password123",
      isEmailVerified: true,
    });
    const outsider = await User.create({
      email: "outsider@example.com",
      username: "outsider",
      password: "Password123",
      isEmailVerified: true,
    });
    const project = await Project.create({
      name: "Files Project",
      createdBy: admin._id,
    });
    await ProjectMember.create({
      project: project._id,
      user: admin._id,
      role: "admin",
    });
    await ProjectMember.create({
      project: project._id,
      user: member._id,
      role: "member",
    });
    const token = admin.generateAccessToken();
    const memberToken = member.generateAccessToken();
    const outsiderToken = outsider.generateAccessToken();

    // 1. Valid upload writes sanitized file to disk, blocks /images/, and enforces auth + membership on download route
    const createRes = await request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "With Attachment")
      .attach("attachments", Buffer.from("hello file body"), {
        filename: "spec (v1).txt",
        contentType: "text/plain",
      });

    expect(createRes.status).toBe(201);
    const attachments = createRes.body.data.attachments;
    expect(attachments).toHaveLength(1);

    const attachmentUrl = attachments[0].url;
    expect(attachmentUrl).toMatch(
      new RegExp(`^/api/v1/tasks/${project._id}/attachments/`)
    );
    const savedFilename = decodeURIComponent(
      attachmentUrl.split("/attachments/").pop()
    );
    expect(savedFilename).toMatch(/^\d+-[0-9a-f-]+-spec__v1_\.txt$/);
    const diskPath = path.join(uploads.uploadDir, savedFilename);
    expect(fs.existsSync(diskPath)).toBe(true);
    expect(fs.readFileSync(diskPath, "utf8")).toBe("hello file body");

    // Public /images/ static path must not be exposed
    const staticRes = await request(app).get(`/images/${savedFilename}`);
    expect(staticRes.status).toBe(404);

    // Authenticated attachment route checks: 401 unauthenticated, 403 non-member, 200 member
    const unauthAttRes = await request(app).get(attachmentUrl);
    expect(unauthAttRes.status).toBe(401);

    const outsiderAttRes = await request(app)
      .get(attachmentUrl)
      .set("Authorization", `Bearer ${outsiderToken}`);
    expect(outsiderAttRes.status).toBe(403);

    const memberAttRes = await request(app)
      .get(attachmentUrl)
      .set("Authorization", `Bearer ${memberToken}`);
    expect(memberAttRes.status).toBe(200);
    expect(memberAttRes.text).toBe("hello file body");

    // 2. Append second file on PUT task update
    const taskId = createRes.body.data._id;
    const updateRes = await request(app)
      .put(`/api/v1/tasks/${project._id}/t/${taskId}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "With Two Attachments")
      .attach(
        "attachments",
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
        {
          filename: "preview.png",
          contentType: "image/png",
        }
      );
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.attachments).toHaveLength(2);

    // 3. Reject unsupported MIME type without writing it to disk
    const badMimeRes = await request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Bad Mime")
      .attach("attachments", Buffer.from("MZ"), {
        filename: "payload.exe",
        contentType: "application/x-msdownload",
      });
    expect(badMimeRes.status).toBe(400);
    expect(badMimeRes.body.message).toContain("Unsupported file type");
    expect(
      fs.readdirSync(uploads.uploadDir).some((f) => f.includes("payload"))
    ).toBe(false);

    // 4. Reject more than 5 attachments via MulterError -> 400
    let multiReq = request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Too Many Files");
    for (let i = 0; i < 6; i++) {
      multiReq = multiReq.attach("attachments", Buffer.from(`f${i}`), {
        filename: `doc${i}.txt`,
        contentType: "text/plain",
      });
    }
    const tooManyRes = await multiReq;
    expect(tooManyRes.status).toBe(400);
  });

  it("boots backend/src/index.js against MongoDB and responds to HTTP healthcheck, and exits 1 when MongoDB is unreachable", async () => {
    const backendDir = path.resolve(".");
    const httpPort = await getFreePort();

    // 1. Healthy startup
    const child = spawn(process.execPath, ["src/index.js"], {
      cwd: backendDir,
      env: {
        ...process.env,
        PORT: String(httpPort),
        MONGODB_URI: mongoUri,
        CORS_ORIGIN: "http://localhost:5173",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    try {
      await new Promise((resolve, reject) => {
        let out = "";
        let errOut = "";
        const timer = setTimeout(
          () => reject(new Error(`Backend boot timeout. out=${out} err=${errOut}`)),
          15000
        );
        child.stdout.on("data", (chunk) => {
          out += chunk.toString();
          if (out.includes(`http://localhost:${httpPort}`)) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.stderr.on("data", (chunk) => {
          errOut += chunk.toString();
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`Backend exited early with code ${code}: ${errOut}`));
        });
      });

      const res = await fetch(`http://127.0.0.1:${httpPort}/api/v1/healthcheck/`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.data.status).toBe("OK");
    } finally {
      child.kill("SIGTERM");
      await new Promise((resolve) => child.once("exit", resolve));
    }

    // 2. Unreachable MongoDB URI causes exit code 1
    const closedPort = await getFreePort();
    const failingChild = spawn(process.execPath, ["src/index.js"], {
      cwd: backendDir,
      env: {
        ...process.env,
        PORT: String(await getFreePort()),
        MONGODB_URI: `mongodb://127.0.0.1:${closedPort}/faildb?serverSelectionTimeoutMS=400`,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const exitResult = await new Promise((resolve) => {
      let errOut = "";
      failingChild.stderr.on("data", (chunk) => {
        errOut += chunk.toString();
      });
      failingChild.once("exit", (code) => resolve({ code, errOut }));
    });

    expect(exitResult.code).toBe(1);
    expect(exitResult.errOut).toContain("MongoDB connection error:");
  });

  it("cleans up uploaded attachment files on failed multipart validation (422), deleteTask, and deleteProject", async () => {
    const admin = await User.create({
      email: "cleaner@example.com",
      username: "cleaner",
      password: "Password123",
      isEmailVerified: true,
    });
    const project = await Project.create({
      name: "Cleanup Project",
      createdBy: admin._id,
    });
    await ProjectMember.create({
      project: project._id,
      user: admin._id,
      role: "admin",
    });
    const token = admin.generateAccessToken();

    // 1. Failed multipart validation (422) removes uploaded file from disk
    const invalidRes = await request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "   ")
      .attach("attachments", Buffer.from("orphaned-on-422"), {
        filename: "orphan422.txt",
        contentType: "text/plain",
      });
    expect(invalidRes.status).toBe(422);
    expect(
      fs.readdirSync(uploads.uploadDir).some((f) => f.includes("orphan422"))
    ).toBe(false);

    // 2. deleteTask removes attached file from disk
    const task1Res = await request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Task One")
      .attach("attachments", Buffer.from("task1-file"), {
        filename: "task1del.txt",
        contentType: "text/plain",
      });
    expect(task1Res.status).toBe(201);
    const task1File = decodeURIComponent(
      task1Res.body.data.attachments[0].url.split("/attachments/").pop()
    );
    const task1Path = path.join(uploads.uploadDir, task1File);
    expect(fs.existsSync(task1Path)).toBe(true);

    const delTaskRes = await request(app)
      .delete(`/api/v1/tasks/${project._id}/t/${task1Res.body.data._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delTaskRes.status).toBe(200);
    expect(fs.existsSync(task1Path)).toBe(false);

    // 3. deleteProject removes remaining task attachment files from disk
    const task2Res = await request(app)
      .post(`/api/v1/tasks/${project._id}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "Task Two")
      .attach("attachments", Buffer.from("task2-file"), {
        filename: "task2projdel.txt",
        contentType: "text/plain",
      });
    expect(task2Res.status).toBe(201);
    const task2File = decodeURIComponent(
      task2Res.body.data.attachments[0].url.split("/attachments/").pop()
    );
    const task2Path = path.join(uploads.uploadDir, task2File);
    expect(fs.existsSync(task2Path)).toBe(true);

    const delProjRes = await request(app)
      .delete(`/api/v1/projects/${project._id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delProjRes.status).toBe(200);
    expect(fs.existsSync(task2Path)).toBe(false);
  });

  it.each(["MONGODB_URI", "ACCESS_TOKEN_SECRET", "REFRESH_TOKEN_SECRET"])(
    "exits non-zero during startup when required env var %s is missing",
    async (missingKey) => {
      const backendDir = path.resolve(".");
      const env = {
        ...process.env,
        PORT: String(await getFreePort()),
        MONGODB_URI: mongoUri,
        ACCESS_TOKEN_SECRET: "boot-access-secret-1234567890",
        REFRESH_TOKEN_SECRET: "boot-refresh-secret-1234567890",
      };
      env[missingKey] = "";

      const child = spawn(process.execPath, ["src/index.js"], {
        cwd: backendDir,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const exitResult = await new Promise((resolve) => {
        let errOut = "";
        child.stderr.on("data", (chunk) => {
          errOut += chunk.toString();
        });
        child.once("exit", (code) => resolve({ code, errOut }));
      });

      expect(exitResult.code).toBe(1);
      expect(exitResult.errOut).toContain("Missing required environment variables:");
      expect(exitResult.errOut).toContain(missingKey);
    }
  );
});
