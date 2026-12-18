export type ApiError = Error & { status?: number; body?: any };

export function getApiBase() {
  return (import.meta as any).env?.VITE_API_URL || 'http://localhost:3001';
}

export function getToken() { return localStorage.getItem('maas_monteur_token'); }
export function setToken(token: string) { localStorage.setItem('maas_monteur_token', token); }
export function clearToken() { localStorage.removeItem('maas_monteur_token'); }
export function getDeviceFingerprint() {
  const k = 'maas_monteur_device_fp';
  let v = localStorage.getItem(k);
  if (!v) { v = 'monteur-dev-' + Math.random().toString(36).slice(2, 10); localStorage.setItem(k, v); }
  return v;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(getApiBase() + path, { ...init, headers });
  } catch (e: any) {
    const err: ApiError = new Error('NETWORK_ERROR');
    err.status = 0;
    err.body = { error: 'NETWORK_ERROR', message: e?.message || 'Netzwerkfehler' };
    throw err;
  }
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const err: ApiError = new Error(body?.error || `HTTP_${res.status}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body as T;
}
