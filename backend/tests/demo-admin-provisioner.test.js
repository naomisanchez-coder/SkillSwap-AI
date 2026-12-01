import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const scriptUrl = new URL('../scripts/provision-demo-admin.js', import.meta.url);

test('provisioner ADMIN is demo-only, interactive, scrypt-backed and auditable', async () => {
  const source = await readFile(scriptUrl, 'utf8');
  assert.match(source, /DB_NAME !== 'skillswap_ai_demo'/);
  assert.match(source, /DB_USER !== 'skillswap_demo_app'/);
  assert.match(source, /CURRENT_USER\(\)/);
  assert.match(source, /version='011_operations_safety'/);
  assert.match(source, /process\.stdin\.isTTY/);
  assert.match(source, /hashPassword\(password\)/);
  assert.match(source, /admin_provision_events/);
  assert.doesNotMatch(source, /password\s*=\s*process\.argv/);
  assert.doesNotMatch(source, /console\.(?:log|info|error)\([^\n]*password/i);
});

test('provisioner fails closed before database access without explicit authorization', () => {
  const result = spawnSync(process.execPath, [scriptUrl.pathname], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No se provisionó la cuenta ADMIN/);
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /password|contraseña-local|DB_PASSWORD/i);
});
