import { useEffect, useMemo, useState } from 'react';
import { Page } from '../components/Page';
import { apiFetch, ApiError } from '../api';
import { useAuth } from '../auth';
import { MasterDataSelector } from '../components/MasterDataSelector';
import type { SelectorItem } from '../selectorLogic';

type Customer = { id: string; companyName?: string|null; firstName?: string|null; lastName?: string|null };
type Property = { id: string; name: string; customerId: string; customer?: Customer; street?: string|null; zip?: string|null; city?: string|null };
type Asset = { id: string; type: string; model?: string|null; serialNumber?: string|null; propertyId: string; property?: Property };
type ServiceCase = { id: string; title: string; description?: string|null; status: string; priority: string; source: string; customerId?: string|null; propertyId?: string|null; assetId?: string|null; customer?: Customer|null; property?: Property|null; asset?: Asset|null; createdAt?: string; updatedAt?: string };
type WorkflowStep = { stepKey: string; name: string; status: string };
type WorkflowInstance = { id: string; status: string; businessKey?: string|null; currentStep?: string|null; steps?: WorkflowStep[]; approvals?: any[]; definition?: { key: string } };
type WorkOrderReportRevision = { id:string; revisionNo:number; status:'DRAFT'|'SUBMITTED'; reviewStatus:string; reviewReason?:string|null; submittedAt?:string|null; reviewedAt?:string|null; workDone:string; openIssues?:string|null };
type WorkOrderReport = { id:string; status:'DRAFT'|'SUBMITTED'; reviewStatus?:'NONE'|'PENDING_OFFICE_REVIEW'|'CORRECTION_REQUESTED'|'INTERNALLY_REVIEWED'; reviewReason?:string|null; reviewedAt?:string|null; reviewedBy?:{displayName:string}|null; currentRevisionNo?:number; workDone:string; startedAt?:string|null; endedAt?:string|null; durationMinutes?:number|null; openIssues?:string|null; submittedAt?:string|null; submittedBy?:{displayName:string}|null; updatedAt:string; revisions?:WorkOrderReportRevision[] };
type WorkOrder = { id: string; serviceCaseId: string; status: string; summary?: string|null; updatedAt?: string; assignedUserId?:string|null; assignedUser?:{id?:string;displayName:string}|null; appointments?: Appointment[]; serviceCase?: ServiceCase; report?: WorkOrderReport | null };
type Appointment = { id: string; workOrderId: string; startAt: string; endAt: string; status: string; notes?: string|null };
type AssignableUser = { id:string; displayName:string; email:string; role:{name:string} };

function errMsg(e: unknown): string {
  const ae = e as ApiError;
  const code = ae?.body?.error || ae?.message;
  const map: Record<string,string> = {
    KILL_SWITCH_ACTIVE: 'Workflow-Stopp aktiv: Workflow-Aktion derzeit gesperrt (keine neue operative Workflow-Folgeaktion). Feldrückmeldungen sind davon nicht betroffen.',
    WORKFLOW_START_CONFLICT: 'Idempotenz-Konflikt: gleicher Schlüssel wurde mit anderer Eingabe verwendet.',
    VALIDATION_ERROR: 'Eingabe ungültig. Bitte Pflichtfelder prüfen.',
    FORBIDDEN: 'Keine Berechtigung für diese Aktion.',
    UNAUTHORIZED: 'Sitzung ungültig oder abgelaufen. Bitte neu anmelden.',
    SERVICE_CASE_NOT_FOUND: 'Servicefall nicht gefunden.',
  };
  return map[String(code)] || String(code || 'Unbekannter Fehler');
}

function nameOfCustomer(c?: Customer|null) {
  if (!c) return '—';
  return c.companyName || [c.firstName, c.lastName].filter(Boolean).join(' ') || c.id.slice(0,8);
}

function startKeyStorage(caseId: string) { return `maas:start:${caseId}`; }
function getOrCreateStartKey(caseId: string): { key: string; created: boolean } {
  const k = sessionStorage.getItem(startKeyStorage(caseId));
  if (k) return { key: k, created: false };
  const n = crypto.randomUUID();
  sessionStorage.setItem(startKeyStorage(caseId), n);
  return { key: n, created: true };
}
function clearStartKey(caseId: string) { sessionStorage.removeItem(startKeyStorage(caseId)); }
function newStartKey(caseId: string) { const n = crypto.randomUUID(); sessionStorage.setItem(startKeyStorage(caseId), n); return n; }

export function OfficeFlow() {
  const { session } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [cases, setCases] = useState<ServiceCase[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [assignDraft, setAssignDraft] = useState<Record<string, string>>({});
  const [reviewReasonDraft, setReviewReasonDraft] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [instance, setInstance] = useState<WorkflowInstance | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{kind:'ok'|'error'|'warn'; text:string}|null>(null);
  const [form, setForm] = useState({ title:'', description:'', priority:'NORMAL', source:'PHONE' });
  const [selCustomer, setSelCustomer] = useState<SelectorItem | null>(null);
  const [selProperty, setSelProperty] = useState<SelectorItem | null>(null);
  const [selAsset, setSelAsset] = useState<SelectorItem | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editForm, setEditForm] = useState({ title:'', description:'', priority:'NORMAL', source:'PHONE', status:'OPEN' });
  const [conflictServer, setConflictServer] = useState<ServiceCase | null>(null);
  const [search, setSearch] = useState(''); const [searchDraft, setSearchDraft] = useState('');
  const [page, setPage] = useState(1); const [totalPages, setTotalPages] = useState(1);

  async function loadAll(selectCaseId?: string|null, opts?: {page?: number; q?: string}) {
    setLoading(true);
    try {
      const pPage = opts?.page ?? page;
      const q = opts?.q ?? search;
      const qs = new URLSearchParams({ page: String(pPage), pageSize: '20' });
      if (q.trim()) qs.set('q', q.trim());
      const [c,p,a,sc,wo,ap] = await Promise.all([
        apiFetch<{items:Customer[]}>('/customers?pageSize=100'),
        apiFetch<{items:Property[]}>('/properties?pageSize=100'),
        apiFetch<{items:Asset[]}>('/assets?pageSize=100'),
        apiFetch<{items:ServiceCase[]; totalPages?:number; page?:number}>('/service-cases?' + qs.toString()),
        apiFetch<{items:WorkOrder[]}>('/work-orders'),
        apiFetch<{items:Appointment[]}>('/appointments'),
      ]);
      setCustomers(c.items||[]); setProperties(p.items||[]); setAssets(a.items||[]); setCases(sc.items||[]);
      setWorkOrders(wo.items||[]); setAppointments(ap.items||[]);
      try {
        const u = await apiFetch<{items:AssignableUser[]}>('/users/assignable');
        setAssignableUsers(u.items||[]);
      } catch { /* no permission / not relevant */ }
      setTotalPages(sc.totalPages || 1); setPage(sc.page || pPage);
      const nextId = selectCaseId ?? selectedId ?? (sc.items?.[0]?.id ?? null);
      setSelectedId(nextId);
      if (nextId) await loadInstanceForCase(nextId, sc.items||[], wo.items||[]);
      else setInstance(null);
    } catch (e) {
      setNotice({kind:'error', text: `Laden fehlgeschlagen: ${errMsg(e)}`});
    } finally { setLoading(false); }
  }

  async function loadInstanceForCase(caseId: string, caseList?: ServiceCase[], woList?: WorkOrder[]) {
    try {
      const insts = await apiFetch<{items: WorkflowInstance[]}>('/workflows/instances');
      const found = (insts.items||[]).find(i => i.businessKey === caseId);
      if (found) {
        const full = await apiFetch<WorkflowInstance>(`/workflows/instances/${found.id}`);
        setInstance(full);
      } else {
        setInstance(null);
      }
    } catch { setInstance(null); }
  }

  useEffect(() => { loadAll(); }, []); // eslint-disable-line

  const selected = useMemo(() => cases.find(c=>c.id===selectedId) || null, [cases, selectedId]);
  const caseWorkOrders = useMemo(() => workOrders.filter(w=>w.serviceCaseId===selectedId), [workOrders, selectedId]);
  const caseAppointments = useMemo(() => {
    const woIds = new Set(caseWorkOrders.map(w=>w.id));
    return appointments.filter(a=>woIds.has(a.workOrderId));
  }, [appointments, caseWorkOrders]);

  async function createCase(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null); setBusy(true);
    try {
      const payload: any = { title: form.title.trim(), description: form.description.trim() || undefined, priority: form.priority, source: form.source };
      if (selCustomer?.id) payload.customerId = selCustomer.id;
      if (selProperty?.id) payload.propertyId = selProperty.id;
      if (selAsset?.id) payload.assetId = selAsset.id;
      const created = await apiFetch<ServiceCase>('/service-cases', { method:'POST', body: JSON.stringify(payload) });
      setNotice({kind:'ok', text: `Servicefall angelegt (${created.id.slice(0,8)}).`});
      setForm({ title:'', description:'', priority:'NORMAL', source:'PHONE' });
      setSelCustomer(null); setSelProperty(null); setSelAsset(null);
      await loadAll(created.id);
    } catch (e) { setNotice({kind:'error', text: `Anlage fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setBusy(false); }
  }

  function startEditCase() {
    if (!selected) return;
    setEditForm({ title: selected.title || '', description: selected.description || '', priority: selected.priority || 'NORMAL', source: selected.source || 'PHONE', status: selected.status || 'OPEN' });
    setConflictServer(null);
    setEditMode(true); setNotice(null);
  }

  async function saveCaseEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true); setNotice(null);
    try {
      const payload = { ...editForm, expectedUpdatedAt: selected.updatedAt };
      const updated = await apiFetch<ServiceCase>(`/service-cases/${selected.id}`, { method:'PATCH', body: JSON.stringify(payload) });
      setNotice({kind:'ok', text:'Servicefall gespeichert (Backend-Stand geladen).'});
      setEditMode(false);
      setConflictServer(null);
      await loadAll(updated.id);
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 409 && ae?.body?.error === 'VERSION_CONFLICT') {
        setNotice({kind:'warn', text:'Konflikt: Der Servicefall wurde inzwischen geändert. Der aktuelle Serverstand wurde neu geladen; Ihr lokaler Entwurf bleibt im Formular. Bitte prüfen und bei Bedarf manuell neu speichern (kein automatisches Überschreiben).'});
        setConflictServer(selected);
        await loadAll(selected.id); // reload server state; keep edit form values
        // keep editMode true so user can review/adjust
      } else {
        setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`}); // Eingaben bleiben erhalten
      }
    } finally { setBusy(false); }
  }

  async function startWorkflow(explicitNew = false) {
    if (!selected) return;
    setNotice(null); setBusy(true);
    try {
      const key = explicitNew ? newStartKey(selected.id) : getOrCreateStartKey(selected.id).key;
      const res = await apiFetch<WorkflowInstance>(`/workflows/service-case/${selected.id}/start`, {
        method: 'POST',
        body: JSON.stringify({ idempotencyKey: key })
      });
      setInstance(res);
      // Start ist serverseitig abgeschlossen; Schlüssel kann für diesen Vorgang entfernt werden.
      clearStartKey(selected.id);
      setNotice({kind:'ok', text: `Workflow gestartet/geladen (Status: ${res.status}).`});
      await loadAll(selected.id);
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 409 && ae?.body?.error === 'KILL_SWITCH_ACTIVE') {
        setNotice({kind:'warn', text: 'Workflow-Stopp aktiv: Workflow-Start wurde vom Backend blockiert. Keine neue Instanz erzeugt. Feldrückmeldungen sind davon nicht betroffen.'});
      } else if (ae?.status === 409 && ae?.body?.error === 'WORKFLOW_START_CONFLICT') {
        setNotice({kind:'error', text: 'Idempotenz-Konflikt (gleicher Schlüssel, andere Eingabe). Bitte Seite neu laden/Status prüfen. Kein neuer Start ausgeführt.'});
      } else if (ae?.status === 401 || ae?.status === 403) {
        setNotice({kind:'error', text: errMsg(e)});
      } else {
        // unklarer Fehler: Schlüssel bleibt erhalten für Retry mit gleicher Eingabe
        setNotice({kind:'warn', text: `Start unklar/fehlgeschlagen: ${errMsg(e)}. Der gleiche Idempotenzschlüssel bleibt für einen Retry erhalten (kein automatischer Neustart mit neuem Schlüssel).`});
      }
      await loadInstanceForCase(selected.id);
    } finally { setBusy(false); }
  }

  async function refreshSelected() {
    if (!selected) return;
    setBusy(true); setNotice(null);
    try { await loadAll(selected.id); setNotice({kind:'ok', text:'Ansicht aktualisiert.'}); }
    catch(e){ setNotice({kind:'error', text: errMsg(e)}); }
    finally { setBusy(false); }
  }

  async function reviewWorkOrderReport(wo: WorkOrder, decision: 'INTERNALLY_REVIEWED'|'CORRECTION_REQUESTED') {
    const report = (wo as any).report;
    if (!report) return;
    const reason = (reviewReasonDraft[wo.id] || '').trim();
    if (decision === 'CORRECTION_REQUESTED' && !reason) { setNotice({kind:'error', text:'Bitte Begründung für Korrekturrückgabe angeben.'}); return; }
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/work-orders/${wo.id}/report/review`, {
        method:'POST',
        body: JSON.stringify({ decision, reason: reason || undefined, expectedUpdatedAt: report.updatedAt, expectedRevisionNo: report.currentRevisionNo || 1 }),
      });
      setNotice({kind:'ok', text: decision === 'INTERNALLY_REVIEWED' ? 'Bericht intern geprüft (keine Kundenabnahme/Rechnungsfreigabe).' : 'Korrektur angefordert. Monteur kann neue Revision erstellen.'});
      await loadAll(selectedId, {page, q:search});
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 409) setNotice({kind:'error', text:`Konflikt: ${errMsg(e)} (bitte aktualisieren).`});
      else setNotice({kind:'error', text:`Prüfaktion fehlgeschlagen: ${errMsg(e)}`});
      await loadAll(selectedId, {page, q:search});
    } finally { setBusy(false); }
  }

  async function assignWorkOrder(wo: WorkOrder) {
    const assignedUserId = assignDraft[wo.id] ?? (wo.assignedUserId || '');
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/work-orders/${wo.id}`, {
        method:'PATCH',
        body: JSON.stringify({ assignedUserId: assignedUserId || null, expectedUpdatedAt: wo.updatedAt }),
      });
      setNotice({kind:'ok', text:`Arbeitsauftrag ${wo.id.slice(0,8)} aktualisiert (Zuweisung).`});
      await loadAll(selectedId, {page, q:search});
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 409) setNotice({kind:'error', text:`Konflikt: ${errMsg(e)} (bitte aktualisieren).`});
      else setNotice({kind:'error', text:`Zuweisung fehlgeschlagen: ${errMsg(e)}`});
      await loadAll(selectedId, {page, q:search});
    } finally { setBusy(false); }
  }

  async function recoverFinalization() {
    if (!instance) return;
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/workflows/instances/${instance.id}/finalize`, { method: 'POST' });
      await loadAll(selected?.id ?? null);
      setNotice({kind:'ok', text:'Ausführung fortgesetzt. Tatsächlicher Backend-Status wurde neu geladen.'});
    } catch (e) {
      const ae = e as ApiError;
      await loadAll(selected?.id ?? null).catch(()=>{});
      if (ae?.status === 409 && ae?.body?.error === 'KILL_SWITCH_ACTIVE') {
        setNotice({kind:'warn', text:'Workflow-Stopp aktiv: Ausführung kann derzeit nicht fortgesetzt werden. Keine Mutation durchgeführt. Nach Aufhebung des Workflow-Stopps erneut versuchen. Feldrückmeldungen sind davon nicht betroffen.'});
      } else if (ae?.status === 409) {
        setNotice({kind:'warn', text:`Ausführung nicht fortgesetzt (${errMsg(e)}). Tatsächlicher Backend-Status wurde neu geladen.`});
      } else if (ae?.status === 403 || ae?.status === 401) {
        setNotice({kind:'error', text: errMsg(e)});
      } else {
        setNotice({kind:'warn', text:`Recovery unklar/fehlgeschlagen: ${errMsg(e)}. Kein neuer Workflow gestartet. Sie können „Ausführung fortsetzen“ sicher erneut versuchen.`});
      }
    } finally { setBusy(false); }
  }

  function workflowStateLabel() {
    if (!instance) return { label: 'Kein Workflow gestartet', kind: 'warn' as const };
    if (instance.status === 'WAITING_APPROVAL') return { label: 'Wartet auf Freigabe', kind: 'warn' as const };
    if (instance.status === 'FAILED' || instance.status === 'CANCELLED') return { label: `Beendet: ${instance.status === 'FAILED' ? 'abgelehnt/fehlgeschlagen' : 'abgebrochen'}`, kind: 'warn' as const };
    if (instance.status === 'COMPLETED') return { label: 'Abgeschlossen (Arbeitsauftrag/Termin angelegt)', kind: 'ok' as const };
    if (instance.status === 'RUNNING') {
      // approved but maybe not finalized (STOP window) or in progress
      const approvalDone = (instance.steps||[]).find(s=>s.stepKey==='approval')?.status === 'COMPLETED';
      const persistDone = (instance.steps||[]).find(s=>s.stepKey==='persist_work_order')?.status === 'COMPLETED';
      if (approvalDone && !persistDone) return { label: 'Freigegeben, Ausführung/Finalisierung ausstehend', kind: 'warn' as const };
      return { label: 'In Bearbeitung', kind: 'warn' as const };
    }
    return { label: instance.status, kind: 'warn' as const };
  }

  const status = workflowStateLabel();
  const pendingStartKey = selected ? sessionStorage.getItem(startKeyStorage(selected.id)) : null;

  return <Page title="Servicefälle & Workflow" subtitle="Lokaler Büroablauf: Servicefall anlegen → Workflow starten → Freigabe → Arbeitsauftrag/Termin (bestehendes Backend)">
    {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}
    <div className="split">
      <div>
        <div className="card">
          <h3 style={{marginTop:0}}>Neuen Servicefall anlegen</h3>
          {customers.length === 0 && <div className="notice warn">Keine Kunden vorhanden. Bitte zuerst unter „Kundenverwaltung“ bzw. „Objekte & Anlagen“ Stammdaten anlegen.</div>}
          <form onSubmit={createCase} className="form">
            <MasterDataSelector label="Kunde" kind="customer" selected={selCustomer}
              onSelect={(it)=>{ setSelCustomer(it); setSelProperty(null); setSelAsset(null); }}
              onClear={()=>{ setSelCustomer(null); setSelProperty(null); setSelAsset(null); }} />
            <MasterDataSelector label="Objekt" kind="property" parentId={selCustomer?.id} selected={selProperty}
              onSelect={(it)=>{ setSelProperty(it); setSelAsset(null); }}
              onClear={()=>{ setSelProperty(null); setSelAsset(null); }} />
            <MasterDataSelector label="Anlage" kind="asset" parentId={selProperty?.id} selected={selAsset}
              onSelect={(it)=>setSelAsset(it)} onClear={()=>setSelAsset(null)} />
            <div className="small muted">Auswahl über Suche/Seiten (kein 100er-Limit). Übernommene Auswahl bleibt im Formular sichtbar.</div>
            <label>Titel *
              <input value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} required />
            </label>
            <label>Beschreibung
              <textarea value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))} />
            </label>
            <label>Priorität
              <select value={form.priority} onChange={e=>setForm(f=>({...f,priority:e.target.value}))}>
                <option value="LOW">Niedrig</option><option value="NORMAL">Normal</option><option value="HIGH">Hoch</option><option value="URGENT">Dringend</option>
              </select>
            </label>
            <label>Quelle
              <select value={form.source} onChange={e=>setForm(f=>({...f,source:e.target.value}))}>
                <option value="PHONE">Telefon</option><option value="EMAIL">E-Mail</option><option value="MANUAL">Manuell</option><option value="WHATSAPP">WhatsApp</option>
              </select>
            </label>
            <button type="submit" disabled={busy || !form.title.trim()}>Servicefall anlegen</button>
          </form>
        </div>

        <div className="card">
          <div className="row" style={{justifyContent:'space-between'}}>
            <h3 style={{margin:0}}>Servicefälle</h3>
            <button className="secondary" onClick={()=>loadAll(selectedId, {page, q:search})} disabled={busy}>Aktualisieren</button>
          </div>
          <div className="row" style={{marginBottom:8}}>
            <input placeholder="Suche Titel/Beschreibung" value={searchDraft} onChange={e=>setSearchDraft(e.target.value)} />
            <button className="secondary" disabled={busy} onClick={()=>{ const q=searchDraft; setSearch(q); setPage(1); loadAll(selectedId,{page:1,q}); }}>Suchen</button>
            <button className="secondary" disabled={busy} onClick={()=>{ setSearchDraft(''); setSearch(''); setPage(1); loadAll(selectedId,{page:1,q:''}); }}>Zurücksetzen</button>
          </div>
          {loading ? <p className="muted">Lade…</p> : cases.length === 0 ? <p className="muted">Keine Servicefälle gefunden.</p> : (
            <table><thead><tr><th>Titel</th><th>Kunde</th><th>Status</th></tr></thead>
              <tbody>{cases.map(c => (
                <tr key={c.id} onClick={()=>{ setSelectedId(c.id); setEditMode(false); loadInstanceForCase(c.id); }} style={{cursor:'pointer', background: c.id===selectedId?'#f3f8ff':undefined}}>
                  <td>{c.title}</td>
                  <td>{nameOfCustomer(c.customer)}</td>
                  <td><span className="badge">{c.status}</span></td>
                </tr>
              ))}</tbody></table>
          )}
          <div className="row" style={{marginTop:8}}>
            <button className="secondary" disabled={busy || page<=1} onClick={()=>{ const np=page-1; setPage(np); loadAll(selectedId,{page:np,q:search}); }}>Zurück</button>
            <span className="small muted">Seite {page} / {totalPages}</span>
            <button className="secondary" disabled={busy || page>=totalPages} onClick={()=>{ const np=page+1; setPage(np); loadAll(selectedId,{page:np,q:search}); }}>Weiter</button>
          </div>
        </div>
      </div>

      <div>
        <div className="card">
          <h3 style={{marginTop:0}}>Servicefall-Detail</h3>
          {!selected ? <p className="muted">Bitte einen Servicefall auswählen.</p> : <>
            <p><strong>{selected.title}</strong></p>
            <p className="muted">{selected.description || 'Keine Beschreibung'}</p>
            <table><tbody>
              <tr><th>ID</th><td>{selected.id}</td></tr>
              <tr><th>Kunde</th><td>{nameOfCustomer(selected.customer)}</td></tr>
              <tr><th>Objekt</th><td>{selected.property?.name || '—'}</td></tr>
              <tr><th>Anlage</th><td>{selected.asset ? `${selected.asset.type} ${selected.asset.model||''}` : '—'}</td></tr>
              <tr><th>Priorität/Quelle</th><td>{selected.priority} / {selected.source}</td></tr>
              <tr><th>Status</th><td><span className="badge">{selected.status}</span></td></tr>
            </tbody></table>
            <div className="row" style={{marginTop:10}}>
              {!editMode && <button className="secondary" onClick={startEditCase} disabled={busy}>Servicefall bearbeiten</button>}
            </div>
            {editMode && <form onSubmit={saveCaseEdit} className="form" style={{marginTop:10}}>
              <div className="notice warn small">Bearbeitung nur für fachliche Felder (kein Relation/Workflow/Approval-Bypass). Bei gestartetem Workflow bleiben Snapshots unverändert (keine rückwirkende Änderung). Status-DONE ist per generischem PATCH gesperrt; unklare Übergänge werden serverseitig abgelehnt.</div>
              {conflictServer && <div className="notice error small"><strong>Konflikt:</strong> Serverstand wurde neu geladen (Version geändert). Ihr lokaler Entwurf ist noch im Formular und wurde nicht überschrieben. Bitte vergleichen und bewusst erneut speichern.</div>}
              <label>Titel *<input value={editForm.title} onChange={e=>setEditForm(f=>({...f,title:e.target.value}))} required /></label>
              <label>Beschreibung *<textarea value={editForm.description} onChange={e=>setEditForm(f=>({...f,description:e.target.value}))} required /></label>
              <label>Priorität<select value={editForm.priority} onChange={e=>setEditForm(f=>({...f,priority:e.target.value}))}><option value="LOW">Niedrig</option><option value="NORMAL">Normal</option><option value="HIGH">Hoch</option><option value="EMERGENCY">Notfall</option></select></label>
              <label>Quelle<select value={editForm.source} onChange={e=>setEditForm(f=>({...f,source:e.target.value}))}><option value="PHONE">Telefon</option><option value="EMAIL">E-Mail</option><option value="MANUAL">Manuell</option><option value="WHATSAPP">WhatsApp</option><option value="PORTAL">Portal</option></select></label>
              <label>Status<select value={editForm.status} onChange={e=>setEditForm(f=>({...f,status:e.target.value}))}><option value="OPEN">Offen</option><option value="IN_PROGRESS">In Bearbeitung</option><option value="DONE">Erledigt</option><option value="CANCELLED">Abgebrochen</option></select></label>
              <div className="row"><button type="submit" disabled={busy}>Speichern</button><button type="button" className="secondary" onClick={()=>setEditMode(false)} disabled={busy}>Abbrechen</button></div>
            </form>}

            <div style={{marginTop:12}} className={`notice ${status.kind}`}>
              <strong>Workflow-Status:</strong> {status.label}
              {instance && <div className="small muted">Instanz: {instance.id} · Status: {instance.status} · Schritt: {instance.currentStep || '—'}</div>}
              {pendingStartKey && <div className="small muted">Offener Start-Idempotenzschlüssel vorhanden (wird bei Retry wiederverwendet).</div>}
            </div>

            <div className="row" style={{marginTop:10}}>
              <button onClick={()=>startWorkflow(false)} disabled={busy || !!instance}>Workflow starten</button>
              <button className="secondary" onClick={refreshSelected} disabled={busy}>Status aktualisieren</button>
              {pendingStartKey && !instance && <button className="secondary" onClick={()=>startWorkflow(false)} disabled={busy}>Start erneut versuchen (gleicher Schlüssel)</button>}
              {instance && instance.status === 'RUNNING' && (instance.steps||[]).find(s=>s.stepKey==='approval')?.status === 'COMPLETED' && (instance.steps||[]).find(s=>s.stepKey==='persist_work_order')?.status === 'PENDING' && (
                <button onClick={recoverFinalization} disabled={busy}>Ausführung fortsetzen</button>
              )}
            </div>
            {instance && instance.status === 'RUNNING' && (instance.steps||[]).find(s=>s.stepKey==='approval')?.status === 'COMPLETED' && (instance.steps||[]).find(s=>s.stepKey==='persist_work_order')?.status === 'PENDING' && (
              <p className="small muted">Freigabe liegt vor, aber Finalisierung ist ausstehend. „Ausführung fortsetzen“ ruft den autorisierten Backend-Recovery-Endpunkt auf (kein neuer Workflow, keine erneute Genehmigung).</p>
            )}
            {instance && <p className="small muted">Ein neuer Start mit neuem Schlüssel ist in dieser Oberfläche nicht vorgesehen, solange eine Instanz angezeigt wird (verhindert Doppelanlage).</p>}
            {!instance && <p className="small muted">Bei Timeout/Fehler wird derselbe Idempotenzschlüssel wiederverwendet. Keine automatische neue Instanz bei unklarem Fehler.</p>}
          </>}
        </div>

        <div className="card">
          <h3 style={{marginTop:0}}>Arbeitsauftrag / Termin</h3>
          {!selected ? <p className="muted">Kein Servicefall gewählt.</p> : caseWorkOrders.length === 0 ? <p className="muted">Noch kein Arbeitsauftrag für diesen Servicefall (erst nach Freigabe/Finalisierung).</p> : (
            caseWorkOrders.map(wo => {
              const report = wo.report;
              const feedbackReceived = report?.status === 'SUBMITTED';
              const reviewStatus = (report as any)?.reviewStatus;
              return (
              <div key={wo.id} style={{marginBottom:10, borderTop:'1px solid #eee', paddingTop:8}}>
                <div><strong>Arbeitsauftrag {wo.id.slice(0,8)}</strong> <span className="badge">{wo.status}</span>
                  {feedbackReceived && reviewStatus === 'PENDING_OFFICE_REVIEW' && <span className="badge" style={{marginLeft:6, background:'#eef7ff'}}>Zur Büroprüfung</span>}
                  {feedbackReceived && reviewStatus === 'INTERNALLY_REVIEWED' && <span className="badge" style={{marginLeft:6, background:'#eefaf0'}}>Intern geprüft</span>}
                  {reviewStatus === 'CORRECTION_REQUESTED' && <span className="badge" style={{marginLeft:6, background:'#fff8e6'}}>Korrektur angefordert</span>}
                </div>
                <div className="muted">{wo.summary || ''}</div>
                <div className="small muted" style={{marginTop:4}}>Zugewiesen an: {wo.assignedUser?.displayName || '— nicht zugewiesen —'}</div>
                <div className="row" style={{marginTop:6}}>
                  <select value={assignDraft[wo.id] ?? (wo.assignedUserId || '')} onChange={e=>setAssignDraft(d=>({...d, [wo.id]: e.target.value}))}>
                    <option value="">(nicht zugewiesen)</option>
                    {assignableUsers.map(u => <option key={u.id} value={u.id}>{u.displayName} ({u.role.name})</option>)}
                  </select>
                  <button className="secondary" disabled={busy || !wo.updatedAt} onClick={()=>assignWorkOrder(wo)}>Zuweisung speichern</button>
                </div>
                <table><thead><tr><th>Termin</th><th>Start</th><th>Ende</th><th>Status</th></tr></thead>
                  <tbody>
                    {caseAppointments.filter(a=>a.workOrderId===wo.id).map(a => (
                      <tr key={a.id}><td>{a.id.slice(0,8)}</td><td>{new Date(a.startAt).toLocaleString('de-DE')}</td><td>{new Date(a.endAt).toLocaleString('de-DE')}</td><td><span className="badge">{a.status}</span></td></tr>
                    ))}
                    {caseAppointments.filter(a=>a.workOrderId===wo.id).length===0 && <tr><td colSpan={4} className="muted">Kein Termin.</td></tr>}
                  </tbody></table>

                <div style={{marginTop:8}}>
                  <strong>Monteur-Rückmeldung / Büroprüfung</strong>
                  {!report && <div className="muted small">Keine Rückmeldung vorhanden.</div>}
                  {report && report.status === 'DRAFT' && (
                    <div className="notice warn small">Entwurf vorhanden (noch nicht an Büro übergeben). { (report as any).reviewStatus === 'CORRECTION_REQUESTED' ? 'Korrektur wurde angefordert; Monteur arbeitet an neuer Revision.' : '' }
                      {(report as any).reviewReason && <div>Begründung: {(report as any).reviewReason}</div>}
                    </div>
                  )}
                  {report && report.status === 'SUBMITTED' && (
                    <div className="notice" style={{background:'#f4fbff'}}>
                      <div><strong>Rückmeldung eingegangen</strong> (technische Auftragsrückmeldung). <strong>Kein</strong> automatischer Servicefall-Abschluss / keine Kundenabnahme / keine Rechnungsfreigabe.</div>
                      <div className="small" style={{marginTop:4}}>Prüfstatus: <strong>{(report as any).reviewStatus === 'PENDING_OFFICE_REVIEW' ? 'Zur Büroprüfung' : (report as any).reviewStatus === 'INTERNALLY_REVIEWED' ? 'Intern geprüft' : (report as any).reviewStatus === 'CORRECTION_REQUESTED' ? 'Korrektur angefordert' : (report as any).reviewStatus || '—'}</strong> · Revision {(report as any).currentRevisionNo || 1}</div>
                      <div className="small muted">Übergeben: {report.submittedAt ? new Date(report.submittedAt).toLocaleString('de-DE') : '—'} {report.submittedBy?.displayName ? `· ${report.submittedBy.displayName}` : ''}</div>
                      {(report as any).reviewedAt && <div className="small muted">Geprüft: {new Date((report as any).reviewedAt).toLocaleString('de-DE')} {(report as any).reviewedBy?.displayName ? `· ${(report as any).reviewedBy.displayName}` : ''}</div>}
                      {(report as any).reviewReason && <div className="small"><strong>Begründung/Rückgabe:</strong> {(report as any).reviewReason}</div>}
                      <div style={{marginTop:6}}><strong>Ausgeführte Arbeiten:</strong><div style={{whiteSpace:'pre-wrap'}}>{report.workDone}</div></div>
                      <div className="small" style={{marginTop:4}}>Beginn: {report.startedAt ? new Date(report.startedAt).toLocaleString('de-DE') : '—'} · Ende: {report.endedAt ? new Date(report.endedAt).toLocaleString('de-DE') : '—'} · Dauer: {report.durationMinutes != null ? `${report.durationMinutes} Min.` : '—'}</div>
                      <div style={{marginTop:6}}><strong>Offene Punkte:</strong><div style={{whiteSpace:'pre-wrap'}}>{report.openIssues || 'Keine offenen Punkte gemeldet.'}</div></div>
                      {(report as any).reviewStatus === 'PENDING_OFFICE_REVIEW' && (
                        <div style={{marginTop:8, display:'grid', gap:6}}>
                          <label className="small">Begründung (Pflicht bei Korrekturrückgabe)<input value={reviewReasonDraft[wo.id] || ''} onChange={e=>setReviewReasonDraft(d=>({...d,[wo.id]:e.target.value}))} placeholder="z. B. offene Punkte / Angaben unvollständig" /></label>
                          <div className="row">
                            <button className="secondary" disabled={busy} onClick={()=>reviewWorkOrderReport(wo,'CORRECTION_REQUESTED')}>Korrektur anfordern</button>
                            <button className="secondary" disabled={busy} onClick={()=>reviewWorkOrderReport(wo,'INTERNALLY_REVIEWED')}>Intern prüfen</button>
                          </div>
                          <div className="small muted">„Intern geprüft“ = interne Büroprüfung. Keine Kundenabnahme, keine Rechnungsfreigabe.</div>
                        </div>
                      )}
                    </div>
                  )}
                  {Array.isArray((report as any)?.revisions) && (report as any).revisions.length > 0 && (
                    <details style={{marginTop:8}}><summary className="small">Revisionsverlauf ({(report as any).revisions.length})</summary>
                      <ul className="small">{(report as any).revisions.map((rv:any)=>(<li key={rv.id}>Rev {rv.revisionNo}: {rv.status} / {rv.reviewStatus}{rv.submittedAt?` · übergeben ${new Date(rv.submittedAt).toLocaleString('de-DE')}`:''}{rv.reviewedAt?` · geprüft ${new Date(rv.reviewedAt).toLocaleString('de-DE')}`:''}{rv.reviewReason?` · Grund: ${rv.reviewReason}`:''}{rv.openIssues?` · Offene Punkte: ${rv.openIssues}`:''}</li>))}</ul>
                    </details>
                  )}
                </div>
              </div>
            );})
          )}
        </div>

        <div className="card">
          <h3 style={{marginTop:0}}>Workflow-Schritte</h3>
          {!instance ? <p className="muted">Keine Instanz.</p> : (
            <table><thead><tr><th>Schritt</th><th>Status</th></tr></thead>
              <tbody>{(instance.steps||[]).map(s=><tr key={s.stepKey}><td>{s.name}</td><td><span className="badge">{s.status}</span></td></tr>)}</tbody></table>
          )}
        </div>
      </div>
    </div>
  </Page>;
}
