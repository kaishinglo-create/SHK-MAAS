export const uid=()=>globalThis.crypto.randomUUID();
export const day=(date=new Date())=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
export const statuses=['Geplant','In Arbeit','Abgeschlossen'];
export function seed(){
 const today=day();
 return {version:1,profile:{name:'Alex Weber',company:'Musterbetrieb Haustechnik'},customers:[
 {id:'c1',name:'Familie Bauer',address:'Gartenstraße 12, 61184 Karben',phone:'',email:''},
 {id:'c2',name:'Bürohaus Mitte',address:'Hauptstraße 24, 61184 Karben',phone:'',email:''},
 {id:'c3',name:'Hausverwaltung West',address:'Parkweg 8, 61184 Karben',phone:'',email:''}],
 orders:[
 {id:'A-1001',title:'Heizungswartung',customerId:'c1',date:today,time:'08:30',status:'Geplant',notes:'Wartung der Gasheizung nach Terminabsprache.',photos:[]},
 {id:'A-1002',title:'Thermostat prüfen',customerId:'c2',date:today,time:'11:00',status:'Geplant',notes:'Heizkörper im Erdgeschoss prüfen.',photos:[]},
 {id:'A-1003',title:'Dichtheitsprüfung',customerId:'c3',date:today,time:'14:30',status:'Geplant',notes:'Anlage im Keller.',photos:[]}],
 projects:[{id:'p1',name:'Badsanierung',customerId:'c3',defects:[]}],
 tasks:[{id:'t1',title:'Ersatzteile für Wartung prüfen',done:false}],
 times:[], clock:null, vacations:[], outbox:[], audit:[], documents:[{id:'d1',name:'Wartungscheckliste',text:'Sichtprüfung durchführen, Messwerte dokumentieren, Kunden informieren.'}],
 catalog:[{id:'k1',name:'Thermostatkopf',sku:'TH-001',unit:'Stück'}]};
}
export function log(state,action,entity){
 const entry={id:uid(),at:new Date().toISOString(),action,entity};
 state.audit.unshift(entry); state.outbox.push({...entry,status:'Lokal gespeichert'});
}
export function clockAction(state,action,now=new Date()){
 const c=state.clock;
 if(action==='start' && !c) state.clock={start:now.toISOString(),pausedAt:null,pauseMs:0};
 else if(action==='pause' && c && !c.pausedAt) c.pausedAt=now.toISOString();
 else if(action==='resume' && c?.pausedAt){c.pauseMs+=Math.max(0,+now-+new Date(c.pausedAt));c.pausedAt=null;}
 else if(action==='stop' && c){const ms=Math.max(0,+(c.pausedAt?new Date(c.pausedAt):now)-+new Date(c.start)-c.pauseMs);state.times.push({id:uid(),date:day(new Date(c.start)),minutes:Math.floor(ms/60000),note:'Stempeluhr'});state.clock=null;}
 else throw Error('Ungültiger Stempelvorgang');
 log(state,'Stempeluhr: '+action,'Zeit');
}
export function validBackup(s){
 return s && s.version===1 && typeof s.profile?.name==='string' && ['customers','orders','projects','tasks','times','vacations','outbox','audit','documents','catalog'].every(k=>Array.isArray(s[k])) && s.orders.every(o=>typeof o.id==='string' && typeof o.title==='string' && statuses.includes(o.status) && Array.isArray(o.photos));
}
export function answer(state,question){
 const q=question.toLowerCase();
 const found=state.orders.filter(o=>q.includes(o.id.toLowerCase()) || q.includes(o.title.toLowerCase()) || (state.customers.find(c=>c.id===o.customerId)?.name && q.includes(state.customers.find(c=>c.id===o.customerId).name.toLowerCase())));
 const list=found.length?found:state.orders.filter(o=>o.date===day());
 if(/heute|auftrag|termin|morgen|wartung|prüf|prüfung/.test(q)||found.length){
  const items=q.includes('morgen')&&!found.length?state.orders.filter(o=>{const d=new Date();d.setDate(d.getDate()+1);return o.date===day(d)}):list;
  return items.length?items.map(o=>o.id+' · '+o.title+' · '+o.date+' '+o.time+' · '+o.status).join('\n'):'Für diesen Tag sind keine Aufträge eingetragen.';
 }
 if(/zeit|stempel|pause/.test(q)) return 'Stempeluhr: '+(!state.clock?'Aus':state.clock.pausedAt?'Pause':'Läuft')+'. Erfasste Minuten insgesamt: '+state.times.reduce((a,t)=>a+Number(t.minutes||0),0)+'.';
 if(/kunde|kunden/.test(q)) return state.customers.map(c=>c.name+' · '+c.address).join('\n')||'Keine Kunden vorhanden.';
 return 'Ich kann lokale Aufträge, Termine, Kunden und Zeiten nachschlagen. Frage etwa „Welche Termine habe ich heute?“';
}
