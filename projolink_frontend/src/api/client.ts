// Low-level HTTP client for the ProjoLink FastAPI backend.
// All requests go to /api/... and Vite proxies them to http://localhost:8000 (see vite.config.ts),
// so the session cookie stays on the same origin.

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Called on any 401 so the app can go back to the login screen.
let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

const readDetail = async (res: Response): Promise<string> => {
  try {
    const body = await res.json();
    if (typeof body?.detail === 'string') return body.detail;
    if (Array.isArray(body?.detail)) return body.detail.map((d: { msg: string }) => d.msg).join(' ');
  } catch {
    /* not JSON */
  }
  return `${res.status} ${res.statusText}`;
};

const REQUEST_TIMEOUT_MS = 20_000;

export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown; silent401?: boolean } = {}
): Promise<T> {
  // A request that hangs (backend stuck, database unreachable) becomes a clear error after 20 s
  // instead of a button that silently does nothing.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    if (controller.signal.aborted) {
      throw new ApiError(0, 'The ProjoLink server did not answer within 20 s. Check the python run.py terminal.');
    }
    throw e;
  } finally {
    window.clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 401 && !options.silent401 && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, await readDetail(res));
  }
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('application/json') ? res.json() : res.text()) as Promise<T>;
}

/** "ALT-1042" -> 1042, "USR-7" -> 7, "12" -> 12 */
export const numericId = (id: string | number): number => Number(String(id).replace(/\D/g, ''));