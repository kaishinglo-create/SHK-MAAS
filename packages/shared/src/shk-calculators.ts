export type Field = { key: string; label: string; unit: string; min: number; max: number; initial: number };
export type Calculator = { id: string; label: string; fields: Field[]; unit: string; note: string; calculate: (v: Record<string,number>) => number };
const f=(key:string,label:string,unit:string,min:number,max:number,initial:number):Field=>({key,label,unit,min,max,initial});
const area=f('area','Fläche','m²',0.01,100000,20);
const volume=f('volume','Volumen','m³',0.01,1000000,60);
const power=f('power','Leistung','kW',0.001,100000,10);
const hours=f('hours','Betriebsstunden','h',0,8760,1800);
const delta=f('delta','Temperaturdifferenz','K',0,150,20);
const flow=f('flow','Volumenstrom','m³/h',0.001,100000,1);
const diameter=f('diameter','Innendurchmesser','mm',0.1,5000,25);
const price=f('price','Preis','€/kWh',0,100,0.12);
const rough='Überschlag mit vereinfachten Annahmen. Fachplanung und Normnachweis separat prüfen.';
export const calculators:Calculator[]=[
 {id:'room-area',label:'Raum · Grundfläche',fields:[f('length','Länge','m',0.01,1000,5),f('width','Breite','m',0.01,1000,4)],unit:'m²',note:'Rechteckiger Raum. Für unregelmäßige Räume Teilflächen addieren.',calculate:v=>v.length*v.width},
 {id:'room-volume',label:'Raum · Volumen',fields:[area,f('height','Raumhöhe','m',0.1,100,2.5)],unit:'m³',note:'Manuell gemessene Grundfläche mal mittlere Höhe.',calculate:v=>v.area*v.height},
 {id:'window-area',label:'Fenster · Gesamtfläche',fields:[f('width','Breite','m',0.01,100,1.2),f('height','Höhe','m',0.01,100,1.4),f('count','Anzahl','',1,1000,2)],unit:'m²',note:rough,calculate:v=>v.width*v.height*v.count},
 {id:'pressure-loss',label:'Rohr · Druckverlust',fields:[f('lambda','Rohrreibungszahl','',0.001,1,0.03),f('length','Länge','m',0,100000,20),diameter,f('velocity','Geschwindigkeit','m/s',0,20,0.8),f('density','Dichte','kg/m³',0.1,2000,998)],unit:'Pa',note:'Darcy-Weisbach mit vorgegebener Reibungszahl. Einzelwiderstände fehlen.',calculate:v=>v.lambda*v.length/(v.diameter/1000)*v.density*v.velocity**2/2},
 {id:'heat-transmission',label:'Heizlast · Transmission',fields:[area,f('u','U-Wert','W/(m²K)',0,20,0.3),delta],unit:'W',note:rough,calculate:v=>v.area*v.u*v.delta},
 {id:'heat-ventilation',label:'Heizlast · Lüftung',fields:[volume,f('air','Luftwechsel','1/h',0,20,0.5),delta],unit:'W',note:'Näherung mit 0,34 Wh/(m³K) für Luft. Keine vollständige DIN EN 12831 Berechnung.',calculate:v=>0.34*v.volume*v.air*v.delta},
 {id:'heat-load',label:'Heizlast · Raumüberschlag',fields:[area,f('u','Mittlerer U-Wert','W/(m²K)',0,20,0.5),volume,f('air','Luftwechsel','1/h',0,20,0.5),delta],unit:'W',note:'Fläche als gesamte wärmeübertragende Hülle eingeben. Keine Zuschläge oder Wärmebrücken enthalten.',calculate:v=>(v.area*v.u+0.34*v.volume*v.air)*v.delta},
 {id:'water-flow',label:'Heizwasser · Volumenstrom',fields:[power,f('spread','Spreizung','K',0.1,100,20)],unit:'m³/h',note:'Wasser näherungsweise mit 1,163 kWh/(m³K).',calculate:v=>v.power/(1.163*v.spread)},
 {id:'water-power',label:'Heizwasser · Wärmeleistung',fields:[flow,f('spread','Spreizung','K',0,100,20)],unit:'kW',note:'Näherung für Wasser ohne Glykol.',calculate:v=>1.163*v.flow*v.spread},
 {id:'pipe-velocity',label:'Rohr · Strömungsgeschwindigkeit',fields:[flow,diameter],unit:'m/s',note:'Verdrängungsfläche aus Innendurchmesser, ohne Druckverlust.',calculate:v=>(v.flow/3600)/(Math.PI*(v.diameter/2000)**2)},
 {id:'pipe-size',label:'Rohr · Innendurchmesser',fields:[flow,f('velocity','Geschwindigkeit','m/s',0.01,20,0.8)],unit:'mm',note:'Kontinuierlicher Innendurchmesser. Nennweiten und Druckverlust separat prüfen.',calculate:v=>2000*Math.sqrt(v.flow/3600/v.velocity/Math.PI)},
 {id:'pipe-volume',label:'Rohr · Wasserinhalt',fields:[diameter,f('length','Rohrlänge','m',0,100000,30)],unit:'l',note:rough,calculate:v=>Math.PI*(v.diameter/2000)**2*v.length*1000},
 {id:'floor-power',label:'Fußbodenheizung · Flächenleistung',fields:[area,f('flux','Angenommene Wärmestromdichte','W/m²',0,300,65)],unit:'W',note:'Wärmestromdichte ist eine Eingabe. Aufbau und zulässige Oberflächentemperatur prüfen.',calculate:v=>v.area*v.flux},
 {id:'radiator',label:'Heizkörper · Leistungsumrechnung',fields:[f('rated','Nennleistung','W',1,100000,1500),f('actual','Mittlere Übertemperatur','K',0,100,30),f('nominal','Nennübertemperatur','K',0.1,100,50),f('exponent','Heizkörperexponent','',0.5,2,1.3)],unit:'W',note:'Potenzgesetz als Näherung. Herstellerwerte und logarithmische Übertemperatur beachten.',calculate:v=>v.rated*(v.actual/v.nominal)**v.exponent},
 {id:'heat-pump',label:'Wärmepumpe · Stromaufnahme',fields:[power,f('cop','COP am Betriebspunkt','',1,15,3.5)],unit:'kW',note:'COP gilt für einen Betriebspunkt. Jahresverbrauch erfordert eine Jahresarbeitszahl.',calculate:v=>v.power/v.cop},
 {id:'annual-heat-pump',label:'Wärmepumpe · Jahresstrom',fields:[f('heat','Jahreswärme','kWh',0,100000000,18000),f('jaz','Jahresarbeitszahl','',1,15,3.5)],unit:'kWh',note:rough,calculate:v=>v.heat/v.jaz},
 {id:'energy-cost',label:'Betriebskosten · Strom',fields:[power,hours,price],unit:'€',note:'Konstante elektrische Leistungsaufnahme und Arbeitspreis, ohne Grundpreis.',calculate:v=>v.power*v.hours*v.price},
 {id:'buffer',label:'Puffer · Speicherenergie',fields:[f('litres','Wasservolumen','l',0,1000000,500),delta],unit:'kWh',note:'Wasser mit etwa 1,163 Wh/(l K), ohne Verluste.',calculate:v=>v.litres*0.001163*v.delta},
 {id:'solar',label:'Photovoltaik · Jahresertrag',fields:[f('kwp','Anlagenleistung','kWp',0.01,100000,10),f('yield','Spezifischer Ertrag','kWh/kWp',0,2500,950)],unit:'kWh',note:'Standort, Ausrichtung und Verschattung müssen im spezifischen Ertrag berücksichtigt sein.',calculate:v=>v.kwp*v.yield},
 {id:'cooling',label:'Kühlung · Sensible Luftleistung',fields:[flow,delta],unit:'W',note:'Luft sensible Leistung, ohne Feuchte- und interne Lasten.',calculate:v=>0.34*v.flow*v.delta},
 {id:'sound',label:'Schall · Freifeld-Abschätzung',fields:[f('level','Schallleistungspegel','dB(A)',0,160,60),f('distance','Abstand','m',0.1,10000,5),f('directivity','Richtfaktor Q','',0.1,20,2)],unit:'dB(A)',note:'Punktquelle im freien Feld. Reflexionen, Tonhaltigkeit und Immissionsregeln fehlen.',calculate:v=>v.level+10*Math.log10(v.directivity/(4*Math.PI*v.distance**2))},
 {id:'water-exchange',label:'Trinkwasser · Leitungsinhalt',fields:[diameter,f('length','Leitungslänge','m',0,100000,20)],unit:'l',note:'Geometrischer Inhalt. Hygiene und Dimensionierung nach geltenden Regeln prüfen.',calculate:v=>Math.PI*(v.diameter/2000)**2*v.length*1000},
 {id:'hydraulic-balance',label:'Hydraulik · Teilstrom',fields:[f('total','Gesamtvolumenstrom','l/h',0,1000000,800),f('share','Anteil','%',0,100,25)],unit:'l/h',note:'Aufteilung nach vorgegebenem Leistungsanteil. Ventilautorität und Druckverlust separat prüfen.',calculate:v=>v.total*v.share/100}
];
export function calculateShk(id:string,values:Record<string,unknown>) {
 const tool=calculators.find(x=>x.id===id); if(!tool) throw Error('Unbekannter Rechner');
 const v:Record<string,number>={};
 for(const f of tool.fields){const n=values[f.key];if(typeof n!=='number'||!Number.isFinite(n)||n<f.min||n>f.max)throw Error('Ungültiger Wert: '+f.label);v[f.key]=n;}
 const result=tool.calculate(v);if(!Number.isFinite(result))throw Error('Ungültiges Ergebnis');
 return {id:tool.id,value:Math.round(result*1000)/1000,unit:tool.unit,note:tool.note};
}
