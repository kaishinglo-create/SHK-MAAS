import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, ApiError, clearToken, getDeviceFingerprint, getToken, setToken } from './api';

type Role = { name: string } | string;
type User = { id: string; displayName?: string; email: string; role: Role };
type Customer = { id: string; companyName?: string | null; firstName?: string | null; lastName?: string | null };
type Property = { id: string; name: string; street?: string | null; zip?: string | null; city?: string | null };
type Asset = { id: string; type: string; model?: string | null; serialNumber?: string | null };
type ServiceCase = { id: string; title: string; description: string; status: string; customer?: Customer; property?: Property | null; asset?: Asset | null };
type Appointment = { id: string; startAt: string; endAt: string; status: string; notes?: string | null };
type ReportRevision = { id:string; revisionNo:number; status:'DRAFT'|'SUBMITTED'; reviewStatus:string; reviewReason?:string|null; submittedAt?:string|null; reviewedAt?:string|null; workDone:string; openIssues?:string|null; submittedBy?:{displayName:string}|null; reviewedBy?:{displayName:string}|null };
type Report = { id: string; status: 'DRAFT'|'SUBMITTED'; reviewStatus?: 'NONE'|'PENDING_OFFICE_REVIEW'|'CORRECTION_REQUESTED'|'INTERNALLY_REVIEWED'; reviewReason?: string | null; reviewedAt?: string | null; workDone: string; startedAt?: string | null; endedAt?: string | null; durationMinutes?: number | null; openIssues?: string | null; submittedAt?: string | null; updatedAt: string; currentRevisionNo?: number; revisions?: ReportRevision[] };
type WorkOrder = { id: string; status: 'PLANNED'|'IN_PROGRESS'|'DONE'|'CANCELLED'; summary?: string | null; updatedAt: string; serviceCase?: ServiceCase; appointments?: Appointment[]; report?: Report | null };
type MaterialStock = { id: string; name: string; sku?: string | null; unit: string; physicalQty?: string | null; reservedQty?: string | null; availableQty?: string | null; purchasePriceCents?: number | null };
type MaterialMovement = { id: string; materialId: string; type: 'ACCESS'|'CONSUMPTION'|'RETURN'; quantity: string; unit: string; unitCostCents?: number | null; workOrderId?: string | null; sourceMovementId?: string | null; note?: string | null; createdAt?: string; createdBy?: { displayName?: string | null } | null };

function errMsg(e: unknown) {
  const ae = e as ApiError;
  if (ae?.body?.message) return String(ae.body.message);
  if (ae?.body?.error) return String(ae.body.error);
  return ae?.message || 'Unbekannter Fehler';
}
function fmtDt(v?: string | null) { if (!v) return '—'; const d = new Date(v); return Number.isNaN(d.getTime()) ? v : d.toLocaleString('de-DE'); }
function toLocalInput(v?: string | null) {
  if (!v) return '';
  const d = new Date(v); if (Number.isNaN(d.getTime())) return '';
  const pad = (n:number)=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(v: string) { if (!v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toISOString(); }
function customerName(c?: Customer | null) { if (!c) return '—'; return c.companyName || [c.firstName,c.lastName].filter(Boolean).join(' ') || c.id.slice(0,8); }

export function App() {
  const [token, setTokenState] = useState<string | null>(getToken());
  const [me, setMe] = useState<User | null>(null);
  const [login, setLogin] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{kind:'ok'|'error'|'warn'|'info'; text:string} | null>(null);
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<WorkOrder | null>(null);
  const [reportForm, setReportForm] = useState({ workDone:'', startedAt:'', endedAt:'', durationMinutes:'', openIssues:'' });
  const [reportDraftUpdatedAt, setReportDraftUpdatedAt] = useState<string | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const detailIdRef = useRef<string | null>(null);

  // Material (Auftrag fest aus Detail, keine fremde Auftrags-ID)
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [matLoading, setMatLoading] = useState(false);
  const [matError, setMatError] = useState<string | null>(null);
  const [orderMovements, setOrderMovements] = useState<MaterialMovement[]>([]);
  const [consumeForm, setConsumeForm] = useState({ materialId: '', quantity: '1.000', note: '' });
  const [returnForm, setReturnForm] = useState({ sourceMovementId: '', quantity: '1.000', note: '' });
  const [matBusy, setMatBusy] = useState(false);
  const [matNotice, setMatNotice] = useState<{kind:'ok'|'error'|'warn'|'info'; text:string} | null>(null);
  const [pendingConsumeKey, setPendingConsumeKey] = useState<{ sig: string; key: string } | null>(null);
  const [pendingReturnKey, setPendingReturnKey] = useState<{ sig: string; key: string } | null>(null);

  const selected = useMemo(() => orders.find(o=>o.id===selectedId) || detail || null, [orders, selectedId, detail]);

  async function loadMe(tok: string) {
    const r = await apiFetch<{user:any}>('/me', { headers: { Authorization: `Bearer ${tok}` } });
    const u = r.user || {};
    const normalized: User = {
      id: u.id || u.sub,
      email: u.email || '',
      displayName: u.displayName || u.email || '',
      role: (typeof u.role === 'string' ? u.role : u.role?.name) as any,
    };
    setMe(normalized);
    return normalized;
  }

  async function loadOrders(selectId?: string | null) {
    const r = await apiFetch<{items:WorkOrder[]}>('/work-orders');
    setOrders(r.items || []);
    const nextId = selectId ?? selectedId ?? (r.items[0]?.id ?? null);
    setSelectedId(nextId);
    if (nextId) await loadDetail(nextId);
    else setDetail(null);
  }

  function fillReportForm(wo: WorkOrder | null) {
    const rep = wo?.report;
    setReportForm({
      workDone: rep?.workDone || '',
      startedAt: toLocalInput(rep?.startedAt),
      endedAt: toLocalInput(rep?.endedAt),
      durationMinutes: rep?.durationMinutes != null ? String(rep.durationMinutes) : '',
      openIssues: rep?.openIssues || '',
    });
    setReportDraftUpdatedAt(rep?.updatedAt || null);
  }

  async function loadDetail(id: string) {
    const isSameOrder = detailIdRef.current === id;
    const wo = await apiFetch<WorkOrder>(`/work-orders/${id}`);
    detailIdRef.current = id;
    setDetail(wo);
    fillReportForm(wo);
    if (!isSameOrder) {
      setMatNotice(null);
      setPendingConsumeKey(null);
      setPendingReturnKey(null);
      setReturnForm({ sourceMovementId: '', quantity: '1.000', note: '' });
    }
    await loadMaterialsForOrder(id);
    return wo;
  }

  function newIdemKey(prefix: string) {
    const rnd = (globalThis.crypto && 'randomUUID' in globalThis.crypto) ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
    return `${prefix}-${rnd}`;
  }
  function normalizeQtyInput(v: string) { return v.trim().replace(',', '.'); }
  function qtyNum(v: string | number | null | undefined) { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; }

  async function loadMaterialsForOrder(workOrderId: string) {
    setMatLoading(true); setMatError(null);
    try {
      const stockRes = await apiFetch<{items:MaterialStock[]}>('/materials/stock');
      const mats = stockRes.items || [];
      setMaterials(mats);
      // Use existing per-material movement API; filter to this order client-side.
      const results = await Promise.all(mats.map(async (m) => {
        try {
          const r = await apiFetch<{items:MaterialMovement[]}>(`/materials/${m.id}/movements`);
          return (r.items || []).filter(mv => mv.workOrderId === workOrderId);
        } catch {
          return [] as MaterialMovement[];
        }
      }));
      const flat = results.flat().sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
      setOrderMovements(flat);
      // keep selected material if still present
      setConsumeForm(f => ({ ...f, materialId: f.materialId && mats.some(m=>m.id===f.materialId) ? f.materialId : (mats[0]?.id || '') }));
      // keep return selection only if still returnable
      setReturnForm(f => {
        const still = flat.find(m => m.id === f.sourceMovementId && m.type === 'CONSUMPTION');
        return still ? f : { ...f, sourceMovementId: '' };
      });
    } catch (e) {
      setMatError(`Materialdaten konnten nicht geladen werden: ${errMsg(e)}`);
    } finally {
      setMatLoading(false);
    }
  }

  useEffect(() => {
    (async () => {
      if (!token) return;
      try {
        const user = await loadMe(token);
        const roleName = typeof (user as any).role === 'string' ? (user as any).role : (user as any).role?.name;
        if (roleName !== 'MONTEUR') {
          setNotice({kind:'error', text:'Dieses Portal ist nur für Monteur-Konten. Bitte mit Monteur-Konto anmelden.'});
          return;
        }
        await loadOrders();
      } catch (e) {
        clearToken(); setTokenState(null); setMe(null);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function onLogin(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null); setOnlineError(null);
    try {
      const r = await apiFetch<{token:string; user:User}>('/auth/login', { method:'POST', body: JSON.stringify({ email: login.email, password: login.password, deviceFingerprint: getDeviceFingerprint() }) });
      const roleName = typeof r.user?.role === 'string' ? r.user.role : r.user?.role?.name;
      if (roleName !== 'MONTEUR') {
        setNotice({kind:'error', text:'Anmeldung nur mit Monteur-Konto erlaubt.'});
        return;
      }
      setToken(r.token); setTokenState(r.token); setMe(r.user); setLogin(l=>({ ...l, password:'' }));
      setNotice({kind:'ok', text:'Angemeldet.'});
    } catch (e) {
      setNotice({kind:'error', text:`Login fehlgeschlagen: ${errMsg(e)}`});
      setOnlineError((e as ApiError)?.status === 0 ? 'Keine Verbindung zum Server.' : null);
    } finally { setBusy(false); }
  }

  function logout() { clearToken(); setTokenState(null); setMe(null); setOrders([]); setDetail(null); setSelectedId(null); detailIdRef.current = null; setMaterials([]); setOrderMovements([]); setMatError(null); setMatNotice(null); setPendingConsumeKey(null); setPendingReturnKey(null); }

  function validateReportForm(): string | null {
    if (!reportForm.workDone.trim()) return 'Bitte ausgeführte Arbeiten eintragen.';
    const start = reportForm.startedAt ? new Date(reportForm.startedAt) : null;
    const end = reportForm.endedAt ? new Date(reportForm.endedAt) : null;
    if (reportForm.startedAt && (!start || Number.isNaN(start.getTime()))) return 'Beginn ist ungültig.';
    if (reportForm.endedAt && (!end || Number.isNaN(end.getTime()))) return 'Ende ist ungültig.';
    if (start && end && end.getTime() < start.getTime()) return 'Ende darf nicht vor Beginn liegen.';
    const dur = reportForm.durationMinutes.trim() === '' ? null : Number(reportForm.durationMinutes);
    if (dur != null && (!Number.isInteger(dur) || dur < 0 || dur > 24*60)) return 'Dauer muss eine gültige Minutenanzahl sein (0–1440).';
    if (start && end && dur != null) {
      const span = Math.round((end.getTime() - start.getTime()) / 60000);
      if (dur > span) return 'Dauer darf nicht größer als der Zeitraum Beginn/Ende sein.';
    }
    return null;
  }

  async function refresh() {
    setBusy(true); setNotice(null); setOnlineError(null);
    try { await loadOrders(selectedId); setNotice({kind:'ok', text:'Daten aktualisiert.'}); }
    catch (e) { setOnlineError((e as ApiError)?.status === 0 ? 'Keine Verbindung zum Server. Keine Daten aktualisiert.' : null); setNotice({kind:'error', text:`Aktualisierung fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setBusy(false); }
  }

  function materialById(id: string) { return materials.find(m => m.id === id) || null; }
  function movementById(id: string) { return orderMovements.find(m => m.id === id) || null; }
  function returnedQtyForSource(sourceId: string) {
    return orderMovements.filter(m => m.type === 'RETURN' && m.sourceMovementId === sourceId)
      .reduce((sum, m) => sum + (qtyNum(m.quantity) || 0), 0);
  }
  function returnableQty(source: MaterialMovement) {
    const rem = (qtyNum(source.quantity) || 0) - returnedQtyForSource(source.id);
    return Math.max(0, Math.round(rem * 1000) / 1000);
  }

  async function submitConsumption() {
    if (!detail) return;
    const materialId = consumeForm.materialId;
    const quantity = normalizeQtyInput(consumeForm.quantity);
    const note = consumeForm.note.trim();
    if (!materialId) { setMatNotice({kind:'error', text:'Bitte Material auswählen.'}); return; }
    const qn = qtyNum(quantity);
    if (!Number.isFinite(qn) || qn <= 0) { setMatNotice({kind:'error', text:'Menge muss größer als 0 sein.'}); return; }
    const sig = JSON.stringify({ wo: detail.id, materialId, quantity, note });
    const key = (pendingConsumeKey && pendingConsumeKey.sig === sig) ? pendingConsumeKey.key : newIdemKey('cons');
    setPendingConsumeKey({ sig, key });
    setMatBusy(true); setMatNotice(null); setOnlineError(null);
    try {
      await apiFetch('/material-movements', { method:'POST', body: JSON.stringify({ materialId, type:'CONSUMPTION', quantity, workOrderId: detail.id, note: note || null, idempotencyKey: key }) });
      setPendingConsumeKey(null);
      setConsumeForm(f => ({ ...f, quantity: '1.000', note: '' }));
      setMatNotice({kind:'ok', text:'Materialverbrauch gebucht (Server bestätigt).'});
      await loadMaterialsForOrder(detail.id);
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 0) {
        setOnlineError('Keine Verbindung zum Server. Ausgang unklar – bitte erneut versuchen (gleiche Buchung wird mit gleichem Idempotenzschlüssel erneut gesendet).');
        setMatNotice({kind:'warn', text:'Verbindung unklar. Verbrauch wurde NICHT bestätigt. Bitte erneut versuchen; derselbe Versuch wird nicht doppelt gebucht.'});
      } else {
        setPendingConsumeKey(null); // definitive server response -> new attempt gets new key
        setMatNotice({kind:'error', text:`Verbrauch fehlgeschlagen: ${errMsg(e)}`});
        try { await loadMaterialsForOrder(detail.id); } catch {}
      }
    } finally { setMatBusy(false); }
  }

  async function submitReturn() {
    if (!detail) return;
    const sourceMovementId = returnForm.sourceMovementId;
    const quantity = normalizeQtyInput(returnForm.quantity);
    const note = returnForm.note.trim();
    if (!sourceMovementId) { setMatNotice({kind:'error', text:'Bitte Quell-Verbrauch für Rückgabe auswählen.'}); return; }
    const source = movementById(sourceMovementId);
    if (!source || source.type !== 'CONSUMPTION') { setMatNotice({kind:'error', text:'Quell-Verbrauch ungültig. Bitte Auswahl prüfen.'}); return; }
    const qn = qtyNum(quantity);
    const rem = returnableQty(source);
    if (!Number.isFinite(qn) || qn <= 0) { setMatNotice({kind:'error', text:'Menge muss größer als 0 sein.'}); return; }
    if (qn - rem > 0.0005) { setMatNotice({kind:'error', text:`Menge überschreitet rückgabefähige Restmenge (${rem} ${source.unit}).`}); return; }
    const sig = JSON.stringify({ wo: detail.id, sourceMovementId, materialId: source.materialId, quantity, note });
    const key = (pendingReturnKey && pendingReturnKey.sig === sig) ? pendingReturnKey.key : newIdemKey('ret');
    setPendingReturnKey({ sig, key });
    setMatBusy(true); setMatNotice(null); setOnlineError(null);
    try {
      await apiFetch('/material-movements', { method:'POST', body: JSON.stringify({ materialId: source.materialId, type:'RETURN', quantity, workOrderId: detail.id, sourceMovementId, note: note || null, idempotencyKey: key }) });
      setPendingReturnKey(null);
      setReturnForm({ sourceMovementId: '', quantity: '1.000', note: '' });
      setMatNotice({kind:'ok', text:'Materialrückgabe gebucht (Server bestätigt).'});
      await loadMaterialsForOrder(detail.id);
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 0) {
        setOnlineError('Keine Verbindung zum Server. Ausgang unklar – bitte erneut versuchen (gleiche Buchung wird mit gleichem Idempotenzschlüssel erneut gesendet).');
        setMatNotice({kind:'warn', text:'Verbindung unklar. Rückgabe wurde NICHT bestätigt. Bitte erneut versuchen; derselbe Versuch wird nicht doppelt gebucht.'});
      } else {
        setPendingReturnKey(null);
        setMatNotice({kind:'error', text:`Rückgabe fehlgeschlagen: ${errMsg(e)}`});
        try { await loadMaterialsForOrder(detail.id); } catch {}
      }
    } finally { setMatBusy(false); }
  }

  async function startWork() {
    if (!detail) return;
    setBusy(true); setNotice(null); setOnlineError(null);
    try {
      const updated = await apiFetch<WorkOrder>(`/work-orders/${detail.id}/start`, { method:'POST', body: JSON.stringify({ expectedUpdatedAt: detail.updatedAt }) });
      setNotice({kind:'ok', text:'Auftrag auf IN ARBEIT gesetzt.'});
      setDetail(updated); fillReportForm(updated);
      await loadOrders(updated.id);
    } catch (e) {
      setOnlineError((e as ApiError)?.status === 0 ? 'Keine Verbindung zum Server. Status wurde nicht sicher geändert.' : null);
      setNotice({kind:'error', text:`Statusänderung fehlgeschlagen: ${errMsg(e)}`});
      if ((e as ApiError)?.status === 409) { try { await loadDetail(detail.id); } catch {} }
    } finally { setBusy(false); }
  }

  async function saveDraft() {
    if (!detail) return;
    const v = validateReportForm(); if (v) { setNotice({kind:'error', text:v}); return; }
    setBusy(true); setNotice(null); setOnlineError(null);
    try {
      const body: any = {
        workDone: reportForm.workDone.trim(),
        startedAt: fromLocalInput(reportForm.startedAt),
        endedAt: fromLocalInput(reportForm.endedAt),
        durationMinutes: reportForm.durationMinutes.trim() === '' ? null : Number(reportForm.durationMinutes),
        openIssues: reportForm.openIssues.trim() || null,
      };
      if (reportDraftUpdatedAt) body.expectedUpdatedAt = reportDraftUpdatedAt;
      await apiFetch(`/work-orders/${detail.id}/report/draft`, { method:'PUT', body: JSON.stringify(body) });
      setNotice({kind:'ok', text:'Entwurf gespeichert (Server bestätigt).'});
      await loadDetail(detail.id);
      await loadOrders(detail.id);
    } catch (e) {
      setOnlineError((e as ApiError)?.status === 0 ? 'Keine Verbindung zum Server. Entwurf wurde NICHT gespeichert.' : null);
      setNotice({kind:'error', text:`Entwurf speichern fehlgeschlagen: ${errMsg(e)}`});
      if ((e as ApiError)?.status === 409) { try { await loadDetail(detail.id); } catch {} }
    } finally { setBusy(false); }
  }

  async function submitReport() {
    if (!detail) return;
    const v = validateReportForm(); if (v) { setNotice({kind:'error', text:v}); return; }
    if (!confirm('Bericht jetzt verbindlich an das Büro übergeben? Nach Übergabe ist keine stille Änderung möglich.')) return;
    setBusy(true); setNotice(null); setOnlineError(null);
    try {
      const body: any = {
        workDone: reportForm.workDone.trim(),
        startedAt: fromLocalInput(reportForm.startedAt),
        endedAt: fromLocalInput(reportForm.endedAt),
        durationMinutes: reportForm.durationMinutes.trim() === '' ? null : Number(reportForm.durationMinutes),
        openIssues: reportForm.openIssues.trim() || null,
      };
      if (reportDraftUpdatedAt) body.expectedUpdatedAt = reportDraftUpdatedAt;
      const res = await apiFetch<any>(`/work-orders/${detail.id}/report/submit`, { method:'POST', body: JSON.stringify(body) });
      setNotice({kind:'ok', text: res?.idempotent ? 'Bericht war bereits übergeben (kein Duplikat erstellt).' : 'Bericht an Büro übergeben (Server bestätigt).'});
      await loadDetail(detail.id);
      await loadOrders(detail.id);
    } catch (e) {
      setOnlineError((e as ApiError)?.status === 0 ? 'Keine Verbindung zum Server. Übergabe wurde NICHT bestätigt.' : null);
      setNotice({kind:'error', text:`Übergabe fehlgeschlagen: ${errMsg(e)}`});
      if ((e as ApiError)?.status === 409) { try { await loadDetail(detail.id); } catch {} }
    } finally { setBusy(false); }
  }

  const report = detail?.report;
  const reviewStatus = report?.reviewStatus || 'NONE';
  const submittedLocked = report?.status === 'SUBMITTED' && (reviewStatus === 'PENDING_OFFICE_REVIEW' || reviewStatus === 'INTERNALLY_REVIEWED');
  const correctionRequested = report?.status === 'SUBMITTED' && reviewStatus === 'CORRECTION_REQUESTED';
  const canEditReport = !submittedLocked;

  const orderConsumptions = useMemo(() => orderMovements.filter(m => m.type === 'CONSUMPTION'), [orderMovements]);
  const returnableConsumptions = useMemo(() => orderConsumptions.map(m => ({ m, remaining: returnableQty(m) })).filter(x => x.remaining > 0.0005), [orderConsumptions, orderMovements]);
  const selectedConsumeMat = materialById(consumeForm.materialId);
  const selectedReturnSource = movementById(returnForm.sourceMovementId);

  if (!token || !me) {
    return <main style={{fontFamily:'system-ui,Arial',padding:16,maxWidth:560,margin:'0 auto'}}>
      <h1>MAAS Monteur</h1>
      <p className="muted">Onlinebetrieb. Nur zugewiesene Aufträge. Keine Offline-Synchronisation.</p>
      {notice && <div style={{padding:8,margin:'8px 0',background: notice.kind==='error'?'#fee':'#efe',border:'1px solid #ccc'}}>{notice.text}</div>}
      <form onSubmit={onLogin} style={{display:'grid',gap:8}}>
        <label>E-Mail<input value={login.email} onChange={e=>setLogin(l=>({...l,email:e.target.value}))} autoComplete="username" /></label>
        <label>Passwort<input type="password" value={login.password} onChange={e=>setLogin(l=>({...l,password:e.target.value}))} autoComplete="current-password" /></label>
        <button disabled={busy} type="submit">{busy?'Bitte warten…':'Anmelden'}</button>
      </form>
      <p style={{fontSize:12,color:'#555'}}>Gerätekennung wird lokal gespeichert (keine Zugangsdaten).</p>
    </main>;
  }

  return <main style={{fontFamily:'system-ui,Arial',padding:16,maxWidth:1100,margin:'0 auto'}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:8,alignItems:'center',flexWrap:'wrap'}}>
      <div>
        <h1 style={{marginBottom:4}}>MAAS Monteur</h1>
        <div style={{fontSize:13,color:'#555'}}>Angemeldet: {me.displayName || me.email} · nur eigene zugewiesene Aufträge · Onlinebetrieb</div>
      </div>
      <div style={{display:'flex',gap:8}}>
        <button onClick={refresh} disabled={busy}>Aktualisieren</button>
        <button onClick={logout}>Abmelden</button>
      </div>
    </div>

    {onlineError && <div style={{padding:8,margin:'8px 0',background:'#fff3cd',border:'1px solid #e0c36a'}}>{onlineError}</div>}
    {notice && <div style={{padding:8,margin:'8px 0',background: notice.kind==='error'?'#fee':notice.kind==='warn'?'#fff3cd':'#efe',border:'1px solid #ccc'}}>{notice.text}</div>}

    <div style={{display:'grid',gridTemplateColumns:'minmax(280px, 380px) 1fr',gap:16,alignItems:'start'}}>
      <section style={{border:'1px solid #ddd',padding:12,borderRadius:8}}>
        <h2 style={{marginTop:0}}>Meine Aufträge</h2>
        {orders.length === 0 && <p style={{color:'#666'}}>Keine zugewiesenen Aufträge.</p>}
        <ul style={{listStyle:'none',padding:0,margin:0,display:'grid',gap:8}}>
          {orders.map(o => (
            <li key={o.id}>
              <button style={{width:'100%',textAlign:'left',padding:8,border:o.id===selectedId?'2px solid #1a5':'1px solid #ccc',background:o.id===selectedId?'#f3fff8':'#fff',borderRadius:6}} onClick={async()=>{ setSelectedId(o.id); try{ await loadDetail(o.id);} catch(e){ setNotice({kind:'error',text:`Laden fehlgeschlagen: ${errMsg(e)}`}); } }}>
                <div><strong>{o.serviceCase?.title || 'Auftrag'}</strong></div>
                <div style={{fontSize:12,color:'#555'}}>Status: {o.status} · Bericht: {o.report?.status || '—'}{o.report?.reviewStatus === 'PENDING_OFFICE_REVIEW' ? ' (zur Büroprüfung)' : o.report?.reviewStatus === 'CORRECTION_REQUESTED' ? ' (Korrektur angefordert)' : o.report?.reviewStatus === 'INTERNALLY_REVIEWED' ? ' (intern geprüft)' : ''}</div>
                <div style={{fontSize:12,color:'#555'}}>{customerName(o.serviceCase?.customer)} · {o.serviceCase?.property?.name || 'kein Objekt'}</div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section style={{border:'1px solid #ddd',padding:12,borderRadius:8}}>
        {!detail && <p style={{color:'#666'}}>Bitte Auftrag auswählen.</p>}
        {detail && <>
          <h2 style={{marginTop:0}}>Auftrag {detail.id.slice(0,8)}</h2>
          <p><strong>Status:</strong> {detail.status} {detail.status==='PLANNED' && <button disabled={busy} onClick={startWork} style={{marginLeft:8}}>Arbeit starten</button>}</p>
          <p><strong>Zusammenfassung:</strong> {detail.summary || '—'}</p>
          <h3>Servicefall / Arbeitsbeschreibung</h3>
          <p><strong>{detail.serviceCase?.title}</strong></p>
          <p style={{whiteSpace:'pre-wrap'}}>{detail.serviceCase?.description || '—'}</p>
          <h3>Kunde / Objekt / Anlage</h3>
          <p>{customerName(detail.serviceCase?.customer)}<br/>
          Objekt: {detail.serviceCase?.property ? `${detail.serviceCase.property.name}, ${[detail.serviceCase.property.street, detail.serviceCase.property.zip, detail.serviceCase.property.city].filter(Boolean).join(' ')}` : '—'}<br/>
          Anlage: {detail.serviceCase?.asset ? `${detail.serviceCase.asset.type}${detail.serviceCase.asset.model ? ' / '+detail.serviceCase.asset.model : ''}${detail.serviceCase.asset.serialNumber ? ' / SN '+detail.serviceCase.asset.serialNumber : ''}` : '—'}</p>
          <h3>Termin(e)</h3>
          {(detail.appointments || []).length === 0 ? <p style={{color:'#666'}}>Kein Termin hinterlegt.</p> : <ul>
            {(detail.appointments || []).map(a => <li key={a.id}>{fmtDt(a.startAt)} – {fmtDt(a.endAt)} ({a.status}) {a.notes ? `· ${a.notes}` : ''}</li>)}
          </ul>}

          <h3>Leistungsbericht</h3>
          <p style={{fontSize:13,color:'#555'}}>Entwurf speichern = vorläufig. „An Büro übergeben“ = technische Rückmeldung zur Büroprüfung (atomar gespeichert). Keine stille Änderung an abgegebener Fassung. Keine Kundenabnahme/Rechnung/Servicefall-Abschluss.</p>
          {reviewStatus === 'PENDING_OFFICE_REVIEW' && <div style={{padding:8,margin:'8px 0',background:'#eef7ff',border:'1px solid #bcd'}}>Bericht wurde an das Büro übergeben ({fmtDt(report?.submittedAt)}). Status: <strong>Zur Büroprüfung</strong>. Offene Punkte bleiben sichtbar.</div>}
          {reviewStatus === 'INTERNALLY_REVIEWED' && <div style={{padding:8,margin:'8px 0',background:'#eefaf0',border:'1px solid #bcd'}}>Status: <strong>Intern geprüft</strong> (keine Kundenabnahme, keine Rechnungsfreigabe). Offene Punkte bleiben sichtbar.</div>}
          {correctionRequested && <div style={{padding:8,margin:'8px 0',background:'#fff8e6',border:'1px solid #e0c36a'}}><strong>Korrektur angefordert</strong> ({fmtDt(report?.reviewedAt || report?.updatedAt)}).<br/>Begründung: {report?.reviewReason || '—'}<br/>Bitte Entwurf korrigieren und erneut übergeben. Frühere abgegebene Fassungen bleiben erhalten.</div>}
          <div style={{display:'grid',gap:8,maxWidth:720}}>
            <label>Ausgeführte Arbeiten *<textarea rows={4} value={reportForm.workDone} onChange={e=>setReportForm(f=>({...f,workDone:e.target.value}))} disabled={!canEditReport || busy} /></label>
            <label>Beginn<input type="datetime-local" value={reportForm.startedAt} onChange={e=>setReportForm(f=>({...f,startedAt:e.target.value}))} disabled={!canEditReport || busy} /></label>
            <label>Ende<input type="datetime-local" value={reportForm.endedAt} onChange={e=>setReportForm(f=>({...f,endedAt:e.target.value}))} disabled={!canEditReport || busy} /></label>
            <label>Dauer (Minuten, optional)<input type="number" min={0} max={1440} value={reportForm.durationMinutes} onChange={e=>setReportForm(f=>({...f,durationMinutes:e.target.value}))} disabled={!canEditReport || busy} /></label>
            <label>Offene Punkte<textarea rows={3} value={reportForm.openIssues} onChange={e=>setReportForm(f=>({...f,openIssues:e.target.value}))} disabled={!canEditReport || busy} /></label>
            {canEditReport && <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              <button disabled={busy} onClick={saveDraft}>Entwurf speichern</button>
              <button disabled={busy} onClick={submitReport}>{correctionRequested ? 'Korrigierten Bericht übergeben' : 'Bericht an Büro übergeben'}</button>
            </div>}
            {submittedLocked && <p style={{fontSize:12,color:'#666'}}>Abgegebene Fassung ist unveränderlich. Korrektur nur über Büro-Rückgabe (neue Revision).</p>}
          </div>
          {(report?.revisions || []).length > 0 && <details style={{marginTop:10}}><summary>Revisionsverlauf ({report?.revisions?.length})</summary>
            <ul>{(report?.revisions||[]).map(rv => <li key={rv.id}><strong>Rev {rv.revisionNo}</strong> · {rv.status} · {rv.reviewStatus} {rv.submittedAt?`· übergeben ${fmtDt(rv.submittedAt)}`:''} {rv.reviewedAt?`· geprüft ${fmtDt(rv.reviewedAt)}`:''} {rv.reviewReason?`· Grund: ${rv.reviewReason}`:''} {rv.openIssues?`· Offene Punkte: ${rv.openIssues}`:''}</li>)}</ul>
          </details>}

          <hr style={{margin:'16px 0'}} />
          <h3>Material (dieser Auftrag)</h3>
          <p style={{fontSize:13,color:'#555'}}>Auftrag ist fest aus dem geöffneten Detail übernommen (keine fremde Auftrags-ID). Verbrauch/Rückgabe werden online gegen die vorhandene Material-API gebucht. Serverseitig werden Zuweisung/Berechtigung geprüft. Keine Offline-Speicherung.</p>
          {matLoading && <p style={{color:'#555'}}>Materialdaten werden geladen…</p>}
          {matError && <div style={{padding:8,margin:'8px 0',background:'#fee',border:'1px solid #ccc'}}>{matError} <button disabled={matBusy||matLoading} onClick={()=>detail && loadMaterialsForOrder(detail.id)}>Erneut laden</button></div>}
          {matNotice && <div style={{padding:8,margin:'8px 0',background: matNotice.kind==='error'?'#fee':matNotice.kind==='warn'?'#fff3cd':matNotice.kind==='info'?'#eef7ff':'#efe',border:'1px solid #ccc'}}>{matNotice.text}</div>}

          <div style={{display:'grid',gap:12,maxWidth:760}}>
            <div style={{border:'1px solid #eee',padding:10,borderRadius:6}}>
              <strong>Verbrauch buchen</strong>
              {materials.length === 0 && !matLoading && <p style={{color:'#666'}}>Keine Materialien vorhanden.</p>}
              <div style={{display:'grid',gap:8,marginTop:8}}>
                <label>Material<select value={consumeForm.materialId} onChange={e=>setConsumeForm(f=>({...f,materialId:e.target.value}))} disabled={matBusy || matLoading}>
                  <option value="">— Material wählen —</option>
                  {materials.map(m => <option key={m.id} value={m.id}>{m.name}{m.sku?` (${m.sku})`:''} · Einheit: {m.unit} · verfügbar: {m.availableQty ?? '—'}</option>)}
                </select></label>
                {selectedConsumeMat && <div style={{fontSize:12,color:'#555'}}>Einheit: <strong>{selectedConsumeMat.unit}</strong> · verfügbar: {selectedConsumeMat.availableQty ?? '—'} · physisch: {selectedConsumeMat.physicalQty ?? '—'}</div>}
                <label>Menge<input value={consumeForm.quantity} onChange={e=>setConsumeForm(f=>({...f,quantity:e.target.value}))} disabled={matBusy} inputMode="decimal" /></label>
                <label>Notiz (optional)<input value={consumeForm.note} onChange={e=>setConsumeForm(f=>({...f,note:e.target.value}))} disabled={matBusy} maxLength={500} /></label>
                <div><button disabled={matBusy || matLoading || !consumeForm.materialId} onClick={submitConsumption}>Verbrauch buchen</button></div>
              </div>
            </div>

            <div style={{border:'1px solid #eee',padding:10,borderRadius:6}}>
              <strong>Rückgabe gegen tatsächlichen Quellverbrauch</strong>
              {returnableConsumptions.length === 0 && !matLoading && <p style={{color:'#666'}}>Keine rückgabefähigen Verbrauchsbuchungen für diesen Auftrag.</p>}
              <div style={{display:'grid',gap:8,marginTop:8}}>
                <label>Quell-Verbrauch<select value={returnForm.sourceMovementId} onChange={e=>setReturnForm(f=>({...f,sourceMovementId:e.target.value}))} disabled={matBusy || matLoading}>
                  <option value="">— Verbrauch wählen —</option>
                  {returnableConsumptions.map(({m, remaining}) => {
                    const mat = materialById(m.materialId);
                    return <option key={m.id} value={m.id}>{fmtDt(m.createdAt)} · {mat?.name || m.materialId.slice(0,8)} · verbraucht {m.quantity} {m.unit} · rückgabefähig {remaining} {m.unit}</option>;
                  })}
                </select></label>
                {selectedReturnSource && (() => { const rem = returnableQty(selectedReturnSource); const mat = materialById(selectedReturnSource.materialId); return <div style={{fontSize:12,color:'#555'}}>Material: <strong>{mat?.name || selectedReturnSource.materialId.slice(0,8)}</strong> · Einheit: {selectedReturnSource.unit} · rückgabefähige Restmenge: <strong>{rem} {selectedReturnSource.unit}</strong></div>; })()}
                <label>Menge<input value={returnForm.quantity} onChange={e=>setReturnForm(f=>({...f,quantity:e.target.value}))} disabled={matBusy} inputMode="decimal" /></label>
                <label>Notiz (optional)<input value={returnForm.note} onChange={e=>setReturnForm(f=>({...f,note:e.target.value}))} disabled={matBusy} maxLength={500} /></label>
                <div><button disabled={matBusy || matLoading || !returnForm.sourceMovementId} onClick={submitReturn}>Rückgabe buchen</button></div>
              </div>
            </div>
          </div>

          <h4 style={{marginBottom:6}}>Buchungen dieses Auftrags</h4>
          {!matLoading && orderMovements.length === 0 && <p style={{color:'#666'}}>Keine Materialbuchungen für diesen Auftrag.</p>}
          {orderMovements.length > 0 && <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
              <thead><tr><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Zeit</th><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Typ</th><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Material</th><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Menge</th><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Rückgabefähig</th><th style={{textAlign:'left',borderBottom:'1px solid #ccc'}}>Hinweis</th></tr></thead>
              <tbody>
                {orderMovements.map(m => {
                  const mat = materialById(m.materialId);
                  const rem = m.type === 'CONSUMPTION' ? returnableQty(m) : null;
                  return <tr key={m.id}>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{fmtDt(m.createdAt)}</td>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{m.type === 'CONSUMPTION' ? 'Verbrauch' : m.type === 'RETURN' ? 'Rückgabe' : m.type}</td>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{mat?.name || m.materialId.slice(0,8)}{mat?.sku ? ` (${mat.sku})` : ''}</td>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{m.quantity} {m.unit}</td>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{rem == null ? '—' : `${rem} ${m.unit}`}</td>
                    <td style={{padding:'4px 6px',borderBottom:'1px solid #eee'}}>{m.type === 'RETURN' && m.sourceMovementId ? `gegen Verbrauch ${m.sourceMovementId.slice(0,8)}` : ''}{m.note ? ` ${m.note}` : ''}</td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>}
        </>}
      </section>
    </div>
  </main>;
}
