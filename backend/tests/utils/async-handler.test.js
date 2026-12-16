import { describe, expect, it, vi } from "vitest";
import { asyncHandler } from "../../src/utils/async-handler.js";

describe("asyncHandler", () => {
  it("executes wrapped async handler without calling next on success", async () => {
    const req = { path: "/test" };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();

    const handler = asyncHandler(async (rq, rs) => {
      rs.status(200).json({ ok: true, path: rq.path });
    });

    handler(req, res, next);
    await Promise.resolve();

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ ok: true, path: "/test" });
    expect(next).not.toHaveBeenCalled();
  });

  it("forwards rejected async errors to next", async () => {
    const boom = new Error("Database unreachable");
    const next = vi.fn();

    const handler = asyncHandler(async () => {
      throw boom;
    });

    handler({}, {}, next);
    await new Promise((r) => setTimeout(r, 0));

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(boom);
  });

  it("supports synchronous return values without rejecting", async () => {
    const next = vi.fn();
    const inner = vi.fn(() => "done");
    const handler = asyncHandler(inner);

    handler({}, {}, next);
    await Promise.resolve();

    expect(inner).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });
});
