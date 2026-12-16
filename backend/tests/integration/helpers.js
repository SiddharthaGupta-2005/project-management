import fs from "fs";
import net from "net";
import path from "path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

export function decodeQuotedPrintable(input = "") {
  return input
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
}

export async function startTestSmtpServer() {
  const messages = [];

  const server = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let authStage = 0;
    let current = { from: "", to: [], raw: "" };

    socket.write("220 127.0.0.1 Test SMTP Service Ready\r\n");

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
          socket.write("250 2.0.0 Ok: queued\r\n");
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
        socket.write("235 2.7.0 Authentication successful\r\n");
        return;
      }

      const upper = line.toUpperCase();
      if (upper.startsWith("EHLO")) {
        socket.write("250-127.0.0.1\r\n250 AUTH PLAIN LOGIN\r\n");
      } else if (upper.startsWith("HELO")) {
        socket.write("250 127.0.0.1\r\n");
      } else if (upper.startsWith("AUTH PLAIN")) {
        socket.write("235 2.7.0 Authentication successful\r\n");
      } else if (upper.startsWith("AUTH LOGIN")) {
        authStage = 1;
        socket.write("334 VXNlcm5hbWU6\r\n");
      } else if (upper.startsWith("MAIL FROM:")) {
        current.from = line.slice(10).trim();
        socket.write("250 2.1.0 Ok\r\n");
      } else if (upper.startsWith("RCPT TO:")) {
        current.to.push(line.slice(8).trim());
        socket.write("250 2.1.5 Ok\r\n");
      } else if (upper === "DATA") {
        inData = true;
        socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
      } else if (upper === "RSET") {
        current = { from: "", to: [], raw: "" };
        socket.write("250 2.0.0 Ok\r\n");
      } else if (upper === "NOOP") {
        socket.write("250 2.0.0 Ok\r\n");
      } else if (upper === "QUIT") {
        socket.write("221 2.0.0 Bye\r\n");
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
  const address = server.address();

  return {
    port: address.port,
    messages,
    clear: () => {
      messages.length = 0;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

export async function startMemoryMongo() {
  const mongo = await MongoMemoryServer.create();
  const uri = mongo.getUri();
  await mongoose.connect(uri);
  return { mongo, uri };
}

export async function clearMongoCollections() {
  const collections = mongoose.connection.collections;
  await Promise.all(
    Object.values(collections).map((collection) => collection.deleteMany({}))
  );
}

export async function stopMemoryMongo(mongo) {
  await mongoose.disconnect();
  if (mongo) {
    await mongo.stop();
  }
}

export function snapshotUploadDir() {
  const uploadDir = path.resolve("public", "images");
  const initial = new Set(fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir) : []);
  return {
    uploadDir,
    cleanupNewFiles: () => {
      if (!fs.existsSync(uploadDir)) return;
      for (const file of fs.readdirSync(uploadDir)) {
        if (!initial.has(file) && file !== ".gitkeep") {
          fs.rmSync(path.join(uploadDir, file), { force: true });
        }
      }
    },
  };
}
