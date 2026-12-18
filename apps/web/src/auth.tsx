import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, clearSession, getSession, getStoredFingerprint, setSession, storeFingerprint, type Session, type SessionUser } from './api';

type AuthState = {
  session: Session | null;
  login: (email: string, password: string, deviceFingerprint: string) => Promise<void>;
  logout: () => void;
  authError: string | null;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(() => getSession());
  const [authError, setAuthError] = useState<string | null>(null);

  // verify session on load
  useEffect(() => {
    if (!session) return;
    apiFetch<{user: any}>('/me').catch((e: any) => {
      if (e?.status === 401 || e?.status === 403) {
        clearSession();
        setSessionState(null);
        setAuthError('Sitzung abgelaufen oder nicht gültig. Bitte erneut anmelden.');
      }
    });
  }, []); // eslint-disable-line

  async function login(email: string, password: string, deviceFingerprint: string) {
    setAuthError(null);
    const res = await apiFetch<{ token: string; user: SessionUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, deviceFingerprint })
    });
    const next = { token: res.token, user: res.user };
    setSession(next);
    storeFingerprint(deviceFingerprint);
    setSessionState(next);
  }

  function logout() {
    clearSession();
    setSessionState(null);
    setAuthError(null);
  }

  return <Ctx.Provider value={{ session, login, logout, authError }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('AuthProvider missing');
  return v;
}

export function LoginForm() {
  const { login, authError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [deviceFingerprint, setDeviceFingerprint] = useState(getStoredFingerprint());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null); setBusy(true);
    try {
      await login(email.trim(), password, deviceFingerprint.trim());
      setPassword('');
    } catch (e: any) {
      const msg = e?.body?.error === 'DEVICE_NOT_AUTHORIZED'
        ? 'Gerät nicht autorisiert. Bitte Gerät zuerst administrativ registrieren (siehe Startanleitung).'
        : e?.body?.error === 'INVALID_CREDENTIALS'
        ? 'Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.'
        : (e?.body?.error || e?.message || 'Anmeldung fehlgeschlagen.');
      setErr(String(msg));
    } finally { setBusy(false); }
  }

  return <div className="card" style={{ maxWidth: 520 }}>
    <h2 style={{ marginTop: 0 }}>Anmeldung</h2>
    <p className="muted">Melde dich mit deinem Benutzerkonto an. Das Gerät muss zuvor administrativ freigegeben worden sein.</p>
    {authError && <div className="notice error">{authError}</div>}
    {err && <div className="notice error">{err}</div>}
    <form onSubmit={onSubmit} className="form">
      <label>E-Mail
        <input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" required />
      </label>
      <label>Passwort
        <input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required />
      </label>
      <label>Gerätekennung (Fingerprint)
        <input value={deviceFingerprint} onChange={e=>setDeviceFingerprint(e.target.value)} placeholder="z. B. buero-pc-01" minLength={8} required />
      </label>
      <div className="muted" style={{fontSize:12}}>Die Gerätekennung identifiziert dieses Gerät. Keine Zugangsdaten werden in der URL gespeichert.</div>
      <button type="submit" disabled={busy}>{busy ? 'Anmeldung…' : 'Anmelden'}</button>
    </form>
  </div>;
}
