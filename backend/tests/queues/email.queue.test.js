import { afterEach, describe, expect, it, vi } from "vitest";

const { queueAddMock, queueCloseMock, queueOnMock, sendEmailMock } = vi.hoisted(
  () => ({
    queueAddMock: vi.fn(),
    queueCloseMock: vi.fn().mockResolvedValue(undefined),
    queueOnMock: vi.fn(),
    sendEmailMock: vi.fn().mockResolvedValue(undefined),
  })
);

vi.mock("bullmq", () => ({
  Queue: class MockQueue {
    constructor(name, opts) {
      this.name = name;
      this.opts = opts;
    }
    add(...args) {
      return queueAddMock(...args);
    }
    close() {
      return queueCloseMock();
    }
    on(...args) {
      return queueOnMock(...args);
    }
  },
  Worker: class MockWorker {
    constructor(name, processor, opts) {
      this.name = name;
      this.processor = processor;
      this.opts = opts;
    }
    on() {}
    close() {
      return Promise.resolve();
    }
  },
}));

vi.mock("../../src/db/redis.js", () => ({
  isRedisConfigured: vi.fn(() => Boolean(process.env.REDIS_URL)),
  getBullMQConnection: vi.fn(() =>
    process.env.REDIS_URL ? { status: "ready" } : null
  ),
  closeRedis: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/utils/mail.js", async () => {
  const actual = await vi.importActual("../../src/utils/mail.js");
  return {
    ...actual,
    sendEmail: sendEmailMock,
  };
});

import {
  buildMailOptionsFromJob,
  closeEmailQueue,
  EMAIL_JOB_TYPES,
  enqueueEmailJob,
} from "../../src/queues/email.queue.js";
import { processEmailJob } from "../../src/workers/email.worker.js";

describe("email queue & worker", () => {
  afterEach(async () => {
    delete process.env.REDIS_URL;
    await closeEmailQueue();
    vi.clearAllMocks();
  });

  it("builds Mailgen options for verification, forgot-password, and notification jobs", () => {
    const verify = buildMailOptionsFromJob({
      type: EMAIL_JOB_TYPES.EMAIL_VERIFICATION,
      email: "a@example.com",
      subject: "Please verify your email",
      username: "ananya",
      verificationUrl: "https://app.test/verify-email/tok123",
    });
    expect(verify.email).toBe("a@example.com");
    expect(verify.mailgenContent.body.action.button.link).toBe(
      "https://app.test/verify-email/tok123"
    );

    const reset = buildMailOptionsFromJob({
      type: EMAIL_JOB_TYPES.FORGOT_PASSWORD,
      email: "b@example.com",
      subject: "Password reset request",
      username: "kabir",
      resetUrl: "https://app.test/reset-password/tok456",
    });
    expect(reset.mailgenContent.body.action.button.link).toBe(
      "https://app.test/reset-password/tok456"
    );

    const alert = buildMailOptionsFromJob({
      type: EMAIL_JOB_TYPES.NOTIFICATION_ALERT,
      email: "c@example.com",
      subject: "Assigned to CORE-1",
      name: 'Meera <script>alert(1)</script>',
      intro: 'Fix <img src=x onerror="alert(1)"> bug',
    });
    expect(alert.mailgenContent.body.name).toBe(
      "Meera &lt;script&gt;alert(1)&lt;/script&gt;"
    );
    expect(alert.mailgenContent.body.intro).toBe(
      "Fix &lt;img src=x onerror=&quot;alert(1)&quot;&gt; bug"
    );
  });

  it("falls back to inline sendEmail when REDIS_URL is unset", async () => {
    delete process.env.REDIS_URL;

    await enqueueEmailJob({
      type: EMAIL_JOB_TYPES.EMAIL_VERIFICATION,
      email: "inline@example.com",
      subject: "Verify",
      username: "inlineuser",
      verificationUrl: "http://localhost:5173/verify-email/abc",
    });

    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][0].email).toBe("inline@example.com");
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it("enqueues job to BullMQ without calling sendEmail inline when REDIS_URL is configured", async () => {
    process.env.REDIS_URL = "redis://127.0.0.1:6379";
    queueAddMock.mockResolvedValueOnce({ id: "job-1" });

    const payload = {
      type: EMAIL_JOB_TYPES.FORGOT_PASSWORD,
      email: "queued@example.com",
      subject: "Password reset request",
      username: "queueduser",
      resetUrl: "http://localhost:5173/reset-password/xyz",
    };

    const job = await enqueueEmailJob(payload);
    expect(job).toEqual({ id: "job-1" });
    expect(queueAddMock).toHaveBeenCalledWith(
      EMAIL_JOB_TYPES.FORGOT_PASSWORD,
      payload
    );
    expect(sendEmailMock).not.toHaveBeenCalled();

    // Worker processor executes sendEmail from job payload
    await processEmailJob({ data: payload });
    expect(sendEmailMock).toHaveBeenCalledTimes(1);
    expect(sendEmailMock.mock.calls[0][0].email).toBe("queued@example.com");
  });

  it("times out promptly when Redis is unreachable so auth handlers can roll back with 503", async () => {
    process.env.REDIS_URL = "redis://127.0.0.1:6379";
    process.env.EMAIL_ENQUEUE_TIMEOUT_MS = "30";
    queueAddMock.mockImplementationOnce(() => new Promise(() => {}));

    try {
      await expect(
        enqueueEmailJob({
          type: EMAIL_JOB_TYPES.EMAIL_VERIFICATION,
          email: "hung@example.com",
          subject: "Verify",
          username: "hunguser",
          verificationUrl: "http://localhost:5173/verify-email/xyz",
        })
      ).rejects.toThrow(/Timed out enqueuing email job/i);
    } finally {
      delete process.env.EMAIL_ENQUEUE_TIMEOUT_MS;
    }
  });
});
