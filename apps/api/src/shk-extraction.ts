import { spawn } from 'node:child_process';
export function extractHints(text:string) {
 const clean=text.replace(/\r/g,'').slice(0,20000);
 const amounts=[...clean.matchAll(/(?:gesamt|brutto|summe)\s*[:€ ]*([\d.]+,\d{2})/gi)].map(m=>Math.round(Number(m[1].replace(/\./g,'').replace(',','.'))*100)).filter(Number.isSafeInteger);
 const serial=clean.match(/(?:seriennummer|serial(?:\s*no\.?)?|s\/n)\s*[:# ]+([A-Z0-9-]{4,40})/i)?.[1];
 const model=clean.match(/(?:modell|model|typ)\s*[:# ]+([A-Z0-9-]{3,40})/i)?.[1];
 return {text:clean,grossCentsCandidates:amounts.slice(0,5),serialCandidate:serial??null,modelCandidate:model??null,requiresReview:true};
}
export function localExtract(bytes:Buffer, format:'image'|'pdf'):Promise<string>{
 const command=format==='pdf'?'pdftotext':'tesseract';
 const args=format==='pdf'?['-layout','-','-']:['stdin','stdout','-l','deu+eng'];
 return new Promise((resolve,reject)=>{
  const child=spawn(command,args,{stdio:['pipe','pipe','pipe'],shell:false});
  let output='',failed=false;
  const fail=()=>{if(failed)return;failed=true;clearTimeout(timer);child.kill();reject(Error('Lokale Texterkennung nicht verfügbar oder abgebrochen'));};
  const timer=setTimeout(fail,15000);
  child.on('error',fail);child.stdin.on('error',()=>{});
  child.stdout.on('data',(b:Buffer)=>{output+=b.toString('utf8');if(output.length>100000)fail();});
  child.stderr.resume();
  child.on('close',code=>{clearTimeout(timer);if(failed)return;if(code!==0){fail();return;}resolve(output);});
  child.stdin.end(bytes);
 });
}
