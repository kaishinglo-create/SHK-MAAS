import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { apiFetch, ApiError } from '../api';

type Approval = { id: string; instanceId?: string|null; stepKey?: string|null; action: string; status: string; reason?: string|null; createdAt?: string; decidedAt?: string|null; payload?: any };

function errMsg(e: unknown): string {
  const ae = e as ApiError;
  const code = ae?.body?.error || ae?.message;
  const map: Record<string,string> = {
    KILL_SWITCH_ACTIVE: 'Workflow-Stopp aktiv: Freigabe (Approve) wurde vom Backend blockiert. Keine operative Workflow-Folgeaktion ausgeführt. Feldrückmeldungen sind davon nicht betroffen.',
    APPROVAL_NOT_PENDING: 'Freigabe wurde bereits entschieden (konkurrierende Entscheidung).',
    'APPROVAL_NOT_PENDING:CONCURRENT': 'Freigabe wurde bereits von einer anderen Anfrage entschieden.',
    FORBIDDEN: 'Keine Berechtigung.',
    UNAUTHORIZED: 'Sitzung abgelaufen. Bitte neu anmelden.',
  };
  return map[String(code)] || String(code || 'Unbekannter Fehler');
}

export function Approvals() {
  const [items, setItems] = useState<Approval[]>([]);
  const [selected, setSelected] = useState<Approval | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{kind:'ok'|'error'|'warn'; text:string}|null>(null);
  const [reason, setReason] = useState('');

  async function load(selectId?: string|null) {
    setLoading(true);
    try {
      const data = await apiFetch<{ approvals: Approval[]; workflows: any[] }>('/automation/overview');
      const list = data.approvals || [];
      setItems(list);
      if (selectId) setSelected(list.find(a=>a.id===selectId) || null);
      else if (selected) setSelected(list.find(a=>a.id===selected.id) || selected);
    } catch (e) { setNotice({kind:'error', text:`Laden fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setLoading(false); }
  }

  useEffect(()=>{ load(); }, []); // eslint-disable-line

  async function decide(decision: 'APPROVED'|'REJECTED') {
    if (!selected) return;
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/approvals/${selected.id}/decide`, { method:'POST', body: JSON.stringify({ decision, reason: reason || undefined }) });
      // always reload actual backend state
      await load(selected.id);
      const fresh = (await apiFetch<{ approvals: Approval[] }>('/automation/overview')).approvals.find(a=>a.id===selected.id);
      setSelected(fresh || null);
      setNotice({kind:'ok', text: decision === 'APPROVED' ? 'Freigabe erteilt. Backend-Status wurde neu geladen.' : 'Ablehnung gespeichert. Backend-Status wurde neu geladen.'});
      setReason('');
    } catch (e) {
      const ae = e as ApiError;
      // reload actual state for concurrent decisions
      await load(selected.id).catch(()=>{});
      try {
        const fresh = (await apiFetch<{ approvals: Approval[] }>('/automation/overview')).approvals.find(a=>a.id===selected!.id);
        setSelected(fresh || null);
      } catch {}
      if (ae?.status === 409 && ae?.body?.error === 'KILL_SWITCH_ACTIVE') {
        setNotice({kind:'warn', text: errMsg(e)});
      } else if (String(ae?.body?.error || '').includes('APPROVAL_NOT_PENDING') || ae?.status === 500) {
        setNotice({kind:'warn', text: `Entscheidung konnte nicht übernommen werden (mögliche konkurrierende Entscheidung). Aktueller Status wurde neu geladen. (${errMsg(e)})`});
      } else {
        setNotice({kind:'error', text: `Fehler: ${errMsg(e)}. Status wurde neu geladen.`});
      }
    } finally { setBusy(false); }
  }

  return <Page title="Freigaben" subtitle="Offene/entschiedene Freigaben aus dem Backend. Bei Entscheidung wird der tatsächliche Backend-Zustand neu geladen.">
    {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}
    <div className="split">
      <div className="card">
        <div className="row" style={{justifyContent:'space-between'}}>
          <h3 style={{margin:0}}>Freigabeliste</h3>
          <button className="secondary" onClick={()=>load(selected?.id)} disabled={busy}>Aktualisieren</button>
        </div>
        {loading ? <p className="muted">Lade…</p> : items.length===0 ? <p className="muted">Keine Freigaben vorhanden.</p> : (
          <table><thead><tr><th>Aktion</th><th>Status</th><th>Instanz</th></tr></thead>
            <tbody>{items.map(a => (
              <tr key={a.id} onClick={()=>setSelected(a)} style={{cursor:'pointer', background: selected?.id===a.id?'#f3f8ff':undefined}}>
                <td>{a.action}</td>
                <td><span className="badge">{a.status}</span></td>
                <td className="small">{a.instanceId?.slice(0,8) || '—'}</td>
              </tr>
            ))}</tbody></table>
        )}
      </div>
      <div className="card">
        <h3 style={{marginTop:0}}>Freigabe-Detail</h3>
        {!selected ? <p className="muted">Bitte eine Freigabe auswählen.</p> : <>
          <table><tbody>
            <tr><th>ID</th><td>{selected.id}</td></tr>
            <tr><th>Aktion</th><td>{selected.action}</td></tr>
            <tr><th>Status</th><td><span className="badge">{selected.status}</span></td></tr>
            <tr><th>Workflow-Instanz</th><td>{selected.instanceId || '—'}</td></tr>
            <tr><th>Schritt</th><td>{selected.stepKey || '—'}</td></tr>
            <tr><th>Begründung</th><td>{selected.reason || '—'}</td></tr>
          </tbody></table>
          {selected.payload && <details style={{marginTop:10}}><summary>Payload (technisch)</summary><pre style={{whiteSpace:'pre-wrap', fontSize:12}}>{JSON.stringify(selected.payload, null, 2)}</pre></details>}

          {selected.status === 'PENDING' ? (
            <div style={{marginTop:12}}>
              <label style={{display:'grid', gap:4, fontWeight:600, fontSize:14}}>Begründung (optional)
                <textarea value={reason} onChange={e=>setReason(e.target.value)} />
              </label>
              <div className="row" style={{marginTop:10}}>
                <button onClick={()=>decide('APPROVED')} disabled={busy}>Freigeben</button>
                <button className="danger" onClick={()=>decide('REJECTED')} disabled={busy}>Ablehnen</button>
              </div>
              <p className="small muted">Approve kann bei aktivem Workflow-Stopp vom Backend blockiert werden. Ablehnung bleibt als sichere Stopp-Entscheidung möglich. Workflow-Stopp betrifft nur Workflow-Automation, nicht Feldrückmeldungen.</p>
            </div>
          ) : (
            <div className="notice warn" style={{marginTop:12}}>
              Diese Freigabe ist bereits entschieden ({selected.status}). Bei konkurrierender Entscheidung gilt der hier neu geladene Backend-Status.
              {selected.status === 'APPROVED' && <div className="small" style={{marginTop:6}}>Hinweis: Wenn die Finalisierung nach Freigabe noch aussteht (z. B. Workflow-Stopp-Fenster), nutzen Sie in „Auftragsverwaltung“ die Aktion „Ausführung fortsetzen“ (autorisierter Recovery-Endpunkt). Kein erneutes Approve und keinen neuen Workflow starten.</div>}
            </div>
          )}
        </>}
      </div>
    </div>
  </Page>;
}
