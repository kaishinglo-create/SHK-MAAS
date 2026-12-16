import test from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd: string, env?: NodeJS.ProcessEnv) {
  return execSync(cmd, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
}

test('migration SQL applies to clean postgres and enforces constraints', { timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'maas-pg-'));
  const data = join(dir, 'data');
  const log = join(dir, 'pg.log');
  const port = 55432;
  const bin = '/usr/lib/postgresql/17/bin';
  try {
    run(`${bin}/initdb -D ${data} --auth=trust --username=postgres`);
    run(`${bin}/pg_ctl -D ${data} -o "-p ${port} -h 127.0.0.1 -k ${dir}" -w -l ${log} start`);
    run(`${bin}/createdb -h 127.0.0.1 -p ${port} -U postgres maas_test`);
    const mig = new URL('../prisma/migrations/0001_init/migration.sql', import.meta.url).pathname;
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -f ${mig}`);
    // seed-like inserts
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -c "INSERT INTO \\"Role\\"(name,description) VALUES ('ADMIN','Admin');"`);
    run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -c "INSERT INTO \\"User\\"(email,\\"displayName\\",\\"passwordHash\\",\\"roleId\\") SELECT 'admin@maas.local','Admin','x',id FROM \\"Role\\" WHERE name='ADMIN';"`);
    const out = run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -t -A -c "SELECT count(*) FROM \\"Role\\";"`);
    assert.equal(out.trim(), '1');
    // FK/unique constraint check
    let failed = false;
    try {
      run(`${bin}/psql -h 127.0.0.1 -p ${port} -U postgres -d maas_test -v ON_ERROR_STOP=1 -c "INSERT INTO \\"User\\"(email,\\"displayName\\",\\"passwordHash\\",\\"roleId\\") VALUES ('x@x.de','X','x','missing');"`);
    } catch { failed = true; }
    assert.equal(failed, true);
  } finally {
    try { run(`${bin}/pg_ctl -D ${data} -m fast stop`); } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
});
