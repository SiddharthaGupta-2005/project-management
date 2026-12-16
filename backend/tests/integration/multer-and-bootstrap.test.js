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

  it("writes multipart task attachments to public/images, serves them via static middleware, and rejects invalid uploads", async () => {
    const admin = await User.create({
      email: "uploader@example.com",
      username: "uploader",
      password: "Password123",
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
    const token = admin.generateAccessToken();

    // 1. Valid upload writes sanitized file to disk and serves over GET /images/...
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

    const savedFilename = attachments[0].url.split("/images/").pop();
    expect(savedFilename).toMatch(/^\d+-spec__v1_\.txt$/);
    const diskPath = path.join(uploads.uploadDir, savedFilename);
    expect(fs.existsSync(diskPath)).toBe(true);
    expect(fs.readFileSync(diskPath, "utf8")).toBe("hello file body");

    const staticRes = await request(app).get(`/images/${savedFilename}`);
    expect(staticRes.status).toBe(200);
    expect(staticRes.text).toBe("hello file body");

    // 2. Append second file on PUT task update
    const taskId = createRes.body.data._id;
    const updateRes = await request(app)
      .put(`/api/v1/tasks/${project._id}/t/${taskId}`)
      .set("Authorization", `Bearer ${token}`)
      .field("title", "With Two Attachments")
      .attach("attachments", Buffer.from("PNGDATA"), {
        filename: "preview.png",
        contentType: "image/png",
      });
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
});
