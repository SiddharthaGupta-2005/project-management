import multer from "multer";
import path from "path";
import { ApiError } from "../utils/api-error.js";
import {
  cleanupRequestFilesSync,
  generateSafeFilename,
  getUploadDir,
  isObjectStorageEnabled,
  verifyFileMatchesMimeType,
} from "../utils/storage.js";

const MIME_TO_EXTENSIONS = {
  "image/jpeg": new Set([".jpg", ".jpeg"]),
  "image/png": new Set([".png"]),
  "image/gif": new Set([".gif"]),
  "image/webp": new Set([".webp"]),
  "application/pdf": new Set([".pdf"]),
  "text/plain": new Set([".txt"]),
  "application/msword": new Set([".doc"]),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    new Set([".docx"]),
  "application/vnd.ms-excel": new Set([".xls"]),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    new Set([".xlsx"]),
};

const ALLOWED_MIME_TYPES = new Set(Object.keys(MIME_TO_EXTENSIONS));

const diskStorage = multer.diskStorage({
  destination: function (_req, _file, cb) {
    cb(null, getUploadDir());
  },
  filename: function (_req, file, cb) {
    cb(null, generateSafeFilename(file.originalname));
  },
});

const memoryStorage = multer.memoryStorage();

const storage = {
  getDestination: diskStorage.getDestination,
  getFilename: diskStorage.getFilename,
  _handleFile(req, file, cb) {
    const engine = isObjectStorageEnabled() ? memoryStorage : diskStorage;
    return engine._handleFile(req, file, cb);
  },
  _removeFile(req, file, cb) {
    const engine = file?.buffer ? memoryStorage : diskStorage;
    return engine._removeFile(req, file, cb);
  },
};

const fileFilter = (_req, file, cb) => {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(
      new ApiError(
        400,
        `Unsupported file type: ${file.mimetype}. Allowed types: images, PDF, text, Word, and Excel files.`
      ),
      false
    );
    return;
  }

  const ext = path.extname(file.originalname || "").trim().toLowerCase();
  const allowedExts = MIME_TO_EXTENSIONS[file.mimetype];
  if (!ext || !allowedExts.has(ext)) {
    cb(
      new ApiError(
        400,
        `File extension "${ext || "none"}" does not match declared file type ${file.mimetype}.`
      ),
      false
    );
    return;
  }

  cb(null, true);
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB per file
    files: 5,
    fieldSize: 16 * 1024, // 16 KB per text field
    fields: 20,
    parts: 30,
  },
});

export const validateUploadedFiles = async (req, _res, next) => {
  const files = Array.isArray(req.files)
    ? req.files
    : req.file
      ? [req.file]
      : [];

  if (files.length === 0) {
    return next();
  }

  try {
    for (const file of files) {
      const source = file.buffer || file.path;
      const valid = await verifyFileMatchesMimeType(source, file.mimetype);
      if (!valid) {
        cleanupRequestFilesSync(req);
        return next(
          new ApiError(
            400,
            `Uploaded file content does not match declared type ${file.mimetype}`
          )
        );
      }
    }
    return next();
  } catch (error) {
    cleanupRequestFilesSync(req);
    return next(error);
  }
};
