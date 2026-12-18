export type SessionUser = { id: string; email: string; displayName: string; role: string };
export type Session = { token: string; user: SessionUser };

const TOKEN_KEY = 'maas_token';
const USER_KEY = 'maas_user';
const FINGERPRINT_KEY = 'maas_device_fingerprint';

export function getApiBase() {
  return (import.meta as any).env?.VITE_API_URL || 'http://127.0.0.1:3001';
}

export function getSession(): Session | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const raw = localStorage.getItem(USER_KEY);
  if (!token || !raw) return null;
  try { return { token, user: JSON.parse(raw) as SessionUser }; } catch { return null; }
}

export function getStoredFingerprint(): string {
  return localStorage.getItem(FINGERPRINT_KEY) || '';
}

export function storeFingerprint(fp: string) {
  localStorage.setItem(FINGERPRINT_KEY, fp);
}

export function setSession(session: Session) {
  localStorage.setItem(TOKEN_KEY, session.token);
  localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  // fingerprint is a device identifier, not a credential; keep it for convenience? It is not secret.
  // But we avoid storing secrets; fingerprint is fine.
}

export class ApiError extends Error {
  status: number;
  body: any;
  constructor(status: number, body: any) {
    super(body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = getSession();
  const headers: Record<string, string> = { ...(init.headers as Record<string,string> || {}) };
  if (!headers['Content-Type'] && init.body) headers['Content-Type'] = 'application/json';
  if (session?.token) headers['Authorization'] = `Bearer ${session.token}`;
  const res = await fetch(getApiBase() + path, { ...init, headers });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}
