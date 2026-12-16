import { useEffect, useState } from 'react';
async function request(path:string,body?:unknown) {
  const token=sessionStorage.getItem('maas_token');
  const r=await fetch('/api'+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'API-Fehler');return data;
}
export function App() {
  const [signed,setSigned]=useState(!!sessionStorage.getItem('maas_token')),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[device,setDevice]=useState(''),[secret,setSecret]=useState('');
  const [orders,setOrders]=useState<any[]>([]),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[selected,setSelected]=useState(''),[note,setNote]=useState(''),[minutes,setMinutes]=useState(60);
  useEffect(()=>{if(signed)request('/work-orders').then(r=>setOrders(r.items)).catch(e=>setError(e.message));},[signed,refresh]);
  async function run(fn:()=>Promise<void>){try{setError('');await fn();}catch(e){setError((e as Error).message);}}
  return <main style={{fontFamily:'system-ui,Arial',padding:16,maxWidth:720,margin:'auto'}}>
    <h1>MAAS Monteur</h1>{error&&<p role="alert">{error}</p>}
    {!signed?<form onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await request('/auth/login',{email,password,deviceFingerprint:device});sessionStorage.setItem('maas_token',r.token);setPassword('');setSigned(true);});}}>
      <p><label>E-Mail <input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label></p>
      <p><label>Passwort <input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></p>
      <p><label>Gerätekennung <input required minLength={8} value={device} onChange={e=>setDevice(e.target.value)}/></label></p>
      <button>Anmelden</button><details><summary>Gerät registrieren</summary><input type="password" placeholder="Registrierungsschlüssel" value={secret} onChange={e=>setSecret(e.target.value)}/>
      <button type="button" onClick={()=>void run(async()=>{await request('/auth/device/enroll',{enrollSecret:secret,name:'Monteurgerät',deviceType:'mobile',fingerprint:device});setSecret('');setError('Gerät registriert');})}>Registrieren</button></details>
    </form>:<><button onClick={()=>{sessionStorage.removeItem('maas_token');setSigned(false);}}>Abmelden</button>
      <h2>Arbeitsaufträge</h2>{orders.map(o=><section key={o.id} style={{border:'1px solid #ccd',padding:12,margin:'12px 0',borderRadius:8}}>
        <strong>{o.serviceCase?.title}</strong><p>{o.serviceCase?.description}</p><p>{o.status}</p>
        {o.status==='PLANNED'||o.status==='IN_PROGRESS'?<button onClick={()=>void run(async()=>{await request('/work-orders/'+o.id+'/status',{status:o.status==='PLANNED'?'IN_PROGRESS':'DONE'});setRefresh(n=>n+1);})}>{o.status==='PLANNED'?'Starten':'Abschließen'}</button>:null}
        <button onClick={()=>setSelected(selected===o.id?'':o.id)}>Bericht und Zeit</button>
        {selected===o.id&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{await request('/field/orders/'+o.id+'/report',{note,minutes});setNote('');setSelected('');setError('Bericht gespeichert');});}}>
          <textarea required value={note} onChange={e=>setNote(e.target.value)}/><input aria-label="Minuten" type="number" min={1} max={1440} required value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/><button>Speichern</button>
        </form>}
      </section>)}{orders.length===0&&<p>Keine zugewiesenen Aufträge.</p>}</>}
    <p><small>Lokaler Betrieb mit aktiver API-Verbindung.</small></p>
  </main>;
}
