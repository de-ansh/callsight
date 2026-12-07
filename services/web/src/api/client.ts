const API_BASE = (import.meta.env.VITE_API_BASE || "").replace(/\/$/, "");

export function clearLegacyKey(): void {
  try {
    localStorage.removeItem("callsight.apiKey");
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

export class AuthError extends Error {
  constructor(message = "Your session has expired. Sign in again.") {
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

  const res = await fetch(apiUrl(path), {
    ...options,
    credentials: "include",
    headers,
  });
  if (res.status === 401) {
    throw new AuthError("Your session has expired. Sign in again.");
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

  const res = await fetch(apiUrl(`/v1/export/calls.csv?${params.toString()}`), {
    credentials: "include",
    headers,
  });
  if (res.status === 401) {
    throw new AuthError("Your session has expired. Sign in again.");
  }
  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status})`);
  }
  return res.blob();
}
