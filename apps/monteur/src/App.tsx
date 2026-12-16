import { useEffect, useRef, useState } from 'react';
import { saveOrders, cachedOrders, clearOrders, enqueue, removeJob, jobs } from './offline';
async function request(path:string,body?:unknown) {
  const token=sessionStorage.getItem('maas_token');
  const r=await fetch('/api'+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.error||'API-Fehler'),{status:r.status});return data;
}
function currentUser():string {
  const token=sessionStorage.getItem('maas_token');
  if(!token)return '';
  try {const claims=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    if(!claims.exp || claims.exp*1000<=Date.now())return '';
    return sessionStorage.getItem('maas_field_user')===claims.sub?claims.sub:'';
  }catch{return '';}
}
export function App() {
  const [user,setUser]=useState(currentUser),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[device,setDevice]=useState(''),[secret,setSecret]=useState('');
  const [orders,setOrders]=useState<any[]>([]),[error,setError]=useState(''),[selected,setSelected]=useState(''),[note,setNote]=useState(''),[minutes,setMinutes]=useState(60);
  const [online,setOnline]=useState(navigator.onLine),[pending,setPending]=useState(0),[tick,setTick]=useState(0);
  const syncing=useRef(false);
  async function sync() {
    if(!user || !navigator.onLine || syncing.current)return;
    syncing.current=true;
    try {
      const me=await request('/me');
      if(me.user.sub!==user)throw new Error('Benutzerwechsel');
      for(const job of await jobs(user)) {
        if(currentUser()!==user)return;
        if(job.error)continue;
        try {
          await request('/field/orders/'+job.orderId+'/report',{clientId:job.id,note:job.note,minutes:job.minutes});
          await removeJob(job.id);
        } catch(e) {
          const err=e as Error & {status?:number};
          if(err.status && err.status>=400 && err.status<500 && err.status!==401 && err.status!==429) await enqueue({...job,error:err.message});
          else throw e;
        }
      }
      if(currentUser()!==user)return;
      const result=await request('/work-orders');
      if(currentUser()!==user)return;
      await saveOrders(user,result.items);setOrders(result.items);
    } catch(e) {
      const err=e as Error & {status?:number};
      if(err.status===401 && currentUser()===user) {
        sessionStorage.removeItem('maas_token');sessionStorage.removeItem('maas_field_user');
        await clearOrders(user);setUser('');setOrders([]);
      }
      setError(err.message);
    }
    finally {syncing.current=false;setPending((await jobs(user)).length);}
  }
  useEffect(()=>{
    const on=()=>{setOnline(true);setTick(n=>n+1);},off=()=>setOnline(false);
    window.addEventListener('online',on);window.addEventListener('offline',off);
    const timer=window.setInterval(()=>{if(navigator.onLine)setTick(n=>n+1);},30000);
    return()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off);clearInterval(timer);};
  },[]);
  useEffect(()=>{
    if(!user)return;
    if(currentUser()!==user) {
      sessionStorage.removeItem('maas_token');sessionStorage.removeItem('maas_field_user');
      void clearOrders(user);setUser('');setOrders([]);return;
    }
    void cachedOrders(user).then(r=>{if(r)setOrders(r as any[]);});
    void jobs(user).then(r=>setPending(r.length));
    if(online)void sync();
  },[user,online,tick]);
  async function run(fn:()=>Promise<void>){try{setError('');await fn();}catch(e){setError((e as Error).message);}}
  async function logout() {
    if((await jobs(user)).length && !confirm('Ungesendete Berichte bleiben auf diesem Gerät gespeichert. Abmelden?'))return;
    sessionStorage.removeItem('maas_token');sessionStorage.removeItem('maas_field_user');await clearOrders(user);setUser('');setOrders([]);setPending(0);
  }
  return <main style={{fontFamily:'system-ui,Arial',padding:16,maxWidth:720,margin:'auto'}}>
    <h1>MAAS Monteur</h1>{error&&<p role="alert">{error}</p>}
    {!user?<form onSubmit={e=>{e.preventDefault();void run(async()=>{const r=await request('/auth/login',{email,password,deviceFingerprint:device});sessionStorage.setItem('maas_token',r.token);sessionStorage.setItem('maas_field_user',r.user.id);setPassword('');setUser(r.user.id);});}}>
      <p><label>E-Mail <input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label></p>
      <p><label>Passwort <input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label></p>
      <p><label>Gerätekennung <input required minLength={8} value={device} onChange={e=>setDevice(e.target.value)}/></label></p>
      <button>Anmelden</button><details><summary>Gerät registrieren</summary><input type="password" placeholder="Registrierungsschlüssel" value={secret} onChange={e=>setSecret(e.target.value)}/>
      <button type="button" onClick={()=>void run(async()=>{await request('/auth/device/enroll',{enrollSecret:secret,name:'Monteurgerät',deviceType:'mobile',fingerprint:device});setSecret('');setError('Gerät registriert');})}>Registrieren</button></details>
    </form>:<><button onClick={()=>void run(logout)}>Abmelden</button>
      <p>{online?'Online':'Offline'} · {pending} ausstehende Berichte</p>
      <button onClick={()=>void run(async()=>{for(const job of await jobs(user))if(job.error)await enqueue({...job,error:undefined});await sync();})} disabled={!online}>Synchronisieren / erneut versuchen</button>
      <h2>Arbeitsaufträge</h2>{orders.map(o=><section key={o.id} style={{border:'1px solid #ccd',padding:12,margin:'12px 0',borderRadius:8}}>
        <strong>{o.serviceCase?.title}</strong><p>{o.serviceCase?.description}</p><p>{o.status}</p>
        {online&&(o.status==='PLANNED'||o.status==='IN_PROGRESS')?<button onClick={()=>void run(async()=>{await request('/work-orders/'+o.id+'/status',{status:o.status==='PLANNED'?'IN_PROGRESS':'DONE'});setTick(n=>n+1);})}>{o.status==='PLANNED'?'Starten':'Abschließen'}</button>:null}
        <button onClick={()=>setSelected(selected===o.id?'':o.id)}>Bericht und Zeit</button>
        {selected===o.id&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{
          await enqueue({id:crypto.randomUUID(),userId:user,orderId:o.id,note,minutes});
          setNote('');setSelected('');setPending((await jobs(user)).length);if(online)await sync();
        });}}>
          <textarea required maxLength={12000} value={note} onChange={e=>setNote(e.target.value)}/><input aria-label="Minuten" type="number" min={1} max={1440} required value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/><button>Bericht speichern</button>
        </form>}
      </section>)}{orders.length===0&&<p>Keine gespeicherten Aufträge verfügbar.</p>}</>}
    <p><small>Aufträge und Berichte werden lokal auf diesem Gerät gespeichert. Nur auf geschützten Geräten verwenden.</small></p>
  </main>;
}
