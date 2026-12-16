import fs from "fs";
import http from "http";
import net from "net";
import path from "path";
import { spawn } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(__dirname, "../backend");
const requireFromBackend = createRequire(path.join(backendDir, "package.json"));
const mongoose = requireFromBackend("mongoose");
const { MongoMemoryServer } = requireFromBackend("mongodb-memory-server");

const API_PORT = Number(process.env.E2E_API_PORT || 8100);
const CONTROL_PORT = Number(process.env.E2E_CONTROL_PORT || 8101);
const FRONTEND_URL = process.env.E2E_FRONTEND_URL || "http://localhost:5174";

function decodeQuotedPrintable(input = "") {
  return input
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

async function startSmtpServer() {
  const messages = [];
  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let authStage = 0;
    let current = { from: "", to: [], raw: "" };

    socket.write("220 127.0.0.1 E2E SMTP Ready\r\n");

    const processLine = (line) => {
      if (inData) {
        if (line === ".") {
          inData = false;
          messages.push({
            from: current.from,
            to: current.to,
            raw: current.raw,
            decoded: decodeQuotedPrintable(current.raw),
          });
          current = { from: "", to: [], raw: "" };
          socket.write("250 2.0.0 Ok\r\n");
        } else {
          current.raw += `${line.startsWith("..") ? line.slice(1) : line}\n`;
        }
        return;
      }

      if (authStage === 1) {
        authStage = 2;
        socket.write("334 UGFzc3dvcmQ6\r\n");
        return;
      }
      if (authStage === 2) {
        authStage = 0;
        socket.write("235 Authentication successful\r\n");
        return;
      }

      const upper = line.toUpperCase();
      if (upper.startsWith("EHLO")) {
        socket.write("250-127.0.0.1\r\n250 AUTH PLAIN LOGIN\r\n");
      } else if (upper.startsWith("HELO")) {
        socket.write("250 127.0.0.1\r\n");
      } else if (upper.startsWith("AUTH PLAIN")) {
        socket.write("235 Authentication successful\r\n");
      } else if (upper.startsWith("AUTH LOGIN")) {
        authStage = 1;
        socket.write("334 VXNlcm5hbWU6\r\n");
      } else if (upper.startsWith("MAIL FROM:")) {
        current.from = line.slice(10).trim();
        socket.write("250 Ok\r\n");
      } else if (upper.startsWith("RCPT TO:")) {
        current.to.push(line.slice(8).trim());
        socket.write("250 Ok\r\n");
      } else if (upper === "DATA") {
        inData = true;
        socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
      } else if (upper === "QUIT") {
        socket.write("221 Bye\r\n");
        socket.end();
      } else {
        socket.write("250 Ok\r\n");
      }
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let idx;
      while ((idx = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        processLine(line);
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, port: server.address().port, messages };
}

function cleanupUploadDir(uploadDir, baseline) {
  if (!fs.existsSync(uploadDir)) return;
  for (const name of fs.readdirSync(uploadDir)) {
    if (!baseline.has(name) && name !== ".gitkeep") {
      fs.rmSync(path.join(uploadDir, name), { force: true });
    }
  }
}

async function main() {
  const uploadDir = path.join(backendDir, "public", "images");
  const baselineFiles = new Set(
    fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir) : []
  );

  const mongo = await MongoMemoryServer.create();
  const mongoUri = mongo.getUri();
  await mongoose.connect(mongoUri);

  const smtp = await startSmtpServer();

  const controlServer = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET" && req.url === "/emails") {
      res.end(JSON.stringify({ messages: smtp.messages }));
      return;
    }
    if (req.method === "POST" && req.url === "/reset") {
      smtp.messages.length = 0;
      const collections = await mongoose.connection.db
        .listCollections()
        .toArray();
      await Promise.all(
        collections.map((col) =>
          mongoose.connection.db.collection(col.name).deleteMany({})
        )
      );
      cleanupUploadDir(uploadDir, baselineFiles);
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "Not found" }));
  });

  await new Promise((resolve) =>
    controlServer.listen(CONTROL_PORT, "127.0.0.1", resolve)
  );

  const backendChild = spawn(process.execPath, ["src/index.js"], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(API_PORT),
      MONGODB_URI: mongoUri,
      CORS_ORIGIN: FRONTEND_URL,
      ACCESS_TOKEN_SECRET: "e2e-access-secret-1234567890",
      ACCESS_TOKEN_EXPIRY: "1d",
      REFRESH_TOKEN_SECRET: "e2e-refresh-secret-1234567890",
      REFRESH_TOKEN_EXPIRY: "10d",
      MAILTRAP_SMTP_HOST: "127.0.0.1",
      MAILTRAP_SMTP_PORT: String(smtp.port),
      MAILTRAP_SMTP_USER: "e2e-user",
      MAILTRAP_SMTP_PASS: "e2e-pass",
      MAIL_FROM: "e2e@projectcamp.local",
      EMAIL_VERIFICATION_REDIRECT_URL: `${FRONTEND_URL}/verify-email`,
      FORGOT_PASSWORD_REDIRECT_URL: `${FRONTEND_URL}/reset-password`,
    },
    stdio: "inherit",
  });

  const shutdown = async () => {
    backendChild.kill("SIGTERM");
    controlServer.close();
    smtp.server.close();
    cleanupUploadDir(uploadDir, baselineFiles);
    await mongoose.disconnect().catch(() => {});
    await mongo.stop().catch(() => {});
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  backendChild.on("exit", (code) => {
    if (code !== null && code !== 0) {
      process.exit(code);
    }
  });
}

main().catch((err) => {
  console.error("E2E backend harness error:", err);
  process.exit(1);
});
