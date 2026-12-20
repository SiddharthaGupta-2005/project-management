import fs from "fs";
import os from "os";
import path from "path";
import { Readable } from "stream";
import { describe, expect, it, vi } from "vitest";
import { upload, validateUploadedFiles } from "../../src/middlewares/multer.middleware.js";
import { ApiError } from "../../src/utils/api-error.js";

describe("multer upload middleware", () => {
  it("enforces 5 MB file size limit, max 5 files, and multipart field limits", () => {
    expect(upload.limits).toEqual({
      fileSize: 5 * 1024 * 1024,
      files: 5,
      fieldSize: 16 * 1024,
      fields: 20,
      parts: 30,
    });
  });

  it("stores files in resolved public/images directory and sanitizes filenames and extensions with UUID prefix", () => {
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
    expect(nameCb.mock.calls[0][0]).toBeNull();
    expect(nameCb.mock.calls[0][1]).toMatch(
      /^1700000000000-[0-9a-f-]+-My_Spec__v1_2__final_\.pdf$/
    );

    const weirdExtCb = vi.fn();
    upload.storage.getFilename(
      {},
      { originalname: "notes.t x$t" },
      weirdExtCb
    );
    const generated = weirdExtCb.mock.calls[0][1];
    expect(generated).toMatch(/^1700000000000-[0-9a-f-]+-notes\.t_x_t$/);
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
    ["image/jpeg", "photo.jpg"],
    ["image/png", "diagram.png"],
    ["image/gif", "anim.gif"],
    ["image/webp", "hero.webp"],
    ["application/pdf", "spec.pdf"],
    ["text/plain", "notes.txt"],
    ["application/msword", "legacy.doc"],
    [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "doc.docx",
    ],
    ["application/vnd.ms-excel", "legacy.xls"],
    [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "sheet.xlsx",
    ],
  ])("accepts allowed MIME type %s with matching extension %s", (mimetype, originalname) => {
    const cb = vi.fn();
    upload.fileFilter({}, { mimetype, originalname }, cb);
    expect(cb).toHaveBeenCalledWith(null, true);
  });

  it("rejects mismatched extension even when MIME type is allowlisted", () => {
    const cb = vi.fn();
    upload.fileFilter({}, { mimetype: "image/png", originalname: "evil.html" }, cb);
    const [err, accepted] = cb.mock.calls[0];
    expect(accepted).toBe(false);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.statusCode).toBe(400);
  });

  it.each(["application/x-msdownload", "application/zip", "text/html"])(
    "rejects unsupported MIME type %s with 400 ApiError",
    (mimetype) => {
      const cb = vi.fn();
      upload.fileFilter({}, { mimetype, originalname: "payload.bin" }, cb);

      expect(cb).toHaveBeenCalledTimes(1);
      const [err, accepted] = cb.mock.calls[0];
      expect(accepted).toBe(false);
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(400);
      expect(err.message).toContain(`Unsupported file type: ${mimetype}`);
    }
  );

  it("uses memoryStorage when S3_BUCKET is configured and validates file.buffer magic bytes", async () => {
    process.env.S3_BUCKET = "test-bucket";
    try {
      const file = {
        fieldname: "attachments",
        originalname: "hello.txt",
        encoding: "7bit",
        mimetype: "text/plain",
        stream: Readable.from([Buffer.from("in-memory-payload")]),
      };

      await new Promise((resolve, reject) => {
        upload.storage._handleFile({}, file, (err, info) => {
          if (err) return reject(err);
          expect(Buffer.isBuffer(info.buffer)).toBe(true);
          expect(info.buffer.toString("utf8")).toBe("in-memory-payload");
          expect(info.path).toBeUndefined();
          resolve();
        });
      });

      // Valid PNG buffer passes validateUploadedFiles
      const nextOk = vi.fn();
      await validateUploadedFiles(
        {
          files: [
            {
              mimetype: "image/png",
              buffer: Buffer.from([
                0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
              ]),
            },
          ],
        },
        {},
        nextOk
      );
      expect(nextOk).toHaveBeenCalledWith();

      // Spoofed PNG buffer fails validateUploadedFiles and clears buffer
      const badReq = {
        files: [
          {
            mimetype: "image/png",
            buffer: Buffer.from("<script>alert(1)</script>"),
          },
        ],
      };
      const nextBad = vi.fn();
      await validateUploadedFiles(badReq, {}, nextBad);
      const err = nextBad.mock.calls[0][0];
      expect(err).toBeInstanceOf(ApiError);
      expect(err.statusCode).toBe(400);
      expect(badReq.files[0].buffer).toBeUndefined();
    } finally {
      delete process.env.S3_BUCKET;
    }
  });
});
