import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { MasterDataSelector } from '../components/MasterDataSelector';
import type { SelectorItem } from '../selectorLogic';
import { ApiError, apiFetch } from '../api';

type Payment = { id:string; customerId:string; amountCents:number; currency:string; receivedAt:string; method?:string|null; reference?:string|null; note?:string|null; kind?:'ORIGINAL'|'REVERSAL'; correctionReason?:string|null; correctsPaymentRecordId?:string|null; allocations?:any[]; reversalRecord?:any; customer?:any };
function eur(c:number){ return (c/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'}); }
function effectiveBalance(p:Payment){ return p.kind==='REVERSAL' ? 0 : (p.amountCents + (p.reversalRecord?.amountCents || 0)); }
function errMsg(e:unknown){ const ae=e as ApiError; return String(ae?.body?.message || ae?.body?.error || ae?.message || 'Unbekannter Fehler'); }

export function Payments() {
  const [items,setItems]=useState<Payment[]>([]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState<{kind:'ok'|'warn'|'error'; text:string}|null>(null);
  const [customer,setCustomer]=useState<SelectorItem|null>(null);
  const [amountEur,setAmountEur]=useState('0.00');
  const [receivedAt,setReceivedAt]=useState(new Date().toISOString().slice(0,16));
  const [method,setMethod]=useState('Überweisung');
  const [reference,setReference]=useState('');
  const [note,setNote]=useState('');
  const [idemKey,setIdemKey]=useState(()=>crypto.randomUUID());

  async function load(){ setLoading(true); try{ const r=await apiFetch<{items:Payment[]}>('/payment-records?page=1&pageSize=50'); setItems(r.items||[]);} catch(e){ setNotice({kind:'error',text:`Laden fehlgeschlagen: ${errMsg(e)}`}); } finally{ setLoading(false);} }
  useEffect(()=>{ load().catch(()=>{}); },[]);

  async function create(e:React.FormEvent){
    e.preventDefault(); setNotice(null);
    if(!customer?.id){ setNotice({kind:'error',text:'Bitte Kunden auswählen.'}); return; }
    const amountCents = Math.round(Number(amountEur.replace(',','.'))*100);
    if(!Number.isFinite(amountCents) || amountCents<=0){ setNotice({kind:'error',text:'Betrag muss > 0 sein.'}); return; }
    setBusy(true);
    try{
      await apiFetch('/payment-records',{method:'POST', body: JSON.stringify({ customerId: customer.id, amountCents, currency:'EUR', receivedAt: new Date(receivedAt).toISOString(), method: method||null, reference: reference||null, note: note||null, idempotencyKey: idemKey })});
      setNotice({kind:'ok', text:'Zahlungseingang erfasst (unzugeordnet). Keine Forderung/Rechnung automatisch erzeugt.'});
      setIdemKey(crypto.randomUUID()); setReference(''); setNote(''); await load();
    } catch(e){ const ae=e as ApiError; setNotice({kind: ae?.status===409?'warn':'error', text:`Erfassung fehlgeschlagen: ${errMsg(e)}`}); }
    finally{ setBusy(false); }
  }

  async function tryAllocate(id:string){
    setNotice(null);
    try{
      await apiFetch(`/payment-records/${id}/allocations`, {method:'POST', body: JSON.stringify({ type:'ALLOCATION', amountCents:1 })});
      setNotice({kind:'warn', text:'Unerwartet: Zuordnung wurde akzeptiert (sollte ohne zulässiges Ziel blockiert sein).'});
    } catch(e){ setNotice({kind:'warn', text:`Zuordnung blockiert (erwartet): ${errMsg(e)}`}); await load(); }
  }

  async function reversePayment(p:Payment){
    const reason = window.prompt('Storno-Grund (Pflicht, wird protokolliert):','Fehlerhafte Erfassung');
    if(!reason || reason.trim().length < 3){ setNotice({kind:'error', text:'Storno abgebrochen: Grund erforderlich.'}); return; }
    setBusy(true); setNotice(null);
    try{
      await apiFetch(`/payment-records/${p.id}/reverse`, {method:'POST', body: JSON.stringify({ reason: reason.trim(), idempotencyKey: crypto.randomUUID() })});
      setNotice({kind:'ok', text:'Zahlungseingang vollständig storniert (Gegeneintrag). Original bleibt unverändert; neuer korrekter Eingang muss separat erfasst werden.'});
      await load();
    } catch(e){ const ae=e as ApiError; setNotice({kind: ae?.status===409?'warn':'error', text:`Storno fehlgeschlagen: ${errMsg(e)}`}); await load(); }
    finally{ setBusy(false); }
  }

  return <Page title="Zahlungseingänge (manuell)" subtitle="Zahlungseingang und Zuordnung getrennt. Ohne zulässiges Forderungsziel bleibt der Eingang unzugeordnet. Rechnungsentwürfe sind keine Forderungen. Storno = unveränderlicher Gegeneintrag (kein Löschen/Überschreiben).">
    {notice && <div className={`notice ${notice.kind==='error'?'error': notice.kind==='warn'?'warn':'ok'}`}>{notice.text}</div>}
    <div className="grid2">
      <div className="card">
        <h3>Erfasste Zahlungseingänge</h3>
        {loading ? <p className="muted">Lade…</p> : items.length===0 ? <p className="muted">Keine Zahlungseingänge erfasst.</p> : (
          <table><thead><tr><th>Kunde</th><th>Betrag</th><th>Wirksam</th><th>Datum</th><th>Status</th><th></th></tr></thead><tbody>
            {items.map(p=>(
              <tr key={p.id}>
                <td>{p.customer?.companyName || [p.customer?.firstName,p.customer?.lastName].filter(Boolean).join(' ') || p.customerId.slice(0,8)}<div className="small muted">{p.reference||'—'}</div>{p.kind==='REVERSAL' && <div className="small muted">Gegeneintrag zu {p.correctsPaymentRecordId?.slice(0,8)} · Grund: {p.correctionReason||'—'}</div>}{p.reversalRecord && <div className="small muted">Storniert durch {p.reversalRecord.id?.slice(0,8)}</div>}</td>
                <td>{eur(p.amountCents)}</td>
                <td>{eur(effectiveBalance(p))}</td>
                <td className="small">{new Date(p.receivedAt).toLocaleString('de-DE')}</td>
                <td>
                  {p.kind==='REVERSAL' ? <span className="badge">STORNO (Gegeneintrag)</span>
                    : p.reversalRecord ? <span className="badge">ORIGINAL (storniert)</span>
                    : (p.allocations||[]).length===0 ? <span className="badge">unzugeordnet</span> : <span className="badge">{p.allocations?.length} Zuordnung(en)</span>}
                </td>
                <td style={{display:'flex',gap:4,flexWrap:'wrap'}}>
                  {p.kind==='ORIGINAL' && !p.reversalRecord && <button className="secondary" disabled={busy} onClick={()=>tryAllocate(p.id)}>Zuordnung prüfen</button>}
                  {p.kind==='ORIGINAL' && !p.reversalRecord && (p.allocations||[]).length===0 && <button className="secondary" disabled={busy} onClick={()=>reversePayment(p)}>Stornieren</button>}
                </td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      <div className="card">
        <h3>Zahlungseingang erfassen</h3>
        <div className="notice warn" style={{marginBottom:8}}>Keine Bankanbindung. Kein automatischer Abgleich. Keine Rechnungsausstellung. Zuordnung nur zu zulässigen Forderungszielen (derzeit keine; Entwürfe sind keine Forderungen).</div>
        <form onSubmit={create}>
          <MasterDataSelector label="Kunde *" kind="customer" selected={customer} onSelect={setCustomer} onClear={()=>setCustomer(null)} />
          <label>Betrag (EUR) *<input value={amountEur} onChange={e=>setAmountEur(e.target.value)} /></label>
          <label>Eingangsdatum *<input type="datetime-local" value={receivedAt} onChange={e=>setReceivedAt(e.target.value)} /></label>
          <label>Methode<input value={method} onChange={e=>setMethod(e.target.value)} /></label>
          <label>Referenz<input value={reference} onChange={e=>setReference(e.target.value)} /></label>
          <label>Notiz<textarea value={note} onChange={e=>setNote(e.target.value)} rows={2} /></label>
          <button type="submit" disabled={busy}>Zahlungseingang erfassen</button>
        </form>
      </div>
    </div>
  </Page>;
}
