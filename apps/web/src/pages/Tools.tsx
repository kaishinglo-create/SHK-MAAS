import { useEffect, useState } from 'react';
import { Page } from '../components/Page';
import { api } from '../client';
export function Login({onLogin}:{onLogin:()=>void}) {
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[device,setDevice]=useState(''),[secret,setSecret]=useState(''),[error,setError]=useState('');
  async function login(e:React.FormEvent) {e.preventDefault();try {const r=await api('/auth/login',{email,password,deviceFingerprint:device});sessionStorage.setItem('maas_token',r.token);setPassword('');onLogin();}catch(e){setError((e as Error).message);}}
  async function enroll() {try {await api('/auth/device/enroll',{enrollSecret:secret,name:'Office Browser',deviceType:'desktop',fingerprint:device});setSecret('');setError('Gerät registriert.');}catch(e){setError((e as Error).message);}}
  return <Page title="Anmeldung" subtitle="Lokales MAAS Office"><form className="card form" onSubmit={login}>
    <label>E-Mail<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Passwort<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    <label>Gerätekennung<input required minLength={8} value={device} onChange={e=>setDevice(e.target.value)}/></label>
    <button>Anmelden</button>{error&&<p>{error}</p>}
    <details><summary>Gerät registrieren</summary><label>Registrierungsschlüssel<input type="password" value={secret} onChange={e=>setSecret(e.target.value)}/></label><button type="button" onClick={enroll}>Registrieren</button></details>
  </form></Page>;
}
export function AiTools() {
  const [status,setStatus]=useState<any>(),[prompt,setPrompt]=useState(''),[module,setModule]=useState('service'),[provider,setProvider]=useState('fixture'),[draft,setDraft]=useState(''),[error,setError]=useState('');
  const load=()=>api('/ai/status').then(setStatus).catch(e=>setError(e.message));
  useEffect(()=>{void load();},[]);
  async function submit(e:React.FormEvent) {e.preventDefault();try {setError('');const r=await api('/ai/draft',{module,prompt,provider});setDraft(r.draft);void load();}catch(e){setError((e as Error).message);}}
  return <Page title="KI-Assistent" subtitle="Entwürfe zur menschlichen Prüfung"><div className="card">{status&&`Monatskontingent ${status.used} / ${status.limit} Einheiten`}</div>
    <form className="card form" onSubmit={submit}><label>Bereich<select value={module} onChange={e=>setModule(e.target.value)}>{['service','phone','offer','report'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Modus<select value={provider} onChange={e=>setProvider(e.target.value)}><option value="fixture">Lokale Vorlage</option>{status?.localEnabled&&<option value="local">Lokales Modell</option>}</select></label>
      <label>Auftrag<textarea required maxLength={8000} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label><button>Entwurf erstellen</button>
    </form>{error&&<p className="error">{error}</p>}{draft&&<div className="card"><h3>Entwurf zur Prüfung</h3><pre>{draft}</pre></div>}</Page>;
}
export function ReadView({title,path}:{title:string;path:string}) {
  const [data,setData]=useState<any>(),[error,setError]=useState('');
  useEffect(()=>{let active=true;setData(undefined);setError('');api(path).then(r=>{if(active)setData(r);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[path]);
  return <Page title={title} subtitle="Lokaler API-Stand">{error&&<p className="error">{error}</p>}
    {(data?.items||[]).map((r:any,i:number)=><div className="card" key={r.id||i}><details><summary>{r.displayName||r.name||r.action||r.fromNumber||r.id}</summary><pre>{JSON.stringify(r,null,2)}</pre></details></div>)}
    {data?.items?.length===0&&<div className="card">Keine Einträge.</div>}</Page>;
}
export function Dashboard() {
  const [cards,setCards]=useState<{label:string;value:string}[]>([]);
  useEffect(()=>{const entries=[['Servicefälle','/service-cases'],['Arbeitsaufträge','/work-orders'],['Termine','/appointments'],['Material','/materials']];
    Promise.all(entries.map(async ([label,path])=>{try {const r=await api(path);return {label,value:String(r.items.length)};}catch{return {label,value:'—'};}})).then(setCards);
  },[]);
  return <Page title="Geschäftsführung" subtitle="Lokale Betriebsübersicht"><div className="grid">{cards.map(c=><div className="card" key={c.label}><div className="muted">{c.label}</div><div className="kpi">{c.value}</div></div>)}</div></Page>;
}
export function Administration({type}:{type:'users'|'devices'}) {
  const [rows,setRows]=useState<any[]>([]),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  const [email,setEmail]=useState(''),[name,setName]=useState(''),[password,setPassword]=useState(''),[role,setRole]=useState('BUERO');
  useEffect(()=>{api('/system/'+type).then(r=>setRows(r.items)).catch(e=>setError(e.message));},[type,refresh]);
  async function create(e:React.FormEvent){e.preventDefault();try{await api('/system/users',{email,displayName:name,password,role});setPassword('');setEmail('');setName('');setRefresh(n=>n+1);setError('');}catch(e){setError((e as Error).message);}}
  async function revoke(id:string){if(!confirm('Gerätezugriff widerrufen?'))return;try{await api('/system/devices/'+id+'/revoke',{});setRefresh(n=>n+1);}catch(e){setError((e as Error).message);}}
  return <Page title={type==='users'?'Benutzerverwaltung':'Geräteverwaltung'}>
    {error&&<p className="error">{error}</p>}
    {type==='users'&&<details className="card"><summary>Benutzer anlegen</summary><form className="form" onSubmit={create}>
      <label>Name<input required value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>E-Mail<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
      <label>Passwort<input type="password" minLength={12} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
      <label>Rolle<select value={role} onChange={e=>setRole(e.target.value)}>{['BUERO','DISPOSITION','MONTEUR','BUCHHALTUNG','GESCHAEFTSFUEHRUNG','ADMIN'].map(r=><option key={r}>{r}</option>)}</select></label><button>Anlegen</button>
    </form></details>}
    {rows.map(r=><div className="card" key={r.id}><strong>{r.displayName||r.name}</strong> · {r.status} {r.role?.name||r.email}
      {type==='devices'&&r.status==='ACTIVE'&&<button onClick={()=>void revoke(r.id)}>Widerrufen</button>}</div>)}
  </Page>;
}
export function Phone() {
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[summary,setSummary]=useState(''),[urgency,setUrgency]=useState('NORMAL');
  const [error,setError]=useState(''),[refresh,setRefresh]=useState(0),[calls,setCalls]=useState<any[]>([]);
  useEffect(()=>{api('/voice/calls').then(r=>setCalls(r.items)).catch(e=>setError(e.message));},[refresh]);
  async function save(e:React.FormEvent){e.preventDefault();try{await api('/voice/manual',{fromNumber:from,toNumber:to,summary,urgency});setSummary('');setFrom('');setRefresh(n=>n+1);setError('');}catch(e){setError((e as Error).message);}}
  return <Page title="Telefonprotokolle" subtitle="Manuelle Erfassung ohne Aufzeichnung">
    <details className="card"><summary>Anruf protokollieren</summary><form className="form" onSubmit={save}>
      <label>Rufnummer Anrufer<input required minLength={3} value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>Eigene Rufnummer<input required minLength={3} value={to} onChange={e=>setTo(e.target.value)}/></label>
      <label>Dringlichkeit<select value={urgency} onChange={e=>setUrgency(e.target.value)}>{['NORMAL','HIGH','EMERGENCY'].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Zusammenfassung<textarea required value={summary} onChange={e=>setSummary(e.target.value)}/></label><button>Speichern</button>
    </form></details>
    {error&&<p className="error">{error}</p>}
    {calls.map(c=><div className="card" key={c.id}><strong>{c.fromNumber}</strong> · {new Date(c.startedAt).toLocaleString('de-DE')}<p>{c.summary?.summary||'Keine Zusammenfassung'}</p></div>)}
  </Page>;
}
export function Integrations() {
  const [query,setQuery]=useState(''),[result,setResult]=useState<any>(),[error,setError]=useState('');
  async function lookup(type:'supplier'|'manufacturer'|'live') {try{setError('');const r=await api('/integrations/'+type+'/'+(type==='supplier'?'search?q=':type==='live'?'live/search?q=':'lookup?serial=')+encodeURIComponent(query));setResult(r);}catch(e){setError((e as Error).message);}}
  return <Page title="Großhandel & Hersteller" subtitle="Lokale Testadapter">
    <div className="card form"><label>Artikelbegriff oder Seriennummer<input value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <div><button disabled={!query} onClick={()=>void lookup('supplier')}>Artikel suchen</button><button disabled={!query} onClick={()=>void lookup('manufacturer')}>Anlage suchen</button><button disabled={!query} onClick={()=>void lookup('live')}>Live-Katalog suchen</button></div>
      {error&&<p className="error">{error}</p>}{result&&<pre>{JSON.stringify(result,null,2)}</pre>}
    </div>
  </Page>;
}

export function Ledger() {
  const [entries,setEntries]=useState<any[]>([]),[error,setError]=useState(''),[period,setPeriod]=useState('');
  const load=()=>api('/ledger/journal'+(period?'?period='+encodeURIComponent(period):'')).then(r=>setEntries(r.entries)).catch(e=>setError(e.message));
  useEffect(()=>{void load();},[]);
  async function close(){if(!period||!confirm('Periode dauerhaft schließen?'))return;try{await api('/ledger/periods/close',{period});setError('Periode geschlossen.');void load();}catch(e){setError((e as Error).message);}}
  return <Page title="Buchungsjournal" subtitle="Unveränderliche Buchungen in Cent">
    <div className="card"><input type="month" value={period} onChange={e=>setPeriod(e.target.value)}/><button onClick={()=>void load()}>Anzeigen</button><button onClick={()=>void close()}>Periode schließen</button></div>
    {error&&<p>{error}</p>}{entries.map(e=><div className="card" key={e.id}><strong>{e.memo}</strong> · {e.period}<pre>{JSON.stringify(e.lines,null,2)}</pre></div>)}
  </Page>;
}
