import { NavLink, Route, Routes } from 'react-router-dom';
import { Page } from './components/Page';
import { Automation } from './pages/Automation';
import { OfficeFlow } from './pages/OfficeFlow';
import { Approvals } from './pages/Approvals';
import { MasterData } from './pages/MasterData';
import { Quotes } from './pages/Quotes';
import { InvoiceDrafts } from './pages/InvoiceDrafts';
import { Payments } from './pages/Payments';
import { Materials } from './pages/Materials';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import { AuthProvider, LoginForm, useAuth } from './auth';

const nav = [
  ['/', 'Geschäftsführung'],
  ['/backoffice', 'Backoffice'],
  ['/kunden', 'Kundenverwaltung'],
  ['/objekte-anlagen', 'Objekte & Anlagen'],
  ['/auftraege', 'Auftragsverwaltung'],
  ['/termine', 'Terminplanung'],
  ['/disposition', 'Monteur-Disposition'],
  ['/automation', 'Automation'],
  ['/material', 'Materialverwaltung'],
  ['/angebote', 'Angebote (Entwürfe)'],
  ['/rechnungsentwuerfe', 'Rechnungsentwürfe (intern)'],
  ['/zahlungen', 'Zahlungseingänge'],
  ['/grosshandel-hersteller', 'Großhändler & Hersteller'],
  ['/telefon', 'KI-Telefonassistent'],
  ['/dokumente', 'Dokumentenverwaltung'],
  ['/agenten', 'KI-Agenten'],
  ['/system', 'Systemverwaltung'],
  ['/audit-datenschutz', 'Audit & Datenschutz']
] as const;

type Metric = { value: number|null; definition: string; permission: string; windowDays?: number };
type MetricsResponse = { asOf: string; metrics: Record<string, Metric> };

function MetricCard({ label, metric, error }: { label: string; metric?: Metric; error?: string }) {
  let value: string;
  let note = metric?.definition || '';
  if (error) { value = '—'; note = error; }
  else if (!metric) { value = '—'; note = 'Nicht geladen.'; }
  else if (metric.value === null) { value = '—'; note = `Nicht berechtigt (${metric.permission}).`; }
  else { value = String(metric.value); }
  return <div className="card"><div className="muted">{label}</div><div className="kpi">{value}</div><div className="small muted" style={{marginTop:6}}>{note}{metric?.windowDays ? ` (Fenster: ${metric.windowDays} Tage)` : ''}</div></div>;
}

function Dashboard() {
  const { session } = useAuth();
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!session) { setData(null); setErr(null); return; }
    let cancelled = false;
    setLoading(true); setErr(null);
    apiFetch<MetricsResponse>('/dashboard/metrics')
      .then((r)=>{ if(!cancelled) setData(r); })
      .catch((e:any)=>{ if(!cancelled) setErr(e?.body?.error === 'UNAUTHORIZED' ? 'Sitzung abgelaufen. Bitte neu anmelden.' : (e?.body?.error || e?.message || 'Kennzahlen konnten nicht geladen werden.')); })
      .finally(()=>{ if(!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [session?.token]);

  const m = data?.metrics;
  return <Page title="Geschäftsführung" subtitle="Kennzahlen aus tatsächlichen Backend-Daten (keine statischen Demo-Betriebszahlen).">
    {!session && <div className="notice warn">Bitte anmelden, um belegte Kennzahlen zu sehen. Werte werden nicht als 0 dargestellt, solange keine berechtigte Abfrage erfolgt ist.</div>}
    {session && err && <div className="notice error">Kennzahlen nicht verfügbar: {err}. (Es wird kein 0-Wert angezeigt.)</div>}
    {session && loading && <div className="card">Lade Kennzahlen…</div>}
    <div className="grid">
      <MetricCard label="Offene Servicefälle" metric={m?.openServiceCases} error={session ? (err || undefined) : 'Nicht angemeldet.'} />
      <MetricCard label="Wartende Freigaben" metric={m?.pendingApprovals} error={session ? (err || undefined) : 'Nicht angemeldet.'} />
      <MetricCard label="Offene Arbeitsaufträge" metric={m?.openWorkOrders} error={session ? (err || undefined) : 'Nicht angemeldet.'} />
      <MetricCard label="Anstehende Termine (7 Tage)" metric={m?.upcomingAppointments} error={session ? (err || undefined) : 'Nicht angemeldet.'} />
    </div>
    <div className="card small muted">Quelle: <code>/dashboard/metrics</code> (aggregierte DB-Counts, keine paginierten Listensummen). Stand: {data?.asOf ? new Date(data.asOf).toLocaleString('de-DE') : '—'}. Keine Umsatz-/Rechnungs-/Zahlungskennzahlen.</div>
  </Page>;
}

const simple = (title: string, subtitle: string, rows: string[]) => () => (
  <Page title={title} subtitle={subtitle}>
    <div className="card">
      <table><thead><tr><th>Bereich</th><th>Status</th></tr></thead><tbody>
        {rows.map(r => <tr key={r}><td>{r}</td><td><span className="badge">Grundstruktur angelegt</span></td></tr>)}
      </tbody></table>
    </div>
  </Page>
);

function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Page title="Anmeldung erforderlich" subtitle="Bitte melden Sie sich an, um den Büroablauf zu nutzen."><LoginForm /></Page>;
  return <>{children}</>;
}

function Shell() {
  const { session, logout } = useAuth();
  return <div className="layout">
    <aside className="sidebar">
      <div className="brand">MAAS Office AI</div>
      <div className="muted" style={{color:'#b9c9df', marginBottom:12}}>Single Company · Local-first</div>
      {session ? (
        <div style={{marginBottom:12, fontSize:13}}>
          <div style={{color:'#eef3fb'}}>{session.user.displayName}</div>
          <div className="muted" style={{color:'#b9c9df'}}>{session.user.role}</div>
          <button className="secondary" style={{marginTop:8, padding:'6px 10px'}} onClick={logout}>Abmelden</button>
        </div>
      ) : <div className="muted" style={{color:'#b9c9df', marginBottom:12}}>Nicht angemeldet</div>}
      <nav className="nav">
        {nav.map(([to,label]) => <NavLink key={to} to={to} end={to==='/'} className={({isActive})=>isActive?'active':''}>{label}</NavLink>)}
        <NavLink to="/freigaben" className={({isActive})=>isActive?'active':''}>Freigaben</NavLink>
      </nav>
    </aside>
    <main className="main">
      <Routes>
        <Route path="/" element={<Dashboard/>} />
        <Route path="/backoffice" element={simple('Backoffice','Vorgänge, Rückrufe, interne Aufgaben',['Posteingang','Rückrufliste','Aufgaben'])()} />
        <Route path="/kunden" element={<RequireAuth><MasterData mode="customers" /></RequireAuth>} />
        <Route path="/objekte-anlagen" element={<RequireAuth><MasterData mode="objects" /></RequireAuth>} />
        <Route path="/auftraege" element={<RequireAuth><OfficeFlow/></RequireAuth>} />
        <Route path="/freigaben" element={<RequireAuth><Approvals/></RequireAuth>} />
        <Route path="/termine" element={simple('Terminplanung','Einsatzplanung und Kalender',['Kalender','Terminstatus','Rückfragen'])()} />
        <Route path="/disposition" element={simple('Monteur-Disposition','Vorschläge und Zuweisungen (Freigabe nötig)',['Techniker','Touren','Einsatzvorschläge'])()} />
        <Route path="/automation" element={<RequireAuth><Automation/></RequireAuth>} />
        <Route path="/material" element={<RequireAuth><Materials/></RequireAuth>} />
        <Route path="/angebote" element={<RequireAuth><Quotes/></RequireAuth>} />
        <Route path="/rechnungsentwuerfe" element={<RequireAuth><InvoiceDrafts/></RequireAuth>} />
        <Route path="/zahlungen" element={<RequireAuth><Payments/></RequireAuth>} />
        <Route path="/grosshandel-hersteller" element={simple('Großhändler & Hersteller','Adapter-Verträge/Fixtures, keine Live-Bestellung',['Großhändler-Adapter','Hersteller-Adapter','Preis/Verfügbarkeit (Fixture)'])()} />
        <Route path="/telefon" element={simple('KI-Telefonassistent','Fixture-Modus, Aufzeichnung standardmäßig AUS',['Anrufliste','Zusammenfassungen','Eskalationsregeln'])()} />
        <Route path="/dokumente" element={simple('Dokumentenverwaltung','Dokumente und Nachweise',['Dokumentenliste','Upload (geplant)','Versionen'])()} />
        <Route path="/agenten" element={simple('KI-Agenten','Verträge/Registry, keine autonome Außenwirkung',['Agenten-Registry','Freigaben','Tool-Policies'])()} />
        <Route path="/system" element={simple('Systemverwaltung','Benutzer, Geräte, Rollen',['Benutzer','Geräte','Rollen/Berechtigungen'])()} />
        <Route path="/audit-datenschutz" element={simple('Audit & Datenschutz','Nachvollziehbarkeit und Datenschutzkontrollen',['Audit-Log','DSGVO-Kontrollen','Lösch-/Aufbewahrungsregeln'])()} />
      </Routes>
    </main>
  </div>;
}

export function App() {
  return <AuthProvider><Shell /></AuthProvider>;
}
