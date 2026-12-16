import { useEffect, useState, type FormEvent } from 'react';
import { Page } from '../components/Page';

type Field={key:string;label:string;type?:string;unit?:string;min?:number;max?:number;initial?:number;optional?:boolean;options?:string[]};
type Calc={id:string;label:string;fields:Field[];unit:string;note:string};
type Kind={label:string;fields:Field[]};
type Catalog={calculators:Calc[];kinds:Record<string,Kind>};
type Row={id:string;kind:string;status:string;revision:number;payload:Record<string,string|number>;customerId?:string;projectId?:string;assetId?:string};
const tokenKey='maas-shk-session';
async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const token=sessionStorage.getItem(tokenKey);
 const response=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Anfrage fehlgeschlagen');return data as T;
}
function values(form:FormData,fields:Field[]){
 const result:Record<string,string|number>={};
 for(const f of fields){const v=String(form.get(f.key)??'');if(!v&&f.optional)continue;result[f.key]=f.type==='number'||f.initial!==undefined?Number(v):v;}return result;
}
function Fields({fields,initial={}}:{fields:Field[];initial?:Record<string,string|number>}){
 return <>{fields.map(f=><label key={f.key} style={{display:'grid',gap:4,marginBottom:10}}>
  {f.label}{f.unit?' ('+f.unit+')':''}
  {f.type==='long'?<textarea name={f.key} defaultValue={String(initial[f.key]??'')} required={!f.optional}/>:
   f.type==='select'?<select name={f.key} defaultValue={String(initial[f.key]??f.options?.[0]??'')}>{f.options?.map(o=><option key={o}>{o}</option>)}</select>:
   <input name={f.key} type={f.type==='number'||f.initial!==undefined?'number':f.type==='date'?'date':'text'} step="any" min={f.min} max={f.max} required={!f.optional} defaultValue={initial[f.key]??f.initial??''}/>}
 </label>)}</>;
}
function downloadCsv(rows:Row[]){
 const safe=(v:unknown)=>{let s=String(v??'');if(/^\s*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const keys=Array.from(new Set(rows.flatMap(r=>Object.keys(r.payload))));
 const csv=[['ID','Typ','Status','Kunde','Projekt',...keys],...rows.map(r=>[r.id,r.kind,r.status,r.customerId,r.projectId,...keys.map(k=>r.payload[k])])].map(r=>r.map(safe).join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='maas-betriebsdaten.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ShkPro(){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[rows,setRows]=useState<Row[]>([]);
 const [tab,setTab]=useState<'tools'|'records'|'assistant'|'extract'>('tools');
 const [calc,setCalc]=useState(''),[kind,setKind]=useState(''),[result,setResult]=useState<{value:number;unit:string;note:string}|null>(null);
 const [message,setMessage]=useState(''),[answer,setAnswer]=useState(''),[editing,setEditing]=useState<Row|null>(null),[printRow,setPrintRow]=useState<Row|null>(null);
 const [alerts,setAlerts]=useState<Array<{id:string;label:string;date:string;overdue:boolean}>>([]);
 const [detail,setDetail]=useState('');
 const [ublRow,setUblRow]=useState<Row|null>(null);
 const [hints,setHints]=useState<{text:string;grossCentsCandidates:number[];serialCandidate:string|null;modelCandidate:string|null}|null>(null);
 const [logged,setLogged]=useState(!!sessionStorage.getItem(tokenKey));
 async function refresh(){
  const c=await api<Catalog>('/shk/catalog');setCatalog(c);setCalc(v=>v||c.calculators[0]?.id||'');setKind(v=>v&&c.kinds[v]?v:Object.keys(c.kinds)[0]||'');
  const r=await api<{items:Row[]}>('/shk/records');setRows(r.items);const a=await api<{items:Array<{id:string;label:string;date:string;overdue:boolean}>}>('/shk/alerts');setAlerts(a.items);
 }
 useEffect(()=>{if(logged)refresh().catch(e=>{setMessage(e.message);setLogged(false);sessionStorage.removeItem(tokenKey);});},[logged]);
 const run=async(fn:()=>Promise<void>)=>{try{setMessage('');await fn();}catch(e){setMessage(e instanceof Error?e.message:'Fehler');}};
 async function login(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);await run(async()=>{
  const r=await api<{token:string}>('/auth/login','POST',{email:f.get('email'),password:f.get('password'),deviceFingerprint:f.get('fingerprint')});
  sessionStorage.setItem(tokenKey,r.token);setLogged(true);
 });}
 const tool=catalog?.calculators.find(c=>c.id===calc),definition=catalog?.kinds[kind];
 async function calculate(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!tool)return;const data=values(new FormData(e.currentTarget),tool.fields);await run(async()=>setResult(await api('/shk/calculate','POST',{id:tool.id,values:data})));}
 async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!definition)return;const form=new FormData(e.currentTarget),payload=values(form,definition.fields);await run(async()=>{
  if(editing)await api('/shk/records/'+editing.id,'PATCH',{revision:editing.revision,payload});
  else await api('/shk/records','POST',{kind,payload,...Object.fromEntries(['customerId','assetId','projectId','workOrderId'].filter(k=>form.get(k)).map(k=>[k,form.get(k)]))});
  setEditing(null);await refresh();setMessage('Datensatz gespeichert.');
 });}
 async function transition(row:Row,action:string){await run(async()=>{await api('/shk/records/'+row.id+'/transition','POST',{revision:row.revision,action});await refresh();setMessage('Status aktualisiert.');});}
 async function exportUbl(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!ublRow)return;const f=new FormData(e.currentTarget);
 const party=(prefix:string)=>Object.fromEntries(['name','street','zip','city','country','email'].map(k=>[k,String(f.get(prefix+k))]));
 await run(async()=>{const seller={...party('s'),vatId:f.get('vatId'),iban:f.get('iban')};const buyer={...party('b'),reference:f.get('reference'),endpointScheme:f.get('scheme')};
 const res=await fetch('/api/shk/records/'+ublRow.id+'/ubl-draft',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+sessionStorage.getItem(tokenKey)},body:JSON.stringify({seller,buyer})});
 if(!res.ok)throw Error('XML-Export fehlgeschlagen: '+res.status);
 const url=URL.createObjectURL(new Blob([await res.text()],{type:'application/xml'}));const a=document.createElement('a');a.href=url;a.download='ubl-entwurf-'+ublRow.id+'.xml';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setUblRow(null);setMessage('XML-Entwurf erstellt. Vor Verwendung mit KoSIT validieren.');
 });}
 async function extract(e:FormEvent<HTMLFormElement>){e.preventDefault();const file=new FormData(e.currentTarget).get('file');if(!(file instanceof File)||!file.size)return;
 await run(async()=>{if(file.size>3000000)throw Error('Datei ist größer als 3 MB');
 const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
 setHints(await api('/shk/extract','POST',{format:file.type==='application/pdf'?'pdf':'image',base64:data}));
 });}
 async function ask(e:FormEvent<HTMLFormElement>){e.preventDefault();const q=String(new FormData(e.currentTarget).get('question'));await run(async()=>{const r=await api<{answer:string}>('/shk/assistant','POST',{question:q});setAnswer(r.answer);});}
 if(!logged)return <Page title="SHK-Fachzentrum" subtitle="Anmeldung mit einem bereits freigegebenen Gerät">
  {message&&<p role="status">{message}</p>}
  <form className="card" onSubmit={login}>
   <p><label>E-Mail <input name="email" type="email" required/></label></p>
   <p><label>Passwort <input name="password" type="password" required/></label></p>
   <p><label>Gerätekennung <input name="fingerprint" required minLength={8}/></label></p><button>Anmelden</button>
  </form>
 </Page>;
 return <Page title="SHK-Fachzentrum" subtitle="Lokale Fachrechner und Betriebsführung">
  <div className="card">
   <button onClick={()=>setTab('tools')}>Fachrechner</button>{' '}
   <button onClick={()=>setTab('records')}>Betriebsdaten</button>{' '}
   <button onClick={()=>setTab('assistant')}>Fachhilfe</button>{' '}
   <button onClick={()=>setTab('extract')}>Beleg / Typenschild</button>{' '}
   <button onClick={()=>{sessionStorage.removeItem(tokenKey);setLogged(false);setCatalog(null);setRows([]);setMessage('');}}>Abmelden</button>
  </div>
  {message&&<p role="status">{message}</p>}
  {detail&&<pre style={{whiteSpace:'pre-wrap'}}>{detail}</pre>}
  {tab==='tools'&&tool&&<div className="card">
   <label>Rechner <select value={calc} onChange={e=>{setCalc(e.target.value);setResult(null);}}>{catalog?.calculators.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
   <form key={tool.id} onSubmit={calculate} style={{marginTop:16}}><Fields fields={tool.fields}/><button>Berechnen</button></form>
   {result&&<div><h2>{result.value.toLocaleString('de-DE')} {result.unit}</h2><p>{result.note}</p><button onClick={()=>window.print()}>Drucken / PDF</button></div>}
  </div>}
  {tab==='records'&&alerts.length>0&&<div className="card"><h2>Fälligkeiten und Hinweise</h2>{alerts.map((a,i)=><p key={a.id+i}>{a.date} · {a.label}{a.overdue?' · Überfällig':''}</p>)}</div>}
  {tab==='records'&&definition&&<div className="card">
   <label>Bereich <select value={kind} onChange={e=>{setKind(e.target.value);setEditing(null);}}>{Object.entries(catalog?.kinds??{}).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}</select></label>
   <h2>{editing?'Entwurf bearbeiten':'Neuer Datensatz'}</h2>
   <form key={kind+':'+(editing?.id??'new')} onSubmit={save}>
    <Fields fields={definition.fields} initial={editing?.payload}/>
    {!editing&&['customerId','assetId','projectId','workOrderId'].map((k,i)=><p key={k}><label>{['Kunden-ID (optional)','Anlagen-ID (optional)','Projekt-ID (optional)','Auftrags-ID (optional)'][i]} <input name={k} placeholder="UUID"/></label></p>)}
    <button>Entwurf speichern</button>{editing&&<button type="button" onClick={()=>setEditing(null)}>Abbrechen</button>}
   </form>
   <h2>Datensätze</h2><button onClick={()=>downloadCsv(rows.filter(r=>r.kind===kind))}>CSV exportieren</button>
   {rows.filter(r=>r.kind===kind).map(r=><div className="card" key={r.id}>
    <strong>{String(r.payload.title??r.payload.name??r.payload.date??r.kind)} · {r.status}</strong>
    <dl>{Object.entries(r.payload).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>
    <small>{r.id}</small><p>
    {r.status==='DRAFT'&&<><button onClick={()=>setEditing(r)}>Bearbeiten</button>{' '}<button onClick={()=>transition(r,'APPROVE')}>Freigeben</button>{' '}<button onClick={()=>transition(r,'CANCEL')}>Stornieren</button>{' '}</>}
    {r.kind==='PROJECT'&&<button onClick={()=>run(async()=>{const v=await api('/shk/projects/'+r.id+'/costs');setDetail(JSON.stringify(v,null,2));})}>Nachkalkulation</button>}{' '}
    {r.kind==='INVOICE'&&r.status==='APPROVED'&&<button onClick={()=>run(async()=>{const v=await api<{text:string}>('/shk/records/'+r.id+'/reminder');setDetail(v.text);})}>Zahlungserinnerung entwerfen</button>}{' '}
    {r.kind==='INVOICE'&&['APPROVED','PAID'].includes(r.status)&&<button onClick={()=>setUblRow(r)}>UBL-Entwurf</button>}{' '}
    {r.kind==='INVOICE'&&r.status==='APPROVED'&&<button onClick={()=>transition(r,'PAY')}>Zahlung vermerken</button>}{' '}
    <button onClick={()=>{setPrintRow(r);setTimeout(()=>window.print(),50);}}>Drucken</button></p>
   </div>)}
  </div>}
  {ublRow&&<div className="card"><h2>UBL-Entwurf erstellen</h2><p>Angaben vollständig prüfen. Der Export ist noch nicht normvalidiert.</p>
   <form onSubmit={exportUbl}>{[['s','Rechnungssteller'],['b','Empfänger']].map(([prefix,label])=><fieldset key={prefix}><legend>{label}</legend>
    {['name','street','zip','city','country','email'].map((k,i)=><p key={k}><label>{['Name','Straße','PLZ','Ort','Ländercode','E-Mail'][i]} <input name={prefix+k} required defaultValue={k==='country'?'DE':''}/></label></p>)}</fieldset>)}
    <p><label>USt-ID <input name="vatId" required/></label></p><p><label>IBAN ohne Leerzeichen <input name="iban" required/></label></p>
    <p><label>Käuferreferenz <input name="reference" required/></label></p><p><label>Empfängerkennung <select name="scheme"><option value="0204">Leitweg-ID</option><option value="EM">E-Mail</option></select></label></p>
    <button>XML speichern</button> <button type="button" onClick={()=>setUblRow(null)}>Abbrechen</button>
   </form></div>}
  {tab==='extract'&&<div className="card"><h2>Lokale Texterkennung</h2><p>Foto oder PDF wird zur lokalen API übertragen. Die Erkennung muss serverseitig aktiviert sein. Ergebnisse vor Übernahme prüfen.</p>
   <form onSubmit={extract}><input name="file" type="file" accept="image/png,image/jpeg,application/pdf" required/><button>Text auslesen</button></form>
   {hints&&<><p>Brutto-Kandidaten in Cent: {hints.grossCentsCandidates.join(', ')||'–'}</p><p>Modell: {hints.modelCandidate||'–'} · Seriennummer: {hints.serialCandidate||'–'}</p><pre style={{whiteSpace:'pre-wrap'}}>{hints.text}</pre></>}
  </div>}
  {tab==='assistant'&&<div className="card"><form onSubmit={ask}><label>Frage <input name="question" required maxLength={1000}/></label><button>Fragen</button></form><p>{answer}</p></div>}
  {printRow&&<section className="shk-print"><h1>{catalog?.kinds[printRow.kind]?.label}</h1><p>{printRow.id} · {printRow.status}</p>{Object.entries(printRow.payload).map(([k,v])=><p key={k}>{k}: {String(v)}</p>)}</section>}
  <style>{'.shk-print{display:none}@media print{.sidebar,.main>div:not(:has(.shk-print)){display:none}.shk-print{display:block}.main{margin:0}}'}</style>
 </Page>;
}
