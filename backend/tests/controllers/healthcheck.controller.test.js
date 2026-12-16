import { describe, expect, it, vi } from "vitest";

const { connectionState } = vi.hoisted(() => ({
  connectionState: { readyState: 1 },
}));

vi.mock("mongoose", () => ({
  default: {
    connection: connectionState,
  },
}));

import { healthCheck } from "../../src/controllers/healthcheck.controllers.js";

describe("healthCheck controller", () => {
  it("returns 200 ApiResponse when MongoDB is connected (readyState === 1)", async () => {
    connectionState.readyState = 1;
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
    expect(payload.data.database).toBe("connected");
    expect(typeof payload.data.uptime).toBe("number");
    expect(Number.isNaN(Date.parse(payload.data.timestamp))).toBe(false);
    expect(next).not.toHaveBeenCalled();
  });

  it("returns 503 ApiResponse when MongoDB is disconnected (readyState !== 1)", async () => {
    connectionState.readyState = 0;
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    res.json.mockReturnValue(res);
    const next = vi.fn();

    healthCheck({}, res, next);
    await new Promise((r) => setTimeout(r, 0));

    expect(res.status).toHaveBeenCalledWith(503);
    const payload = res.json.mock.calls[0][0];
    expect(payload.statusCode).toBe(503);
    expect(payload.success).toBe(false);
    expect(payload.message).toBe("Database connection unavailable");
    expect(payload.data.status).toBe("ERROR");
    expect(payload.data.database).toBe("disconnected");
    expect(payload.data.readyState).toBe(0);
    expect(next).not.toHaveBeenCalled();
  });
});
