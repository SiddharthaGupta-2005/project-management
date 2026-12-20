import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const isObjectStorageEnabled = () => {
  const driver = process.env.STORAGE_DRIVER?.trim().toLowerCase();
  if (driver === "local") {
    return false;
  }
  if (driver === "s3") {
    return true;
  }
  return Boolean(process.env.S3_BUCKET && process.env.S3_BUCKET.trim());
};

const getS3Config = () => {
  const bucket = process.env.S3_BUCKET?.trim();
  if (!bucket) {
    throw new Error("S3_BUCKET must be configured when object storage is enabled");
  }
  const region = process.env.S3_REGION?.trim() || "us-east-1";
  const endpoint = process.env.S3_ENDPOINT?.trim() || undefined;
  const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT?.trim() || endpoint;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || "";
  const forcePathStyle =
    process.env.S3_FORCE_PATH_STYLE === "true" || Boolean(endpoint);

  return {
    bucket,
    region,
    endpoint,
    publicEndpoint,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
  };
};

let cachedClientKey = "";
let cachedS3Client = null;
let cachedSignerClient = null;

const buildS3Client = (endpoint, config) => {
  const clientOpts = {
    region: config.region,
    forcePathStyle: config.forcePathStyle,
  };
  if (endpoint) {
    clientOpts.endpoint = endpoint;
  }
  if (config.accessKeyId && config.secretAccessKey) {
    clientOpts.credentials = {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    };
  }
  return new S3Client(clientOpts);
};

const getS3Clients = () => {
  const config = getS3Config();
  const key = JSON.stringify([
    config.bucket,
    config.region,
    config.endpoint || "",
    config.publicEndpoint || "",
    config.accessKeyId,
    config.secretAccessKey,
    config.forcePathStyle,
  ]);

  if (cachedS3Client && cachedSignerClient && cachedClientKey === key) {
    return {
      bucket: config.bucket,
      client: cachedS3Client,
      signerClient: cachedSignerClient,
    };
  }

  cachedClientKey = key;
  cachedS3Client = buildS3Client(config.endpoint, config);
  cachedSignerClient =
    config.publicEndpoint && config.publicEndpoint !== config.endpoint
      ? buildS3Client(config.publicEndpoint, config)
      : cachedS3Client;

  return {
    bucket: config.bucket,
    client: cachedS3Client,
    signerClient: cachedSignerClient,
  };
};

const generateSafeFilename = (originalname = "file") => {
  const original = originalname || "file";
  const rawExt = path.extname(original);
  const ext = rawExt
    ? rawExt.toLowerCase().replace(/[^a-z0-9.]/g, "_").replace(/\.+$/, "")
    : "";
  const baseName =
    path
      .basename(original, rawExt)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 64) || "file";
  return `${Date.now()}-${crypto.randomUUID()}-${baseName}${ext}`;
};

const getUploadDir = () => {
  const dir = path.resolve(
    process.env.UPLOAD_DIR || path.join("public", "images")
  );
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

const extractFilenameFromAttachmentUrl = (url) => {
  if (!url || typeof url !== "string") {
    return null;
  }

  const cleanUrl = url.split(/[?#]/)[0];
  const segments = cleanUrl.split("/");
  const lastSegment = segments[segments.length - 1];
  if (!lastSegment) {
    return null;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(lastSegment);
  } catch {
    return null;
  }

  if (
    !decoded ||
    decoded === "." ||
    decoded === ".." ||
    decoded.includes("/") ||
    decoded.includes("\\") ||
    decoded.includes("..") ||
    path.basename(decoded) !== decoded
  ) {
    return null;
  }

  return decoded;
};

const extractS3KeyFromAttachment = (entry) => {
  if (entry && typeof entry === "object" && typeof entry.key === "string") {
    const trimmedKey = entry.key.trim();
    if (trimmedKey && !trimmedKey.includes("..")) {
      return trimmedKey;
    }
  }

  const rawUrl = typeof entry === "string" ? entry : entry?.url;
  if (!rawUrl || typeof rawUrl !== "string") {
    return null;
  }

  const filename = extractFilenameFromAttachmentUrl(rawUrl);
  if (!filename) {
    return null;
  }

  const cleanUrl = rawUrl.split(/[?#]/)[0];
  const match = cleanUrl.match(/\/tasks\/([a-f0-9]{24})\/attachments\//i);
  if (!match) {
    return null;
  }

  return `tasks/${match[1]}/${filename}`;
};

const deleteS3Keys = async (keys = []) => {
  const validKeys = keys.filter(
    (k) => typeof k === "string" && k.length > 0 && !k.includes("..")
  );
  if (validKeys.length === 0) {
    return;
  }

  const { bucket, client } = getS3Clients();
  for (let i = 0; i < validKeys.length; i += 1000) {
    const batch = validKeys.slice(i, i + 1000);
    await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }
};

const uploadAttachmentsToStorage = async (files = [], projectId) => {
  if (!Array.isArray(files) || files.length === 0) {
    return [];
  }

  if (!isObjectStorageEnabled()) {
    return files.map((file) => ({
      url: `/api/v1/tasks/${projectId}/attachments/${encodeURIComponent(file.filename)}`,
      mimetype: file.mimetype,
      size: file.size,
    }));
  }

  const { bucket, client } = getS3Clients();
  const uploadedKeys = [];
  const attachments = [];

  try {
    for (const file of files) {
      const safeFilename =
        file.filename || generateSafeFilename(file.originalname);
      const key = `tasks/${projectId}/${safeFilename}`;
      const body = file.buffer
        ? file.buffer
        : await fs.promises.readFile(file.path);

      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: file.mimetype,
          ContentDisposition: "attachment",
        })
      );

      uploadedKeys.push(key);
      attachments.push({
        url: `/api/v1/tasks/${projectId}/attachments/${encodeURIComponent(safeFilename)}`,
        key,
        mimetype: file.mimetype,
        size: file.size,
      });
    }

    return attachments;
  } catch (error) {
    if (uploadedKeys.length > 0) {
      await deleteS3Keys(uploadedKeys).catch((cleanupErr) => {
        console.error(
          "Failed to roll back uploaded S3 objects:",
          cleanupErr?.message || cleanupErr
        );
      });
    }
    throw error;
  }
};

const SAFE_INLINE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
]);

const getSignedAttachmentDownloadUrl = async ({
  key,
  filename,
  mimetype = "application/octet-stream",
}) => {
  const { bucket, signerClient } = getS3Clients();
  const ttlRaw = Number(process.env.S3_SIGNED_URL_TTL_SECONDS);
  const expiresIn =
    Number.isFinite(ttlRaw) && ttlRaw > 0
      ? Math.min(Math.max(Math.floor(ttlRaw), 10), 3600)
      : 60;
  const isInline = SAFE_INLINE_MIME_TYPES.has(mimetype);
  const disposition = isInline ? "inline" : "attachment";

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    ResponseContentType: mimetype,
    ResponseContentDisposition: `${disposition}; filename="${filename}"`,
  });

  return getSignedUrl(signerClient, command, { expiresIn });
};

const deleteFilesFromDisk = async (filenamesOrUrls = []) => {
  if (!Array.isArray(filenamesOrUrls) || filenamesOrUrls.length === 0) {
    return;
  }

  if (isObjectStorageEnabled()) {
    const keys = filenamesOrUrls
      .map(extractS3KeyFromAttachment)
      .filter(Boolean);
    try {
      await deleteS3Keys(keys);
    } catch (err) {
      console.error(
        "Failed to delete attachment objects from S3:",
        err?.message || err
      );
    }
    return;
  }

  const uploadDir = getUploadDir();

  await Promise.all(
    filenamesOrUrls.map(async (entry) => {
      const raw = typeof entry === "string" ? entry : entry?.url;
      const filename = extractFilenameFromAttachmentUrl(raw);
      if (!filename) {
        return;
      }

      const filePath = path.resolve(uploadDir, filename);
      if (!filePath.startsWith(uploadDir + path.sep)) {
        return;
      }

      try {
        await fs.promises.unlink(filePath);
      } catch (err) {
        if (err?.code !== "ENOENT") {
          console.error(
            `Failed to delete attachment file "${filename}":`,
            err?.message || err
          );
        }
      }
    })
  );
};

const deleteStoredFiles = deleteFilesFromDisk;

const cleanupRequestFilesSync = (req) => {
  if (!req) {
    return;
  }

  const files = [];
  if (Array.isArray(req.files)) {
    files.push(...req.files);
  } else if (req.files && typeof req.files === "object") {
    for (const group of Object.values(req.files)) {
      if (Array.isArray(group)) {
        files.push(...group);
      }
    }
  }
  if (req.file) {
    files.push(req.file);
  }

  for (const file of files) {
    if (file?.buffer) {
      file.buffer = undefined;
    }
    if (file?.path) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch {
        // Ignore cleanup failures
      }
    }
  }
};

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

const startsWithBytes = (buf, expected, offset = 0) => {
  if (!buf || buf.length < offset + expected.length) {
    return false;
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (buf[offset + i] !== expected[i]) {
      return false;
    }
  }
  return true;
};

const isValidPlainTextBuffer = (buf) => {
  if (!buf || buf.length === 0) {
    return true;
  }
  if (buf.includes(0x00)) {
    return false;
  }
  try {
    utf8Decoder.decode(buf);
    return true;
  } catch {
    return false;
  }
};

const verifyBufferMatchesMimeType = (buf, mimetype, fullBuffer = buf) => {
  if (!Buffer.isBuffer(buf) || !mimetype) {
    return false;
  }

  switch (mimetype) {
    case "image/png":
      return startsWithBytes(buf, [
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
    case "image/jpeg":
      return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
    case "image/gif":
      return (
        startsWithBytes(buf, Buffer.from("GIF87a")) ||
        startsWithBytes(buf, Buffer.from("GIF89a"))
      );
    case "image/webp":
      return (
        buf.length >= 12 &&
        startsWithBytes(buf, Buffer.from("RIFF"), 0) &&
        startsWithBytes(buf, Buffer.from("WEBP"), 8)
      );
    case "application/pdf": {
      const trimmed = buf
        .toString("latin1", 0, Math.min(buf.length, 32))
        .replace(/^\xEF\xBB\xBF/, "")
        .trimStart();
      return trimmed.startsWith("%PDF-");
    }
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return (
        startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWithBytes(buf, [0x50, 0x4b, 0x07, 0x08])
      );
    case "application/msword":
    case "application/vnd.ms-excel":
      return startsWithBytes(buf, [
        0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
      ]);
    case "text/plain":
      return isValidPlainTextBuffer(fullBuffer);
    default:
      return false;
  }
};

const verifyFileMatchesMimeType = async (fileOrBuffer, mimetype) => {
  if (!fileOrBuffer || !mimetype) {
    return false;
  }

  if (Buffer.isBuffer(fileOrBuffer)) {
    const header = fileOrBuffer.subarray(0, 4096);
    return verifyBufferMatchesMimeType(header, mimetype, fileOrBuffer);
  }

  let handle;
  try {
    handle = await fs.promises.open(fileOrBuffer, "r");
    const stat = await handle.stat();
    const headerLen = Math.min(stat.size, 4096);
    const buf = Buffer.alloc(headerLen);
    if (headerLen > 0) {
      await handle.read(buf, 0, headerLen, 0);
    }

    if (mimetype === "text/plain" && stat.size > 4096) {
      const fullBuf = await fs.promises.readFile(fileOrBuffer);
      return verifyBufferMatchesMimeType(buf, mimetype, fullBuf);
    }

    return verifyBufferMatchesMimeType(buf, mimetype, buf);
  } catch {
    return false;
  } finally {
    await handle?.close();
  }
};

export {
  isObjectStorageEnabled,
  generateSafeFilename,
  getUploadDir,
  extractFilenameFromAttachmentUrl,
  extractS3KeyFromAttachment,
  uploadAttachmentsToStorage,
  getSignedAttachmentDownloadUrl,
  deleteFilesFromDisk,
  deleteStoredFiles,
  cleanupRequestFilesSync,
  verifyFileMatchesMimeType,
};
