import { afterEach, describe, expect, it, vi } from "vitest";

const { sendMock, getSignedUrlMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  getSignedUrlMock: vi.fn(),
}));

vi.mock("@aws-sdk/client-s3", () => {
  class PutObjectCommand {
    constructor(input) {
      this.input = input;
      this.commandType = "PutObjectCommand";
    }
  }
  class GetObjectCommand {
    constructor(input) {
      this.input = input;
      this.commandType = "GetObjectCommand";
    }
  }
  class DeleteObjectsCommand {
    constructor(input) {
      this.input = input;
      this.commandType = "DeleteObjectsCommand";
    }
  }
  class S3Client {
    constructor(config) {
      this.config = config;
    }
    send(command) {
      return sendMock(command, this.config);
    }
  }
  return {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectsCommand,
  };
});

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: (...args) => getSignedUrlMock(...args),
}));

import {
  deleteFilesFromDisk,
  extractS3KeyFromAttachment,
  getSignedAttachmentDownloadUrl,
  isObjectStorageEnabled,
  uploadAttachmentsToStorage,
  verifyFileMatchesMimeType,
} from "../../src/utils/storage.js";

describe("storage utility (in-memory magic-byte validation & S3 object storage)", () => {
  afterEach(() => {
    delete process.env.STORAGE_DRIVER;
    delete process.env.S3_BUCKET;
    delete process.env.S3_ENDPOINT;
    delete process.env.S3_PUBLIC_ENDPOINT;
    delete process.env.S3_REGION;
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;
    delete process.env.S3_SIGNED_URL_TTL_SECONDS;
    vi.clearAllMocks();
  });

  it("detects object storage enablement from STORAGE_DRIVER and S3_BUCKET", () => {
    expect(isObjectStorageEnabled()).toBe(false);

    process.env.S3_BUCKET = "my-bucket";
    expect(isObjectStorageEnabled()).toBe(true);

    process.env.STORAGE_DRIVER = "local";
    expect(isObjectStorageEnabled()).toBe(false);

    process.env.STORAGE_DRIVER = "s3";
    expect(isObjectStorageEnabled()).toBe(true);
  });

  it("verifies magic bytes directly from Buffer without disk I/O", async () => {
    const pngHeader = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]);
    const pdfBuf = Buffer.from("%PDF-1.7\n");
    const htmlBuf = Buffer.from("<html><body>bad</body></html>");
    const nullByteText = Buffer.from([0x68, 0x69, 0x00, 0x21]);

    await expect(
      verifyFileMatchesMimeType(pngHeader, "image/png")
    ).resolves.toBe(true);
    await expect(
      verifyFileMatchesMimeType(htmlBuf, "image/png")
    ).resolves.toBe(false);
    await expect(
      verifyFileMatchesMimeType(pdfBuf, "application/pdf")
    ).resolves.toBe(true);
    await expect(
      verifyFileMatchesMimeType(Buffer.from("valid utf8 text"), "text/plain")
    ).resolves.toBe(true);
    await expect(
      verifyFileMatchesMimeType(nullByteText, "text/plain")
    ).resolves.toBe(false);
  });

  it("uploads Buffer files to S3, builds attachment records, and rolls back uploaded keys on partial failure", async () => {
    process.env.STORAGE_DRIVER = "s3";
    process.env.S3_BUCKET = "projectcamp-attachments";
    process.env.S3_ENDPOINT = "http://minio:9000";
    process.env.S3_ACCESS_KEY_ID = "minio";
    process.env.S3_SECRET_ACCESS_KEY = "minio-secret";

    const projectId = "507f1f77bcf86cd799439011";
    sendMock.mockResolvedValue({});

    const uploaded = await uploadAttachmentsToStorage(
      [
        {
          originalname: "spec (v1).pdf",
          mimetype: "application/pdf",
          size: 128,
          buffer: Buffer.from("%PDF-1.7"),
        },
      ],
      projectId
    );

    expect(uploaded).toHaveLength(1);
    expect(uploaded[0].url).toMatch(
      new RegExp(`^/api/v1/tasks/${projectId}/attachments/\\d+-[0-9a-f-]+-spec__v1_\\.pdf$`)
    );
    expect(uploaded[0].key).toMatch(
      new RegExp(`^tasks/${projectId}/\\d+-[0-9a-f-]+-spec__v1_\\.pdf$`)
    );
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][0].commandType).toBe("PutObjectCommand");
    expect(sendMock.mock.calls[0][0].input).toMatchObject({
      Bucket: "projectcamp-attachments",
      ContentType: "application/pdf",
      ContentDisposition: "attachment",
    });

    // Rollback on partial batch failure: 1st succeeds, 2nd fails -> DeleteObjectsCommand cleans up 1st
    sendMock.mockReset();
    sendMock
      .mockResolvedValueOnce({}) // 1st put
      .mockRejectedValueOnce(new Error("S3 network error")) // 2nd put fails
      .mockResolvedValueOnce({}); // rollback delete

    await expect(
      uploadAttachmentsToStorage(
        [
          {
            originalname: "one.txt",
            mimetype: "text/plain",
            size: 10,
            buffer: Buffer.from("one"),
          },
          {
            originalname: "two.txt",
            mimetype: "text/plain",
            size: 10,
            buffer: Buffer.from("two"),
          },
        ],
        projectId
      )
    ).rejects.toThrow("S3 network error");

    expect(sendMock).toHaveBeenCalledTimes(3);
    expect(sendMock.mock.calls[2][0].commandType).toBe("DeleteObjectsCommand");
    expect(sendMock.mock.calls[2][0].input.Delete.Objects).toHaveLength(1);
  });

  it("generates short-lived presigned download URLs using public endpoint and deletes safely in S3 mode", async () => {
    process.env.STORAGE_DRIVER = "s3";
    process.env.S3_BUCKET = "projectcamp-attachments";
    process.env.S3_ENDPOINT = "http://minio:9000";
    process.env.S3_PUBLIC_ENDPOINT = "http://localhost:8080";
    process.env.S3_SIGNED_URL_TTL_SECONDS = "45";

    getSignedUrlMock.mockResolvedValueOnce(
      "http://localhost:8080/projectcamp-attachments/tasks/p1/file.png?X-Amz-Signature=abc"
    );

    const signed = await getSignedAttachmentDownloadUrl({
      key: "tasks/507f1f77bcf86cd799439011/file.png",
      filename: "file.png",
      mimetype: "image/png",
    });

    expect(signed).toContain("http://localhost:8080/projectcamp-attachments/");
    const [signerClient, cmd, opts] = getSignedUrlMock.mock.calls[0];
    expect(signerClient.config.endpoint).toBe("http://localhost:8080");
    expect(cmd.input).toMatchObject({
      Bucket: "projectcamp-attachments",
      Key: "tasks/507f1f77bcf86cd799439011/file.png",
      ResponseContentType: "image/png",
      ResponseContentDisposition: 'inline; filename="file.png"',
    });
    expect(opts).toEqual({ expiresIn: 45 });

    // Extract S3 keys and reject traversal
    expect(
      extractS3KeyFromAttachment(
        "/api/v1/tasks/507f1f77bcf86cd799439011/attachments/123-doc.pdf"
      )
    ).toBe("tasks/507f1f77bcf86cd799439011/123-doc.pdf");
    expect(extractS3KeyFromAttachment("../../etc/passwd")).toBeNull();
    expect(
      extractS3KeyFromAttachment({
        url: "/api/v1/tasks/507f1f77bcf86cd799439011/attachments/123-doc.pdf",
        key: "tasks/507f1f77bcf86cd799439011/custom-key.pdf",
      })
    ).toBe("tasks/507f1f77bcf86cd799439011/custom-key.pdf");

    sendMock.mockResolvedValueOnce({});
    await deleteFilesFromDisk([
      "/api/v1/tasks/507f1f77bcf86cd799439011/attachments/123-doc.pdf",
      "../../package.json",
    ]);
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0][0].input.Delete.Objects).toEqual([
      { Key: "tasks/507f1f77bcf86cd799439011/123-doc.pdf" },
    ]);

    // SVG must never be served inline via signed URL
    getSignedUrlMock.mockResolvedValueOnce(
      "http://localhost:8080/projectcamp-attachments/tasks/p1/vector.svg?X-Amz-Signature=def"
    );
    await getSignedAttachmentDownloadUrl({
      key: "tasks/507f1f77bcf86cd799439011/vector.svg",
      filename: "vector.svg",
      mimetype: "image/svg+xml",
    });
    expect(getSignedUrlMock.mock.calls[1][1].input).toMatchObject({
      ResponseContentDisposition: 'attachment; filename="vector.svg"',
    });
  });
});
