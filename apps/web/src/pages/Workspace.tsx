import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { api } from '../client';

type Field={name:string; label:string; type?:'number'|'date'|'lines'|'address'|'ref'|'select'|'long'; ref?:string; options?:string[]; optional?:boolean};
const f=(name:string,label:string,type?:Field['type'],extra:Partial<Field>={}):Field=>({name,label,type,...extra});
const ref=(name:string,label:string,path:string,optional=false)=>f(name,label,'ref',{ref:path,optional});
const title=f('title','Bezeichnung');
const note=f('note','Notiz','long',{optional:true});
const lines=f('lines','Positionen','lines');
const customer=ref('customerId','Kunde','/customers');
const address=f('address','Adresse','address');
const date=(name:string,label:string)=>f(name,label,'date');
const select=(name:string,label:string,options:string[])=>f(name,label,'select',{options,optional:true});
const commercial=[title,customer,lines,f('vatPercent','Umsatzsteuer in % (Standard 19)','number',{optional:true}),note];
const native:Record<string,{label:string; fields:Field[]}>={
  '/customers':{label:'Kunden',fields:[f('firstName','Vorname'),f('lastName','Nachname'),f('companyName','Firma',undefined,{optional:true}),f('email','E-Mail',undefined,{optional:true}),f('phone','Telefon',undefined,{optional:true}),{...address,optional:true},f('notes','Notizen','long',{optional:true})]},
  '/properties':{label:'Objekte',fields:[customer,f('name','Name'),address]},
  '/assets':{label:'Anlagen',fields:[ref('propertyId','Objekt','/properties'),f('type','Anlagentyp'),f('model','Modell',undefined,{optional:true}),f('serialNumber','Seriennummer',undefined,{optional:true}),ref('manufacturerId','Hersteller','/manufacturers',true)]},
  '/service-cases':{label:'Servicefälle',fields:[customer,ref('propertyId','Objekt','/properties',true),ref('assetId','Anlage','/assets',true),title,f('description','Beschreibung','long'),select('priority','Priorität',['LOW','NORMAL','HIGH','EMERGENCY']),select('source','Quelle',['MANUAL','PHONE','EMAIL','WHATSAPP','PORTAL'])]},
  '/work-orders':{label:'Arbeitsaufträge',fields:[ref('serviceCaseId','Servicefall','/service-cases'),f('summary','Arbeitsbeschreibung','long',{optional:true})]},
  '/appointments':{label:'Termine',fields:[ref('workOrderId','Arbeitsauftrag','/work-orders'),date('startAt','Beginn'),date('endAt','Ende'),f('notes','Notizen','long',{optional:true})]},
  '/materials':{label:'Materialstamm',fields:[f('sku','Artikelnummer'),f('name','Name'),f('unit','Einheit'),ref('supplierId','Lieferant','/suppliers',true),ref('manufacturerId','Hersteller','/manufacturers',true),f('purchasePriceCents','Einkauf in Cent','number',{optional:true}),f('salePriceCents','Verkauf in Cent','number',{optional:true})]},
  '/suppliers':{label:'Großhändler',fields:[f('name','Name'),f('email','E-Mail',undefined,{optional:true}),f('phone','Telefon',undefined,{optional:true}),f('website','Website',undefined,{optional:true})]},
  '/manufacturers':{label:'Hersteller',fields:[f('name','Name'),f('website','Website',undefined,{optional:true}),f('supportPhone','Supporttelefon',undefined,{optional:true})]}
};
const erp:Record<string,{label:string; fields:Field[]}>={
  offers:{label:'Angebote',fields:commercial},orders:{label:'Aufträge',fields:commercial},invoices:{label:'Rechnungen',fields:[...commercial,f('serviceDate','Leistungsdatum (JJJJ-MM-TT)',undefined,{optional:true}),f('dueDate','Fällig am (JJJJ-MM-TT)',undefined,{optional:true}),f('buyerReference','Käuferreferenz / Leitweg-ID',undefined,{optional:true})]},
  purchases:{label:'Bestellungen',fields:[title,ref('supplierId','Lieferant','/suppliers'),lines]},
  stock:{label:'Lagerplätze',fields:[title,ref('materialId','Material','/materials'),f('quantity','Menge','number'),f('location','Lagerort')]},
  maintenance:{label:'Wartungspläne',fields:[title,ref('assetId','Anlage','/assets'),date('dueAt','Fällig am'),f('intervalDays','Intervall in Tagen','number')]},
  time:{label:'Zeiten',fields:[title,ref('workOrderId','Arbeitsauftrag','/work-orders'),f('minutes','Minuten','number'),date('date','Datum')]},
  reports:{label:'Montageberichte',fields:[title,ref('workOrderId','Arbeitsauftrag','/work-orders'),f('note','Bericht','long')]},
  tasks:{label:'Aufgaben',fields:[title,date('dueAt','Fällig am'),note]},
  documents:{label:'Dokumentnachweise',fields:[title,f('reference','Referenz / Ablagepfad'),note]},
  rates:{label:'Preislisten',fields:[title,f('unit','Einheit'),f('unitCents','Preis in Cent','number')]}
};
function display(row:any) { return row.title||row.name||row.companyName||[row.firstName,row.lastName].filter(Boolean).join(' ')||row.number||row.id; }
const initialLine=()=>({description:'',quantity:1,unitCents:0});
function Form({fields,onSave,initial={}}:{fields:Field[];onSave:(v:any)=>Promise<void>;initial?:any}) {
  const [values,setValues]=useState<any>(initial);
  const [options,setOptions]=useState<Record<string,any[]>>({});
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    for(const field of fields.filter(x=>x.type==='ref')) {
      api(field.ref!).then(r=>setOptions(o=>({...o,[field.name]:r.items||[]}))).catch(()=>{});
    }
  },[fields]);
  const set=(name:string,value:any)=>setValues((v:any)=>({...v,[name]:value}));
  async function submit(e:React.FormEvent) {
    e.preventDefault();setError('');setBusy(true);
    try {
      const out:any={};
      for(const field of fields) {
        const v=values[field.name];
        if(v===undefined || v==='') { if(field.optional) continue; throw new Error(field.label+' fehlt'); }
        out[field.name]=field.type==='number'?Number(v):field.type==='date'?new Date(v).toISOString():v;
      }
      await onSave(out);setValues({});
    } catch(e) {setError(String((e as Error).message));} finally {setBusy(false);}
  }
  return <form className="card form" onSubmit={submit}>
    {fields.map(field=><div key={field.name} className="field">
      <label>{field.label}{field.optional?' (optional)':''}</label>
      {field.type==='ref'||field.type==='select'?
        <select value={values[field.name]||''} required={!field.optional} onChange={e=>set(field.name,e.target.value)}>
          <option value="">Bitte wählen</option>
          {field.type==='ref'?(options[field.name]||[]).map(r=><option key={r.id} value={r.id}>{display(r)} · {r.id.slice(0,8)}</option>):field.options?.map(o=><option key={o}>{o}</option>)}
        </select>
      :field.type==='address'?<div className="inline">{['street','zip','city','country'].map((k,i)=><input key={k} placeholder={['Straße','PLZ','Ort','Land'][i]} required={!field.optional&&i<3} value={values[field.name]?.[k]||''} onChange={e=>set(field.name,{...values[field.name],[k]:e.target.value})}/>)}</div>
      :field.type==='lines'?<div>{(values[field.name]||[initialLine()]).map((l:any,i:number)=><div className="inline" key={i}>
        {['description','quantity','unitCents'].map((k,j)=><input key={k} aria-label={['Beschreibung','Menge','Einzelpreis Cent'][j]} placeholder={['Beschreibung','Menge','Einzelpreis Cent'][j]} type={j?'number':'text'} min={j===1?1:0} required value={l[k]??''} onChange={e=>{const a=[...(values[field.name]||[initialLine()])];a[i]={...l,[k]:j?Number(e.target.value):e.target.value};set(field.name,a);}}/>)}
        <button type="button" onClick={()=>set(field.name,(values[field.name]||[initialLine()]).filter((_:any,j:number)=>i!==j))}>−</button>
      </div>)}<button type="button" onClick={()=>set(field.name,[...(values[field.name]||[initialLine()]),initialLine()])}>Position hinzufügen</button></div>
      :field.type==='long'?<textarea value={values[field.name]||''} required={!field.optional} onChange={e=>set(field.name,e.target.value)}/>
      :<input type={field.type==='number'?'number':field.type==='date'?'datetime-local':'text'} min={field.type==='number'?0:undefined} value={values[field.name]??''} required={!field.optional} onChange={e=>set(field.name,e.target.value)}/>}
    </div>)}
    {error&&<p className="error">{error}</p>}
    <button disabled={busy}>Speichern</button>
  </form>;
}
export function Workspace({section}:{section:'native'|'erp'}) {
  const entries=section==='native'?native:erp;
  const keys=Object.keys(entries);
  const [selected,setSelected]=useState(keys[0]);
  const [rows,setRows]=useState<any[]>([]);
  const [error,setError]=useState('');
  const [edit,setEdit]=useState<any>(null);
  const [refresh,setRefresh]=useState(0);
  const path=section==='native'?selected:'/erp/records/'+selected;
  useEffect(()=>{let active=true;setRows([]);setError('');setEdit(null);api(path).then(r=>{if(active)setRows(r.items||[]);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[path,refresh]);
  async function action(row:any,act:string) {
    const extra:any={};
    if(act==='pay') {const v=prompt('Zahlungsbetrag in Cent');if(!v)return;extra.amountCents=Number(v);}
    if(act==='move') {const v=prompt('Bestandsänderung (positiv oder negativ)');if(!v)return;extra.delta=Number(v);extra.reason=prompt('Grund der Änderung');if(!extra.reason)return;}
    if(['reject','reverse','reverse_payment'].includes(act)) {extra.reason=prompt('Grund der Ablehnung');if(!extra.reason)return;}
    try {
      if(act==='supplier') {await api('/integrations/supplier/live/orders/'+row.id+'/submit',{});setRefresh(n=>n+1);return;}
      if(act==='reconcile') {
        const outcome=prompt('Ergebnis: accepted oder not_received');if(!outcome)return;
        const reference=prompt('Lieferantenreferenz / Prüfbeleg');const reason=prompt('Begründung');if(!reference||!reason)return;
        await api('/integrations/supplier/live/orders/'+row.id+'/reconcile',{outcome,reference,reason});setRefresh(n=>n+1);return;
      }
      await api(path+'/'+row.id+'/action',{action:act,version:row.version,...extra});setRefresh(n=>n+1);} catch(e){setError((e as Error).message);}
  }
  const actionLabels:Record<string,string>={submit:'Einreichen',approve:'Freigeben',reject:'Zurückweisen',convert:'Weiterführen',pay:'Zahlung erfassen',receive:'Wareneingang',move:'Bestand ändern',complete:'Abschließen',cancel:'Stornieren',due:'Wartung fällig',post:'Buchen',reverse:'Rechnung gegenbuchen',reverse_payment:'Letzte Zahlung gegenbuchen',supplier:'An Lieferanten senden',reconcile:'Lieferstatus klären'};
  function actions(r:any) {
    if(r.status==='DRAFT')return ['submit','cancel'];
    if(r.status==='PENDING')return ['approve','reject','cancel'];
    if(r.status==='APPROVED')return selected==='purchases'?['supplier','receive']:selected==='invoices'?['post']:selected==='time'||selected==='reports'?['complete']:['convert'];
    if(r.status==='POSTED')return ['pay','reverse'];
    if(r.status==='PART_PAID')return ['pay','reverse_payment'];
    if(r.status==='PAID')return ['reverse_payment'];
    if(r.status==='SUBMITTED')return ['receive'];
    if(r.status==='SUBMISSION_UNKNOWN'||r.status==='SUBMITTING')return ['reconcile'];
    if(r.status==='ACTIVE')return selected==='stock'?['move']:selected==='maintenance'?['due','cancel']:selected==='tasks'?['complete','cancel']:['cancel'];
    return [];
  }
  async function downloadXml(row:any) {
    try {
      const token=sessionStorage.getItem('maas_token');
      const r=await fetch((import.meta.env.VITE_API_URL||'/api')+'/einvoices/'+row.id+'/xml',{headers:{Authorization:'Bearer '+token}});
      if(!r.ok)throw new Error((await r.json()).error||'Download fehlgeschlagen');
      const url=URL.createObjectURL(await r.blob()),a=document.createElement('a');a.href=url;a.download='invoice-'+row.id+'.xml';a.click();URL.revokeObjectURL(url);
    }catch(e){setError((e as Error).message);}
  }
  async function nativeAction(row:any,act:string) {
    try {
      if(act==='assign') {
        const tech=await api('/dispatch/technicians');
        const userId=prompt('Techniker-ID\n'+tech.items.map((t:any)=>t.displayName+' '+t.id).join('\n'));
        if(!userId)return;
        await api('/work-orders/'+row.id+'/assign',{userId});
      } else if(act==='confirm') await api('/appointments/'+row.id+'/confirm',{});
      else if(act==='workflow') await api('/workflows/service-case/'+row.id+'/start',{});
      setRefresh(n=>n+1);
    } catch(e){setError((e as Error).message);}
  }
  return <Page title={section==='native'?'Betriebsdaten':'ERP-Verwaltung'} subtitle="Lokale Datenbank · Änderungen werden protokolliert">
    <div className="tabs">{keys.map(k=><button key={k} className={selected===k?'chosen':''} onClick={()=>setSelected(k)}>{entries[k].label}</button>)}</div>
    <h2>{entries[selected].label}</h2>
    {error&&<p className="error">{error}</p>}
    <details key={path} className="card"><summary>Neuen Eintrag anlegen</summary>
      <Form fields={entries[selected].fields} onSave={async data=>{await api(path,data);setRefresh(n=>n+1);}}/>
    </details>
    {edit&&<div className="card"><h3>Entwurf bearbeiten</h3><Form key={edit.id} fields={entries[selected].fields} initial={edit.data} onSave={async data=>{await api(path+'/'+edit.id+'/edit',{version:edit.version,data});setEdit(null);setRefresh(n=>n+1);}}/><button onClick={()=>setEdit(null)}>Schließen</button></div>}
    <div className="card tablewrap"><table><thead><tr><th>Eintrag</th><th>Status</th><th>Aktionen</th></tr></thead><tbody>
      {rows.map(r=><tr key={r.id}><td><strong>{r.number||display(r)}</strong><details><summary>Details</summary><pre>{JSON.stringify(r.data||r,null,2)}</pre></details></td><td>{r.status||'—'}</td>
        <td>{section==='erp'&&selected==='invoices'&&['POSTED','PART_PAID','PAID'].includes(r.status)&&<button onClick={()=>void downloadXml(r)}>XRechnung XML</button>}{section==='native'&&selected==='/work-orders'&&r.status==='PLANNED'&&<button onClick={()=>nativeAction(r,'assign')}>Zuweisen</button>}
        {section==='native'&&selected==='/appointments'&&r.status==='PROPOSED'&&<button onClick={()=>nativeAction(r,'confirm')}>Bestätigen</button>}
        {section==='native'&&selected==='/service-cases'&&<button onClick={()=>nativeAction(r,'workflow')}>Workflow starten</button>}
        {section==='erp'&&['DRAFT','ACTIVE'].includes(r.status)&&selected!=='stock'&&<button onClick={()=>setEdit(r)}>Bearbeiten</button>}
        {section==='erp'&&actions(r).map(a=><button key={a} onClick={()=>action(r,a)}>{actionLabels[a]}</button>)}</td></tr>)}
      {!rows.length&&<tr><td colSpan={3}>Keine Einträge verfügbar.</td></tr>}
    </tbody></table></div>
  </Page>;
}
