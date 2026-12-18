import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { ApiError, apiFetch } from '../api';

function eur(c:number|null|undefined){ return c==null ? '—' : (c/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'}); }
function errMsg(e:unknown){ const ae=e as ApiError; return String(ae?.body?.message || ae?.body?.error || ae?.message || 'Unbekannter Fehler'); }

export function Materials() {
  const [stock,setStock]=useState<any[]>([]);
  const [reservations,setReservations]=useState<any[]>([]);
  const [pos,setPos]=useState<any[]>([]);
  const [workOrders,setWorkOrders]=useState<any[]>([]);
  const [notice,setNotice]=useState<{kind:'ok'|'warn'|'error';text:string}|null>(null);
  const [busy,setBusy]=useState(false);
  const [selMat,setSelMat]=useState('');
  const [selWo,setSelWo]=useState('');
  const [qty,setQty]=useState('1.000');
  const [poSupplier,setPoSupplier]=useState('');
  const [suppliers,setSuppliers]=useState<any[]>([]);

  async function load(){
    try {
      const [s,r,p,w,sup] = await Promise.all([
        apiFetch<{items:any[]}>('/materials/stock'),
        apiFetch<{items:any[]}>('/material-reservations'),
        apiFetch<{items:any[]}>('/purchase-orders'),
        apiFetch<{items:any[]}>('/work-orders'),
        apiFetch<any[]>('/suppliers'),
      ]);
      setStock(s.items||[]); setReservations(r.items||[]); setPos(p.items||[]); setWorkOrders(w.items||[]); setSuppliers(Array.isArray(sup)?sup:(sup as any).items||[]);
    } catch(e){ setNotice({kind:'error', text:`Laden fehlgeschlagen: ${errMsg(e)}`}); }
  }
  useEffect(()=>{ load().catch(()=>{}); },[]);

  async function doReserve(){
    if(!selMat||!selWo) return setNotice({kind:'error',text:'Material und Arbeitsauftrag wählen.'});
    setBusy(true); setNotice(null);
    try { await apiFetch('/material-reservations',{method:'POST', body: JSON.stringify({materialId:selMat, workOrderId:selWo, quantity:qty, idempotencyKey:crypto.randomUUID()})}); setNotice({kind:'ok',text:'Reservierung angelegt (Bestand unverändert, verfügbar reduziert).'}); await load(); }
    catch(e){ setNotice({kind:'error',text:`Reservierung fehlgeschlagen: ${errMsg(e)}`}); await load(); }
    finally{ setBusy(false); }
  }
  async function release(id:string){
    setBusy(true); setNotice(null);
    try { await apiFetch(`/material-reservations/${id}/release`,{method:'POST', body: JSON.stringify({})}); setNotice({kind:'ok',text:'Reservierung freigegeben (physischer Bestand unverändert).'}); await load(); }
    catch(e){ setNotice({kind:'error',text:`Freigabe fehlgeschlagen: ${errMsg(e)}`}); await load(); }
    finally{ setBusy(false); }
  }
  async function consume(){
    if(!selMat||!selWo) return setNotice({kind:'error',text:'Material und Arbeitsauftrag wählen.'});
    setBusy(true); setNotice(null);
    try { await apiFetch('/material-movements',{method:'POST', body: JSON.stringify({materialId:selMat, type:'CONSUMPTION', quantity:qty, workOrderId:selWo, idempotencyKey:crypto.randomUUID()})}); setNotice({kind:'ok',text:'Verbrauch gebucht (physischer Bestand reduziert, historische Kosten serverseitig).'}); await load(); }
    catch(e){ setNotice({kind:'error',text:`Verbrauch fehlgeschlagen: ${errMsg(e)}`}); await load(); }
    finally{ setBusy(false); }
  }
  async function createPO(){
    if(!poSupplier||!selMat) return setNotice({kind:'error',text:'Lieferant und Material wählen.'});
    setBusy(true); setNotice(null);
    try { const r:any = await apiFetch('/purchase-orders',{method:'POST', body: JSON.stringify({supplierId:poSupplier, idempotencyKey:crypto.randomUUID(), lines:[{materialId:selMat, quantity:qty, unitCostCents: stock.find(m=>m.id===selMat)?.purchasePriceCents ?? 0}]})});
      setNotice({kind:'ok',text:`Interner Bestellentwurf angelegt (${r.id?.slice(0,8)}). Kein externer Versand.`}); await load(); }
    catch(e){ setNotice({kind:'error',text:`Bestellentwurf fehlgeschlagen: ${errMsg(e)}`}); }
    finally{ setBusy(false); }
  }
  async function receivePO(po:any){
    const line = po.lines?.[0]; if(!line) return;
    const remain = (line.quantityMilli - line.receivedQtyMilli)/1000;
    const inp = window.prompt(`Wareneingang Menge (verbleibend ${remain} ${line.unit}):`, String(remain));
    if(!inp) return;
    setBusy(true); setNotice(null);
    try { await apiFetch(`/purchase-orders/${po.id}/receipts`,{method:'POST', body: JSON.stringify({idempotencyKey:crypto.randomUUID(), lines:[{purchaseOrderLineId: line.id, quantity: inp}]})}); setNotice({kind:'ok',text:'Wareneingang gebucht (Zugang+Bestellfortschritt atomar).'}); await load(); }
    catch(e){ setNotice({kind:'error',text:`Wareneingang fehlgeschlagen: ${errMsg(e)}`}); await load(); }
    finally{ setBusy(false); }
  }

  return <Page title="Material / Lager (intern)" subtitle="Bestand aus Bewegungen. Reservierungen getrennt vom physischen Bestand. Keine Lieferantenanbindung.">
    {notice && <div className={`notice ${notice.kind==='error'?'error': notice.kind==='warn'?'warn':'ok'}`}>{notice.text}</div>}
    <div className="card">
      <h3>Aktion</h3>
      <div className="row">
        <label>Material<select value={selMat} onChange={e=>setSelMat(e.target.value)}><option value="">— wählen —</option>{stock.map(m=><option key={m.id} value={m.id}>{m.name} ({m.sku})</option>)}</select></label>
        <label>Arbeitsauftrag<select value={selWo} onChange={e=>setSelWo(e.target.value)}><option value="">— wählen —</option>{workOrders.map((w:any)=><option key={w.id} value={w.id}>{(w.summary||w.id.slice(0,8))} {w.assignedUserId?`(zugewiesen)`:''}</option>)}</select></label>
        <label>Menge<input value={qty} onChange={e=>setQty(e.target.value)} /></label>
      </div>
      <div className="row" style={{gap:8, marginTop:8}}>
        <button disabled={busy} onClick={doReserve}>Reservieren</button>
        <button disabled={busy} className="secondary" onClick={consume}>Verbrauch buchen</button>
      </div>
      <div className="row" style={{gap:8, marginTop:8}}>
        <label>Lieferant (Bestellentwurf)<select value={poSupplier} onChange={e=>setPoSupplier(e.target.value)}><option value="">—</option>{suppliers.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <button disabled={busy} className="secondary" onClick={createPO}>Internen Bestellentwurf anlegen</button>
      </div>
      <div className="small muted" style={{marginTop:8}}>Monteur-Buchung nur für eigenen zugewiesenen Auftrag (serverseitig erzwungen). Kostenwerte aus Materialstamm/Wareneingang, nicht aus Monteur-Eingabe.</div>
    </div>

    <div className="grid2">
      <div className="card">
        <h3>Bestand / Verfügbar / Reserviert</h3>
        {stock.length===0 ? <p className="muted">Keine Materialien.</p> : <table><thead><tr><th>Material</th><th>Physisch</th><th>Reserviert</th><th>Verfügbar</th><th>EK</th></tr></thead><tbody>
          {stock.map(m=> <tr key={m.id}><td>{m.name}<div className="small muted">{m.sku} · {m.unit}</div></td><td>{m.physicalQty}</td><td>{m.reservedQty}</td><td>{m.availableQty}</td><td>{eur(m.purchasePriceCents)}</td></tr>)}
        </tbody></table>}
      </div>
      <div className="card">
        <h3>Reservierungen</h3>
        {reservations.length===0 ? <p className="muted">Keine Reservierungen.</p> : <table><thead><tr><th>Material</th><th>Auftrag</th><th>Menge/Rest</th><th>Status</th><th></th></tr></thead><tbody>
          {reservations.map(r=> <tr key={r.id}><td>{r.material?.name||r.materialId.slice(0,8)}</td><td>{r.workOrderId.slice(0,8)}</td><td>{r.quantity} / {r.remainingQty}</td><td>{r.status}</td><td>{r.status==='ACTIVE' && <button className="secondary" disabled={busy} onClick={()=>release(r.id)}>Freigeben</button>}</td></tr>)}
        </tbody></table>}
      </div>
    </div>

    <div className="card">
      <h3>Bestellentwürfe / Wareneingang (intern)</h3>
      {pos.length===0 ? <p className="muted">Keine Bestellentwürfe.</p> : <table><thead><tr><th>PO</th><th>Lieferant</th><th>Status</th><th>Positionen</th><th></th></tr></thead><tbody>
        {pos.map((p:any)=>(<tr key={p.id}><td>{p.id.slice(0,8)}</td><td>{p.supplier?.name}</td><td>{p.status}</td><td className="small">{(p.lines||[]).map((l:any)=>`${l.material?.name||l.materialId.slice(0,8)} ${String(l.receivedQtyMilli/1000)}/${String(l.quantityMilli/1000)} ${l.unit}`).join(', ')}</td><td>{p.status!=='RECEIVED' && p.status!=='CANCELLED' && <button className="secondary" disabled={busy} onClick={()=>receivePO(p)}>Wareneingang buchen</button>}</td></tr>))}
      </tbody></table>}
      <div className="small muted" style={{marginTop:8}}>Teilwareneingang möglich; Überlieferung wird abgewiesen; wiederholte gleiche Erfassung per Idempotenzschlüssel verhindert (API).</div>
    </div>
  </Page>;
}
