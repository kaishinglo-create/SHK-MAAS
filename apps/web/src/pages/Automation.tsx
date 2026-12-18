import { useEffect, useState } from 'react';
import { Page } from '../components/Page';

type Overview = { killSwitch: boolean; workflows: any[]; jobs: any[]; deadLetter: any[]; approvals: any[] };

export function Automation() {
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const token = localStorage.getItem('maas_token');
      const r = await fetch((import.meta.env.VITE_API_URL || 'http://127.0.0.1:3001') + '/automation/overview', {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setData(await r.json());
      setErr(null);
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function toggleKillSwitch() {
    if (!data) return;
    const next = !data.killSwitch;
    const ok = window.confirm(next
      ? 'Workflow-STOP aktivieren? Workflow-Start/Freigabe/Finalisierung/Job-Claim werden blockiert (Feldrückmeldungen bleiben möglich).'
      : 'Workflow-STOP aufheben? Blockierte Workflow-Aktionen können danach wieder ausgeführt werden (kein automatischer Neustart).');
    if (!ok) return;
    setBusy(true); setNotice(null);
    try {
      const token = localStorage.getItem('maas_token');
      const r = await fetch((import.meta.env.VITE_API_URL || 'http://127.0.0.1:3001') + '/system/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ enabled: next })
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`);
      setNotice(next ? 'Workflow-STOP aktiviert (Automation blockiert).' : 'Workflow-STOP aufgehoben.');
      await load();
    } catch (e: any) {
      setNotice(`Aktion fehlgeschlagen: ${String(e?.message || e)}`);
    } finally {
      setBusy(false);
    }
  }

  return <Page title="Automation" subtitle="Workflows, Jobs, Freigaben, Workflow-Stopp (Automation) — Live-API / Fehler wird angezeigt">
    {loading && <div className="card">Lade Automation-Daten…</div>}
    {err && <div className="card" style={{borderColor:'#d66'}}><strong>API nicht erreichbar oder nicht autorisiert.</strong><div className="muted">{err}</div><div className="muted">Hinweis: Keine erfundenen Werte. Bitte anmelden/API starten.</div></div>}
    {notice && <div className="notice" style={{marginBottom:12}}>{notice}</div>}
    {data && <>
      <div className="grid">
        <div className="card">
          <div className="muted">Workflow-Stopp (Automation)</div>
          <div className="kpi">{data.killSwitch ? 'AKTIV' : 'AUS'}</div>
          <div className="small muted">Stoppt nur Workflow-Automation (Start/Approve/Finalisierung/Job-Claim). Feldrückmeldungen bleiben möglich.</div>
          <div style={{marginTop:10}}>
            <button onClick={toggleKillSwitch} disabled={busy}>{data.killSwitch ? 'Workflow-STOP aufheben' : 'Workflow-STOP aktivieren'}</button>
          </div>
        </div>
        <div className="card"><div className="muted">Workflows</div><div className="kpi">{data.workflows.length}</div></div>
        <div className="card"><div className="muted">Jobs</div><div className="kpi">{data.jobs.length}</div></div>
        <div className="card"><div className="muted">Dead Letter</div><div className="kpi">{data.deadLetter.length}</div></div>
        <div className="card"><div className="muted">Freigaben</div><div className="kpi">{data.approvals.length}</div></div>
      </div>
      <div className="card"><h3>Workflow-Instanzen</h3>
        <table><thead><tr><th>ID</th><th>Definition</th><th>Status</th><th>Aktueller Schritt</th></tr></thead>
        <tbody>{data.workflows.map((w:any)=><tr key={w.id}><td>{w.id.slice(0,8)}</td><td>{w.definition?.key}</td><td><span className="badge">{w.status}</span></td><td>{w.currentStep||'-'}</td></tr>)}
        {data.workflows.length===0 && <tr><td colSpan={4} className="muted">Keine Workflow-Instanzen.</td></tr>}</tbody></table>
      </div>
      <div className="card"><h3>Job Queue</h3>
        <table><thead><tr><th>ID</th><th>Typ</th><th>Status</th><th>Attempt</th><th>Worker</th></tr></thead>
        <tbody>{data.jobs.map((j:any)=><tr key={j.id}><td>{j.id.slice(0,8)}</td><td>{j.jobType}</td><td><span className="badge">{j.status}</span></td><td>{j.attempt}/{j.maxAttempts}</td><td>{j.workerId||'-'}</td></tr>)}
        {data.jobs.length===0 && <tr><td colSpan={5} className="muted">Keine Jobs.</td></tr>}</tbody></table>
      </div>
      <div className="card"><h3>Dead Letter Queue</h3>
        <table><thead><tr><th>Job</th><th>Typ</th><th>Fehler</th></tr></thead>
        <tbody>{data.deadLetter.map((d:any)=><tr key={d.id}><td>{d.jobExecutionId?.slice(0,8)}</td><td>{d.jobType}</td><td>{d.error}</td></tr>)}
        {data.deadLetter.length===0 && <tr><td colSpan={3} className="muted">Keine Dead-Letter-Jobs.</td></tr>}</tbody></table>
      </div>
    </>}
  </Page>;
}
