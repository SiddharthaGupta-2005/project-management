import { describe, expect, it, vi } from "vitest";
import {
  sanitizeRequest,
  sanitizeValue,
} from "../../src/middlewares/sanitize.middleware.js";

describe("sanitize middleware", () => {
  it("strips $-prefixed, dot-containing, and prototype pollution keys in-place across body, params, and query", () => {
    const queryRef = {
      page: "1",
      $where: "1==1",
      "user.role": "admin",
    };
    const bodyRef = JSON.parse(
      '{"email":"a@example.com","password":{"$ne":""},"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"prototype":{"y":2},"nested":{"$gt":0,"a.b":"bad","safe":"ok"}}'
    );
    const paramsRef = {
      projectId: "abc",
      "bad.param": "drop",
    };

    const req = {
      body: bodyRef,
      params: paramsRef,
      query: queryRef,
    };
    const next = vi.fn();

    sanitizeRequest(req, {}, next);

    expect(req.query).toBe(queryRef);
    expect(req.query).toEqual({ page: "1" });
    expect(req.params).toEqual({ projectId: "abc" });
    expect(req.body).toEqual({
      email: "a@example.com",
      password: {},
      nested: { safe: "ok" },
    });
    expect(Object.prototype.hasOwnProperty.call(req.body, "__proto__")).toBe(
      false
    );
    expect(
      Object.prototype.hasOwnProperty.call(req.body, "constructor")
    ).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(req.body, "prototype")).toBe(
      false
    );
    expect(({}).polluted).toBeUndefined();
    expect(next).toHaveBeenCalledWith();
  });

  it("handles null-prototype objects (such as urlencoded/multer bodies) safely", () => {
    const nullProtoBody = Object.create(null);
    nullProtoBody.title = "Task 1";
    nullProtoBody.$set = { role: "admin" };
    nullProtoBody["meta.key"] = "evil";

    const nestedNullProto = Object.create(null);
    nestedNullProto.$ne = "";
    nestedNullProto.ok = "yes";
    nullProtoBody.nested = nestedNullProto;

    const req = { body: nullProtoBody, params: {}, query: {} };
    const next = vi.fn();

    sanitizeRequest(req, {}, next);

    expect(req.body.title).toBe("Task 1");
    expect("$set" in req.body).toBe(false);
    expect("meta.key" in req.body).toBe(false);
    expect(req.body.nested.ok).toBe("yes");
    expect("$ne" in req.body.nested).toBe(false);
    expect(next).toHaveBeenCalledWith();
  });

  it("recursively sanitizes objects inside arrays and preserves primitives/dates", () => {
    const now = new Date("2026-12-16T00:00:00.000Z");
    const req = {
      body: {
        items: [
          { name: "one", $regex: ".*" },
          [{ "a.b": 1, keep: 2 }],
          "plain-string",
          null,
          42,
        ],
        createdAt: now,
      },
      params: {},
      query: {},
    };
    const next = vi.fn();

    sanitizeRequest(req, {}, next);

    expect(req.body.items).toEqual([
      { name: "one" },
      [{ keep: 2 }],
      "plain-string",
      null,
      42,
    ]);
    expect(req.body.createdAt).toBe(now);
    expect(next).toHaveBeenCalledWith();
  });

  it("guards against circular object and array references without infinite recursion", () => {
    const circularObj = { safe: "ok", $bad: "drop" };
    circularObj.self = circularObj;

    const circularArr = [];
    circularArr.push(circularArr, { $gt: 1, valid: true });

    expect(() => sanitizeValue(circularObj)).not.toThrow();
    expect(() => sanitizeValue(circularArr)).not.toThrow();
    expect(circularObj.$bad).toBeUndefined();
    expect(circularObj.safe).toBe("ok");
    expect(circularArr[1]).toEqual({ valid: true });
  });
});
