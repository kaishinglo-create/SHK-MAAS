import { useEffect, useState } from 'react';
import { api } from '../client';
import { Page } from '../components/Page';

type Overview = { killSwitch: boolean; workflows: any[]; jobs: any[]; deadLetter: any[]; approvals: any[] };

export function Automation() {
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refresh,setRefresh]=useState(0);
  async function decide(id:string,decision:string) { try { const reason=decision==='REJECTED'?prompt('Begründung'):undefined; if(decision==='REJECTED'&&!reason)return; await api('/approvals/'+id+'/decide',{decision,reason});setRefresh(n=>n+1); } catch(e){setErr((e as Error).message);} }
  useEffect(() => {
    const token = sessionStorage.getItem('maas_token');
    fetch((import.meta.env.VITE_API_URL || '/api') + '/automation/overview', {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    }).then(async r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).then(setData).catch(e => setErr(String(e.message || e))).finally(()=>setLoading(false));
  }, [refresh]);
  return <Page title="Automation" subtitle="Workflows, Jobs, Freigaben, Kill-Switch (Live-API / Fehler wird angezeigt)">
    {loading && <div className="card">Lade Automation-Daten…</div>}
    {err && <div className="card" style={{borderColor:'#d66'}}><strong>API nicht erreichbar oder nicht autorisiert.</strong><div className="muted">{err}</div><div className="muted">Hinweis: Keine erfundenen Werte. Bitte anmelden/API starten.</div></div>}
    {data && <>
      <div className="grid">
        <div className="card"><div className="muted">Kill-Switch</div><div className="kpi">{data.killSwitch ? 'AKTIV' : 'AUS'}</div></div>
        <div className="card"><div className="muted">Workflows</div><div className="kpi">{data.workflows.length}</div></div>
        <div className="card"><div className="muted">Jobs</div><div className="kpi">{data.jobs.length}</div></div>
        <div className="card"><div className="muted">Dead Letter</div><div className="kpi">{data.deadLetter.length}</div></div>
        <div className="card"><div className="muted">Freigaben</div><div className="kpi">{data.approvals.length}</div></div>
      </div>
      <div className="card"><h3>Freigaben</h3>{data.approvals.map((a:any)=><div key={a.id}>{a.type||a.id.slice(0,8)} · {a.status}
        {a.status==='PENDING'&&<><button onClick={()=>void decide(a.id,'APPROVED')}>Freigeben</button><button onClick={()=>void decide(a.id,'REJECTED')}>Ablehnen</button></>}</div>)}</div>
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
