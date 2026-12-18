import { useEffect, useMemo, useState } from 'react';
import { Page } from '../components/Page';
import { apiFetch, ApiError } from '../api';

type Customer = { id:string; companyName?:string|null; firstName?:string|null; lastName?:string|null; email?:string|null; phone?:string|null; street?:string|null; zip?:string|null; city?:string|null; country?:string|null; notes?:string|null };
type Property = { id:string; customerId:string; name:string; street:string; zip:string; city:string; country:string; accessNotes?:string|null; customer?:Customer };
type Asset = { id:string; propertyId:string; type:string; model?:string|null; serialNumber?:string|null; installationYear?:number|null; notes?:string|null; property?:Property };

function errMsg(e: unknown) {
  const ae = e as ApiError;
  const code = ae?.body?.error || ae?.message;
  const map: Record<string,string> = {
    VALIDATION_ERROR:'Eingabe ungültig. Bitte Pflichtfelder prüfen.',
    FORBIDDEN:'Keine Berechtigung für diese Aktion.',
    UNAUTHORIZED:'Sitzung ungültig oder abgelaufen. Bitte neu anmelden.',
    RELATIONSHIP_REASSIGNMENT_BLOCKED: ae?.body?.message || 'Zuordnung kann nicht geändert werden, weil bereits Referenzen existieren.',
    RELATIONSHIP_MISMATCH: ae?.body?.message || 'Beziehung ist nicht konsistent.',
    INVALID_REFERENCE: ae?.body?.message || 'Referenz nicht gefunden.',
  };
  return map[String(code)] || String(code || 'Unbekannter Fehler');
}
const customerName = (c?:Customer|null) => c ? (c.companyName || [c.firstName,c.lastName].filter(Boolean).join(' ') || c.id.slice(0,8)) : '—';

export function MasterData({ mode }: { mode: 'customers' | 'objects' }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{kind:'ok'|'error'|'warn'; text:string}|null>(null);

  // selection
  const [selCustomer, setSelCustomer] = useState<string|null>(null);
  const [selProperty, setSelProperty] = useState<string|null>(null);
  const [selAsset, setSelAsset] = useState<string|null>(null);

  // forms
  const emptyCustomer = { companyName:'', firstName:'', lastName:'', email:'', phone:'', street:'', zip:'', city:'', country:'DE', notes:'' };
  const [cForm, setCForm] = useState(emptyCustomer);
  const [cEditing, setCEditing] = useState<string|null>(null);

  const emptyProperty = { customerId:'', name:'', street:'', zip:'', city:'', country:'DE', accessNotes:'' };
  const [pForm, setPForm] = useState(emptyProperty);
  const [pEditing, setPEditing] = useState<string|null>(null);

  const emptyAsset = { propertyId:'', type:'', model:'', serialNumber:'', installationYear:'', notes:'' };
  const [aForm, setAForm] = useState(emptyAsset);
  const [aEditing, setAEditing] = useState<string|null>(null);

  const [cQ,setCQ]=useState(''); const [cQDraft,setCQDraft]=useState(''); const [cPage,setCPage]=useState(1); const [cTotalPages,setCTotalPages]=useState(1);
  const [pQ,setPQ]=useState(''); const [pQDraft,setPQDraft]=useState(''); const [pPage,setPPage]=useState(1); const [pTotalPages,setPTotalPages]=useState(1);
  const [aQ,setAQ]=useState(''); const [aQDraft,setAQDraft]=useState(''); const [aPage,setAPage]=useState(1); const [aTotalPages,setATotalPages]=useState(1);

  async function load(keep?: {c?:string|null;p?:string|null;a?:string|null}, opts?: any) {
    setLoading(true);
    try {
      const cq = opts?.cq ?? cQ; const cp = opts?.cPage ?? cPage;
      const pq = opts?.pq ?? pQ; const pp = opts?.pPage ?? pPage;
      const aq = opts?.aq ?? aQ; const ap = opts?.aPage ?? aPage;
      const cqs = new URLSearchParams({page:String(cp), pageSize:'20'}); if(cq.trim()) cqs.set('q',cq.trim());
      const pqs = new URLSearchParams({page:String(pp), pageSize:'20'}); if(pq.trim()) pqs.set('q',pq.trim());
      const aqs = new URLSearchParams({page:String(ap), pageSize:'20'}); if(aq.trim()) aqs.set('q',aq.trim());
      const [c,p,a] = await Promise.all([
        apiFetch<any>('/customers?'+cqs.toString()),
        apiFetch<any>('/properties?'+pqs.toString()),
        apiFetch<any>('/assets?'+aqs.toString()),
      ]);
      setCustomers(c.items||[]); setProperties(p.items||[]); setAssets(a.items||[]);
      setCTotalPages(c.totalPages||1); setPTotalPages(p.totalPages||1); setATotalPages(a.totalPages||1);
      if (keep?.c !== undefined) setSelCustomer(keep.c);
      if (keep?.p !== undefined) setSelProperty(keep.p);
      if (keep?.a !== undefined) setSelAsset(keep.a);
    } catch (e) { setNotice({kind:'error', text:`Laden fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setLoading(false); }
  }
  useEffect(()=>{ load(); }, []); // eslint-disable-line

  const selectedCustomer = customers.find(c=>c.id===selCustomer) || null;
  const selectedProperty = properties.find(p=>p.id===selProperty) || null;
  const selectedAsset = assets.find(a=>a.id===selAsset) || null;
  const filteredProperties = useMemo(()=>properties.filter(p=>!selCustomer || p.customerId===selCustomer),[properties,selCustomer]);
  const filteredAssets = useMemo(()=>assets.filter(a=>!selProperty || a.propertyId===selProperty),[assets,selProperty]);

  function startEditCustomer(c: Customer) {
    setCEditing(c.id); setSelCustomer(c.id);
    setCForm({ companyName:c.companyName||'', firstName:c.firstName||'', lastName:c.lastName||'', email:c.email||'', phone:c.phone||'', street:c.street||'', zip:c.zip||'', city:c.city||'', country:c.country||'DE', notes:c.notes||'' });
  }
  function startEditProperty(p: Property) {
    setPEditing(p.id); setSelProperty(p.id); setSelCustomer(p.customerId);
    setPForm({ customerId:p.customerId, name:p.name, street:p.street||'', zip:p.zip||'', city:p.city||'', country:p.country||'DE', accessNotes:p.accessNotes||'' });
  }
  function startEditAsset(a: Asset) {
    setAEditing(a.id); setSelAsset(a.id); setSelProperty(a.propertyId);
    const prop = properties.find(p=>p.id===a.propertyId);
    if (prop) setSelCustomer(prop.customerId);
    setAForm({ propertyId:a.propertyId, type:a.type, model:a.model||'', serialNumber:a.serialNumber||'', installationYear:a.installationYear!=null?String(a.installationYear):'', notes:a.notes||'' });
  }

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null);
    try {
      const payload: any = { firstName:cForm.firstName.trim(), lastName:cForm.lastName.trim() };
      if (cForm.companyName.trim()) payload.companyName = cForm.companyName.trim();
      if (cForm.email.trim()) payload.email = cForm.email.trim();
      if (cForm.phone.trim()) payload.phone = cForm.phone.trim();
      if (cForm.notes.trim()) payload.notes = cForm.notes.trim();
      if (cForm.street.trim() || cForm.zip.trim() || cForm.city.trim()) payload.address = { street:cForm.street.trim(), zip:cForm.zip.trim(), city:cForm.city.trim(), country:(cForm.country||'DE').trim() };
      const saved = cEditing
        ? await apiFetch<Customer>(`/customers/${cEditing}`, { method:'PATCH', body: JSON.stringify(payload) })
        : await apiFetch<Customer>('/customers', { method:'POST', body: JSON.stringify(payload) });
      setNotice({kind:'ok', text: cEditing ? 'Kunde gespeichert.' : 'Kunde angelegt.'});
      setCEditing(null); setCForm(emptyCustomer);
      await load({c:saved.id, p: selProperty, a: selAsset});
    } catch (e) { setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setBusy(false); }
  }

  async function saveProperty(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null);
    try {
      const payload: any = { customerId:pForm.customerId, name:pForm.name.trim(), address:{ street:pForm.street.trim(), zip:pForm.zip.trim(), city:pForm.city.trim(), country:(pForm.country||'DE').trim() } };
      if (pForm.accessNotes.trim()) payload.accessNotes = pForm.accessNotes.trim();
      const saved = pEditing
        ? await apiFetch<Property>(`/properties/${pEditing}`, { method:'PATCH', body: JSON.stringify(payload) })
        : await apiFetch<Property>('/properties', { method:'POST', body: JSON.stringify(payload) });
      setNotice({kind:'ok', text: pEditing ? 'Objekt gespeichert.' : 'Objekt angelegt.'});
      setPEditing(null); setPForm(emptyProperty);
      await load({c: saved.customerId, p: saved.id, a: selAsset});
    } catch (e) { setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setBusy(false); }
  }

  async function saveAsset(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setNotice(null);
    try {
      const payload: any = { propertyId:aForm.propertyId, type:aForm.type.trim() };
      if (aForm.model.trim()) payload.model = aForm.model.trim();
      if (aForm.serialNumber.trim()) payload.serialNumber = aForm.serialNumber.trim();
      if (aForm.installationYear.trim()) payload.installationYear = Number(aForm.installationYear);
      if (aForm.notes.trim()) payload.notes = aForm.notes.trim();
      const saved = aEditing
        ? await apiFetch<Asset>(`/assets/${aEditing}`, { method:'PATCH', body: JSON.stringify(payload) })
        : await apiFetch<Asset>('/assets', { method:'POST', body: JSON.stringify(payload) });
      setNotice({kind:'ok', text: aEditing ? 'Anlage gespeichert.' : 'Anlage angelegt.'});
      setAEditing(null); setAForm(emptyAsset);
      const prop = properties.find(p=>p.id===saved.propertyId);
      await load({c: prop?.customerId ?? selCustomer, p: saved.propertyId, a: saved.id});
    } catch (e) { setNotice({kind:'error', text:`Speichern fehlgeschlagen: ${errMsg(e)}`}); }
    finally { setBusy(false); }
  }

  // reset subordinate when parent changes
  useEffect(()=>{ if (selCustomer && selProperty) { const p = properties.find(x=>x.id===selProperty); if (p && p.customerId !== selCustomer) { setSelProperty(null); setSelAsset(null); } } }, [selCustomer, selProperty, properties]);
  useEffect(()=>{ if (selProperty && selAsset) { const a = assets.find(x=>x.id===selAsset); if (a && a.propertyId !== selProperty) { setSelAsset(null); } } }, [selProperty, selAsset, assets]);

  return <Page title={mode==='customers' ? 'Kundenverwaltung' : 'Objekte & Anlagen'} subtitle="Stammdaten über vorhandene Backend-API (keine Löschfunktion in diesem Auftrag).">
    {notice && <div className={`notice ${notice.kind}`}>{notice.text}</div>}
    {loading ? <div className="card">Lade Stammdaten…</div> : <div className="split">
      <div>
        <div className="card">
          <div className="row" style={{justifyContent:'space-between'}}><h3 style={{margin:0}}>Kunden</h3><button className="secondary" onClick={()=>{setCEditing(null); setCForm(emptyCustomer);}}>Neu</button></div>
          <div className="row" style={{margin:'8px 0'}}><input placeholder="Suche Kunde" value={cQDraft} onChange={e=>setCQDraft(e.target.value)} /><button className="secondary" disabled={busy} onClick={()=>{setCQ(cQDraft); setCPage(1); load(undefined,{cq:cQDraft,cPage:1});}}>Suchen</button></div>
          {customers.length===0 ? <p className="muted">Keine Kunden vorhanden.</p> : (
            <table><thead><tr><th>Name</th><th>Ort</th><th></th></tr></thead><tbody>
              {customers.map(c=>(
                <tr key={c.id} style={{background: selCustomer===c.id?'#f3f8ff':undefined}}>
                  <td style={{cursor:'pointer'}} onClick={()=>setSelCustomer(c.id)}>{customerName(c)}</td>
                  <td>{[c.zip,c.city].filter(Boolean).join(' ') || '—'}</td>
                  <td><button className="secondary" onClick={()=>startEditCustomer(c)}>Bearbeiten</button></td>
                </tr>
              ))}
            </tbody></table>
          )}
          <div className="row" style={{marginTop:8}}><button className="secondary" disabled={busy||cPage<=1} onClick={()=>{const np=cPage-1; setCPage(np); load(undefined,{cPage:np});}}>Zurück</button><span className="small muted">Seite {cPage}/{cTotalPages}</span><button className="secondary" disabled={busy||cPage>=cTotalPages} onClick={()=>{const np=cPage+1; setCPage(np); load(undefined,{cPage:np});}}>Weiter</button></div>
        </div>
        <div className="card">
          <h3 style={{marginTop:0}}>{cEditing ? 'Kunde bearbeiten' : 'Neuen Kunden anlegen'}</h3>
          <form onSubmit={saveCustomer} className="form">
            <label>Firma (optional)<input value={cForm.companyName} onChange={e=>setCForm(f=>({...f,companyName:e.target.value}))} /></label>
            <label>Vorname *<input value={cForm.firstName} onChange={e=>setCForm(f=>({...f,firstName:e.target.value}))} required /></label>
            <label>Nachname *<input value={cForm.lastName} onChange={e=>setCForm(f=>({...f,lastName:e.target.value}))} required /></label>
            <label>E-Mail<input type="email" value={cForm.email} onChange={e=>setCForm(f=>({...f,email:e.target.value}))} /></label>
            <label>Telefon<input value={cForm.phone} onChange={e=>setCForm(f=>({...f,phone:e.target.value}))} /></label>
            <label>Straße<input value={cForm.street} onChange={e=>setCForm(f=>({...f,street:e.target.value}))} /></label>
            <label>PLZ<input value={cForm.zip} onChange={e=>setCForm(f=>({...f,zip:e.target.value}))} /></label>
            <label>Ort<input value={cForm.city} onChange={e=>setCForm(f=>({...f,city:e.target.value}))} /></label>
            <label>Notizen<textarea value={cForm.notes} onChange={e=>setCForm(f=>({...f,notes:e.target.value}))} /></label>
            <div className="row"><button type="submit" disabled={busy}>{busy?'Speichere…':'Speichern'}</button>{cEditing && <button type="button" className="secondary" onClick={()=>{setCEditing(null); setCForm(emptyCustomer);}}>Abbrechen</button>}</div>
          </form>
        </div>
      </div>
      <div>
        <div className="card">
          <div className="row" style={{justifyContent:'space-between'}}><h3 style={{margin:0}}>Objekte {selCustomer?`(${customerName(selectedCustomer)})`:''}</h3><button className="secondary" onClick={()=>{setPEditing(null); setPForm({...emptyProperty, customerId: selCustomer||''});}}>Neu</button></div>
          <div className="row" style={{margin:'8px 0'}}><input placeholder="Suche Objekt" value={pQDraft} onChange={e=>setPQDraft(e.target.value)} /><button className="secondary" disabled={busy} onClick={()=>{setPQ(pQDraft); setPPage(1); load(undefined,{pq:pQDraft,pPage:1});}}>Suchen</button></div>
          {filteredProperties.length===0 ? <p className="muted">{selCustomer ? 'Keine Objekte für diesen Kunden.' : 'Keine Objekte vorhanden.'}</p> : (
            <table><thead><tr><th>Name</th><th>Adresse</th><th></th></tr></thead><tbody>
              {filteredProperties.map(p=>(
                <tr key={p.id} style={{background: selProperty===p.id?'#f3f8ff':undefined}}>
                  <td style={{cursor:'pointer'}} onClick={()=>{setSelProperty(p.id); setSelCustomer(p.customerId);}}>{p.name}</td><td>{[p.street,p.zip,p.city].filter(Boolean).join(' ')}</td>
                  <td><button className="secondary" onClick={()=>startEditProperty(p)}>Bearbeiten</button></td>
                </tr>
              ))}
            </tbody></table>
          )}
          <div className="row" style={{marginTop:8}}><button className="secondary" disabled={busy||pPage<=1} onClick={()=>{const np=pPage-1; setPPage(np); load(undefined,{pPage:np});}}>Zurück</button><span className="small muted">Seite {pPage}/{pTotalPages}</span><button className="secondary" disabled={busy||pPage>=pTotalPages} onClick={()=>{const np=pPage+1; setPPage(np); load(undefined,{pPage:np});}}>Weiter</button></div>
        </div>
        <div className="card">
          <h3 style={{marginTop:0}}>{pEditing ? 'Objekt bearbeiten' : 'Neues Objekt anlegen'}</h3>
          <form onSubmit={saveProperty} className="form">
            <label>Kunde *<select value={pForm.customerId} onChange={e=>setPForm(f=>({...f,customerId:e.target.value}))} required>
              <option value="">Bitte wählen</option>{customers.map(c=><option key={c.id} value={c.id}>{customerName(c)}</option>)}
            </select></label>
            <label>Objektname *<input value={pForm.name} onChange={e=>setPForm(f=>({...f,name:e.target.value}))} required /></label>
            <label>Straße *<input value={pForm.street} onChange={e=>setPForm(f=>({...f,street:e.target.value}))} required /></label>
            <label>PLZ *<input value={pForm.zip} onChange={e=>setPForm(f=>({...f,zip:e.target.value}))} required /></label>
            <label>Ort *<input value={pForm.city} onChange={e=>setPForm(f=>({...f,city:e.target.value}))} required /></label>
            <label>Zugangshinweise<textarea value={pForm.accessNotes} onChange={e=>setPForm(f=>({...f,accessNotes:e.target.value}))} /></label>
            <div className="row"><button type="submit" disabled={busy}>{busy?'Speichere…':'Speichern'}</button>{pEditing && <button type="button" className="secondary" onClick={()=>{setPEditing(null); setPForm(emptyProperty);}}>Abbrechen</button>}</div>
          </form>
          {pEditing && <p className="small muted">Hinweis: Objekt-Zuordnung zu anderem Kunden wird serverseitig abgelehnt, wenn bereits Referenzen bestehen.</p>}
        </div>

        <div className="card">
          <div className="row" style={{justifyContent:'space-between'}}><h3 style={{margin:0}}>Anlagen {selProperty?`(${selectedProperty?.name||''})`:''}</h3><button className="secondary" onClick={()=>{setAEditing(null); setAForm({...emptyAsset, propertyId: selProperty||''});}}>Neu</button></div>
          <div className="row" style={{margin:'8px 0'}}><input placeholder="Suche Anlage" value={aQDraft} onChange={e=>setAQDraft(e.target.value)} /><button className="secondary" disabled={busy} onClick={()=>{setAQ(aQDraft); setAPage(1); load(undefined,{aq:aQDraft,aPage:1});}}>Suchen</button></div>
          {filteredAssets.length===0 ? <p className="muted">{selProperty ? 'Keine Anlagen für dieses Objekt.' : 'Keine Anlagen vorhanden.'}</p> : (
            <table><thead><tr><th>Typ</th><th>Modell/Serie</th><th></th></tr></thead><tbody>
              {filteredAssets.map(a=>(
                <tr key={a.id} style={{background: selAsset===a.id?'#f3f8ff':undefined}}>
                  <td style={{cursor:'pointer'}} onClick={()=>{setSelAsset(a.id); setSelProperty(a.propertyId);}}>{a.type}</td>
                  <td>{[a.model,a.serialNumber].filter(Boolean).join(' / ')||'—'}</td>
                  <td><button className="secondary" onClick={()=>startEditAsset(a)}>Bearbeiten</button></td>
                </tr>
              ))}
            </tbody></table>
          )}
          <div className="row" style={{marginTop:8}}><button className="secondary" disabled={busy||aPage<=1} onClick={()=>{const np=aPage-1; setAPage(np); load(undefined,{aPage:np});}}>Zurück</button><span className="small muted">Seite {aPage}/{aTotalPages}</span><button className="secondary" disabled={busy||aPage>=aTotalPages} onClick={()=>{const np=aPage+1; setAPage(np); load(undefined,{aPage:np});}}>Weiter</button></div>
        </div>
        <div className="card">
          <h3 style={{marginTop:0}}>{aEditing ? 'Anlage bearbeiten' : 'Neue Anlage anlegen'}</h3>
          <form onSubmit={saveAsset} className="form">
            <label>Objekt *<select value={aForm.propertyId} onChange={e=>setAForm(f=>({...f,propertyId:e.target.value}))} required>
              <option value="">Bitte wählen</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name} ({customerName(p.customer)})</option>)}
            </select></label>
            <label>Typ *<input value={aForm.type} onChange={e=>setAForm(f=>({...f,type:e.target.value}))} required /></label>
            <label>Modell<input value={aForm.model} onChange={e=>setAForm(f=>({...f,model:e.target.value}))} /></label>
            <label>Seriennummer<input value={aForm.serialNumber} onChange={e=>setAForm(f=>({...f,serialNumber:e.target.value}))} /></label>
            <label>Baujahr<input type="number" value={aForm.installationYear} onChange={e=>setAForm(f=>({...f,installationYear:e.target.value}))} /></label>
            <label>Notizen<textarea value={aForm.notes} onChange={e=>setAForm(f=>({...f,notes:e.target.value}))} /></label>
            <div className="row"><button type="submit" disabled={busy}>{busy?'Speichere…':'Speichern'}</button>{aEditing && <button type="button" className="secondary" onClick={()=>{setAEditing(null); setAForm(emptyAsset);}}>Abbrechen</button>}</div>
          </form>
          {aEditing && <p className="small muted">Hinweis: Objekt-Zuordnung wird serverseitig abgelehnt, wenn bereits Referenzen bestehen.</p>}
        </div>
      </div>
    </div>}
  </Page>;
}
