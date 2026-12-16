import fs from "fs";
import path from "path";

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

const deleteFilesFromDisk = async (filenamesOrUrls = []) => {
  if (!Array.isArray(filenamesOrUrls) || filenamesOrUrls.length === 0) {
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
    if (file?.path) {
      try {
        fs.rmSync(file.path, { force: true });
      } catch {
        // Ignore cleanup failures
      }
    }
  }
};

export {
  getUploadDir,
  extractFilenameFromAttachmentUrl,
  deleteFilesFromDisk,
  cleanupRequestFilesSync,
};
