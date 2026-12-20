import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  clearStoredTokens,
  fetchAttachmentBlob,
  getStoredTokens,
  resolveApiUrl,
  setStoredTokens,
} from "../../src/api/client.js";

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("API client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("token storage helpers", () => {
    it("defaults to cookie mode without storing tokens in localStorage when VITE_AUTH_MODE is unset", () => {
      setStoredTokens({ accessToken: "acc-def", refreshToken: "ref-def" });
      expect(localStorage.getItem("pc_access_token")).toBeNull();
      expect(localStorage.getItem("pc_refresh_token")).toBeNull();
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });
    });

    it("reads, stores, partially updates, and clears auth tokens when VITE_AUTH_MODE=hybrid", () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });

      setStoredTokens({ accessToken: "acc-1", refreshToken: "ref-1" });
      expect(getStoredTokens()).toEqual({
        accessToken: "acc-1",
        refreshToken: "ref-1",
      });

      setStoredTokens({ accessToken: "acc-2" });
      expect(getStoredTokens()).toEqual({
        accessToken: "acc-2",
        refreshToken: "ref-1",
      });

      clearStoredTokens();
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });
    });

    it("does not persist or read localStorage tokens when VITE_AUTH_MODE=cookie", () => {
      vi.stubEnv("VITE_AUTH_MODE", "cookie");
      setStoredTokens({ accessToken: "acc-cookie", refreshToken: "ref-cookie" });

      expect(localStorage.getItem("pc_access_token")).toBeNull();
      expect(localStorage.getItem("pc_refresh_token")).toBeNull();
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });
    });
  });

  describe("resolveApiUrl", () => {
    it("normalizes /api/v1 paths, relative paths, allows same-origin URLs, and blocks external URLs", () => {
      expect(resolveApiUrl("/api/v1/tasks/p1/attachments/file.pdf")).toBe(
        "/api/v1/tasks/p1/attachments/file.pdf"
      );
      expect(resolveApiUrl("/healthcheck/")).toBe("/api/v1/healthcheck/");
      const sameOrigin = `${window.location.origin}/api/v1/tasks/p1/attachments/a.png`;
      expect(resolveApiUrl(sameOrigin)).toBe(sameOrigin);
      expect(() => resolveApiUrl("https://files.example.com/a.png")).toThrow();
      expect(() => resolveApiUrl("//evil.example.com/a.png")).toThrow();
      expect(resolveApiUrl("")).toBe("");
    });
  });

  describe("apiRequest", () => {
    it("sends JSON body, Content-Type, credentials, and Bearer token when VITE_AUTH_MODE=hybrid", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "tok-123" });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { data: { ok: true } }));
      vi.stubGlobal("fetch", fetchMock);

      const res = await apiRequest("/projects/", {
        method: "POST",
        body: { name: "Alpha" },
      });

      expect(res).toEqual({ data: { ok: true } });
      expect(fetchMock).toHaveBeenCalledWith("/api/v1/projects/", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer tok-123",
        },
        body: JSON.stringify({ name: "Alpha" }),
      });
    });

    it("omits JSON Content-Type header when sending FormData", async () => {
      const fd = new FormData();
      fd.append("title", "Upload task");
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(201, { data: { _id: "t1" } }));
      vi.stubGlobal("fetch", fetchMock);

      await apiRequest("/tasks/p1", {
        method: "POST",
        body: fd,
        isFormData: true,
      });

      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers["Content-Type"]).toBeUndefined();
      expect(init.body).toBe(fd);
    });

    it("extracts first field validation error or falls back to message and HTTP status", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(422, {
            message: "Received data is not valid",
            errors: [{ email: "Email is invalid" }],
          })
        )
        .mockResolvedValueOnce(
          jsonResponse(404, { message: "Project not found" })
        )
        .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }));
      vi.stubGlobal("fetch", fetchMock);

      await expect(apiRequest("/auth/register")).rejects.toMatchObject({
        message: "Email is invalid",
        status: 422,
        errors: [{ email: "Email is invalid" }],
      });

      await expect(apiRequest("/projects/123")).rejects.toMatchObject({
        message: "Project not found",
        status: 404,
      });

      await expect(apiRequest("/healthcheck/")).rejects.toMatchObject({
        message: "Request failed (502)",
        status: 502,
      });
    });

    it("refreshes access token once on 401 and retries original request with new token", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "expired-acc", refreshToken: "ref-1" });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(401, { message: "Expired" }))
        .mockResolvedValueOnce(
          jsonResponse(200, {
            data: { accessToken: "fresh-acc", refreshToken: "fresh-ref" },
          })
        )
        .mockResolvedValueOnce(
          jsonResponse(200, { data: { username: "ananya" } })
        );
      vi.stubGlobal("fetch", fetchMock);

      const res = await apiRequest("/auth/current-user");

      expect(res).toEqual({ data: { username: "ananya" } });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/auth/refresh-token");
      expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe(
        "Bearer fresh-acc"
      );
      expect(getStoredTokens()).toEqual({
        accessToken: "fresh-acc",
        refreshToken: "fresh-ref",
      });
    });

    it("deduplicates concurrent refresh calls and clears tokens when refresh fails", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "old-acc", refreshToken: "old-ref" });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(401, { message: "Expired" }))
        .mockResolvedValueOnce(jsonResponse(401, { message: "Expired" }))
        .mockResolvedValueOnce(jsonResponse(401, { message: "Refresh invalid" }));
      vi.stubGlobal("fetch", fetchMock);

      const [r1, r2] = await Promise.allSettled([
        apiRequest("/projects/"),
        apiRequest("/auth/current-user"),
      ]);

      expect(r1.status).toBe("rejected");
      expect(r2.status).toBe("rejected");
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });
    });

    it("does not attempt token refresh on /auth/login 401 responses", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(401, { message: "Invalid user credentials" })
        );
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        apiRequest("/auth/login", { method: "POST", body: {} })
      ).rejects.toMatchObject({
        message: "Invalid user credentials",
        status: 401,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not attempt token refresh on /auth/logout or /auth/refresh-token 401 responses", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(401, { message: "Unauthorized" }))
        .mockResolvedValueOnce(jsonResponse(401, { message: "Invalid token" }));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        apiRequest("/auth/logout", { method: "POST" })
      ).rejects.toMatchObject({ status: 401 });
      await expect(
        apiRequest("/auth/refresh-token", { method: "POST" })
      ).rejects.toMatchObject({ status: 401 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("fetchAttachmentBlob", () => {
    it("fetches attachment with credentials and Bearer token in hybrid mode and returns Blob", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "att-acc" });
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response("pdf-bytes", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        })
      );
      vi.stubGlobal("fetch", fetchMock);

      const result = await fetchAttachmentBlob(
        "/api/v1/tasks/p1/attachments/doc.pdf"
      );

      expect(result.constructor.name).toBe("Blob");
      expect(result.size).toBe(9);
      expect(result.type).toBe("application/pdf");
      expect(await result.text()).toBe("pdf-bytes");
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/tasks/p1/attachments/doc.pdf",
        {
          method: "GET",
          credentials: "include",
          headers: { Authorization: "Bearer att-acc" },
        }
      );
    });

    it("refreshes access token once on 401 and retries attachment fetch", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "old-acc", refreshToken: "ref-1" });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(401, { message: "Expired" }))
        .mockResolvedValueOnce(
          jsonResponse(200, {
            data: { accessToken: "new-acc", refreshToken: "new-ref" },
          })
        )
        .mockResolvedValueOnce(new Response("ok", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const blob = await fetchAttachmentBlob(
        "/api/v1/tasks/p1/attachments/doc.pdf"
      );

      expect(blob.constructor.name).toBe("Blob");
      expect(blob.size).toBe(2);
      expect(await blob.text()).toBe("ok");
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe(
        "Bearer new-acc"
      );
    });

    it("throws parsed error message when attachment download fails", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse(403, {
            message: "You do not have permission to access this project's attachments",
          })
        );
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        fetchAttachmentBlob("/api/v1/tasks/p1/attachments/secret.pdf")
      ).rejects.toMatchObject({
        message: "You do not have permission to access this project's attachments",
        status: 403,
      });
    });
  });
});
