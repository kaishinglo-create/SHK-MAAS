import {uid,day,seed,log,clockAction,statuses,validBackup,answer} from './core.js';
const $=s=>document.querySelector(s), app=$('#app'), modal=$('#modal');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 home:'M3 10l9-7 9 7v11h-6v-7H9v7H3z',calendar:'M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16',
 jobs:'M5 5h14v16H5z M9 3h6v4H9z M8 12h8 M8 16h6', clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l4 2',
 users:'M8 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M2 21v-2a6 6 0 0 1 12 0v2 M16 5a4 4 0 0 1 0 8 M17 15a5 5 0 0 1 5 5v1',
 project:'M3 7h7l2 3h9v10H3z M3 7V4h7l2 3h8v3', tasks:'M4 6l2 2 4-4 M12 6h8 M4 14l2 2 4-4 M12 14h8 M12 20h8',
 file:'M6 3h8l5 5v13H6z M14 3v6h5 M9 13h7 M9 17h7', chat:'M3 4h18v13H9l-5 4v-4H3z M7 9h10 M7 12h7',
 settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2'};
const icon=k=>'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+(paths[k]||paths.file)+'"/></svg>';
const nav=[['home','Heute'],['calendar','Kalender'],['jobs','Aufträge'],['clock','Zeiten'],['users','Kunden'],['project','Projekte'],['tasks','Aufgaben'],['file','Dokumente'],['chat','Assistent'],['settings','Einstellungen']];
let state, page='home', selected=null, db, saveQueue=Promise.resolve(), chat=[];
const openDB=()=>new Promise((resolve,reject)=>{const r=indexedDB.open('werkfeld',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const load=()=>new Promise((resolve,reject)=>{const t=db.transaction('data','readonly').objectStore('data').get('state');t.onsuccess=()=>resolve(t.result);t.onerror=()=>reject(t.error);});
function persist(){
 const snapshot=structuredClone(state);
 saveQueue=saveQueue.catch(()=>{}).then(()=>new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(snapshot,'state');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);}));
 saveQueue.catch(()=>toast('Speichern fehlgeschlagen. Bitte Backup erstellen.'));
 return saveQueue;
}
function toast(msg){const t=$('#toast');t.textContent=msg;t.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.style.display='none',3000);}
const customer=id=>state.customers.find(c=>c.id===id)||{name:'Unbekannter Kunde',address:''};
const fmtDate=d=>d?new Date(d+'T12:00:00').toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'}):'–';
const btn=(label,action,id='',primary=false)=>'<button class="btn '+(primary?'primary':'')+'" data-action="'+action+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const tag=s=>'<span class="tag '+(s==='In Arbeit'?'work':s==='Abgeschlossen'?'done':'')+'">'+esc(s)+'</span>';
const empty=s=>'<div class="empty">'+esc(s)+'</div>';
function navHTML(){return nav.map(([k,n])=>'<button data-nav="'+k+'" class="'+(page===k?'active':'')+'">'+icon(k)+esc(n)+'</button>').join('');}
function orderRow(o){return '<div class="card order"><div class="time">'+esc(o.time||'–')+'</div><div><h3>'+esc(o.title)+'</h3><div class="muted subtle">'+esc(customer(o.customerId).name)+' · '+esc(o.id)+'</div></div>'+btn('Öffnen','order',o.id)+'</div>';}
function heading(k,title,sub,action=''){return '<div class="eyebrow">'+esc(k)+'</div><div class="row"><h1>'+esc(title)+'</h1>'+action+'</div><div class="muted">'+esc(sub)+'</div>';}
function clockButtons(){return !state.clock?btn('Arbeitsbeginn','clock-start','',true):state.clock.pausedAt?btn('Fortsetzen','clock-resume','',true)+btn('Feierabend','clock-stop'):btn('Pause','clock-pause')+btn('Feierabend','clock-stop','',true);}
function home(){
 const today=state.orders.filter(o=>o.date===day()).sort((a,b)=>a.time.localeCompare(b.time));
 const minutes=state.times.filter(t=>t.date===day()).reduce((a,t)=>a+Number(t.minutes),0);
 return heading('Einsatzübersicht','Guten Tag, '+state.profile.name.split(' ')[0],new Date().toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long'}))+
 '<section class="hero"><div class="eyebrow">Stempeluhr</div><h2>'+(!state.clock?'Arbeitszeit erfassen':state.clock.pausedAt?'Pause aktiv':'Arbeitszeit läuft')+'</h2><p class="muted">'+(state.clock?'Beginn '+esc(new Date(state.clock.start).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})):'Bereit für deinen nächsten Einsatz.')+'</p><div class="actions">'+clockButtons()+'</div></section>'+
 '<div class="stats">'+[['calendar',today.length,'Termine heute'],['jobs',state.orders.filter(o=>o.status!=='Abgeschlossen').length,'Offene Aufträge'],['clock',Math.floor(minutes/60)+' h '+minutes%60+' m','Erfasst heute'],['tasks',state.tasks.filter(t=>!t.done).length,'Offene Aufgaben']].map(([i,v,l])=>'<div class="stat">'+icon(i)+'<b>'+esc(v)+'</b><span>'+l+'</span></div>').join('')+'</div>'+
 '<div class="row sectionhead"><h2>Deine Einsätze heute</h2>'+btn('Alle Aufträge','go','jobs')+'</div>'+(today.map(orderRow).join('')||empty('Heute sind keine Einsätze geplant.'))+
 '<div class="row sectionhead"><h2>Aufgaben</h2>'+btn('Aufgaben öffnen','go','tasks')+'</div>'+taskList(state.tasks.filter(t=>!t.done).slice(0,3));
}
function taskList(ts){return ts.map(t=>'<div class="card row"><span>'+esc(t.title)+'</span>'+btn(t.done?'Wieder öffnen':'Erledigen','task-toggle',t.id)+'</div>').join('')||empty('Keine Aufgaben vorhanden.');}
function listPage(type){
 if(type==='jobs') return heading('Außendienst','Aufträge','Einsätze suchen und bearbeiten.',btn('Auftrag anlegen','new-order','',true))+'<div class="toolbar"><input id="search" placeholder="Auftrag oder Kunde suchen"><select id="filter"><option value="">Alle Status</option>'+statuses.map(s=>'<option>'+s+'</option>').join('')+'</select></div><div id="results">'+state.orders.map(orderRow).join('')+'</div>';
 if(type==='calendar') return heading('Einsatzplanung','Kalender','Termine nach Datum anzeigen und anlegen.',btn('Termin anlegen','new-order','',true))+'<div class="toolbar"><input type="date" id="calday" value="'+day()+'"></div><div id="calresults">'+calendarList(day())+'</div>';
 if(type==='clock') return heading('Arbeitszeit','Zeiten','Stempeluhr und Wochenübersicht.',btn('Urlaub beantragen','vacation'))+'<div class="hero"><h2>'+(!state.clock?'Stempeluhr aus':state.clock.pausedAt?'Pause':'Stempeluhr läuft')+'</h2><div class="actions">'+clockButtons()+'</div></div><div class="row sectionhead"><h2>Diese Woche</h2>'+btn('Zeit nachtragen','manual-time')+'</div>'+weekList()+'<h2 class="sectionhead">Urlaubsanträge</h2>'+(state.vacations.map(v=>'<div class="card">'+esc(v.from)+' bis '+esc(v.to)+' · '+esc(v.status)+'</div>').join('')||empty('Keine Anträge.'));
 if(type==='users') return heading('Adressbuch','Kunden','Kontakte und Einsatzadressen.',btn('Kunde anlegen','new-customer','',true))+'<div class="toolbar"><input id="search" placeholder="Kunden suchen"></div><div id="results">'+state.customers.map(customerCard).join('')+'</div>';
 if(type==='project') return heading('Baustellen','Projekte','Projekte und Mängel verwalten.',btn('Projekt anlegen','new-project','',true))+state.projects.map(p=>'<div class="card"><h3>'+esc(p.name)+'</h3><p class="muted">'+esc(customer(p.customerId).name)+'</p>'+p.defects.map(d=>'<div class="listline">'+esc(d)+'</div>').join('')+btn('Mangel erfassen','defect',p.id)+'</div>').join('');
 if(type==='tasks') return heading('Organisation','Aufgaben','Wiedervorlagen und offene Arbeiten.',btn('Aufgabe anlegen','new-task','',true))+ '<div class="sectionhead">'+taskList(state.tasks)+'</div>';
 if(type==='file') return heading('Nachschlagen','Dokumente','Lokale Checklisten und Sortiment.','<div class="actions">'+btn('PDF hinzufügen','pdf-upload')+btn('Dokument anlegen','new-doc','',true)+'</div>')+'<h2 class="sectionhead">Dokumente</h2>'+state.documents.map(d=>'<div class="card"><h3>'+esc(d.name)+'</h3><p class="wide">'+esc(d.text)+'</p>'+(d.pdf?btn('PDF öffnen','pdf-open',d.id):btn('Als Text speichern','doc-download',d.id))+'</div>').join('')+'<div class="row sectionhead"><h2>Sortiment</h2>'+btn('Artikel anlegen','new-item')+'</div>'+state.catalog.map(k=>'<div class="card">'+esc(k.name)+' · '+esc(k.sku)+' · '+esc(k.unit)+'</div>').join('');
 if(type==='chat') return heading('Lokale Hilfe','Assistent','Sucht in deinen lokal gespeicherten Beispieldaten.')+'<div class="card"><div class="chat">'+(chat.length?chat.map(m=>'<div class="bubble '+(m.user?'user':'')+'">'+esc(m.text)+'</div>').join(''):'<div class="bubble">Welche Termine habe ich heute?</div>')+'</div><form id="chat-form" class="row"><input name="question" required placeholder="Frage zu Aufträgen oder Zeiten" style="flex:1"><button class="btn primary">Senden</button></form></div>';
 return heading('Verwaltung','Einstellungen','Lokale Daten, Sicherung und Verlauf.',btn('Profil bearbeiten','profile'))+
 '<div class="card sectionhead"><h3>'+esc(state.profile.name)+'</h3><p>'+esc(state.profile.company)+'</p><div class="actions">'+btn('Backup exportieren','export')+btn('Backup importieren','import')+'</div><input hidden type="file" id="backup-file" accept=".json,application/json"></div>'+
 '<div class="card"><h3>Lokaler Verlauf</h3><p class="muted">Keine Verbindung zu einem Betriebsserver. Änderungen verbleiben auf diesem Gerät.</p>'+state.audit.slice(0,30).map(a=>'<div class="listline subtle">'+esc(new Date(a.at).toLocaleString('de-DE'))+' · '+esc(a.action)+' · '+esc(a.entity)+'</div>').join('')+'</div>';
}
function customerCard(c){return '<div class="card"><div class="row"><h3>'+esc(c.name)+'</h3>'+btn('Bearbeiten','edit-customer',c.id)+'</div><p class="muted">'+esc(c.address)+'</p>'+contact(c)+'</div>';}
function contact(c){return '<div class="actions">'+(c.phone?'<a class="btn small" href="tel:'+esc(c.phone.replace(/[^+0-9]/g,''))+'">Anrufen</a>':'')+(c.email?'<a class="btn small" href="mailto:'+esc(encodeURIComponent(c.email))+'">E-Mail</a>':'')+(c.address?'<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://maps.google.com/?q='+encodeURIComponent(c.address)+'">Navigieren</a>':'')+'</div>';}
function calendarList(d){return state.orders.filter(o=>o.date===d).sort((a,b)=>a.time.localeCompare(b.time)).map(orderRow).join('')||empty('Keine Termine an diesem Tag.');}
function weekList(){const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7));return Array.from({length:7},(_,i)=>{const x=new Date(d);x.setDate(d.getDate()+i);const entries=state.times.filter(t=>t.date===day(x));return '<div class="card"><div class="row"><strong>'+esc(x.toLocaleDateString('de-DE',{weekday:'long'}))+' · '+fmtDate(day(x))+'</strong><span>'+entries.reduce((a,t)=>a+Number(t.minutes),0)+' min</span></div>'+entries.map(t=>'<div class="listline subtle muted">'+esc(t.note)+'</div>').join('')+'</div>';}).join('');}
function render(){
 app.innerHTML='<div class="shell"><aside><div class="brand"><img src="/icon.svg" alt=""><div>Werkfeld<small>Handwerk mobil</small></div></div><nav class="nav">'+navHTML()+'</nav><div class="sidefoot">Lokaler Arbeitsbereich<br>'+esc(state.profile.company)+'</div></aside><div class="workspace"><header class="topbar"><strong>Werkfeld · Außendienst</strong><span class="pill"><span class="dot"></span> Lokal gespeichert</span></header><main class="content">'+(page==='home'?home():listPage(page))+'</main></div><nav class="mobile-nav">'+navHTML()+'</nav></div>';
}
function field(name,label,value='',type='text',required=true){return '<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+(required?'required':'')+'></label>';}
function area(name,label,value=''){return '<label>'+esc(label)+'<textarea name="'+name+'">'+esc(value)+'</textarea></label>';}
function custSelect(id=''){return '<label>Kunde<select name="customerId" required><option value="">Bitte wählen</option>'+state.customers.map(c=>'<option value="'+esc(c.id)+'" '+(c.id===id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label>';}
function dialog(title,body,submit){
 modal.innerHTML='<div class="row dialoghead"><h2>'+esc(title)+'</h2><button class="btn small" data-action="close">Schließen</button></div>'+(submit?'<form class="form" id="dialog-form">'+body+'<button class="btn primary" type="submit">Speichern</button></form>':body);
 if(!modal.open)modal.showModal();
 if(submit) $('#dialog-form').onsubmit=async e=>{e.preventDefault();try{await submit(Object.fromEntries(new FormData(e.target)),e.target);await persist();modal.close();render();toast('Gespeichert');}catch(err){toast(err.message||'Fehler beim Speichern');}};
}
function download(name,data,type='application/json'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function orderDetail(id){
 const o=state.orders.find(x=>x.id===id);if(!o)return;
 const c=customer(o.customerId);
 dialog(o.title,'<p class="muted">'+esc(o.id)+' · '+fmtDate(o.date)+' '+esc(o.time)+'</p><div class="card"><h3>'+esc(c.name)+'</h3><p>'+esc(c.address)+'</p>'+contact(c)+'</div><div class="form"><label>Datum<input id="order-date" type="date" value="'+esc(o.date)+'"></label><label>Uhrzeit<input id="order-time" type="time" value="'+esc(o.time)+'"></label><label>Status<select id="order-status">'+statuses.map(s=>'<option '+(s===o.status?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Arbeitsbericht<textarea id="report">'+esc(o.notes)+'</textarea></label><button class="btn primary" data-action="save-order" data-id="'+esc(id)+'">Bericht speichern</button><button class="btn" data-action="dictate">Bericht diktieren</button><label>Foto hinzufügen<input id="photo-input" type="file" accept="image/*" capture="environment"></label><div class="photos">'+o.photos.filter(p=>/^data:image\/(png|jpeg|webp|gif);base64,/.test(p)).map(p=>'<img class="photo" src="'+esc(p)+'" alt="Auftragsfoto">').join('')+'</div></div>');
 $('#photo-input').onchange=async e=>{const f=e.target.files[0];if(!f)return;if(!['image/png','image/jpeg','image/webp','image/gif'].includes(f.type)||f.size>5*1024*1024){toast('Bitte ein Bild bis 5 MB wählen.');return;}const r=new FileReader();r.onload=async()=>{o.photos.push(r.result);log(state,'Foto hinzugefügt',id);await persist();const img=document.createElement('img');img.className='photo';img.src=r.result;img.alt='Auftragsfoto';$('.photos').append(img);toast('Foto gespeichert');};r.readAsDataURL(f);};
}
function changePage(p){if(!nav.some(([k])=>k===p))return;page=p;render();window.scrollTo(0,0);}
async function commit(action,entity){log(state,action,entity);await persist();render();}
document.addEventListener('click',async e=>{
 const el=e.target.closest('button');if(!el)return;
 if(el.dataset.nav){changePage(el.dataset.nav);return;}
 const a=el.dataset.action,id=el.dataset.id||'';if(!a)return;
 try{
 if(a==='close'){modal.close();return;}
 if(a==='go'){changePage(id);return;}
 if(a==='order'){orderDetail(id);return;}
 if(a==='save-order'){const o=state.orders.find(x=>x.id===id);if(!$('#order-date').value||!$('#order-time').value)throw Error('Datum und Uhrzeit fehlen');o.date=$('#order-date').value;o.time=$('#order-time').value;o.status=$('#order-status').value;o.notes=$('#report').value;await commit('Auftrag aktualisiert',id);modal.close();toast('Bericht gespeichert');return;}
 if(a==='dictate'){
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Speech){toast('Diktieren wird von diesem Browser nicht unterstützt.');return;}
 const rec=new Speech();rec.lang='de-DE';rec.onresult=x=>{$('#report').value+=' '+x.results[0][0].transcript;};rec.onerror=()=>toast('Diktieren nicht verfügbar.');rec.start();return;
 }
 if(a.startsWith('clock-')){clockAction(state,a.slice(6));await persist();render();toast('Zeit aktualisiert');return;}
 if(a==='task-toggle'){const t=state.tasks.find(x=>x.id===id);t.done=!t.done;await commit('Aufgabe geändert',id);return;}
 if(a==='new-order'){
 dialog('Auftrag anlegen',field('title','Bezeichnung')+custSelect()+field('date','Datum',day(),'date')+field('time','Uhrzeit','09:00','time')+area('notes','Hinweise'),v=>{
 const next=Math.max(1000,...state.orders.map(o=>Number(o.id.replace(/^A-/,''))||0))+1;const key='A-'+next;state.orders.push({...v,id:key,status:'Geplant',photos:[]});log(state,'Auftrag angelegt',key);
 });return;}
 if(a==='new-customer'||a==='edit-customer'){
 const c=a==='edit-customer'?customer(id):{};
 dialog(a==='new-customer'?'Kunde anlegen':'Kunde bearbeiten',field('name','Name',c.name)+field('address','Adresse',c.address)+field('phone','Telefon',c.phone,'tel',false)+field('email','E-Mail',c.email,'email',false),v=>{
 if(id)Object.assign(c,v);else state.customers.push({...v,id:uid()});log(state,'Kunde gespeichert',v.name);
 });return;}
 if(a==='new-project'){dialog('Projekt anlegen',field('name','Projektname')+custSelect(),v=>{state.projects.push({...v,id:uid(),defects:[]});log(state,'Projekt angelegt',v.name);});return;}
 if(a==='defect'){dialog('Mangel erfassen',area('text','Beschreibung'),v=>{if(!v.text.trim())throw Error('Beschreibung fehlt');state.projects.find(p=>p.id===id).defects.push(v.text);log(state,'Mangel erfasst',id);});return;}
 if(a==='new-task'){dialog('Aufgabe anlegen',field('title','Aufgabe'),v=>{state.tasks.push({...v,id:uid(),done:false});log(state,'Aufgabe angelegt',v.title);});return;}
 if(a==='new-doc'){dialog('Dokument anlegen',field('name','Titel')+area('text','Inhalt'),v=>{state.documents.push({...v,id:uid()});log(state,'Dokument angelegt',v.name);});return;}
 if(a==='new-item'){dialog('Artikel anlegen',field('name','Bezeichnung')+field('sku','Artikelnummer')+field('unit','Einheit','Stück'),v=>{state.catalog.push({...v,id:uid()});log(state,'Artikel angelegt',v.name);});return;}
 if(a==='pdf-upload'){
 dialog('PDF hinzufügen','<label>PDF-Datei<input name="pdf" type="file" accept="application/pdf,.pdf" required></label>',async(v)=>{
 const f=v.pdf;if(!f||f.size>5*1024*1024||await f.slice(0,5).text()!=='%PDF-')throw Error('Bitte eine PDF bis 5 MB wählen.');
 const pdf=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f);});
 state.documents.push({id:uid(),name:f.name,text:'PDF-Dokument',pdf:pdf.replace(/^data:[^;]*;/,'data:application/pdf;')});log(state,'PDF hinzugefügt',f.name);
 });return;}
 if(a==='pdf-open'){
 const d=state.documents.find(x=>x.id===id);if(!d?.pdf?.startsWith('data:application/pdf;base64,'))throw Error('PDF nicht verfügbar');
 const bytes=Uint8Array.from(atob(d.pdf.split(',')[1]),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));window.open(url,'_blank','noopener');setTimeout(()=>URL.revokeObjectURL(url),60000);return;
 }
 if(a==='doc-download'){const d=state.documents.find(x=>x.id===id);download(d.name.replace(/[^\p{L}\p{N} _-]/gu,'_')+'.txt',d.text,'text/plain');return;}
 if(a==='vacation'){dialog('Urlaub beantragen',field('from','Von',day(),'date')+field('to','Bis',day(),'date')+area('note','Bemerkung'),v=>{if(v.to<v.from)throw Error('Enddatum liegt vor Beginn');state.vacations.push({...v,id:uid(),status:'Lokal vorgemerkt'});log(state,'Urlaub vorgemerkt',v.from);});return;}
 if(a==='manual-time'){dialog('Zeit nachtragen',field('date','Datum',day(),'date')+field('minutes','Minuten','60','number')+area('note','Beschreibung'),v=>{const m=Number(v.minutes);if(!Number.isInteger(m)||m<1||m>1440)throw Error('Bitte 1 bis 1440 Minuten eingeben');state.times.push({...v,minutes:m,id:uid()});log(state,'Zeit nachgetragen',v.date);});return;}
 if(a==='profile'){dialog('Profil bearbeiten',field('name','Name',state.profile.name)+field('company','Betrieb',state.profile.company),v=>{state.profile=v;log(state,'Profil geändert','Profil');});return;}
 if(a==='export'){download('werkfeld-backup-'+day()+'.json',JSON.stringify(state,null,2));return;}
 if(a==='import'){$('#backup-file').click();return;}
 }catch(err){toast(err.message||'Aktion fehlgeschlagen');}
});
document.addEventListener('input',e=>{
 if(e.target.id==='search'){const q=e.target.value.toLowerCase();if(page==='jobs'){const s=$('#filter').value;$('#results').innerHTML=state.orders.filter(o=>(o.title+' '+o.id+' '+customer(o.customerId).name).toLowerCase().includes(q)&&(!s||o.status===s)).map(orderRow).join('')||empty('Keine Treffer.');}
 if(page==='users')$('#results').innerHTML=state.customers.filter(c=>(c.name+' '+c.address).toLowerCase().includes(q)).map(customerCard).join('')||empty('Keine Treffer.');}
});
document.addEventListener('change',async e=>{
 if(e.target.id==='filter')$('#search').dispatchEvent(new Event('input',{bubbles:true}));
 if(e.target.id==='calday')$('#calresults').innerHTML=calendarList(e.target.value);
 if(e.target.id==='backup-file'){
 const f=e.target.files[0];if(!f)return;
 try{const data=JSON.parse(await f.text());if(!validBackup(data))throw Error('Ungültiges Backup');if(!confirm('Aktuelle lokale Daten durch dieses Backup ersetzen?'))return;state=data;log(state,'Backup importiert','Daten');await persist();render();toast('Backup importiert');}catch(err){toast(err.message||'Import fehlgeschlagen');}
 }
});
document.addEventListener('submit',e=>{if(e.target.id==='chat-form'){e.preventDefault();const q=new FormData(e.target).get('question').trim();if(!q)return;chat.push({user:true,text:q},{text:answer(state,q)});render();$('.chat').scrollTop=$('.chat').scrollHeight;}});
try{
 db=await openDB();state=await load();if(!validBackup(state)){if(state)throw Error('Unbekanntes Datenformat');state=seed();await persist();}render();
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
}catch(err){app.innerHTML='<main class="content"><h1>Lokaler Speicher nicht verfügbar</h1><p>'+esc(err.message)+'</p></main>';}
