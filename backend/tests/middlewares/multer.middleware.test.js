import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { upload } from "../../src/middlewares/multer.middleware.js";
import { ApiError } from "../../src/utils/api-error.js";

describe("multer upload middleware", () => {
  it("enforces 5 MB file size limit and max 5 files", () => {
    expect(upload.limits).toEqual({
      fileSize: 5 * 1024 * 1024,
      files: 5,
    });
  });

  it("stores files in resolved public/images directory and sanitizes filenames and extensions", () => {
    delete process.env.UPLOAD_DIR;
    const destCb = vi.fn();
    upload.storage.getDestination({}, { originalname: "report.pdf" }, destCb);
    expect(destCb).toHaveBeenCalledWith(null, path.resolve("public", "images"));

    vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    const nameCb = vi.fn();
    upload.storage.getFilename(
      {},
      { originalname: "My Spec (v1.2) final!.pdf" },
      nameCb
    );
    expect(nameCb).toHaveBeenCalledWith(
      null,
      "1700000000000-My_Spec__v1_2__final_.pdf"
    );

    const weirdExtCb = vi.fn();
    upload.storage.getFilename(
      {},
      { originalname: "notes.t x$t" },
      weirdExtCb
    );
    const generated = weirdExtCb.mock.calls[0][1];
    expect(generated).toBe("1700000000000-notes.t_x_t");
    expect(generated).toMatch(/^[a-zA-Z0-9._-]+$/);
  });

  it("respects UPLOAD_DIR environment variable", () => {
    const customDir = fs.mkdtempSync(path.join(os.tmpdir(), "pc-upload-"));
    try {
      process.env.UPLOAD_DIR = customDir;
      const destCb = vi.fn();
      upload.storage.getDestination({}, { originalname: "a.txt" }, destCb);
      expect(destCb).toHaveBeenCalledWith(null, path.resolve(customDir));
    } finally {
      fs.rmSync(customDir, { recursive: true, force: true });
    }
  });

  it.each([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ])("accepts allowed MIME type %s", (mimetype) => {
    const cb = vi.fn();
    upload.fileFilter({}, { mimetype }, cb);
    expect(cb).toHaveBeenCalledWith(null, true);
  });

  it.each(["application/x-msdownload", "application/zip", "text/html"])(
    "rejects unsupported MIME type %s with 400 ApiError",
    (mimetype) => {
      const cb = vi.fn();
      upload.fileFilter({}, { mimetype }, cb);

      expect(cb).toHaveBeenCalledTimes(1);
      const [err, accepted] = cb.mock.calls[0];
      expect(accepted).toBe(false);
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toContain(`Unsupported file type: ${mimetype}`);
    }
  );
});
