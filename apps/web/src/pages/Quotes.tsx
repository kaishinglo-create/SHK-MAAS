import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { apiFetch, ApiError } from '../api';
import { MasterDataSelector } from '../components/MasterDataSelector';
import type { SelectorItem } from '../selectorLogic';

type QuoteLine = { id?: string; type: 'LABOR'|'MATERIAL'|'FREETEXT'; description: string; quantity: string; unit: string; unitPriceCents: number; taxRatePercent: string; materialId?: string | null; lineNetCents?: number; lineTaxCents?: number; lineGrossCents?: number };
type Quote = { id: string; customerId: string; propertyId?: string|null; serviceCaseId?: string|null; title?: string|null; notes?: string|null; status: string; currency: string; netTotalCents:number; taxTotalCents:number; grossTotalCents:number; taxBreakdown?: any[]; updatedAt: string; lines: QuoteLine[]; customer?: any; property?: any; serviceCase?: any };

function errMsg(e: unknown) { const ae = e as ApiError; return String(ae?.body?.message || ae?.body?.error || ae?.message || 'Fehler'); }
function eur(cents: number) { return new Intl.NumberFormat('de-DE', { style:'currency', currency:'EUR' }).format((cents||0)/100); }
const emptyLine = (): QuoteLine => ({ type:'LABOR', description:'', quantity:'1.000', unit:'Std', unitPriceCents:0, taxRatePercent:'19.00', materialId:null });

export function Quotes() {
  const [items, setItems] = useState<Quote[]>([]);
  const [selected, setSelected] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{kind:'ok'|'error'|'warn'; text:string}|null>(null);
  const [q, setQ] = useState(''); const [qDraft, setQDraft] = useState('');
  const [selCustomer, setSelCustomer] = useState<SelectorItem|null>(null);
  const [selProperty, setSelProperty] = useState<SelectorItem|null>(null);
  const [serviceCaseId, setServiceCaseId] = useState<string>('');
  const [serviceCases, setServiceCases] = useState<any[]>([]);
  const [title, setTitle] = useState(''); const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<QuoteLine[]>([emptyLine()]);
  const [editingId, setEditingId] = useState<string|null>(null);
  const [editingUpdatedAt, setEditingUpdatedAt] = useState<string|null>(null);
  const [createIdemKey, setCreateIdemKey] = useState<string>(()=>crypto.randomUUID());
  const [versions, setVersions] = useState<any[]>([]);
  const [decisionForm, setDecisionForm] = useState({ decision:'ACCEPTED_DOCUMENTED', decisionDate: new Date().toISOString().slice(0,10), decisionReference:'', decisionNote:'' });

  async function load(selectId?: string|null) {
    const r = await apiFetch<{items:Quote[]}>(`/quotes?q=${encodeURIComponent(q)}&page=1&pageSize=50`);
    setItems(r.items||[]);
    if (selectId) {
      const d = await apiFetch<Quote>(`/quotes/${selectId}`);
      setSelected(d);
      setEditingId(d.id);
      setEditingUpdatedAt(d.updatedAt);
      try { const v = await apiFetch<{items:any[]}>(`/quotes/${selectId}/versions`); setVersions(v.items||[]); } catch { setVersions([]); }
    } else {
      setVersions([]);
    }
  }
  useEffect(()=>{ load().catch(e=>setNotice({kind:'error',text:errMsg(e)})); }, [q]);
  useEffect(()=>{ (async()=>{ try{ const r=await apiFetch<{items:any[]}>('/service-cases?pageSize=100'); setServiceCases(r.items||[]);} catch{} })(); }, []);

  function loadIntoEditor(quote: Quote) {
    setEditingId(quote.id);
    setEditingUpdatedAt(quote.updatedAt);
    setSelCustomer(quote.customer ? { id: quote.customer.id, label: quote.customer.companyName || `${quote.customer.firstName||''} ${quote.customer.lastName||''}`.trim() } : null);
    setSelProperty(quote.property ? { id: quote.property.id, label: quote.property.name } : null);
    setServiceCaseId(quote.serviceCaseId || '');
    setTitle(quote.title || ''); setNotes(quote.notes || '');
    setLines((quote.lines||[]).map(l => ({ type:l.type, description:l.description, quantity:String(l.quantity), unit:l.unit, unitPriceCents:l.unitPriceCents, taxRatePercent:String(l.taxRatePercent), materialId:l.materialId||null, lineNetCents:l.lineNetCents, lineTaxCents:l.lineTaxCents, lineGrossCents:l.lineGrossCents })));
    setSelected(quote);
    window.scrollTo({top:0, behavior:'smooth'});
  }
  function resetEditor() { setEditingId(null); setEditingUpdatedAt(null); setSelCustomer(null); setSelProperty(null); setServiceCaseId(''); setTitle(''); setNotes(''); setLines([emptyLine()]); setCreateIdemKey(crypto.randomUUID()); setVersions([]); }

  function updateLine(i:number, patch: Partial<QuoteLine>) { setLines(ls => ls.map((l,idx)=>idx===i?{...l,...patch}:l)); }
  function addLine() { setLines(ls=>[...ls, emptyLine()]); }
  function removeLine(i:number) { setLines(ls=>ls.filter((_,idx)=>idx!==i)); }
  function moveLine(i:number, dir:-1|1) { setLines(ls=>{ const n=[...ls]; const j=i+dir; if(j<0||j>=n.length) return ls; const t=n[i]; n[i]=n[j]; n[j]=t; return n; }); }

  async function approveVersion() {
    if (!editingId || !editingUpdatedAt) return;
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/quotes/${editingId}/approve`, { method:'POST', body: JSON.stringify({ expectedUpdatedAt: editingUpdatedAt }) });
      setNotice({kind:'ok', text:'Version eingefroren und intern freigegeben (keine stille Überschreibung bestehender Versionen).'});
      await load(editingId);
    } catch(e) { setNotice({kind: (e as ApiError)?.status===409?'warn':'error', text:`Freigabe fehlgeschlagen: ${errMsg(e)}`}); if ((e as ApiError)?.status===409) await load(editingId); }
    finally { setBusy(false); }
  }
  async function documentDecision(versionId: string) {
    if (!editingId) return;
    if (!decisionForm.decisionReference.trim()) { setNotice({kind:'error', text:'Referenz ist erforderlich (z. B. Mail/Protokoll-Nr.).'}); return; }
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/quotes/${editingId}/versions/${versionId}/decision`, { method:'POST', body: JSON.stringify({ ...decisionForm, decisionDate: new Date(decisionForm.decisionDate+'T00:00:00.000Z').toISOString(), expectedVersionStatus:'INTERNALLY_APPROVED' }) });
      setNotice({kind:'ok', text:'Kundenentscheidung dokumentiert (externe Entscheidung, keine Annahme simuliert).'});
      await load(editingId);
    } catch(e) { setNotice({kind:(e as ApiError)?.status===409?'warn':'error', text:`Entscheidung fehlgeschlagen: ${errMsg(e)}`}); await load(editingId); }
    finally { setBusy(false); }
  }
  async function transferVersion(versionId: string) {
    if (!editingId) return;
    setBusy(true); setNotice(null);
    try {
      const r = await apiFetch<any>(`/quotes/${editingId}/versions/${versionId}/transfer`, { method:'POST', body: JSON.stringify({ idempotencyKey: `transfer-${versionId}`, expectedVersionStatus:'ACCEPTED_DOCUMENTED' }) });
      setNotice({kind:'ok', text: r?.idempotent ? `Auftrag bereits vorhanden (${r?.workOrder?.id?.slice(0,8) || '—'}), keine Duplikaterstellung.` : `Auftrag aus angenommener Fassung erstellt (${r?.workOrder?.id?.slice(0,8) || '—'}).`});
      await load(editingId);
    } catch(e) { setNotice({kind:(e as ApiError)?.status===409?'warn':'error', text:`Übernahme fehlgeschlagen: ${errMsg(e)}`}); await load(editingId); }
    finally { setBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null);
    try {
      if (!selCustomer?.id) throw new Error('Kunde ist erforderlich.');
      const payload: any = {
        customerId: selCustomer.id,
        propertyId: selProperty?.id || null,
        serviceCaseId: serviceCaseId || null,
        title: title || null,
        notes: notes || null,
        lines: lines.map(l => ({ type:l.type, description:l.description, quantity:l.quantity, unit:l.unit, unitPriceCents: Number(l.unitPriceCents), taxRatePercent:l.taxRatePercent, materialId: l.materialId || null })),
      };
      let saved: Quote;
      if (editingId) {
        payload.expectedUpdatedAt = editingUpdatedAt;
        saved = await apiFetch<Quote>(`/quotes/${editingId}`, { method:'PUT', body: JSON.stringify(payload) });
        setNotice({kind:'ok', text:'Angebotsentwurf gespeichert (Server-Berechnung übernommen).'});
      } else {
        payload.idempotencyKey = createIdemKey;
        saved = await apiFetch<Quote>('/quotes', { method:'POST', body: JSON.stringify(payload) });
        setNotice({kind:'ok', text:'Angebotsentwurf angelegt (Server-Berechnung übernommen).'});
        setCreateIdemKey(crypto.randomUUID());
      }
      await load(saved.id);
      loadIntoEditor(saved);
    } catch (e) {
      const ae = e as ApiError;
      if (ae?.status === 409) setNotice({kind:'warn', text:`Konflikt: ${errMsg(e)} Lokale Eingaben bleiben im Formular.`});
      else setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`});
    } finally { setBusy(false); }
  }

  const draft = selected;
  return <Page title="Angebote (Entwürfe)" subtitle="Interne Angebotsentwürfe (EUR). Kein Versand, keine Annahme, keine Rechnung, keine Rechtsverbindlichkeit.">
    {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}
    <div className="grid2">
      <div className="card">
        <h3 style={{marginTop:0}}>{editingId ? `Entwurf bearbeiten ${editingId.slice(0,8)}` : 'Neuer Angebotsentwurf'}</h3>
        <div className="notice warn small">Entwurf – nicht versandt. Summen werden serverseitig berechnet; Client-Summen werden nicht übernommen.</div>
        <form onSubmit={save} className="form">
          <MasterDataSelector label="Kunde *" kind="customer" selected={selCustomer} onSelect={(it)=>{ setSelCustomer(it); setSelProperty(null); }} onClear={()=>{ setSelCustomer(null); setSelProperty(null); }} />
          <MasterDataSelector label="Objekt (optional)" kind="property" parentId={selCustomer?.id} selected={selProperty} onSelect={setSelProperty} onClear={()=>setSelProperty(null)} />
          <label>Servicefall (optional)<select value={serviceCaseId} onChange={e=>setServiceCaseId(e.target.value)}><option value="">— keiner —</option>{serviceCases.filter((sc:any)=>!selCustomer?.id || sc.customerId===selCustomer.id).map((sc:any)=><option key={sc.id} value={sc.id}>{sc.title || sc.id.slice(0,8)}</option>)}</select></label>
          <label>Titel<input value={title} onChange={e=>setTitle(e.target.value)} /></label>
          <label>Notizen<textarea rows={3} value={notes} onChange={e=>setNotes(e.target.value)} /></label>
          <h4>Positionen</h4>
          {lines.map((l, i) => (
            <div key={i} style={{border:'1px solid #eee', padding:8, borderRadius:6, marginBottom:8}}>
              <div className="row">
                <label>Typ<select value={l.type} onChange={e=>updateLine(i,{type:e.target.value as any})}><option value="LABOR">Arbeit</option><option value="MATERIAL">Material</option><option value="FREETEXT">Freitext</option></select></label>
                <label>Einheit<input value={l.unit} onChange={e=>updateLine(i,{unit:e.target.value})} /></label>
                <label>Menge<input value={l.quantity} onChange={e=>updateLine(i,{quantity:e.target.value})} /></label>
              </div>
              <label>Beschreibung<input value={l.description} onChange={e=>updateLine(i,{description:e.target.value})} required /></label>
              <div className="row">
                <label>Einzelpreis (Cent, EUR)<input type="number" min={0} value={l.unitPriceCents} onChange={e=>updateLine(i,{unitPriceCents:Number(e.target.value)})} /></label>
                <label>Steuersatz %<input value={l.taxRatePercent} onChange={e=>updateLine(i,{taxRatePercent:e.target.value})} /></label>
              </div>
              <div className="small muted">Zeilensumme (Server): {l.lineNetCents!=null ? `${eur(l.lineNetCents)} netto / ${eur(l.lineTaxCents||0)} Steuer / ${eur(l.lineGrossCents||0)} brutto` : 'wird beim Speichern berechnet'}</div>
              <div className="row" style={{marginTop:6}}>
                <button type="button" className="secondary" onClick={()=>moveLine(i,-1)}>↑</button>
                <button type="button" className="secondary" onClick={()=>moveLine(i,1)}>↓</button>
                <button type="button" className="secondary" onClick={()=>removeLine(i)} disabled={lines.length<=1}>Entfernen</button>
              </div>
            </div>
          ))}
          <div className="row"><button type="button" className="secondary" onClick={addLine}>Position hinzufügen</button></div>
          <div className="row" style={{marginTop:8}}>
            <button type="submit" disabled={busy}>{busy?'Speichere…':'Entwurf speichern'}</button>
            <button type="button" className="secondary" onClick={resetEditor}>Neu</button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3 style={{marginTop:0}}>Angebotsentwürfe</h3>
        <div className="row"><input placeholder="Suche Titel/Notiz" value={qDraft} onChange={e=>setQDraft(e.target.value)} /><button className="secondary" onClick={()=>setQ(qDraft)}>Suchen</button></div>
        {items.length===0 ? <p className="muted">Keine Entwürfe.</p> : <table><thead><tr><th>Titel</th><th>Kunde</th><th>Brutto</th><th>Status</th><th></th></tr></thead><tbody>
          {items.map(it => <tr key={it.id} style={{cursor:'pointer', background: selected?.id===it.id?'#f5f9ff':undefined}} onClick={()=>load(it.id).then(()=>{ const found = items.find(x=>x.id===it.id); if(found) loadIntoEditor(found as any); })}>
            <td>{it.title || it.id.slice(0,8)}</td>
            <td>{it.customer ? (it.customer.companyName || `${it.customer.firstName||''} ${it.customer.lastName||''}`.trim()) : '—'}</td>
            <td>{eur(it.grossTotalCents)}</td>
            <td><span className="badge">{it.status}</span></td>
            <td><button className="secondary" onClick={(e)=>{e.stopPropagation(); loadIntoEditor(it);}}>Bearbeiten</button></td>
          </tr>)}
        </tbody></table>}
        {draft && <div style={{marginTop:12}}>
          <h4>Summen (Server)</h4>
          <div className="notice warn small">Entwurf – nicht versandt. Keine Annahme/Rechnung.</div>
          <table><tbody>
            <tr><th>Netto</th><td>{eur(draft.netTotalCents)}</td></tr>
            <tr><th>Steuer</th><td>{eur(draft.taxTotalCents)}</td></tr>
            <tr><th>Brutto</th><td>{eur(draft.grossTotalCents)}</td></tr>
          </tbody></table>
          <div className="small muted">Steueraufschlüsselung: {(draft.taxBreakdown||[]).map((t:any)=>`${t.taxRatePercent}%: ${eur(t.taxCents)} (netto ${eur(t.netCents)})`).join(' · ') || '—'}</div>
        </div>}

        {editingId && <div style={{marginTop:16}}>
          <h4>Versionen / Freigabe / Entscheidung</h4>
          <div className="small muted">Interner Ablauf: Entwurf bearbeiten → Version freigeben (eingefroren) → externe Kundenentscheidung dokumentieren → akzeptierte Fassung in Auftrag übernehmen. Keine Versand-/Annahme-Simulation.</div>
          <div className="row" style={{marginTop:8}}>
            <button className="secondary" disabled={busy || !editingUpdatedAt} onClick={approveVersion}>Aktuellen Entwurf als Version freigeben</button>
          </div>
          <div style={{marginTop:8, padding:8, border:'1px solid #eee', borderRadius:6}}>
            <div className="small"><strong>Externe Entscheidung dokumentieren</strong> (für zuletzt intern freigegebene Version)</div>
            <label className="small">Entscheidung<select value={decisionForm.decision} onChange={e=>setDecisionForm(f=>({...f,decision:e.target.value as any}))}><option value="ACCEPTED_DOCUMENTED">Angenommen (extern dokumentiert)</option><option value="REJECTED_DOCUMENTED">Abgelehnt (extern dokumentiert)</option></select></label>
            <label className="small">Entscheidungsdatum<input type="date" value={decisionForm.decisionDate} onChange={e=>setDecisionForm(f=>({...f,decisionDate:e.target.value}))} /></label>
            <label className="small">Referenz *<input value={decisionForm.decisionReference} onChange={e=>setDecisionForm(f=>({...f,decisionReference:e.target.value}))} placeholder="z.B. Mail/Protokoll/Angebotsnr." /></label>
            <label className="small">Notiz<textarea rows={2} value={decisionForm.decisionNote} onChange={e=>setDecisionForm(f=>({...f,decisionNote:e.target.value}))} /></label>
          </div>
          {versions.length===0 ? <p className="muted small">Noch keine eingefrorenen Versionen.</p> : <table style={{marginTop:8}}><thead><tr><th>V</th><th>Status</th><th>Brutto</th><th>Entscheidung/Transfer</th><th></th></tr></thead><tbody>
            {versions.map((v:any)=>(
              <tr key={v.id}>
                <td>{v.versionNo}</td>
                <td>{v.status}</td>
                <td>{eur(v.grossTotalCents)}</td>
                <td className="small">{v.decisionReference ? `Ref: ${v.decisionReference}` : '—'}{v.transferredWorkOrder ? ` · WO ${v.transferredWorkOrder.id.slice(0,8)}` : ''}</td>
                <td style={{display:'flex',gap:4,flexWrap:'wrap'}}>
                  {v.status==='INTERNALLY_APPROVED' && <button className="secondary" disabled={busy} onClick={()=>documentDecision(v.id)}>Entscheidung speichern</button>}
                  {v.status==='ACCEPTED_DOCUMENTED' && !v.transferredWorkOrderId && <button className="secondary" disabled={busy} onClick={()=>transferVersion(v.id)}>In Auftrag übernehmen</button>}
                  {v.status==='ACCEPTED_DOCUMENTED' && v.transferredWorkOrderId && <span className="small muted">Übernommen</span>}
                </td>
              </tr>
            ))}
          </tbody></table>}
        </div>}
      </div>
    </div>
  </Page>;
}
