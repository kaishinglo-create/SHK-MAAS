import {useEffect,useState,type FormEvent} from 'react';
type Order={id:string;summary?:string;status:string;serviceCase:{title:string;description:string;customer:{firstName:string;lastName:string;phone?:string};property?:{street:string;city:string};asset?:{model?:string}};appointments:{startAt:string}[]};
async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const token=sessionStorage.getItem('maas-session');
 const res=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Anfrage fehlgeschlagen');return data as T;
}
type Clock={start:number;pausedAt:number|null;pausedMs:number;orderId:string};
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
export function App(){
 const [logged,setLogged]=useState(!!sessionStorage.getItem('maas-session')),[orders,setOrders]=useState<Order[]>([]);
 const [user,setUser]=useState(''),[selected,setSelected]=useState(''),[message,setMessage]=useState(''),[clock,setClock]=useState<Clock|null>(()=>{try{return JSON.parse(sessionStorage.getItem('maas-clock')||'null') as Clock|null;}catch{return null;}});
 async function refresh(){const [a,b]=await Promise.all([api<{items:Order[]}>('/shk/mobile/orders'),api<{user:{sub:string}}>('/me')]);setOrders(a.items);setUser(b.user.sub);}
 useEffect(()=>{if(logged)refresh().catch(e=>{setMessage(e.message);setLogged(false);sessionStorage.removeItem('maas-session');});},[logged]);
 const run=async(fn:()=>Promise<void>)=>{try{setMessage('');await fn();}catch(e){setMessage(e instanceof Error?e.message:'Fehler');}};
 async function login(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);await run(async()=>{const r=await api<{token:string}>('/auth/login','POST',{email:f.get('email'),password:f.get('password'),deviceFingerprint:f.get('fingerprint')});sessionStorage.setItem('maas-session',r.token);setLogged(true);});}
 async function report(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);await run(async()=>{
  await api('/shk/records','POST',{kind:'MATERIAL_REPORT',workOrderId:selected,payload:{date:today(),work:f.get('work'),material:f.get('material'),quantity:Number(f.get('quantity')),unit:f.get('unit'),signer:f.get('signer')}});
  setMessage('Rapport als Entwurf gespeichert.');setSelected('');
 });}
 async function stopClock(){if(!clock)return;await run(async()=>{
  const minutes=Math.max(1,Math.floor(((clock.pausedAt??Date.now())-clock.start-clock.pausedMs)/60000));if(minutes>1440)throw Error('Zeitspanne über 24 Stunden im Büro aufteilen.');const date=new Date(clock.start);const local=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  await api('/shk/records','POST',{kind:'TIME_ENTRY',...(clock.orderId?{workOrderId:clock.orderId}:{}),payload:{employee:user,date:local,minutes,targetMinutes:0}});
  sessionStorage.removeItem('maas-clock');setClock(null);setMessage('Zeit als Entwurf gespeichert. Sollzeit bitte im Büro ergänzen.');
 });}
 function updateClock(next:Clock){sessionStorage.setItem('maas-clock',JSON.stringify(next));setClock(next);}
 function togglePause(){if(!clock)return;const now=Date.now();updateClock(clock.pausedAt?{...clock,pausedAt:null,pausedMs:clock.pausedMs+now-clock.pausedAt}:{...clock,pausedAt:now});}
 const order=orders.find(o=>o.id===selected);
 return <main style={{fontFamily:'system-ui,Arial',maxWidth:760,margin:'auto',padding:16,color:'#173530'}}>
  <style>{'body{background:#f1f5f1;margin:0}button,input,textarea{font:inherit;padding:10px;border:1px solid #bfd0c5;border-radius:8px}button{background:#176c59;color:white;cursor:pointer;margin:4px}label{display:grid;gap:4px;margin:9px 0}.box{background:white;border:1px solid #d5e0d8;border-radius:14px;padding:16px;margin:12px 0}'}</style>
  <h1>MAAS Monteur</h1><p>Lokaler Betriebszugang</p>{message&&<p role="status">{message}</p>}
  {!logged?<form className="box" onSubmit={login}><label>E-Mail<input type="email" name="email" required/></label><label>Passwort<input type="password" name="password" required/></label><label>Freigegebene Gerätekennung<input name="fingerprint" minLength={8} required/></label><button>Anmelden</button></form>:<>
   <button onClick={()=>{sessionStorage.removeItem('maas-session');sessionStorage.removeItem('maas-clock');setClock(null);setLogged(false);setSelected('');setOrders([]);}}>Abmelden</button>
   <section className="box"><h2>Stempeluhr</h2><p>{clock?(clock.pausedAt?'Pause · ':'Läuft · ')+'Beginn '+new Date(clock.start).toLocaleTimeString('de-DE'):'Uhr aus'}</p>
   {!clock?<button onClick={()=>{const now=Date.now();updateClock({start:now,pausedAt:null,pausedMs:0,orderId:selected});}}>Arbeitsbeginn</button>:<><button onClick={togglePause}>{clock.pausedAt?'Fortsetzen':'Pause'}</button><button onClick={stopClock}>Feierabend speichern</button></>}
   <p>Die Uhr läuft im aktuellen Browser-Tab. Ein beim Start ausgewählter Auftrag wird zugeordnet.</p></section>
   <h2>Meine offenen Aufträge</h2>
   {orders.map(o=><section className="box" key={o.id}><h3>{o.serviceCase.title}</h3><p>{o.serviceCase.customer.firstName} {o.serviceCase.customer.lastName}</p>
    <p>{o.serviceCase.property?.street} {o.serviceCase.property?.city}</p><p>{o.status}</p>
    <button onClick={()=>setSelected(o.id)}>Details / Rapport</button></section>)}
   {!orders.length&&<p>Keine zugewiesenen offenen Aufträge.</p>}
   {order&&<section className="box"><h2>{order.serviceCase.title}</h2><p>{order.serviceCase.description}</p><p>{order.serviceCase.asset?.model}</p>
    <button onClick={()=>setSelected('')}>Schließen</button>
    <form onSubmit={report}><label>Ausgeführte Arbeiten<textarea name="work" required/></label><label>Material<input name="material" required/></label><label>Menge<input name="quantity" type="number" step="any" min="0.001" required/></label><label>Einheit<input name="unit" defaultValue="Stück" required/></label><label>Bestätigende Person (optional)<input name="signer"/></label><button>Rapport speichern</button></form>
   </section>}
  </>}
 </main>;
}
