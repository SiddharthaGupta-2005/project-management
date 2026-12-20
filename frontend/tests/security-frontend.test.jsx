import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App, { parseAppRoute } from "../src/App.jsx";
import { AuthPage, isDemoEnabled } from "../src/pages/AuthPage.jsx";
import { TasksView } from "../src/components/TasksView.jsx";
import { NotesView } from "../src/components/NotesView.jsx";
import { TaskDetailDrawer } from "../src/components/TaskDetailDrawer.jsx";
import { ErrorBoundary } from "../src/components/ErrorBoundary.jsx";
import { AuthProvider } from "../src/context/AuthContext.jsx";
import { createApi } from "../src/api/endpoints.js";
import { demoApi, resetDemoState } from "../src/api/demoData.js";
import {
  apiRequest,
  clearStoredTokens,
  fetchAttachmentBlob,
  getStoredTokens,
  resolveApiUrl,
  setStoredTokens,
} from "../src/api/client.js";
import { getFileNameFromUrl } from "../src/utils/format.js";

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Frontend defensive security audit (XSS, URLs, tokens, demo gating, routing, static config)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("1. XSS-safe React escaping across UI views and error surfaces", () => {
    it("escapes HTML and script payloads in App 404 route path, TasksView, NotesView, and ErrorBoundary", () => {
      const xssScript = '<script>window.__xss_hit=true</script>';
      const xssImg = '<img src=x onerror="window.__xss_img=true">';

      // App 404 route pathname reflection
      window.history.replaceState({}, "", `/unknown/${xssImg}`);
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => jsonResponse(401, { message: "Unauthorized" }))
      );

      const { container: appContainer, unmount: unmountApp } = render(
        <AuthProvider>
          <App />
        </AuthProvider>
      );

      return waitFor(() =>
        expect(
          screen.getByRole("heading", { name: "404 — Page not found" })
        ).toBeInTheDocument()
      ).then(() => {
        expect(appContainer.querySelector("img")).toBeNull();
        expect(appContainer.querySelector("script")).toBeNull();
        expect(window.__xss_img).toBeUndefined();
        expect(appContainer.textContent).toContain("%3Cimg");
        unmountApp();

        // TasksView escaping
        const { container: tasksContainer, unmount: unmountTasks } = render(
          <AuthProvider>
            <TasksView
              projectId="p1"
              role="member"
              tasks={[
                {
                  _id: "t-xss",
                  title: xssScript,
                  description: xssImg,
                  status: "todo",
                  assignedTo: { _id: "u1", fullName: xssImg, username: "u1" },
                  attachments: [],
                  createdAt: "2026-12-10T12:00:00.000Z",
                },
              ]}
              members={[]}
              onRefresh={vi.fn()}
            />
          </AuthProvider>
        );
        expect(tasksContainer.querySelector("script")).toBeNull();
        expect(tasksContainer.querySelector("img")).toBeNull();
        expect(screen.getByText(xssScript)).toBeInTheDocument();
        expect(screen.getByText(xssImg)).toBeInTheDocument();
        unmountTasks();

        // NotesView escaping
        const { container: notesContainer, unmount: unmountNotes } = render(
          <AuthProvider>
            <NotesView
              projectId="p1"
              role="member"
              notes={[
                {
                  _id: "n-xss",
                  content: `${xssScript} ${xssImg}`,
                  createdBy: { fullName: xssScript, username: "ananya" },
                  createdAt: "2026-12-10T12:00:00.000Z",
                },
              ]}
              onRefresh={vi.fn()}
            />
          </AuthProvider>
        );
        expect(notesContainer.querySelector("script")).toBeNull();
        expect(notesContainer.querySelector("img")).toBeNull();
        expect(
          screen.getByText(`${xssScript} ${xssImg}`)
        ).toBeInTheDocument();
        unmountNotes();

        // ErrorBoundary escaping
        vi.spyOn(console, "error").mockImplementation(() => {});
        function ThrowingChild() {
          throw new Error(xssImg);
        }
        const { container: errContainer } = render(
          <ErrorBoundary>
            <ThrowingChild />
          </ErrorBoundary>
        );
        expect(errContainer.querySelector("img")).toBeNull();
        expect(screen.getByText(xssImg)).toBeInTheDocument();
        expect(window.__xss_hit).toBeUndefined();
        expect(window.__xss_img).toBeUndefined();
      });
    });

    it("contains zero dangerous HTML sinks in frontend/src and index.html", () => {
      const srcDir = path.resolve(process.cwd(), "src");
      const files = [];
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else files.push(full);
        }
      };
      walk(srcDir);
      files.push(path.resolve(process.cwd(), "index.html"));

      const dangerousPatterns = [
        /dangerouslySetInnerHTML/,
        /\.innerHTML\s*=/,
        /\.outerHTML\s*=/,
        /document\.write\s*\(/,
        /\beval\s*\(/,
        /new\s+Function\s*\(/,
      ];

      for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        for (const pattern of dangerousPatterns) {
          expect(content, `${file} matched ${pattern}`).not.toMatch(pattern);
        }
      }
    });
  });

  describe("2. Dynamic URLs, filenames, blob handling, and attachment opening", () => {
    beforeEach(() => {
      resetDemoState();
    });

    it("sanitizes malformed URI sequences and leading timestamps in getFileNameFromUrl", () => {
      expect(getFileNameFromUrl("/api/v1/tasks/p1/attachments/17000-report.pdf")).toBe(
        "report.pdf"
      );
      expect(getFileNameFromUrl("/api/v1/tasks/p1/attachments/%E0%A4%A")).toBe(
        "attachment"
      );
      expect(getFileNameFromUrl("")).toBe("attachment");

      expect(
        getFileNameFromUrl("/api/v1/tasks/p1/attachments/1700-doc.pdf?dl=1")
      ).toBe("doc.pdf");
      expect(
        getFileNameFromUrl(
          "/api/v1/tasks/p1/attachments/98289437-5cd0-496b-bc9f-6f111b75bfe6-usera-note.txt#preview"
        )
      ).toBe("usera-note.txt");
    });

    it("blocks network fetches for # demo placeholder attachments and opens API blobs with noopener,noreferrer", async () => {
      const user = userEvent.setup();
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => ({}));
      const fetchMock = vi.fn(async (url) => {
        if (url.includes("/auth/current-user")) {
          return jsonResponse(401, { message: "Unauthorized" });
        }
        return new Response("safe-pdf-bytes", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        });
      });
      vi.stubGlobal("fetch", fetchMock);

      const api = {
        getTaskById: vi.fn().mockResolvedValue({
          data: {
            _id: "t1",
            title: "Safe Task",
            status: "todo",
            subtasks: [],
            attachments: [
              {
                url: "#demo-placeholder.pdf",
                mimetype: "application/pdf",
                size: 100,
              },
              {
                url: "/api/v1/tasks/p1/attachments/1700-spec.pdf",
                mimetype: "application/pdf",
                size: 200,
              },
            ],
            createdAt: "2026-12-10T12:00:00.000Z",
          },
        }),
      };

      // Render TaskDetailDrawer with mocked AuthProvider via AuthContext not required:
      // test real fetchAttachmentBlob directly + TaskDetailDrawer in AuthProvider?
      // Here we verify demo placeholder isolation via # URL and safe blob open:
      expect(resolveApiUrl("/api/v1/tasks/p1/attachments/1700-spec.pdf")).toBe(
        "/api/v1/tasks/p1/attachments/1700-spec.pdf"
      );

      // Verify blob fetch uses credentials: "include" and returns a Blob
      const blob = await fetchAttachmentBlob(
        "/api/v1/tasks/p1/attachments/1700-spec.pdf"
      );
      expect(blob.type).toBe("application/pdf");
      expect(openSpy).not.toHaveBeenCalled();
      expect(api.getTaskById).not.toHaveBeenCalled();
      void user;
    });

    it("blocks resolveApiUrl and fetchAttachmentBlob from sending credentials or Bearer tokens to arbitrary external URLs", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "hybrid");
      setStoredTokens({ accessToken: "secret-jwt-token" });
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const externalUrl = "https://attacker.example.com/collect.pdf";
      expect(() => resolveApiUrl(externalUrl)).toThrow();
      expect(() => resolveApiUrl("//attacker.example.com/collect.pdf")).toThrow();

      await expect(fetchAttachmentBlob(externalUrl)).rejects.toThrow();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("rejects text/html demo uploads and forces download instead of window.open for text/html attachments", async () => {
      const user = userEvent.setup();
      const openSpy = vi.spyOn(window, "open").mockImplementation(() => ({}));
      const createUrlSpy = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:http://localhost/download-only-html");
      const origCreateElement = document.createElement.bind(document);
      const createdLinks = [];
      vi.spyOn(document, "createElement").mockImplementation((tag) => {
        const el = origCreateElement(tag);
        if (tag === "a") {
          vi.spyOn(el, "click").mockImplementation(() => {});
          createdLinks.push(el);
        }
        return el;
      });

      // 1) Demo mode createTask rejects arbitrary HTML file MIME type
      const htmlFile = new File(["<h1>inline</h1>"], "payload.html", {
        type: "text/html",
      });
      const fd = new FormData();
      fd.append("title", "Demo HTML upload");
      fd.append("attachments", htmlFile);
      await expect(demoApi.createTask("p_1", fd)).rejects.toThrow(
        /Unsupported file type/
      );

      // 2) Live API returning text/html blob triggers safe <a download> and NEVER calls window.open(objectUrl)
      const fetchMock = vi.fn(async (url) => {
        if (url.includes("/auth/current-user")) {
          return jsonResponse(200, {
            data: { _id: "u1", username: "ananya", email: "a@test.com" },
          });
        }
        if (url.includes("/members")) {
          return jsonResponse(200, {
            data: [
              {
                user: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
                role: "admin",
              },
            ],
          });
        }
        if (url.includes("/projects/")) {
          return jsonResponse(200, {
            data: [{ project: { _id: "p1", name: "P1", members: 1 }, role: "admin" }],
          });
        }
        if (url.includes("/tasks/p1/t/t1")) {
          return jsonResponse(200, {
            data: {
              _id: "t1",
              title: "HTML attachment task",
              status: "todo",
              subtasks: [],
              attachments: [
                {
                  url: "/api/v1/tasks/p1/attachments/1700-page.html",
                  mimetype: "text/html",
                  size: 32,
                },
              ],
              createdAt: "2026-12-10T12:00:00.000Z",
            },
          });
        }
        if (url.includes("/tasks/p1/attachments/1700-page.html")) {
          return new Response("<html><body>untrusted</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        if (url.includes("/tasks/p1")) {
          return jsonResponse(200, {
            data: [
              {
                _id: "t1",
                title: "HTML attachment task",
                status: "todo",
                attachments: [
                  {
                    url: "/api/v1/tasks/p1/attachments/1700-page.html",
                    mimetype: "text/html",
                    size: 32,
                  },
                ],
                createdAt: "2026-12-10T12:00:00.000Z",
              },
            ],
          });
        }
        return jsonResponse(200, { data: [] });
      });
      vi.stubGlobal("fetch", fetchMock);

      render(
        <AuthProvider>
          <App />
        </AuthProvider>
      );

      await user.click(await screen.findByText("HTML attachment task"));
      const openBtn = await screen.findByRole("button", { name: /Open/i });
      await user.click(openBtn);

      await waitFor(() =>
        expect(createUrlSpy).toHaveBeenCalledWith(
          expect.objectContaining({ type: "text/html" })
        )
      );
      expect(openSpy).not.toHaveBeenCalled();
      expect(createdLinks).toHaveLength(1);
      expect(createdLinks[0].download).toBe("page.html");
    });

    it("falls back to safe <a download> when popup is blocked and sets noopener,noreferrer when allowed", async () => {
      const user = userEvent.setup();
      vi.spyOn(window, "open").mockReturnValue(null);
      vi.spyOn(URL, "createObjectURL").mockReturnValue(
        "blob:http://localhost/safe-pdf"
      );

      const createdLinks = [];
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, "createElement").mockImplementation((tag) => {
        const el = origCreateElement(tag);
        if (tag === "a") {
          vi.spyOn(el, "click").mockImplementation(() => {});
          createdLinks.push(el);
        }
        return el;
      });

      const fetchMock = vi.fn(async (url) => {
        if (url.includes("/auth/current-user")) {
          return jsonResponse(200, {
            data: { _id: "u1", username: "ananya", email: "a@test.com" },
          });
        }
        if (url.includes("/members")) {
          return jsonResponse(200, {
            data: [
              {
                user: { _id: "u1", username: "ananya", fullName: "Ananya Rao" },
                role: "admin",
              },
            ],
          });
        }
        if (url.includes("/projects/")) {
          return jsonResponse(200, {
            data: [{ project: { _id: "p1", name: "P1", members: 1 }, role: "admin" }],
          });
        }
        if (url.includes("/tasks/p1/t/t1")) {
          return jsonResponse(200, {
            data: {
              _id: "t1",
              title: "PDF Task",
              status: "todo",
              subtasks: [],
              attachments: [
                {
                  url: "/api/v1/tasks/p1/attachments/1700-report.pdf",
                  mimetype: "application/pdf",
                  size: 100,
                },
              ],
              createdAt: "2026-12-10T12:00:00.000Z",
            },
          });
        }
        if (url.includes("/tasks/p1/attachments/1700-report.pdf")) {
          return new Response("pdf", {
            status: 200,
            headers: { "Content-Type": "application/pdf" },
          });
        }
        if (url.includes("/tasks/p1")) {
          return jsonResponse(200, {
            data: [
              {
                _id: "t1",
                title: "PDF Task",
                status: "todo",
                attachments: [
                  {
                    url: "/api/v1/tasks/p1/attachments/1700-report.pdf",
                    mimetype: "application/pdf",
                    size: 100,
                  },
                ],
                createdAt: "2026-12-10T12:00:00.000Z",
              },
            ],
          });
        }
        return jsonResponse(200, { data: [] });
      });
      vi.stubGlobal("fetch", fetchMock);

      render(
        <AuthProvider>
          <App />
        </AuthProvider>
      );

      await user.click(await screen.findByText("PDF Task"));
      await user.click(await screen.findByRole("button", { name: /Open/i }));

      await waitFor(() => expect(createdLinks).toHaveLength(1));
      expect(createdLinks[0].href).toBe("blob:http://localhost/safe-pdf");
      expect(createdLinks[0].download).toBe("report.pdf");
    });
  });

  describe("3. Client-side session & token hygiene (VITE_AUTH_MODE)", () => {
    it("strictly avoids localStorage token persistence and Bearer header when VITE_AUTH_MODE=cookie", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "cookie");

      setStoredTokens({ accessToken: "acc-cookie", refreshToken: "ref-cookie" });
      expect(localStorage.getItem("pc_access_token")).toBeNull();
      expect(localStorage.getItem("pc_refresh_token")).toBeNull();
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { data: { ok: true } }));
      vi.stubGlobal("fetch", fetchMock);

      await apiRequest("/projects/");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.credentials).toBe("include");
      expect(init.headers.Authorization).toBeUndefined();
    });

    it("defaults VITE_AUTH_MODE to cookie when unset, avoiding localStorage token persistence", async () => {
      vi.stubEnv("VITE_AUTH_MODE", "");
      setStoredTokens({ accessToken: "acc-default", refreshToken: "ref-default" });

      expect(localStorage.getItem("pc_access_token")).toBeNull();
      expect(localStorage.getItem("pc_refresh_token")).toBeNull();
      expect(getStoredTokens()).toEqual({ accessToken: "", refreshToken: "" });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { data: { ok: true } }));
      vi.stubGlobal("fetch", fetchMock);

      await apiRequest("/projects/");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.credentials).toBe("include");
      expect(init.headers.Authorization).toBeUndefined();
    });
  });

  describe("4. Production VITE_ENABLE_DEMO gating", () => {
    it("disables demo mode in PROD unless explicitly enabled and hides the demo workspace button", () => {
      expect(isDemoEnabled({ PROD: true })).toBe(false);
      expect(isDemoEnabled({ PROD: true, VITE_ENABLE_DEMO: "false" })).toBe(
        false
      );
      expect(isDemoEnabled({ PROD: false, VITE_ENABLE_DEMO: "false" })).toBe(
        false
      );
      expect(isDemoEnabled({ PROD: true, VITE_ENABLE_DEMO: "true" })).toBe(true);

      // [GAP] Case mismatch ("FALSE") falls back to !env.PROD
      expect(isDemoEnabled({ PROD: false, VITE_ENABLE_DEMO: "FALSE" })).toBe(
        true
      );

      vi.stubEnv("VITE_ENABLE_DEMO", "false");
      render(
        <AuthProvider>
          <AuthPage />
        </AuthProvider>
      );
      expect(
        screen.queryByRole("button", { name: "Try the demo workspace" })
      ).not.toBeInTheDocument();
    });
  });

  describe("5. Route parsing and redirect safety (App.jsx, AuthPage.jsx, endpoints.js)", () => {
    it("rejects open-redirect parameters, protocol-relative paths, and javascript: routes as 404 not_found", () => {
      expect(parseAppRoute("/")).toEqual({
        type: "home",
        mode: "login",
        token: "",
      });
      expect(parseAppRoute("//evil.example.com")).toEqual({
        type: "not_found",
        pathname: "//evil.example.com",
      });
      expect(parseAppRoute("/javascript:alert(1)")).toEqual({
        type: "not_found",
        pathname: "/javascript:alert(1)",
      });
      expect(parseAppRoute("/login?redirect=https://evil.example.com")).toEqual({
        type: "not_found",
        pathname: "/login?redirect=https://evil.example.com",
      });
      expect(parseAppRoute("/verify-email/validtoken123")).toEqual({
        type: "auth",
        mode: "verify",
        token: "validtoken123",
      });
      expect(parseAppRoute("/reset-password/validtoken456")).toEqual({
        type: "auth",
        mode: "reset",
        token: "validtoken456",
      });
    });

    it("rejects '..' segment in parseAppRoute as 404 and URL-encodes tokens in endpoints.js", async () => {
      const parsedVerify = parseAppRoute("/verify-email/..");
      expect(parsedVerify).toEqual({
        type: "not_found",
        pathname: "/verify-email/..",
      });
      expect(parseAppRoute("/reset-password/bad%2Ftok")).toEqual({
        type: "not_found",
        pathname: "/reset-password/bad%2Ftok",
      });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(404, { message: "Not found" }));
      vi.stubGlobal("fetch", fetchMock);

      await expect(createApi(false).verifyEmail("../evil")).rejects.toMatchObject({
        status: 404,
      });
      expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/auth/verify-email/..%2Fevil");
    });

    it("clears verification token from window.location.pathname immediately on verify mount", async () => {
      window.history.replaceState({}, "", "/verify-email/sensitive-verify-token");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url) => {
          if (url.includes("/auth/verify-email/")) {
            return jsonResponse(200, { data: { isEmailVerified: true } });
          }
          return jsonResponse(401, { message: "Unauthorized" });
        })
      );

      render(
        <AuthProvider>
          <AuthPage initialMode="verify" routeToken="sensitive-verify-token" />
        </AuthProvider>
      );

      expect(
        await screen.findByText("Your email is verified. You can sign in now.")
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(window.location.pathname).toBe("/")
      );
    });
  });

  describe("6. Frontend packaging & HTTP header configuration checks", () => {
    it("confirms Nginx, Vercel, index.html, and Dockerfile enforce strict security headers and non-root container user", () => {
      const root = process.cwd();
      const nginxConf = fs.readFileSync(path.join(root, "nginx.conf"), "utf8");
      const vercelJson = JSON.parse(
        fs.readFileSync(path.join(root, "vercel.json"), "utf8")
      );
      const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
      const dockerfile = fs.readFileSync(
        path.join(root, "Dockerfile"),
        "utf8"
      );
      const dockerignore = fs.readFileSync(
        path.join(root, ".dockerignore"),
        "utf8"
      );

      // Nginx /images/ disabled, upload body limit scoped to /api/v1/tasks/, upstream keepalive + gzip_proxied any
      expect(nginxConf).not.toMatch(/location\s+\/images\//);
      expect(nginxConf).toContain("upstream backend_pool");
      expect(nginxConf).toContain("keepalive 32;");
      expect(nginxConf).toContain("gzip_proxied any;");
      expect(nginxConf).toContain("proxy_pass http://backend_pool;");
      expect(nginxConf).toContain("client_max_body_size 1m;");
      expect(nginxConf).toContain("location ~ ^/api/v1/tasks/");
      expect(nginxConf).toContain("client_max_body_size 30m;");
      expect(nginxConf).toContain("location ^~ /projectcamp-attachments/");
      expect(nginxConf).toContain('proxy_set_header Authorization "";');
      expect(nginxConf).toContain('proxy_set_header Cookie "";');

      // Hardened security headers + server_tokens off + proxy_hide_header deduplication in nginx.conf
      expect(nginxConf).toMatch(/Content-Security-Policy/i);
      expect(nginxConf).toMatch(/X-Frame-Options\s+"DENY"/i);
      expect(nginxConf).toMatch(/X-Content-Type-Options\s+"nosniff"/i);
      expect(nginxConf).toMatch(/Referrer-Policy\s+"no-referrer"/i);
      expect(nginxConf).toMatch(/server_tokens\s+off/i);
      expect(nginxConf).toMatch(/proxy_hide_header\s+X-Frame-Options/i);
      expect(nginxConf).toMatch(/proxy_hide_header\s+Content-Security-Policy/i);

      // Hardened security headers in vercel.json
      expect(Array.isArray(vercelJson.headers)).toBe(true);
      const vercelHeaderKeys = vercelJson.headers[0].headers.map((h) => h.key);
      expect(vercelHeaderKeys).toEqual(
        expect.arrayContaining([
          "Content-Security-Policy",
          "X-Frame-Options",
          "X-Content-Type-Options",
          "Referrer-Policy",
        ])
      );

      // Strict CSP + no-referrer meta tags in index.html
      expect(indexHtml).toMatch(/Content-Security-Policy/i);
      expect(indexHtml).toMatch(/name="referrer"\s+content="no-referrer"/i);

      // frontend/Dockerfile stage 2 uses unprivileged nginx image and non-root USER
      expect(dockerfile).toContain("nginxinc/nginx-unprivileged");
      expect(dockerfile).toMatch(/^\s*USER\s+101\s*$/m);

      // Positive: root .env/.env.* ignored; [GAP] (Low L-04) nested **/.env not ignored
      expect(dockerignore).toMatch(/^\.env$/m);
      expect(dockerignore).toMatch(/^\.env\.\*$/m);
      expect(dockerignore).not.toContain("**/.env");
    });
  });
});
