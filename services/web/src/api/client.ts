const KEY_STORE = "callsight.apiKey";
const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");

let sessionKey = "";

export function getApiKey(): string {
  try {
    return localStorage.getItem(KEY_STORE) || sessionKey;
  } catch {
    return sessionKey;
  }
}

export function setApiKey(key: string): void {
  sessionKey = key;
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    // Ignore storage errors (e.g. private mode restrictions)
  }
}

export class AuthError extends Error {
  constructor(message = "Your API key is missing or no longer valid.") {
    super(message);
    this.name = "AuthError";
  }
}

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  // The CSRF header lets the server accept writes authenticated by the sign-in cookie.
  const headers = new Headers(options.headers);
  headers.set("x-callsight-csrf", "1");
  const key = getApiKey();
  if (key) headers.set("authorization", `Bearer ${key}`);

  const res = await fetch(apiUrl(path), {
    ...options,
    credentials: "include",
    headers,
  });
  if (res.status === 401) {
    throw new AuthError("Your API key is missing or no longer valid.");
  }

  // FastAPI labels empty 204 replies as JSON, so don't parse those.
  const contentType = res.headers.get("content-type") || "";
  const body = res.status !== 204 && contentType.includes("json") ? await res.json() : null;

  if (!res.ok) {
    const detail = body?.detail;
    const msg = !detail
      ? `HTTP ${res.status}`
      : typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((x: { msg?: string }) => x.msg || JSON.stringify(x)).join("; ")
          : JSON.stringify(detail);
    throw new Error(msg);
  }
  return body as T;
}

export async function downloadCallsCsv(params: URLSearchParams): Promise<Blob> {
  const headers = new Headers();
  const key = getApiKey();
  if (key) headers.set("authorization", `Bearer ${key}`);

  const res = await fetch(apiUrl(`/v1/export/calls.csv?${params.toString()}`), {
    credentials: "include",
    headers,
  });
  if (res.status === 401) {
    throw new AuthError("Your API key is missing or no longer valid.");
  }
  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status})`);
  }
  return res.blob();
}
