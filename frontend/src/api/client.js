const API_BASE = (import.meta.env.VITE_API_BASE_URL || "/api/v1").replace(
  /\/+$/,
  ""
);

const TOKEN_STORAGE_KEY = "pc_access_token";
const REFRESH_STORAGE_KEY = "pc_refresh_token";

function getAuthMode() {
  return (import.meta.env.VITE_AUTH_MODE || "hybrid").toLowerCase();
}

export function resolveApiUrl(url = "") {
  if (!url) return "";
  if (url.startsWith("/api/v1/")) {
    return `${API_BASE}${url.slice("/api/v1".length)}`;
  }
  if (url.startsWith("/")) {
    return `${API_BASE}${url}`;
  }
  return url;
}

export function getStoredTokens() {
  if (getAuthMode() === "cookie") {
    return { accessToken: "", refreshToken: "" };
  }
  return {
    accessToken: localStorage.getItem(TOKEN_STORAGE_KEY) || "",
    refreshToken: localStorage.getItem(REFRESH_STORAGE_KEY) || "",
  };
}

export function setStoredTokens({ accessToken, refreshToken }) {
  if (getAuthMode() === "cookie") return;
  if (accessToken) localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
  if (refreshToken) localStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
}

export function clearStoredTokens() {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(REFRESH_STORAGE_KEY);
}

let refreshPromise = null;

async function attemptTokenRefresh() {
  if (refreshPromise) return refreshPromise;

  const { refreshToken } = getStoredTokens();
  refreshPromise = fetch(`${API_BASE}/auth/refresh-token`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(refreshToken ? { refreshToken } : {}),
  })
    .then(async (res) => {
      if (!res.ok) {
        clearStoredTokens();
        return false;
      }
      const payload = await res.json();
      if (payload?.data?.accessToken) {
        setStoredTokens(payload.data);
      }
      return true;
    })
    .catch(() => {
      clearStoredTokens();
      return false;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

async function parseErrorResponse(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  const fieldError =
    Array.isArray(data?.errors) && data.errors.length > 0
      ? Object.values(data.errors[0])[0]
      : null;
  const message =
    fieldError || data?.message || `Request failed (${response.status})`;
  const error = new Error(message);
  error.status = response.status;
  error.errors = data?.errors || [];
  return error;
}

export async function apiRequest(
  path,
  { method = "GET", body, isFormData = false, retryOnAuth = true } = {}
) {
  const { accessToken } = getStoredTokens();
  const headers = {};

  if (!isFormData) {
    headers["Content-Type"] = "application/json";
  }
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: "include",
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  if (response.status === 401 && retryOnAuth && !path.startsWith("/auth/login")) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequest(path, { method, body, isFormData, retryOnAuth: false });
    }
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const fieldError =
      Array.isArray(data?.errors) && data.errors.length > 0
        ? Object.values(data.errors[0])[0]
        : null;
    const message =
      fieldError || data?.message || `Request failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    error.errors = data?.errors || [];
    throw error;
  }

  return data;
}

export async function fetchAttachmentBlob(
  attachmentUrl,
  { retryOnAuth = true } = {}
) {
  const { accessToken } = getStoredTokens();
  const headers = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(resolveApiUrl(attachmentUrl), {
    method: "GET",
    credentials: "include",
    headers,
  });

  if (response.status === 401 && retryOnAuth) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return fetchAttachmentBlob(attachmentUrl, { retryOnAuth: false });
    }
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.blob();
}
