'use strict';
// Erweiterungen der lokalen Oberfläche.
groups.splice(1,0,
 ['Fachrechner',[['calculators','Rechnerübersicht'],['rooms','Raumaufmaß'],['bath','Badplanung']]],
 ['Anlagen',[['readings','Messwerte & Störungen']]],
 ['Baustelle',[['diary','Bautagebuch'],['materials','Materialnachweise'],['costs','Projektkosten'],['receipts','Eingangsbelege']]],
 ['Fuhrpark',[['vehicles','Fahrzeuge'],['trips','Fahrtenbuch']]],
 ['Personalplanung',[['absences','Abwesenheiten'],['workmodels','Arbeitszeitmodelle'],['closures','Monatsabschlüsse'],['timeOverview','Monatsübersicht']]],
 ['Produktdaten',[['catalogs','Produktkataloge'],['catalogImport','Artikelzuordnung']]]
);
const oldRender=render;
render=function(){
 if(!S)return;
 if(page==='calculators'||page==='timeOverview'||page==='catalogImport'){
   nav();$('main').replaceChildren();
   if(page==='calculators')return calculatorsPage();
   if(page==='timeOverview')return timeOverview();
   return catalogImportPage();
 }
 oldRender();
 if(page==='home')showAlerts();
 if(page==='projects')projectResults();
 if(page==='rooms'||page==='bath')showPlans();
};
function showAlerts(){
 if(!S.alerts.length)return;
 const sec=n('section',null,'panel');sec.append(n('h2','Fälligkeiten und Anlagenmeldungen'));
 for(const a of S.alerts){const r=S.records.find(x=>x.id===a.record);sec.append(btn(a.text,()=>details(r),true));}
 $('main').prepend(sec);
}
function calculatorsPage(){
 heading('Fachrechner','Überschlägige Berechnungen mit lokalen Eingaben.');
 const m=$('main'),sel=n('select'),fields=n('div',null,'fields'),out=n('section',null,'panel');
 for(const [key,[name]] of Object.entries(S.calculators)){const o=n('option',name);o.value=key;sel.append(o);}
 const f=n('form');let inputs={};
 function change(){fields.replaceChildren();out.replaceChildren();inputs={};
   for(const key of S.calculators[sel.value][1].split(' ')){
     const lab=n('label',key.replaceAll('_',' ')),i=n('input');i.type='number';i.step='any';i.required=true;inputs[key]=i;lab.append(i);fields.append(lab);
   }
 }
 sel.onchange=change;change();f.append(sel,fields,n('button','Berechnen'));
 f.onsubmit=async e=>{e.preventDefault();try{
   const values=Object.fromEntries(Object.entries(inputs).map(([k,i])=>[k,i.value]));
   const res=await fetch('/api/calculate',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({key:sel.value,inputs:values})});
   const data=await res.json();if(!res.ok)throw Error(data.error);
   out.replaceChildren(n('h2',data.result.value.toLocaleString('de-DE')+' '+data.result.unit),n('p',data.result.notice),btn('Ergebnis drucken',()=>window.print(),true));
 }catch(err){toast(err.message);}};
 m.append(f,out);
}
function projectResults(){
 const sec=n('section',null,'panel');sec.append(n('h2','Projekt-Nachkalkulation'));
 const sel=n('select');for(const r of S.records.filter(r=>r.kind==='projects')){const o=n('option',title(r));o.value=r.id;sel.append(o);}
 const result=n('p');async function update(){if(!sel.value)return;try{
 const res=await fetch('/api/costing?id='+sel.value);const d=await res.json();if(!res.ok)throw Error(d.error);
 result.textContent='Gebuchter Nettoumsatz '+euro(d.revenue)+' · Freigegebene Kosten '+euro(d.costs)+' · Ergebnis '+euro(d.result);
 }catch(e){toast(e.message);}}
 sel.onchange=update;sec.append(sel,result);$('main').prepend(sec);update();
}
function timeOverview(){
 heading('Monatsübersicht','Sollwerte aus dem zuletzt gültigen Arbeitszeitmodell. Abwesenheiten werden separat ausgewiesen.');
 const month=n('input');month.type='month';month.value=localDate(new Date()).slice(0,7);
 const out=n('section',null,'panel');function update(){
 out.replaceChildren();for(const emp of S.records.filter(r=>r.kind==='employees')){
 const times=S.records.filter(r=>r.kind==='times'&&r.status==='Freigegeben'&&r.data.employee===emp.id&&r.data.date?.startsWith(month.value));
 const mins=times.reduce((a,r)=>a+(r.data.minutes||0),0);
 const models=S.records.filter(r=>r.kind==='workmodels'&&r.data.employee===emp.id&&r.data.valid&&r.data.valid<=month.value+'-01').sort((a,b)=>b.data.valid.localeCompare(a.data.valid));
 let target=null;if(models.length){const model=models[0].data,[y,m]=month.value.split('-').map(Number);let days=0;
 for(let d=1;d<=new Date(y,m,0).getDate();d++){const day=new Date(y,m-1,d).getDay();if(day>0&&day<=(model.days||5))days++;}
 target=days*model.minutes;}
 const abs=S.records.filter(r=>r.kind==='absences'&&r.status==='Freigegeben'&&r.data.employee===emp.id&&r.data.start?.slice(0,7)<=month.value&&r.data.end?.slice(0,7)>=month.value);
 out.append(n('h3',title(emp)),n('p','Ist '+(mins/60).toLocaleString('de-DE')+' h · Soll '+(target===null?'Modell fehlt':(target/60).toLocaleString('de-DE')+' h')+' · Differenz '+(target===null?'—':((mins-target)/60).toLocaleString('de-DE')+' h')),n('p','Abwesenheiten '+abs.length));
 }
 }month.onchange=update;$('main').append(month,out);update();
}
function catalogImportPage(){
 heading('Artikelzuordnung','CSV-Spalten einem lokalen Produktkatalog zuordnen.');
 const sec=n('section',null,'panel'),file=n('input'),mapping=n('div',null,'fields'),out=n('div');
 file.type='file';file.accept='.csv,text/csv';let rows=[],maps={};
 const fields=['name','sku','cost','price','stock','minimum'];
 file.onchange=async()=>{try{
   if(!file.files[0])return;if(file.files[0].size>1000000)throw Error('Maximal 1 MB.');
   rows=parseCsv(await file.files[0].text());if(!rows.length)throw Error('Keine Datenzeilen.');
   const keys=Object.keys(rows[0]);mapping.replaceChildren();out.replaceChildren();maps={};
   for(const field of fields){const lab=n('label',field),sel=n('select'),none=n('option','Nicht zugeordnet');none.value='';sel.append(none);
     for(const key of keys){const o=n('option',key);o.value=key;sel.append(o);}
     if(keys.includes(field))sel.value=field;maps[field]=sel;lab.append(sel);mapping.append(lab);
   }
 }catch(e){toast(e.message);}};
 const check=btn('Import prüfen',async()=>{try{
   if(!rows.length||!maps.name?.value)throw Error('Datei und Namensspalte auswählen.');
   const data=rows.map(row=>{const d={};for(const field of fields){const v=row[maps[field]?.value];if(v!=null)d[field]=field==='name'||field==='sku'?v:v.replace(',','.');}return d;});
   const res=await fetch('/api/import',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({kind:'items',rows:data,commit:false})});
   const result=await res.json();if(!res.ok)throw Error(result.error);
   out.replaceChildren(n('p',result.result.new+' neu · '+result.result.skipped+' übersprungen'),
     btn('Übernahme bestätigen',()=>post('import',{kind:'items',rows:data,commit:true})));
 }catch(e){toast(e.message);}});
 sec.append(file,mapping,check,out);$('main').append(sec);
}
function showPlans(){
 const sec=n('section',null,'panel');sec.append(n('h2','Grundriss'));
 const rooms=S.records.filter(r=>r.kind==='rooms');
 for(const r of rooms){
 const d=r.data,L=Number(d.length),W=Number(d.width),H=Number(d.height);
 const card=n('div',null,'card');card.append(n('h3',title(r)),n('p',`Fläche ${(L*W).toFixed(2)} m² · Volumen ${(L*W*H).toFixed(2)} m³ · Wand netto ${(2*(L+W)*H-Number(d.openings||0)).toFixed(2)} m²`));
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 const scale=240/Math.max(L,W);svg.setAttribute('viewBox',`0 0 ${L*scale+20} ${W*scale+20}`);svg.setAttribute('width','320');svg.setAttribute('role','img');svg.setAttribute('aria-label','Grundriss '+title(r));
 function rect(x,y,w,h,fill){const el=document.createElementNS(ns,'rect');for(const [k,v] of Object.entries({x,y,width:w,height:h,fill,stroke:'#24443c','stroke-width':1}))el.setAttribute(k,v);svg.append(el);}
 rect(10,10,L*scale,W*scale,'#e4f2ee');
 for(const b of S.records.filter(x=>x.kind==='bath'&&x.data.room===r.id)){
 const a=b.data;rect(10+Number(a.x)*scale,10+Number(a.y)*scale,Number(a.length)*scale,Number(a.width)*scale,'#68af9a');
 card.append(n('p',a.fixture+' · '+title(b)));
 }
 card.append(svg);sec.append(card);
 }
 if(!rooms.length)sec.append(n('p','Zuerst einen Raum erfassen.'));
 $('main').prepend(sec);
}
const oldDetails=details;
details=function(r){
 oldDetails(r);const root=$('modal');
 if(['offers','confirmations','invoices'].includes(r.kind)){
 const link=n('a','PDF herunterladen','button secondary');link.href='/api/document?kind='+r.kind+'&id='+r.id;root.append(link);
 if(r.kind==='invoices'&&['Gebucht','Teilbezahlt','Bezahlt'].includes(r.status)&&r.data.kind!=='Storno'){
 const xml=n('a','UBL-XML Entwurf','button secondary');xml.href='/api/ubl-draft?id='+r.id;root.append(xml,n('p','XML vor Verwendung mit einem geeigneten Validator prüfen.'));
 }
 }
 if(r.kind==='reports'&&r.status==='Entwurf')root.append(btn('Unterschrift erfassen',()=>signature(r),true));
};
function signature(r){
 const root=modal('Unterschrift erfassen'),canvas=n('canvas');canvas.width=480;canvas.height=180;
 const ctx=canvas.getContext('2d');ctx.lineWidth=2;ctx.lineCap='round';let drawing=false,dirty=false;
 function pos(e){const b=canvas.getBoundingClientRect();return [(e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*canvas.height/b.height];}
 canvas.onpointerdown=e=>{drawing=true;dirty=true;canvas.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(...pos(e));};
 canvas.onpointermove=e=>{if(drawing){ctx.lineTo(...pos(e));ctx.stroke();}};
 canvas.onpointerup=canvas.onpointercancel=()=>{drawing=false;};
 root.append(n('p','Mit Finger oder Maus unterschreiben. Die Zeichnung wird als Anhang gespeichert.'),canvas,
 btn('Löschen',()=>{ctx.clearRect(0,0,canvas.width,canvas.height);dirty=false;},true),
 btn('Als Anhang speichern',()=>{if(!dirty)return toast('Unterschrift fehlt.');post('attachment',{id:r.id,name:'unterschrift.png',mime:'image/png',content:canvas.toDataURL('image/png').split(',')[1]});}));
}
function plan3d(room,fixtures){
 const d=room.data,L=Number(d.length),W=Number(d.width),H=Number(d.height),ns='http://www.w3.org/2000/svg';
 const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 360 250');svg.setAttribute('width','360');svg.setAttribute('role','img');svg.setAttribute('aria-label','Räumliche Badskizze');
 const scale=Math.min(250/(L+W),120/H);
 function pt(x,y,z){return [180+(x-y)*scale,225-(x+y)*scale*.45-z*scale];}
 function face(points,fill){const p=document.createElementNS(ns,'polygon');p.setAttribute('points',points.map(v=>pt(...v).join(',')).join(' '));p.setAttribute('fill',fill);p.setAttribute('stroke','#345a50');svg.append(p);}
 face([[0,0,0],[L,0,0],[L,W,0],[0,W,0]],'#e4f2ee');
 face([[0,0,0],[L,0,0],[L,0,H],[0,0,H]],'#d6e5e1');
 face([[0,0,0],[0,W,0],[0,W,H],[0,0,H]],'#c5dcd5');
 for(const r of fixtures){
 const a=r.data,x=Number(a.x),y=Number(a.y),l=Number(a.length),w=Number(a.width);
 const z=Math.min(H,({Waschtisch:.85,WC:.42,Dusche:.08,Badewanne:.6})[a.fixture]||.6);
 face([[x,y,0],[x+l,y,0],[x+l,y,z],[x,y,z]],'#41947e');
 face([[x+l,y,0],[x+l,y+w,0],[x+l,y+w,z],[x+l,y,z]],'#55a68f');
 face([[x,y,z],[x+l,y,z],[x+l,y+w,z],[x,y+w,z]],'#91cfbc');
 }
 return svg;
}
const oldShowPlans=showPlans;
showPlans=function(){
 oldShowPlans();
 const sec=$('main').firstElementChild;
 if(!sec)return;
 const rooms=S.records.filter(r=>r.kind==='rooms');
 for(const card of sec.querySelectorAll('.card')){
 const room=rooms.find(r=>title(r)===card.querySelector('h3')?.textContent);
 if(room)card.append(plan3d(room,S.records.filter(r=>r.kind==='bath'&&r.data.room===room.id)));
 }
};
const oldAssistant=assistant;
assistant=function(){
 const root=modal('Lokaler Fachassistent');root.append(n('p','Suche in Betriebsdaten und öffne passende Rechner. Antworten beruhen auf lokalen Regeln.'));
 const f=n('form'),i=n('input'),out=n('div');i.placeholder='Zum Beispiel Heizlast, Wartung oder Kunde';i.required=true;
 f.append(i,n('button','Suchen'));f.onsubmit=e=>{e.preventDefault();out.replaceChildren();const q=i.value.toLowerCase().trim();
 const calc=Object.entries(S.calculators).filter(([k,[v]])=>(k+' '+v).toLowerCase().includes(q));
 for(const [k,[v]] of calc)out.append(btn(v+' öffnen',()=>{$('dialog').close();go('calculators');const sel=$('main').querySelector('select');sel.value=k;sel.dispatchEvent(new Event('change'));},true));
 const hits=S.records.filter(r=>JSON.stringify(r.data).toLowerCase().includes(q)).slice(0,20);
 for(const r of hits)out.append(btn(label(r.kind)+' · '+title(r),()=>details(r),true));
 if(!calc.length&&!hits.length)out.append(n('p','Keine passenden lokalen Einträge gefunden.'));
 };
 root.append(f,out,btn('Telefonanfrage erfassen',()=>form('calls'),true));
};
$('assistant').onclick=assistant;
