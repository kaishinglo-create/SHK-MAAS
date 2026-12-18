import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { MasterDataSelector } from '../components/MasterDataSelector';
import type { SelectorItem } from '../selectorLogic';
import { ApiError, apiFetch } from '../api';

type Line = { sourceType:'MANUAL'|'WORK_ORDER'|'REPORT_REVISION'|'QUOTE_VERSION'; sourceId?:string; sourceReference?:string; description:string; quantity:string; unit:string; unitPriceCents:number; taxRatePercent:string; lineNetCents?:number; lineTaxCents?:number; lineGrossCents?:number };
type Draft = { id:string; status:'DRAFT'|'INTERNALLY_APPROVED'; customerId:string; propertyId?:string|null; serviceCaseId?:string|null; workOrderId?:string|null; quoteVersionId?:string|null; title?:string|null; notes?:string|null; netTotalCents:number; taxTotalCents:number; grossTotalCents:number; issueBlockedReason?:string|null; issuedAt?:string|null; updatedAt:string; lines:Line[]; allocations?:any[]; customer?:any };

const emptyLine = (): Line => ({ sourceType:'MANUAL', sourceId:'', sourceReference:'', description:'', quantity:'1.000', unit:'Stk', unitPriceCents:0, taxRatePercent:'19.00' });
function eur(cents:number|undefined){ return ((cents||0)/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'}); }
function errMsg(e:unknown){ const ae=e as ApiError; return String(ae?.body?.message || ae?.body?.error || ae?.message || 'Unbekannter Fehler'); }

export function InvoiceDrafts() {
  const [items,setItems]=useState<Draft[]>([]);
  const [selected,setSelected]=useState<Draft|null>(null);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState<{kind:'ok'|'warn'|'error'; text:string}|null>(null);
  const [selCustomer,setSelCustomer]=useState<SelectorItem|null>(null);
  const [selProperty,setSelProperty]=useState<SelectorItem|null>(null);
  const [serviceCaseId,setServiceCaseId]=useState('');
  const [serviceCases,setServiceCases]=useState<any[]>([]);
  const [workOrderId,setWorkOrderId]=useState('');
  const [quoteVersionId,setQuoteVersionId]=useState('');
  const [title,setTitle]=useState('');
  const [notes,setNotes]=useState('');
  const [lines,setLines]=useState<Line[]>([emptyLine()]);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [editingUpdatedAt,setEditingUpdatedAt]=useState<string|null>(null);
  const [createIdemKey,setCreateIdemKey]=useState(()=>crypto.randomUUID());

  async function load(selectId?:string|null){
    setLoading(true);
    try{
      const r = await apiFetch<{items:Draft[]}>('/invoice-drafts?page=1&pageSize=50');
      setItems(r.items||[]);
      if(selectId){
        const d = await apiFetch<Draft>(`/invoice-drafts/${selectId}`);
        setSelected(d); setEditingId(d.id); setEditingUpdatedAt(d.updatedAt);
        setSelCustomer(d.customer ? {id:d.customer.id,label:d.customer.companyName || [d.customer.firstName,d.customer.lastName].filter(Boolean).join(' ') || d.customer.id} : {id:d.customerId,label:'Wird geladen…'});
        setSelProperty(d.propertyId ? {id:d.propertyId,label:'Wird geladen…'} : null);
        setServiceCaseId(d.serviceCaseId||''); setWorkOrderId(d.workOrderId||''); setQuoteVersionId(d.quoteVersionId||'');
        setTitle(d.title||''); setNotes(d.notes||'');
        setLines((d.lines||[]).map(l=>({sourceType:l.sourceType, sourceId:(l as any).sourceId||'', sourceReference:(l as any).sourceReference||'', description:l.description, quantity:String(l.quantity), unit:l.unit, unitPriceCents:l.unitPriceCents, taxRatePercent:String(l.taxRatePercent), lineNetCents:l.lineNetCents, lineTaxCents:l.lineTaxCents, lineGrossCents:l.lineGrossCents})));
      }
    } catch(e){ setNotice({kind:'error', text:`Laden fehlgeschlagen: ${errMsg(e)}`}); }
    finally{ setLoading(false); }
  }
  useEffect(()=>{ load().catch(()=>{}); },[]);
  useEffect(()=>{ (async()=>{ try{ const r=await apiFetch<{items:any[]}>('/service-cases?pageSize=100'); setServiceCases(r.items||[]);} catch{} })(); },[]);

  function resetEditor(){ setEditingId(null); setEditingUpdatedAt(null); setSelected(null); setSelCustomer(null); setSelProperty(null); setServiceCaseId(''); setWorkOrderId(''); setQuoteVersionId(''); setTitle(''); setNotes(''); setLines([emptyLine()]); setCreateIdemKey(crypto.randomUUID()); }
  function updateLine(i:number, patch: Partial<Line>){ setLines(ls=>ls.map((l,idx)=>idx===i?{...l,...patch}:l)); }

  async function save(e:React.FormEvent){
    e.preventDefault(); setNotice(null);
    if(!selCustomer?.id){ setNotice({kind:'error',text:'Bitte Kunden auswählen.'}); return; }
    if(lines.some(l=>!l.description.trim())){ setNotice({kind:'error',text:'Jede Position braucht eine Beschreibung.'}); return; }
    if(lines.some(l=>l.sourceType!=='MANUAL' && !String(l.sourceId||'').trim())){ setNotice({kind:'error',text:'Nicht-manuelle Positionen brauchen eine Quell-ID.'}); return; }
    setBusy(true);
    const payload:any = {
      customerId: selCustomer.id,
      propertyId: selProperty?.id || null,
      serviceCaseId: serviceCaseId || null,
      workOrderId: workOrderId || null,
      quoteVersionId: quoteVersionId || null,
      title: title || null,
      notes: notes || null,
      lines: lines.map(l=>({ sourceType:l.sourceType, sourceId: l.sourceId?.trim()||null, sourceReference:l.sourceReference?.trim()||null, description:l.description, quantity:l.quantity, unit:l.unit, unitPriceCents:Number(l.unitPriceCents||0), taxRatePercent:l.taxRatePercent })),
    };
    try{
      if(editingId){
        if(!editingUpdatedAt){ setNotice({kind:'error',text:'Fehlende Versionsinfo. Bitte Entwurf neu laden.'}); return; }
        payload.expectedUpdatedAt = editingUpdatedAt;
        const r = await apiFetch<Draft>(`/invoice-drafts/${editingId}`, {method:'PUT', body: JSON.stringify(payload)});
        setNotice({kind:'ok', text:'Entwurf gespeichert (serverseitig berechnet).'});
        await load(r.id);
      } else {
        payload.idempotencyKey = createIdemKey;
        const r = await apiFetch<Draft>('/invoice-drafts', {method:'POST', body: JSON.stringify(payload)});
        setNotice({kind:'ok', text:'Interner Rechnungsentwurf angelegt (keine Ausgabe, keine offene Forderung).'});
        setCreateIdemKey(crypto.randomUUID());
        await load(r.id);
      }
    } catch(e){ const ae=e as ApiError; if(ae?.status===409){ setNotice({kind:'warn', text:`Konflikt: ${errMsg(e)} Lokale Eingaben wurden beibehalten. Bitte neu laden/vergleichen.`}); }
      else setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`}); }
    finally{ setBusy(false); }
  }

  async function approveInternal(){
    if(!editingId || !editingUpdatedAt) return;
    setBusy(true); setNotice(null);
    try{
      await apiFetch(`/invoice-drafts/${editingId}/approve-internal`, {method:'POST', body: JSON.stringify({ expectedUpdatedAt: editingUpdatedAt })});
      setNotice({kind:'ok', text:'Intern freigegeben. Ausgabe bleibt gesperrt (keine ausgestellte Rechnung).'});
      await load(editingId);
    } catch(e){ const ae=e as ApiError; setNotice({kind: ae?.status===409?'warn':'error', text:`Freigabe fehlgeschlagen: ${errMsg(e)}${ae?.status===409?' Lokale Eingaben beibehalten.':''}`}); }
    finally{ setBusy(false); }
  }

  const visibleCases = serviceCases.filter((sc:any)=>!selCustomer?.id || sc.customerId===selCustomer.id);

  return <Page title="Rechnungsentwürfe (intern)" subtitle="Interne Entwürfe mit Herkunft/Summen. Keine Ausgabe, keine offene Forderung, keine Zahlungszuordnung als Forderung.">
    {notice && <div className={`notice ${notice.kind==='error'?'error': notice.kind==='warn'?'warn':'ok'}`}>{notice.text}</div>}
    <div className="grid2">
      <div className="card">
        <h3>Entwürfe</h3>
        {loading ? <p className="muted">Lade…</p> : items.length===0 ? <p className="muted">Keine Entwürfe vorhanden.</p> : (
          <table><thead><tr><th>Titel/Kunde</th><th>Status</th><th>Brutto</th><th></th></tr></thead><tbody>
            {items.map(d=>(
              <tr key={d.id}>
                <td>{d.title || '—'}<div className="small muted">{d.customer?.companyName || [d.customer?.firstName,d.customer?.lastName].filter(Boolean).join(' ') || d.customerId.slice(0,8)}</div></td>
                <td>{d.status}</td>
                <td>{eur(d.grossTotalCents)}</td>
                <td><button className="secondary" onClick={()=>load(d.id)}>Öffnen</button></td>
              </tr>
            ))}
          </tbody></table>
        )}
        <button className="secondary" style={{marginTop:8}} onClick={resetEditor}>Neuer Entwurf</button>
      </div>

      <div className="card">
        <h3>{editingId ? 'Entwurf bearbeiten' : 'Neuer Entwurf'}</h3>
        <div className="notice warn" style={{marginBottom:8}}>Ausgabe gesperrt: Dieser Bereich erstellt nur interne Entwürfe. Keine ausgestellte Rechnung, keine automatische offene Forderung.</div>
        <form onSubmit={save}>
          <MasterDataSelector label="Kunde *" kind="customer" selected={selCustomer} onSelect={setSelCustomer} onClear={()=>{ setSelCustomer(null); setSelProperty(null); }} />
          <MasterDataSelector label="Objekt (optional)" kind="property" parentId={selCustomer?.id} selected={selProperty} onSelect={setSelProperty} onClear={()=>setSelProperty(null)} />
          <label>Servicefall (optional)<select value={serviceCaseId} onChange={e=>setServiceCaseId(e.target.value)}><option value="">— keiner —</option>{visibleCases.map((sc:any)=><option key={sc.id} value={sc.id}>{sc.title || sc.id.slice(0,8)}</option>)}</select></label>
          <label>Arbeitsauftrag-ID (optional, Quelle/Kontext)<input value={workOrderId} onChange={e=>setWorkOrderId(e.target.value)} placeholder="UUID" /></label>
          <label>Angebotsversions-ID (optional, Quelle/Kontext)<input value={quoteVersionId} onChange={e=>setQuoteVersionId(e.target.value)} placeholder="UUID" /></label>
          <label>Titel<input value={title} onChange={e=>setTitle(e.target.value)} /></label>
          <label>Notizen<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={2} /></label>

          <h4>Positionen (Herkunft nachvollziehbar)</h4>
          {lines.map((l,idx)=>(
            <div key={idx} style={{border:'1px solid #eee', padding:8, marginBottom:8, borderRadius:6}}>
              <div className="row">
                <label>Quelle<select value={l.sourceType} onChange={e=>updateLine(idx,{sourceType:e.target.value as any})}><option value="MANUAL">MANUAL</option><option value="WORK_ORDER">WORK_ORDER</option><option value="REPORT_REVISION">REPORT_REVISION</option><option value="QUOTE_VERSION">QUOTE_VERSION</option></select></label>
                <label>Quell-ID<input value={l.sourceId||''} onChange={e=>updateLine(idx,{sourceId:e.target.value})} placeholder="UUID bei nicht-MANUAL" /></label>
                <label>Quell-Referenz<input value={l.sourceReference||''} onChange={e=>updateLine(idx,{sourceReference:e.target.value})} placeholder="z.B. Report/WO/Angebot" /></label>
              </div>
              <label>Beschreibung *<input value={l.description} onChange={e=>updateLine(idx,{description:e.target.value})} /></label>
              <div className="row">
                <label>Menge<input value={l.quantity} onChange={e=>updateLine(idx,{quantity:e.target.value})} /></label>
                <label>Einheit<input value={l.unit} onChange={e=>updateLine(idx,{unit:e.target.value})} /></label>
                <label>Einzelpreis (Cent)<input type="number" value={l.unitPriceCents} onChange={e=>updateLine(idx,{unitPriceCents:Number(e.target.value)})} /></label>
                <label>USt %<input value={l.taxRatePercent} onChange={e=>updateLine(idx,{taxRatePercent:e.target.value})} /></label>
              </div>
              <div className="small muted">Snapshot/Server-Summe: Netto {eur(l.lineNetCents)} · USt {eur(l.lineTaxCents)} · Brutto {eur(l.lineGrossCents)}</div>
              <button type="button" className="secondary" onClick={()=>setLines(ls=>ls.filter((_,i)=>i!==idx))} disabled={lines.length===1}>Position entfernen</button>
            </div>
          ))}
          <button type="button" className="secondary" onClick={()=>setLines(ls=>[...ls, emptyLine()])}>+ Position</button>

          <div style={{marginTop:12}} className="small muted">Summen werden serverseitig berechnet (Cent/Integer). Anzeige nach dem Speichern.</div>
          {selected && <div style={{marginTop:8}} className="card">
            <div><strong>Server-Summen:</strong> Netto {eur(selected.netTotalCents)} · USt {eur(selected.taxTotalCents)} · Brutto {eur(selected.grossTotalCents)}</div>
            <div className="small muted">Status: {selected.status} · Ausgabe gesperrt: {selected.issueBlockedReason || 'ja'} · Ausgestellt: {selected.issuedAt ? 'ja' : 'nein (erwartet)'}</div>
          </div>}

          <div className="row" style={{marginTop:12, gap:8}}>
            <button type="submit" disabled={busy || (editingId ? selected?.status !== 'DRAFT' : false)}>{editingId ? 'Entwurf speichern' : 'Entwurf anlegen'}</button>
            {editingId && <button type="button" className="secondary" disabled={busy || selected?.status!=='DRAFT' || !editingUpdatedAt} onClick={approveInternal}>Intern freigeben</button>}
          </div>
        </form>
      </div>
    </div>
  </Page>;
}
