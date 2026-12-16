import { describe, expect, it, vi } from "vitest";
import { healthCheck } from "../../src/controllers/healthcheck.controllers.js";

describe("healthCheck controller", () => {
  it("returns 200 ApiResponse with OK status, uptime, and ISO timestamp", async () => {
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    res.json.mockReturnValue(res);
    const next = vi.fn();

    healthCheck({}, res, next);
    await new Promise((r) => setTimeout(r, 0));

    expect(res.status).toHaveBeenCalledWith(200);
    const payload = res.json.mock.calls[0][0];
    expect(payload.statusCode).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.message).toBe("Server is running");
    expect(payload.data.status).toBe("OK");
    expect(typeof payload.data.uptime).toBe("number");
    expect(Number.isNaN(Date.parse(payload.data.timestamp))).toBe(false);
    expect(next).not.toHaveBeenCalled();
  });
});
