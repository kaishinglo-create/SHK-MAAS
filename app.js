const $=id=>document.getElementById(id);
const csrf=document.querySelector('meta[name=csrf-token]').content;
let S=null, page='home', query='', timer, calendarMonth=new Date();
const groups=[
 ['Arbeitsplatz',[['home','Mein Tag'],['tasks','Aufgaben'],['appointments','Kalender']]],
 ['Kontakte',[['customers','Kunden'],['suppliers','Lieferanten'],['properties','Objekte'],['assets','Anlagen']]],
 ['Belege',[['offers','Angebote'],['confirmations','Auftragsbestätigungen'],['invoices','Rechnungen'],['projects','Projekte']]],
 ['Service',[['calls','Telefonannahme'],['service','Kundendienst'],['maintenance','Wartungsverträge'],['reports','Baustellenberichte']]],
 ['Einkauf',[['orders','Bestellungen'],['items','Artikel & Lager'],['manufacturers','Hersteller'],['services','Leistungskatalog'],['rates','Stundensätze']]],
 ['Betrieb',[['employees','Mitarbeiter'],['teams','Teams'],['times','Zeiterfassung'],['reporting','Reporting'],['exports','Exporte'],['imports','Daten importieren'],['ki','KI-Nutzung'],['integrations','Integrationen'],['settings','Betriebseinstellungen'],['audit','Aktivitätsprotokoll']]]
];
function n(tag,text,cls){const e=document.createElement(tag);if(text!==undefined&&text!==null)e.textContent=String(text);if(cls)e.className=cls;return e;}
function btn(text,fn,secondary=false){const b=n('button',text,secondary?'secondary':'');b.type='button';b.onclick=fn;return b;}
function toast(t){$('toast').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',4500);}
const euro=c=>((c||0)/100).toLocaleString('de-DE',{style:'currency',currency:'EUR'});
const rec=(kind,id)=>S.records.find(r=>r.kind===kind&&r.id===Number(id));
const title=r=>r.data.name||r.data.date||('#'+r.id);
const label=k=>S.specs[k]?.label||groups.flatMap(g=>g[1]).find(x=>x[0]===k)?.[1]||k;
async function load(){const r=await fetch('/api/state');if(!r.ok)throw Error('Daten nicht geladen.');S=await r.json();render();}
async function post(op,data){try{const r=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error);$('dialog').close();await load();toast('Gespeichert.');return d;}catch(e){toast(e.message);return null;}}
function go(p){page=p;query='';$('sidebar').classList.remove('open');render();}
function nav(){const root=$('nav');root.replaceChildren();for(const [group,entries] of groups){root.append(n('h3',group));for(const [key,name] of entries){const b=btn(name,()=>go(key),true);if(key===page)b.classList.add('active');root.append(b);}}}
function heading(t,sub){const m=$('main');m.append(n('div','MAAS SHK Office','eyebrow'),n('h1',t));if(sub)m.append(n('p',sub,'muted'));}
function modal(t){const root=$('modal');root.replaceChildren();const h=n('div',null,'modal-head');h.append(n('h2',t),btn('Schließen',()=>$('dialog').close(),true));root.append(h);if(!$('dialog').open)$('dialog').showModal();return root;}
function render(){if(!S)return;nav();const m=$('main');m.replaceChildren();
 if(page==='home')return dashboard();
 if(page==='appointments')return calendarPage();
 if(page==='reporting')return reporting();
 if(page==='exports')return exportsPage();
 if(page==='imports')return importsPage();
 if(page==='ki')return kiPage();
 if(page==='audit')return auditPage();
 if(page==='settings')return settingsPage();
 if(page==='integrations')return integrations();
 listPage();
}
function dashboard(){heading('Mein Tag','Betriebsübersicht für Büro und Baustelle.');const m=$('main'),grid=n('div',null,'grid');
 const open=S.records.filter(r=>r.kind==='invoices'&&['Gebucht','Teilbezahlt'].includes(r.status)).reduce((a,r)=>a+(r.totals?.gross||0)-(S.paid[r.id]||0),0);
 for(const [name,value,key] of [['Offene Forderungen',euro(open),'invoices'],['Offene Aufgaben',S.records.filter(r=>r.kind==='tasks'&&r.status==='Offen').length,'tasks'],['Kundendienst offen',S.records.filter(r=>r.kind==='service'&&!['Erledigt','Abgesagt','Abrechnungsbereit'].includes(r.status)).length,'service'],['Wartungen fällig',S.records.filter(r=>r.kind==='maintenance'&&r.status==='Aktiv'&&r.data.due<=new Date().toISOString().slice(0,10)).length,'maintenance']]){
 const c=n('div',null,'card');c.append(n('div',name,'muted'),n('div',value,'metric'),btn('Öffnen',()=>go(key),true));grid.append(c);}
 m.append(grid,n('h2','Schnellaktionen'));const a=n('div',null,'actions');for(const k of ['customers','offers','invoices','calls','service','tasks'])a.append(btn(label(k)+' anlegen',()=>form(k)));m.append(a);
 const p=n('section',null,'panel');p.append(n('h2','Zuletzt angelegt'));for(const r of S.records.slice(0,8))p.append(btn(label(r.kind)+' · '+title(r),()=>details(r),true));if(!S.records.length)p.append(n('p','Noch keine Einträge. Beginne mit einem Kunden.'));m.append(p);
}
function listPage(){heading(label(page),'Einträge verwalten und Arbeitsabläufe bearbeiten.');const m=$('main'),bar=n('div',null,'toolbar'),search=n('input');search.placeholder='Einträge suchen …';search.value=query;search.oninput=()=>{query=search.value;cards();};bar.append(search,btn('Neu anlegen',()=>form(page)));m.append(bar);const c=n('div');c.id='cards';m.append(c);cards();}
function cards(){const c=$('cards');if(!c)return;c.replaceChildren();const rows=S.records.filter(r=>r.kind===page&&JSON.stringify(r.data).toLowerCase().includes(query.toLowerCase()));
 if(!rows.length)c.append(n('div','Keine Einträge gefunden.','card'));for(const r of rows)c.append(recordCard(r));}
function display(f,v){if(v===null||v===undefined||v==='')return '—';if(f.type.startsWith('ref:')){const t=rec(f.type.slice(4),v);return t?title(t):'#'+v;}if(f.type==='money')return euro(v);if(f.type==='lines')return v.length+' Positionen';return String(v).replace('T',' ');}
function recordCard(r){const c=n('article',null,'card'),head=n('div',null,'record-head');head.append(n('h3',title(r)),n('span',r.status,'tag'));c.append(head);
 if(r.totals)c.append(n('strong',euro(r.totals.gross)+' brutto'));
 if(r.kind==='items')c.append(n('p','Bestand: '+S.stock[r.id]+((S.stock[r.id]||0)<(r.data.minimum||0)?' · Mindestbestand unterschritten':'')));
 if(r.kind==='invoices')c.append(n('p','Bezahlt: '+euro(S.paid[r.id]||0)));
 const d=n('div',null,'detail');for(const f of S.specs[r.kind].fields.filter(f=>f.key!=='name').slice(0,5)){const v=r.data[f.key];if(v===null||v===undefined)continue;const x=n('div');x.append(n('span',f.label),n('strong',display(f,v)));d.append(x);}c.append(d);
 const a=n('div',null,'actions');a.append(btn('Details',()=>details(r),true));if(['Entwurf','Aktiv','Geplant','Neu','Offen','Eingereicht'].includes(r.status))a.append(btn('Bearbeiten',()=>form(r.kind,r),true));
 for(const status of (S.transitions[r.kind]?.[r.status]||[])){if(r.kind==='invoices'&&['Teilbezahlt','Bezahlt'].includes(status))continue;a.append(btn('→ '+status,()=>confirmAction('Status ändern',title(r)+' → '+status,()=>post('transition',{kind:r.kind,id:r.id,status}))));}
 if(r.kind==='offers'&&r.status==='Angenommen'||r.kind==='confirmations'&&r.status==='Bestätigt'||r.kind==='calls')a.append(btn('Weiterführen',()=>confirmAction('Eintrag weiterführen','Verknüpften Entwurf anlegen?',()=>post('convert',{kind:r.kind,id:r.id}))));
 if(r.kind==='invoices'&&r.status==='Gebucht'&&r.data.kind!=='Storno'){
 a.append(btn('Stornobeleg erstellen',()=>confirmAction('Rechnung stornieren','Für diese unbezahlte Rechnung wird ein Gegenbeleg angelegt.',()=>post('cancel',{id:r.id})),true));
 a.append(btn('Mahnung vorbereiten',()=>{const root=modal('Zahlungserinnerung');const customer=rec('customers',r.data.customer);root.append(n('p','Guten Tag '+(customer?title(customer):'')+', bitte prüfen Sie die offene Rechnung #'+r.id+' über '+euro(r.totals.gross)+'.'),n('p','Entwurf zur manuellen Prüfung. Es wird keine Nachricht versendet.'));},true));
 }
 if(r.kind==='invoices'&&['Gebucht','Teilbezahlt'].includes(r.status)&&r.data.kind!=='Storno')a.append(btn('Zahlung erfassen',()=>smallForm('Zahlung erfassen',[['amount','Betrag in Euro','number']],d=>post('payment',{id:r.id,...d}))));
 if(r.kind==='maintenance'&&r.status==='Aktiv')a.append(btn('Nächsten Termin planen',()=>confirmAction('Wartung planen','Termin für '+r.data.due+' anlegen und Fälligkeit weiterschieben?',()=>post('schedule',{id:r.id}))));
 if(r.kind==='items')a.append(btn('Lagerbewegung',()=>smallForm('Lagerbewegung',[['delta','Menge (+ Zugang / − Abgang)','number'],['reason','Grund','text']],d=>post('stock',{id:r.id,delta:Number(d.delta),reason:d.reason}))));
 c.append(a);return c;
}
function confirmAction(t,txt,fn){const root=modal(t);root.append(n('p',txt),btn('Bestätigen',fn));}
function details(r){const root=modal(label(r.kind)+' · '+title(r));root.append(n('p','Status: '+r.status));const d=n('div',null,'detail');for(const f of S.specs[r.kind].fields){const x=n('div');x.append(n('span',f.label),n('strong',display(f,r.data[f.key])));d.append(x);}root.append(d);
 if(r.data.lines){root.append(n('p',S.settings.company||'MAAS SHK Office'),n('p',S.settings.address||''));for(const l of r.data.lines)root.append(n('p',l.qty+' × '+l.name+' · '+euro(l.price)));root.append(n('strong','Netto '+euro(r.totals.net)+' · USt. '+euro(r.totals.tax)+' · Brutto '+euro(r.totals.gross)));root.append(btn('Drucken',()=>window.print(),true));}
 root.append(n('h3','Anhänge'));for(const f of S.files.filter(f=>f.record_id===r.id)){const a=n('a',f.name,'button secondary');a.href='/api/file/'+f.id;root.append(a);}
 const input=n('input');input.type='file';input.accept='image/jpeg,image/png,image/webp,application/pdf,text/plain';input.onchange=async()=>{const f=input.files[0];if(!f)return;if(f.size>5000000)return toast('Maximal 5 MB.');const reader=new FileReader();reader.onload=()=>post('attachment',{id:r.id,name:f.name,mime:f.type,content:reader.result.split(',')[1]});reader.readAsDataURL(f);};root.append(input);
}
function smallForm(t,fields,fn){const root=modal(t),f=n('form',null,'fields');for(const [k,l,type] of fields){const lab=n('label',l),i=n('input');i.name=k;i.type=type;i.required=true;if(type==='number')i.step=k==='delta'?'1':'0.01';lab.append(i);f.append(lab);}const b=n('button','Speichern');f.append(b);f.onsubmit=e=>{e.preventDefault();fn(Object.fromEntries(new FormData(f)));};root.append(f);}
function form(kind,r=null,preset={}){
 const root=modal(label(kind)+(r?' bearbeiten':' anlegen')),f=n('form'),fields=n('div',null,'fields'),read={};
 const data=r?{...r.data,...preset}:preset;
 for(const field of S.specs[kind].fields){
   const {key:k,label:l,type:t}=field,lab=n('label',l),v=data[k];
   if(t==='lines'){
     lab.className='wide';const wrap=n('div');lab.append(wrap);let lines=[];
     function addLine(old={}){const row=n('div',null,'line'),name=n('input'),qty=n('input'),price=n('input'),item=n('select');
       name.placeholder='Bezeichnung';name.required=true;name.value=old.name||'';
       qty.type='number';qty.min='0.001';qty.step='0.001';qty.value=old.qty||1;qty.required=true;qty.title='Menge';
       price.type='number';price.min='0';price.step='0.01';price.value=(old.price||0)/100;price.required=true;price.title='Einzelpreis netto';
       item.append(n('option','Freie Position'));item.firstChild.value='';
       for(const it of S.records.filter(x=>x.kind==='items')){const o=n('option',title(it));o.value=it.id;item.append(o);}
       item.value=old.item||'';item.onchange=()=>{const it=rec('items',item.value);if(it){name.value=title(it);price.value=(it.data.price||0)/100;}};
       const entry={row,get:()=>({name:name.value,qty:qty.value,price:price.value,item:item.value?Number(item.value):null})};
       row.append(name,qty,price,item,btn('×',()=>{lines=lines.filter(x=>x!==entry);row.remove();},true));lines.push(entry);wrap.append(row);
     }
     for(const line of v||[])addLine(line);
     if(!lines.length)addLine();
     lab.append(btn('Position hinzufügen',e=>{e.preventDefault();addLine();},true));
     read[k]=()=>lines.map(x=>x.get());fields.append(lab);continue;
   }
   let input;
   if(t.startsWith('ref:')||t.startsWith('select:')){
     input=n('select');const opt=n('option','Bitte wählen');opt.value='';input.append(opt);
     const opts=t.startsWith('ref:')?S.records.filter(x=>x.kind===t.slice(4)).map(x=>[x.id,title(x)]):t.slice(7).split(',').map(x=>[x,x]);
     for(const [val,txt] of opts){const o=n('option',txt);o.value=val;input.append(o);}
   }else if(t==='long'){input=n('textarea');lab.className='wide';}
   else{input=n('input');input.type=t==='money'||t==='int'?'number':t==='datetime'?'datetime-local':t==='date'?'date':'text';
     if(t==='money'||t==='int'){input.min='0';input.step=t==='money'?'0.01':'1';}}
   if(v!==null&&v!==undefined)input.value=t==='money'?v/100:v;
   else if(k==='tax')input.value=19;
   if(r&&kind==='items'&&k==='stock')input.disabled=true;
   lab.append(input);fields.append(lab);
   read[k]=()=>{if(input.disabled)return v;if(input.value==='')return null;return t==='int'||t.startsWith('ref:')?Number(input.value):input.value;};
 }
 const save=n('button',r?'Änderungen speichern':'Anlegen');f.append(fields,n('div',null,'actions'));f.lastChild.append(save);
 f.onsubmit=async e=>{e.preventDefault();const raw=Object.fromEntries(Object.entries(read).map(([k,fn])=>[k,fn()]));await post(r?'edit':'create',{kind,data:raw,...(r?{id:r.id,version:r.version}:{})});};
 root.append(f);
}
function reporting(){heading('Reporting','Kennzahlen aus den lokalen Betriebsdaten.');const m=$('main'),grid=n('div',null,'grid');
 const inv=S.records.filter(r=>r.kind==='invoices'&&['Gebucht','Teilbezahlt','Bezahlt','Storniert'].includes(r.status));
 const rows=[['Gebuchter Nettoumsatz',euro(inv.reduce((a,r)=>a+r.totals.net,0))],['Offener Bruttobetrag',euro(inv.reduce((a,r)=>a+r.totals.gross-(S.paid[r.id]||0),0))],['Freigegebene Stunden',(S.records.filter(r=>r.kind==='times'&&r.status==='Freigegeben').reduce((a,r)=>a+(r.data.minutes||0),0)/60).toLocaleString('de-DE')],['Artikel unter Mindestbestand',S.records.filter(r=>r.kind==='items'&&(S.stock[r.id]||0)<(r.data.minimum||0)).length]];
 for(const [k,v] of rows){const c=n('div',null,'card');c.append(n('p',k),n('div',v,'metric'));grid.append(c);}m.append(grid);
 const sec=n('section',null,'panel');sec.append(n('h2','Angebotsstatus'));for(const st of ['Entwurf','Versandbereit','Angenommen','Abgelehnt','Abgelaufen'])sec.append(n('div',st+' · '+S.records.filter(r=>r.kind==='offers'&&r.status===st).length));m.append(sec);
}
function exportsPage(){heading('Exporte','Lokale CSV-Dateien zur Weiterverarbeitung.');const m=$('main'),sec=n('section',null,'panel');
 sec.append(n('p','Die CSV-Dateien enthalten interne Datenfelder und sind kein zertifizierter DATEV- oder E-Rechnungs-Export.','notice'));
 const sel=n('select');for(const [k,v] of Object.entries(S.specs)){const o=n('option',v.label);o.value=k;sel.append(o);}
 const a=n('a','CSV herunterladen','button');a.href='/api/export?kind='+sel.value;sel.onchange=()=>a.href='/api/export?kind='+sel.value;sec.append(sel,a);m.append(sec);
}
function kiPage(){heading('KI-Nutzung','Monatskontingente und lokale Verbrauchsbuchungen.');const d=S.ki,m=$('main'),sec=n('section',null,'panel');
 sec.append(n('h2',d.used.toLocaleString('de-DE')+' / '+d.quota.toLocaleString('de-DE')+' Tokens'),n('p','Monat '+d.month+' · Nächster Zeitraum '+d.next_month));
 const prog=n('progress');prog.max=100;prog.value=Math.min(100,d.percent||0);sec.append(prog,n('p',d.percent===null||d.percent>=100?'Limit ausgeschöpft.':d.percent>=80?'Warnung ab 80 %.':'Kontingent verfügbar.'));
 sec.append(btn('Betriebslimit ändern',()=>smallForm('Betriebslimit',[['quota','Tokens pro Monat','number']],v=>post('ki',{action:'quota',data:{quota:Number(v.quota)}}))));
 m.append(sec);const team=n('section',null,'panel');team.append(n('h2','Teamlimits'));
 for(const u of d.members){const row=n('div',null,'row');row.append(n('p',u.name+' · '+u.used+' Tokens · Limit '+(u.quota??'ohne Einzellimit')),btn('Limit ändern',()=>{const root=modal('Teamlimit ändern'),f=n('form'),i=n('input');i.type='number';i.min=0;i.placeholder='Leer = kein Einzellimit';i.value=u.quota??'';f.append(i,n('button','Speichern'));f.onsubmit=e=>{e.preventDefault();post('ki',{action:'member-limit',data:{id:u.id,quota:i.value===''?null:Number(i.value)}});};root.append(f);},true));team.append(row);}
 team.append(btn('Teammitglied hinzufügen',()=>smallForm('Teammitglied',[['name','Name','text']],v=>post('ki',{action:'member',data:v}))));m.append(team);
 const usage=n('section',null,'panel');usage.append(n('h2','Verbrauch nach Bereich'));
 for(const v of d.modules)usage.append(n('p',v.module+' · '+v.used+' Tokens'));
 usage.append(btn('Verbrauch erfassen',()=>{const root=modal('Verbrauch erfassen'),f=n('form'),u=n('select'),mod=n('select'),num=n('input');u.required=true;
 for(const x of d.members){const o=n('option',x.name);o.value=x.id;u.append(o);}
 for(const x of d.available_modules)mod.append(n('option',x));
 num.type='number';num.min=1;num.required=true;num.placeholder='Tokens';f.append(u,mod,num,n('button','Buchen'));f.onsubmit=e=>{e.preventDefault();post('ki',{action:'usage',data:{id:Number(u.value),module:mod.value,tokens:Number(num.value)}});};root.append(f);}));
 m.append(usage);
}
function integrations(){heading('Integrationen','Anbindungsstatus für MAAS SHK.');const m=$('main');
 for(const [k,d] of [['Telefonassistenz','Anrufannahme und Rückruf über einen separat einzurichtenden Telefonieanbieter.'],['Großhandel IDS / OMD','Artikel und Warenkörbe benötigen freigegebene Lieferantenzugänge und Adapter.'],['Hersteller','Herstellerstammdaten sind lokal verfügbar. Externe Produkt-APIs benötigen eigene Adapter.'],['WhatsApp','Für Nachrichten ist eine gesonderte freigegebene Anbindung erforderlich.'],['KI-Anbieter','Verbrauchsbuchung ist lokal verfügbar. Ein Modellanbieter ist noch nicht angebunden.']]){
 const c=n('section',null,'panel');c.append(n('span','Nicht verbunden','tag'),n('h2',k),n('p',d));m.append(c);}
}
function auditPage(){heading('Aktivitätsprotokoll','Die letzten 200 ERP-Änderungen.');const m=$('main');for(const a of S.audit){const c=n('div',null,'card');c.append(n('strong',a.action+' · '+label(a.kind)+' #'+a.record_id),n('p',new Date(a.created).toLocaleString('de-DE')+' · '+(a.detail||'')));m.append(c);}}
function assistant(){const root=modal('Lokaler Assistent');root.append(n('p','Suche in den lokalen Datensätzen oder öffne einen Angebotsentwurf.'));const f=n('form'),i=n('input'),result=n('div');i.placeholder='Name oder Suchbegriff';i.required=true;f.append(i,n('button','Suchen'));f.onsubmit=e=>{e.preventDefault();result.replaceChildren();const hits=S.records.filter(r=>JSON.stringify(r.data).toLowerCase().includes(i.value.toLowerCase())).slice(0,20);if(!hits.length)result.append(n('p','Keine Treffer.'));for(const r of hits)result.append(btn(label(r.kind)+' · '+title(r),()=>details(r),true));};root.append(f,result,btn('Angebotsentwurf öffnen',()=>form('offers')));}
$('assistant').onclick=assistant;$('menu').onclick=()=>$('sidebar').classList.toggle('open');
load().catch(e=>toast(e.message));

function parseCsv(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
   else if(!quoted&&c===';'){row.push(cell);cell='';}
   else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(Boolean))rows.push(row);row=[];cell='';}
   else cell+=c;
 }
 if(quoted)throw Error('Nicht geschlossenes Anführungszeichen.');
 row.push(cell);if(row.some(Boolean))rows.push(row);
 const keys=(rows.shift()||[]).map(x=>x.replace(/^\uFEFF/,'').trim());
 return rows.map(r=>Object.fromEntries(keys.map((k,i)=>[k,(r[i]||'').trim()||null])));
}
function importsPage(){heading('Daten importieren','CSV mit Semikolon und Feldnamen aus dem Beispiel verwenden.');const m=$('main'),sec=n('section',null,'panel'),sel=n('select'),file=n('input');file.type='file';file.accept='.csv,text/csv';
 for(const k of ['customers','suppliers','items']){const o=n('option',label(k));o.value=k;sel.append(o);}
 const help=n('p');function update(){help.textContent='Spalten: '+S.specs[sel.value].fields.map(f=>f.key).join('; ');}sel.onchange=update;update();
 sec.append(sel,help,file,n('p','Gleiche Bezeichnungen werden übersprungen. Vor der Übernahme wird geprüft.','muted'));
 const preview=btn('Vorschau prüfen',async()=>{try{if(!file.files[0])throw Error('Datei auswählen.');if(file.files[0].size>1000000)throw Error('Maximal 1 MB.');
 const rows=parseCsv(await file.files[0].text()),kind=sel.value;
 for(const r of rows)for(const f of S.specs[kind].fields)if(r[f.key]!=null&&(f.type==='money'||f.type==='int'))r[f.key]=r[f.key].replace(',','.');
 const resp=await fetch('/api/import',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({kind,rows,commit:false})});
 const d=await resp.json();if(!resp.ok)throw Error(d.error);
 confirmAction('Import bestätigen',d.result.new+' neu, '+d.result.skipped+' übersprungen.',()=>post('import',{kind,rows,commit:true}));
 }catch(e){toast(e.message);}});sec.append(preview);m.append(sec);
}

function localDate(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function calendarPage(){
 heading('Kalender','Termine und Einsätze nach Monat.');
 const m=$('main'),y=calendarMonth.getFullYear(),mo=calendarMonth.getMonth();
 const bar=n('div',null,'toolbar');
 bar.append(btn('←',()=>{calendarMonth=new Date(y,mo-1,1);render();},true),
   n('strong',new Date(y,mo,1).toLocaleDateString('de-DE',{month:'long',year:'numeric'})),
   btn('→',()=>{calendarMonth=new Date(y,mo+1,1);render();},true),
   btn('Heute',()=>{calendarMonth=new Date();render();},true),btn('Termin anlegen',()=>form('appointments')));
 m.append(bar);const grid=n('div',null,'calendar');
 for(const day of ['Mo','Di','Mi','Do','Fr','Sa','So'])grid.append(n('strong',day,'day-name'));
 const offset=(new Date(y,mo,1).getDay()+6)%7;
 for(let i=0;i<offset;i++)grid.append(n('div',null,'day blank'));
 const count=new Date(y,mo+1,0).getDate();
 const all=S.records.filter(r=>r.kind==='appointments'||r.kind==='service');
 for(let day=1;day<=count;day++){
   const date=localDate(new Date(y,mo,day)),cell=n('div',null,'day');
   cell.append(n('strong',day),btn('+',()=>form('appointments',null,{start:date+'T09:00'}),true));
   for(const r of all.filter(r=>(r.data.start||r.data.date||'').slice(0,10)===date&&!['Abgesagt'].includes(r.status)))
     cell.append(btn(title(r),()=>details(r),true));
   grid.append(cell);
 }m.append(grid);
}

function settingsPage(){
 heading('Betriebseinstellungen','Lokale Stammdaten des Betriebs.');
 const f=n('form',null,'fields');
 for(const [k,l] of [['company','Firmenname'],['address','Anschrift'],['tax_id','Steuernummer / USt-IdNr.'],['email','E-Mail'],['phone','Telefon'],['iban','IBAN']]){
   const lab=n('label',l),i=n('input');i.name=k;i.maxLength=300;i.value=S.settings[k]||'';lab.append(i);f.append(lab);
 }
 f.append(n('button','Speichern'));f.onsubmit=e=>{e.preventDefault();post('settings',{data:Object.fromEntries(new FormData(f))});};$('main').append(f);
}
