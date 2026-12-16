import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/api/client.js", () => ({
  apiRequest: vi.fn().mockResolvedValue({ data: "ok" }),
}));

import { apiRequest } from "../../src/api/client.js";
import { createApi } from "../../src/api/endpoints.js";
import { demoApi } from "../../src/api/demoData.js";

describe("createApi endpoints", () => {
  it("returns demoApi when isDemo is true", () => {
    expect(createApi(true)).toBe(demoApi);
  });

  it("maps live API methods to expected routes, HTTP methods, and payloads", async () => {
    const api = createApi(false);
    const fd = new FormData();

    await api.healthCheck();
    expect(apiRequest).toHaveBeenLastCalledWith("/healthcheck/");

    await api.login({ username: "ananya", password: "secret" });
    expect(apiRequest).toHaveBeenLastCalledWith("/auth/login", {
      method: "POST",
      body: { username: "ananya", password: "secret" },
    });

    await api.verifyEmail("tok123");
    expect(apiRequest).toHaveBeenLastCalledWith("/auth/verify-email/tok123");

    await api.createTask("p1", fd);
    expect(apiRequest).toHaveBeenLastCalledWith("/tasks/p1", {
      method: "POST",
      body: fd,
      isFormData: true,
    });

    await api.updateTask("p1", "t1", fd);
    expect(apiRequest).toHaveBeenLastCalledWith("/tasks/p1/t/t1", {
      method: "PUT",
      body: fd,
      isFormData: true,
    });

    await api.updateSubTask("p1", "st1", { isCompleted: true });
    expect(apiRequest).toHaveBeenLastCalledWith("/tasks/p1/st/st1", {
      method: "PUT",
      body: { isCompleted: true },
    });

    await api.updateMemberRole("p1", "u2", { newRole: "admin" });
    expect(apiRequest).toHaveBeenLastCalledWith("/projects/p1/members/u2", {
      method: "PUT",
      body: { newRole: "admin" },
    });

    await api.deleteNote("p1", "n1");
    expect(apiRequest).toHaveBeenLastCalledWith("/notes/p1/n/n1", {
      method: "DELETE",
    });
  });
});
