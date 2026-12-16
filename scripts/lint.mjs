import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const base = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const roots = [join(base,'apps'), join(base,'packages')];
let files=[];
function walk(d){ for(const e of readdirSync(d,{withFileTypes:true})){ const p=join(d,e.name); if(e.isDirectory()){ if(!['node_modules','dist','.git'].includes(e.name)) walk(p); } else if(/\.(ts|tsx|js|mjs)$/.test(e.name) && !p.includes('.test.')) files.push(p); } }
for(const r of roots) walk(r);
const bad=[];
for(const f of files){ const t=readFileSync(f,'utf8');
  if(/\bconsole\.log\(.*(secret|password|token)/i.test(t)) bad.push(`secret-log:${f.replace(base+'/','')}`);
  if(/TODO\s+SECURITY_BYPASS/i.test(t)) bad.push(`security-bypass:${f.replace(base+'/','')}`);
  if(/app\.post\(\'\/auth\/register\'/.test(t)===false && f.endsWith('app.ts')) {} // sanity noop
}
if(bad.length){ console.error('LINT FAIL'); bad.forEach(b=>console.error(b)); process.exit(1); }
console.log(`lint ok (${files.length} source files checked)`);
