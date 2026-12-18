import { execSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';

const root = resolve(import.meta.dirname, '..');
const bin = '/usr/lib/postgresql/17/bin';
const host = process.env.MAAS_E2E_HOST || '127.0.0.1';
const pgPort = Number(process.env.MAAS_E2E_PG_PORT || 55432);
const apiPort = Number(process.env.MAAS_E2E_API_PORT || 3101);
const webPort = Number(process.env.MAAS_E2E_WEB_PORT || 4173);
const monteurPort = Number(process.env.MAAS_E2E_MONTEUR_PORT || 4174);
const grepArg = process.env.MAAS_E2E_GREP || '';
const keep = process.env.MAAS_E2E_KEEP === '1';

for (const [name, port] of [['pgPort', pgPort], ['apiPort', apiPort], ['webPort', webPort], ['monteurPort', monteurPort]]) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid ${name}: ${port}`);
}
const ports = new Map([['postgres', pgPort], ['api', apiPort], ['web', webPort], ['monteur', monteurPort]]);
const seen = new Set();
for (const [n, p] of ports) {
  if (seen.has(p)) throw new Error(`Port collision in run config: ${p} (${n})`);
  seen.add(p);
}

const baseApi = `http://${host}:${apiPort}`;
const baseWeb = `http://${host}:${webPort}`;
const baseMonteur = `http://${host}:${monteurPort}`;
const corsOrigin = `${baseWeb},${baseMonteur}`;

const runStamp = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = process.env.MAAS_E2E_RUN_DIR || join('/tmp/opencode', `maas-e2e-run-${runStamp}-${process.pid}`);
mkdirSync(runDir, { recursive: true });

// minimal concurrency guard: avoid competing harness runs
const lockPath = '/tmp/opencode/maas-browser-acceptance.lock';
if (existsSync(lockPath)) {
  try {
    const prev = JSON.parse(readFileSync(lockPath, 'utf8'));
    if (prev?.pid && prev.pid !== process.pid) {
      try { process.kill(prev.pid, 0);
        const cmd = readFileSync(`/proc/${prev.pid}/cmdline`, 'utf8');
        if (cmd.includes('browser-acceptance')) {
          throw new Error(`Konkurrierender Harness-Lauf scheint aktiv (pid ${prev.pid}, runDir=${prev.runDir}). Kein zweiter Lauf gestartet.`);
        }
      } catch (e) {
        if (String(e?.message||e).includes('Konkurrierender Harness-Lauf')) throw e;
        // stale lock, ignore
      }
    }
  } catch (e) {
    if (String(e?.message||e).includes('Konkurrierender Harness-Lauf')) throw e;
  }
}
writeFileSync(lockPath, JSON.stringify({ pid: process.pid, runDir, startedAt: new Date().toISOString() }));
const logPath = join(runDir, 'run.log');
const resultPath = join(runDir, 'result.json');

const logLines = [];
function log(...a) {
  const line = `[browser-acceptance] ${a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ')}`;
  console.log(line);
  logLines.push(line);
}
function saveLog() { writeFileSync(logPath, logLines.join('\n') + '\n'); }

function run(cmd, opts = {}) {
  return execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}

async function portFree(port) {
  return await new Promise((resolvePromise) => {
    const srv = net.createServer();
    srv.once('error', () => resolvePromise(false));
    srv.once('listening', () => srv.close(() => resolvePromise(true)));
    srv.listen(port, host);
  });
}

async function assertPortsFree() {
  for (const [name, port] of ports) {
    const free = await portFree(port);
    if (!free) {
      throw new Error(`Port belegt (${name} ${host}:${port}). Kein fremder Prozess wird beendet. Lauf abgebrochen.`);
    }
  }
}

async function waitForHttp(url, name, timeoutMs = 60000) {
  const start = Date.now();
  let lastErr = '';
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok || r.status < 500) { log(name, 'http-ready', r.status); return r.status; }
      lastErr = `status ${r.status}`;
    } catch (e) { lastErr = String(e?.message || e); }
    await delay(500);
  }
  throw new Error(`Timeout waiting for ${name}: ${url} (${lastErr})`);
}

async function fetchText(url) {
  const r = await fetch(url);
  const body = await r.text();
  return { status: r.status, body };
}

function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function cmdline(pid) {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { return ''; }
}

const dir = mkdtempSync(join(tmpdir(), 'maas-e2e-'));
const data = join(dir, 'data');
const logsDir = join(dir, 'logs');
mkdirSync(logsDir, { recursive: true });

const owned = { pgDataDir: data, api: null, web: null, monteur: null, pgStarted: false };
const result = {
  status: 'INTERRUPTED',
  startedAt: new Date().toISOString(),
  finishedAt: null,
  runDir,
  config: { host, pgPort, apiPort, webPort, monteurPort, baseApi, baseWeb, baseMonteur, corsOrigin },
  pids: {},
  exitCode: null,
  signal: null,
  error: null,
  tests: null,
  artifacts: { logPath, resultPath },
};
function writeResult() { result.finishedAt = new Date().toISOString(); writeFileSync(resultPath, JSON.stringify(result, null, 2)); saveLog(); }

function ownsPid(pid, marker) {
  if (!pidAlive(pid)) return false;
  const c = cmdline(pid);
  return marker ? c.includes(marker) : true;
}

async function cleanup(reason) {
  log('cleanup start', reason || '');
  // copy service logs to run dir for evidence
  try {
    const { cpSync } = await import('node:fs');
    for (const f of ['api.log','web.log','monteur.log','pg.log','seed.log','pg-start.log','initdb.log']) {
      const src = join(logsDir, f);
      if (existsSync(src)) cpSync(src, join(runDir, f));
    }
  } catch (e) { log('log copy warning', String(e?.message||e)); }
  // stop only own services (process group, since npm spawns child vite)
  for (const name of ['monteur', 'web', 'api']) {
    const pid = owned[name];
    if (!pid) continue;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} }
  }
  await delay(800);
  for (const name of ['monteur', 'web', 'api']) {
    const pid = owned[name];
    if (!pid) continue;
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} }
  }
  if (owned.pgStarted) {
    try { run(`${bin}/pg_ctl -D "${data}" -m fast stop`, { timeout: 30000 }); } catch (e) { log('pg stop warning', String(e?.message || e)); }
  }
  if (!keep) {
    try { rmSync(dir, { recursive: true, force: true }); } catch (e) { log('tmp cleanup warning', String(e?.message || e)); }
  } else {
    log('keeping temp dir', dir);
  }
  try {
    const lockPath = '/tmp/opencode/maas-browser-acceptance.lock';
    if (existsSync(lockPath)) {
      const cur = JSON.parse(readFileSync(lockPath,'utf8'));
      if (cur?.pid === process.pid) rmSync(lockPath, { force: true });
    }
  } catch {}
  log('cleanup done');
}

let cleaning = false;
async function shutdown(status, error, exitCode, signal) {
  if (cleaning) return;
  cleaning = true;
  result.status = status;
  if (error) result.error = String(error?.stack || error);
  if (exitCode !== undefined) result.exitCode = exitCode;
  if (signal !== undefined) result.signal = signal;
  try { await cleanup(status); } catch (e) { log('cleanup error', String(e?.message || e)); }
  writeResult();
}

process.on('SIGINT', () => { void shutdown('INTERRUPTED', 'SIGINT', null, 'SIGINT').finally(() => process.exit(130)); });
process.on('SIGTERM', () => { void shutdown('INTERRUPTED', 'SIGTERM', null, 'SIGTERM').finally(() => process.exit(143)); });

async function preflight() {
  // API
  const health = await fetchText(`${baseApi}/health/ready`);
  if (health.status !== 200 || !health.body.includes('"status":"ready"')) {
    throw new Error(`API preflight fehlgeschlagen: ${baseApi}/health/ready status=${health.status} body=${health.body.slice(0, 200)}`);
  }
  // Web identity marker
  const web = await fetchText(`${baseWeb}/`);
  if (!web.body.includes('MAAS Office AI')) {
    throw new Error(`Web preflight fehlgeschlagen: ${baseWeb}/ liefert nicht die Büro-App (Marker "MAAS Office AI" fehlt). status=${web.status} body-start=${web.body.slice(0, 200)}`);
  }
  // Monteur identity marker
  const mon = await fetchText(`${baseMonteur}/`);
  if (!mon.body.includes('MAAS Monteur')) {
    throw new Error(`Monteur preflight fehlgeschlagen: ${baseMonteur}/ liefert nicht die Monteur-App (Marker "MAAS Monteur" fehlt). status=${mon.status} body-start=${mon.body.slice(0, 200)}`);
  }
  log('preflight ok (API ready + web marker + monteur marker)');
}

function spawnOwned(name, cmd, args, env, logFile) {
  const child = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const out = [];
  const onData = (chunk) => { const s = String(chunk); out.push(s); try { writeFileSync(logFile, out.join('')); } catch {} };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code, signal) => { log(`${name} exited`, { code, signal }); });
  owned[name] = child.pid;
  result.pids[name] = { pid: child.pid, cmd, args, logFile };
  log(`started ${name}`, { pid: child.pid, port: ports.get(name) });
  return child;
}

async function main() {
  log('run dir', runDir);
  log('config', result.config);
  await assertPortsFree();
  log('ports free');

  run(`${bin}/initdb -D "${data}" --auth=trust --username=postgres > "${join(logsDir,'initdb.log')}" 2>&1`);
  run(`${bin}/pg_ctl -D "${data}" -o "-p ${pgPort} -h ${host} -k ${dir}" -w -l "${join(logsDir,'pg.log')}" start > "${join(logsDir,'pg-start.log')}" 2>&1`);
  owned.pgStarted = true;
  result.pids.postgres = { port: pgPort, dataDir: data, logFile: join(logsDir,'pg.log') };
  run(`${bin}/createdb -h ${host} -p ${pgPort} -U postgres maas_e2e`);

  const migrations = [
    '0001_init','0002_workflow_job_engine','0003_workflow_start_idempotency','0004_work_order_report',
    '0005_work_order_report_review','0006_quote_drafts','0007_quote_versions','0008_invoice_drafts_payments',
    '0009_payment_allocation_correction_ref','0010_payment_record_reversal','0011_material_ledger'
  ];
  const dbUrl = `postgresql://postgres@${host}:${pgPort}/maas_e2e?schema=public`;
  for (const m of migrations) {
    run(`${bin}/psql -h ${host} -p ${pgPort} -U postgres -d maas_e2e -v ON_ERROR_STOP=1 -f "packages/db/prisma/migrations/${m}/migration.sql" > "${join(logsDir,`migrate-${m}.log`)}" 2>&1`);
  }
  log('migrated');

  const envCommon = {
    DATABASE_URL: dbUrl,
    MAAS_JWT_SECRET: 'e2e-jwt-secret-0123456789abcdef-LOCAL',
    MAAS_DEVICE_ENROLL_SECRET: 'e2e-device-enroll-secret-LOCAL-0001',
    MAAS_ALLOW_PUBLIC_REGISTRATION: 'false',
    MAAS_CALL_RECORDING_DEFAULT: 'false',
    MAAS_ALLOW_LEGACY_PASSWORD_MIGRATION: 'false',
    MAAS_CORS_ORIGIN: corsOrigin,
  };

  run(`node --import tsx e2e/seed.mjs > "${join(logsDir,'seed.log')}" 2>&1`, { env: { ...process.env, ...envCommon } });
  log('seeded');

  spawnOwned('api', 'node', ['--import', 'tsx', 'apps/api/src/index.ts'], { ...envCommon, PORT: String(apiPort), HOST: host }, join(logsDir, 'api.log'));
  spawnOwned('web', 'npm', ['run', '-w', '@maas/web', 'dev', '--', '--host', host, '--port', String(webPort), '--strictPort'], { VITE_API_URL: baseApi }, join(logsDir, 'web.log'));
  spawnOwned('monteur', 'npm', ['run', '-w', '@maas/monteur', 'dev', '--', '--host', host, '--port', String(monteurPort), '--strictPort'], { VITE_API_URL: baseApi }, join(logsDir, 'monteur.log'));

  // readiness + identity
  await waitForHttp(`${baseApi}/health/ready`, 'api', 90000);
  await waitForHttp(`${baseWeb}/`, 'web', 120000);
  await waitForHttp(`${baseMonteur}/`, 'monteur', 120000);

  // fail fast if any own service died
  for (const name of ['api', 'web', 'monteur']) {
    if (!pidAlive(owned[name])) {
      throw new Error(`Eigener Dienst ${name} (pid ${owned[name]}) ist vor Preflight beendet. Siehe ${result.pids[name]?.logFile}`);
    }
  }
  await preflight();

  const pwArgs = ['playwright', 'test', '--config=playwright.config.ts', '--reporter=line'];
  const extra = process.argv.slice(2);
  const passthrough = extra[0] === '--' ? extra.slice(1) : extra;
  const grep = grepArg || (passthrough.includes('-g') ? null : null);
  if (grepArg && !passthrough.includes('-g') && !passthrough.includes('--grep')) pwArgs.push('-g', grepArg);
  pwArgs.push(...passthrough);
  log('playwright args', pwArgs.join(' '));

  const pw = spawn('npx', pwArgs, {
    cwd: root,
    env: { ...process.env, DATABASE_URL: dbUrl, E2E_BASE_WEB: baseWeb, E2E_BASE_MONTEUR: baseMonteur, E2E_BASE_API: baseApi },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  result.pids.playwright = { pid: pw.pid, args: pwArgs };
  const pwOut = [];
  const onPw = (chunk) => { const s = String(chunk); pwOut.push(s); process.stdout.write(s); try { writeFileSync(join(runDir, 'playwright.log'), pwOut.join('')); } catch {} };
  pw.stdout.on('data', onPw);
  pw.stderr.on('data', onPw);

  const exitCode = await new Promise((resolvePromise) => pw.on('close', (code, signal) => resolvePromise({ code, signal })));
  writeFileSync(join(runDir, 'playwright.log'), pwOut.join(''));
  log('playwright exit', exitCode);

  result.exitCode = exitCode.code;
  result.signal = exitCode.signal;
  // parse summary
  const out = pwOut.join('');
  const m = out.match(/(\d+)\s+passed.*?(\d+)\s+failed|(\d+)\s+passed/);
  result.tests = { rawSummary: (out.match(/\n\s*\d+\s+(passed|failed|skipped).*$/gm) || []).slice(-5).map(s=>s.trim()) };

  if (exitCode.signal) {
    await shutdown('INTERRUPTED', `playwright signal ${exitCode.signal}`, exitCode.code, exitCode.signal);
    process.exit(exitCode.code ?? 1);
  }
  if (exitCode.code === 0) {
    await shutdown('PASS', null, 0, null);
    process.exit(0);
  }
  await shutdown('FAIL', null, exitCode.code, null);
  process.exit(exitCode.code ?? 1);
}

main().catch(async (err) => {
  log('FATAL', String(err?.stack || err));
  await shutdown('FAIL', err, 1, null);
  process.exit(1);
});
