import { z } from 'zod';

type FieldType = 'text'|'number'|'date'|'select'|'long';
export type BusinessField = { key:string; label:string; type:FieldType; optional?:boolean; min?:number; max?:number; options?:string[] };
const t=(key:string,label:string,optional=false):BusinessField=>({key,label,type:'text',optional});
const l=(key:string,label:string,optional=false):BusinessField=>({key,label,type:'long',optional});
const n=(key:string,label:string,min=0,max=100000000):BusinessField=>({key,label,type:'number',min,max});
const d=(key:string,label:string,optional=false):BusinessField=>({key,label,type:'date',optional});
const s=(key:string,label:string,options:string[]):BusinessField=>({key,label,type:'select',options});
export const businessCatalog:Record<string,{label:string;fields:BusinessField[]}>={
 QUOTE:{label:'Angebot',fields:[t('title','Leistung'),n('netCents','Netto in Cent'),n('taxPercent','Steuersatz in %',0,100),d('validUntil','Gültig bis'),l('terms','Leistungsbeschreibung',true)]},
 INVOICE:{label:'Rechnungsentwurf',fields:[t('title','Leistung'),n('netCents','Netto in Cent'),n('taxPercent','Steuersatz in %',0,100),d('dueDate','Fällig am'),t('reference','Bezug',true)]},
 MAINTENANCE:{label:'Wartungsvertrag',fields:[t('title','Vertrag'),d('start','Beginn'),n('intervalMonths','Intervall in Monaten',1,120),l('scope','Leistungsumfang')]},
 PROJECT:{label:'Projekt',fields:[t('title','Projektname'),t('site','Baustelle'),d('start','Beginn'),l('description','Beschreibung',true),{...n('budgetCents','Kostenbudget in Cent'),optional:true}]},
 DAILY_LOG:{label:'Bautagebuch',fields:[d('date','Datum'),l('work','Arbeiten'),l('issues','Vorkommnisse',true)]},
 MATERIAL_REPORT:{label:'Rapportbericht',fields:[d('date','Datum'),l('work','Ausgeführte Arbeiten'),t('material','Material'),n('quantity','Menge',0.001),t('unit','Einheit'),t('signer','Name der bestätigenden Person',true)]},
 TIME_ENTRY:{label:'Arbeitszeit',fields:[t('employee','Mitarbeiterkennung'),d('date','Datum'),n('minutes','Arbeitsminuten',1,1440),n('targetMinutes','Sollminuten',0,1440)]},
 ABSENCE:{label:'Abwesenheit',fields:[t('employee','Mitarbeiterkennung'),s('reason','Grund',['Urlaub','Krankheit','Fortbildung','Schulung']),d('from','Von'),d('to','Bis')]},
 VEHICLE:{label:'Fahrzeug',fields:[t('plate','Kennzeichen'),t('name','Fahrzeug'),d('inspection','HU fällig'),d('insurance','Versicherung fällig')]},
 TRIP:{label:'Fahrtenbuch',fields:[t('plate','Kennzeichen'),d('date','Datum'),t('from','Start'),t('to','Ziel'),t('purpose','Zweck'),n('odoStart','Kilometerstand Beginn'),n('odoEnd','Kilometerstand Ende'),s('type','Fahrtart',['Betrieblich','Privat','Arbeitsweg'])]},
 EXPENSE:{label:'Beleg / Ausgabe',fields:[t('supplier','Lieferant'),d('date','Belegdatum'),n('grossCents','Brutto in Cent'),n('taxCents','Steuer in Cent'),t('category','Kategorie'),t('reference','Belegreferenz')]},
 DOCUMENT:{label:'Dokumentvermerk',fields:[t('title','Titel'),t('reference','Dateireferenz'),l('description','Beschreibung',true)]},
 MONITOR_READING:{label:'Anlagenmessung',fields:[t('metric','Messgröße'),n('value','Messwert',-1000,1000000),n('limit','Obergrenze',-1000,1000000),t('unit','Einheit'),d('date','Messdatum')]},
 CALL_INTAKE:{label:'Telefonnotiz',fields:[t('caller','Anrufer'),t('callback','Rückrufnummer'),l('problem','Anliegen'),s('urgency','Dringlichkeit',['Normal','Hoch','Notfall'])]}
};
export const businessKinds=Object.keys(businessCatalog);
export type BusinessKind=string;
export function validateBusiness(kind:string,input:unknown):Record<string,string|number> {
 const entry=businessCatalog[kind];if(!entry || !input || typeof input!=='object' || Array.isArray(input))throw Error('Ungültiger Datensatz');
 const obj=input as Record<string,unknown>, out:Record<string,string|number>={};
 for(const f of entry.fields){
  const v=obj[f.key];if((v===undefined||v==='')&&f.optional)continue;
  if(f.type==='number'){
   if(typeof v!=='number'||!Number.isFinite(v)||v<(f.min??0)||v>(f.max??1e8))throw Error('Ungültiger Wert: '+f.label);
   if(/Cents|Minutes|minutes|Months/.test(f.key)&&!Number.isInteger(v))throw Error('Ganzzahl erforderlich: '+f.label);
   out[f.key]=v;
  }else{
   if(typeof v!=='string'||!v.trim()||v.length>10000)throw Error('Ungültiger Wert: '+f.label);
   if(f.type==='select'&&!f.options?.includes(v))throw Error('Ungültige Auswahl: '+f.label);
   if(f.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))throw Error('Ungültiges Datum: '+f.label);
   out[f.key]=v.trim();
  }
 }
 if(kind==='ABSENCE'&&out.to<out.from)throw Error('Enddatum vor Beginn');
 if(kind==='TRIP'&&Number(out.odoEnd)<Number(out.odoStart))throw Error('Kilometerstand rückwärts');
 if(kind==='EXPENSE'&&Number(out.taxCents)>Number(out.grossCents))throw Error('Steuer größer als Brutto');
 if(kind==='QUOTE'||kind==='INVOICE'){
  const tax=Math.round(Number(out.netCents)*Number(out.taxPercent)/100);
  out.taxCents=tax;out.grossCents=Number(out.netCents)+tax;
 }
 if(kind==='TRIP')out.distanceKm=Number(out.odoEnd)-Number(out.odoStart);
 if(kind==='TIME_ENTRY')out.balanceMinutes=Number(out.minutes)-Number(out.targetMinutes);
 if(kind==='MONITOR_READING')out.alert=Number(out.value)>Number(out.limit)?'Grenzwert überschritten':'Im Grenzwert';
 return out;
}
export type AlertRecord={id:string;kind:string;status:string;payload:Record<string,string|number>};
export function businessAlerts(records:AlertRecord[],today:string,leadDays=30){
 const now=Date.parse(today+'T00:00:00Z'),end=now+leadDays*86400000;
 const alerts:Array<{id:string;label:string;date:string;overdue:boolean}>=[];
 const add=(r:AlertRecord,label:string,date:unknown)=>{if(typeof date!=='string')return;const ts=Date.parse(date+'T00:00:00Z');if(Number.isFinite(ts)&&ts<=end)alerts.push({id:r.id,label,date,overdue:ts<now});};
 for(const r of records){
  if(r.status!=='APPROVED')continue;
  if(r.kind==='INVOICE')add(r,'Rechnung fällig',r.payload.dueDate);
  if(r.kind==='VEHICLE'){add(r,'HU fällig',r.payload.inspection);add(r,'Versicherung fällig',r.payload.insurance);}
  if(r.kind==='MAINTENANCE'){
   const start=String(r.payload.start),step=Number(r.payload.intervalMonths);
   if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!Number.isInteger(step)||step<1||step>120)continue;
   const d=new Date(start+'T00:00:00Z');if(!Number.isFinite(+d))continue;
   let months=step, next='';
   for(let i=0;i<2400;i++,months+=step){
    const first=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+months,1));
    const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
    const candidate=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),Math.min(d.getUTCDate(),last)));
    if(+candidate>=now){next=candidate.toISOString().slice(0,10);break;}
   }
   if(next)add(r,'Wartungstermin',next);
  }
  if(r.kind==='MONITOR_READING'&&r.payload.alert==='Grenzwert überschritten')add(r,'Messwert über Grenzwert',r.payload.date);
 }
 return alerts.sort((a,b)=>a.date.localeCompare(b.date));
}
