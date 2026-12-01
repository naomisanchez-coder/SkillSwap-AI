import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDemoAiConfig, installDemoEnvironment } from '../scripts/demo-ai-config.js';
import { readAiConfig } from '../src/config/ai.js';
const ai = { AI_ENABLED: 'true', AI_PROVIDER: 'gemini', AI_MODEL: 'gemini-validated-fixture', GEMINI_API_KEY: 'mock-private-key-for-offline-tests' };
test('demo: Gemini privado prevalece sobre plantilla y conserva SMTP, OTP e identidad demo', () => {
  const merged = applyDemoAiConfig({ AI_ENABLED: 'false', AI_MODEL: '', SMTP_ENABLED: 'true', OTP_HMAC_KEY_HEX: 'a'.repeat(64), DB_NAME: 'skillswap_ai_demo' }, { ...ai, AI_MAX_OUTPUT_TOKENS: '128' });
  assert.equal(merged.AI_ENABLED, 'true'); assert.equal(merged.AI_MODEL, ai.AI_MODEL);
  assert.equal(merged.SMTP_ENABLED, 'true'); assert.equal(merged.OTP_HMAC_KEY_HEX, 'a'.repeat(64));
  assert.equal(readAiConfig(merged).maximumOutputTokens, 300); assert.equal(readAiConfig(merged).timeoutMs, 30000);
  const target = { AI_API_KEY: 'stale-openai-fixture', GEMINI_API_KEY: 'stale', PATH: '/fixture' };
  installDemoEnvironment(merged, target);
  assert.equal(target.GEMINI_API_KEY, ai.GEMINI_API_KEY); assert.equal(target.AI_API_KEY, undefined);
  assert.equal(target.DB_NAME, 'skillswap_ai_demo'); assert.equal(target.PATH, '/fixture');
});
test('demo: configuración ausente o deshabilitada falla antes de iniciar Express', () => {
  for (const value of [{}, { ...ai, AI_ENABLED: 'false' }, { ...ai, GEMINI_API_KEY: '' }]) assert.throws(() => applyDemoAiConfig({}, value));
});

test('override privado: cambia solo modelo y timeout, conserva clave, SMTP y límite de salida', () => {
  const original = { ...ai }; const config = { SMTP_ENABLED: 'true', DB_NAME: 'skillswap_ai_demo' };
  const result = applyDemoAiConfig(config, original, { AI_MODEL: 'gemini-light-offline-fixture', AI_TIMEOUT_MS: '30000' });
  assert.equal(result.AI_MODEL, 'gemini-light-offline-fixture'); assert.equal(result.GEMINI_API_KEY, original.GEMINI_API_KEY);
  assert.equal(original.AI_MODEL, ai.AI_MODEL); assert.equal(result.SMTP_ENABLED, 'true');
  assert.equal(result.DB_NAME, 'skillswap_ai_demo'); assert.equal(readAiConfig(result).maximumOutputTokens, 300);
  for (const override of [{ GEMINI_API_KEY: 'replacement' }, { SMTP_ENABLED: 'false' }, { DB_NAME: 'other' }, { AI_MAX_OUTPUT_TOKENS: '1000' }, { AI_TIMEOUT_MS: '60000' }, { AI_MODEL: '' }]) assert.throws(() => applyDemoAiConfig(config, original, override));
});

test('lector de override: ausente conserva configuración; rechaza permisos abiertos y cambios ajenos a IA', async () => {
  const { mkdtemp, writeFile, chmod, unlink, rmdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { readLocalAiOverride } = await import('../scripts/start-integrated-demo.js');
  const root = await mkdtemp(join(tmpdir(), 'skillswap-ai-override-')); const file = join(root, '.env.ai.override.local');
  try {
    assert.deepEqual(await readLocalAiOverride(file), {});
    await writeFile(file, 'AI_MODEL=gemini-light-offline-fixture\nAI_TIMEOUT_MS=30000\n', { mode: 0o600 });
    assert.equal((await readLocalAiOverride(file)).AI_MODEL, 'gemini-light-offline-fixture');
    await chmod(file, 0o644); await assert.rejects(readLocalAiOverride(file), /0600/);
    await chmod(file, 0o600); await writeFile(file, 'SMTP_ENABLED=false\n'); await assert.rejects(readLocalAiOverride(file), /solo admite/);
  } finally { await unlink(file).catch(() => {}); await rmdir(root); }
});

test('arranque LAN acepta solo una IPv4 privada realmente asignada al Mac', async () => {
  const { resolveLanHost } = await import('../scripts/start-integrated-demo.js');
  const interfaces = { en0: [{ family: 'IPv4', internal: false, address: '192.168.1.14' }],
    lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }] };
  assert.equal(resolveLanHost(undefined, interfaces), '127.0.0.1');
  assert.equal(resolveLanHost('--lan=192.168.1.14', interfaces), '192.168.1.14');
  for (const value of ['--lan', '--lan=192.168.1.99', '--lan=8.8.8.8', '--lan=127.0.0.1', '--lan=bad']) {
    assert.throws(() => resolveLanHost(value, interfaces));
  }
});

test('configuración demo no monta la misma raíz privada como lectura y escritura', async () => {
  const { readDemoConfig } = await import('../scripts/start-integrated-demo.js');
  const config = await readDemoConfig(new URL('../', import.meta.url).pathname);
  assert.equal(config.PRIVATE_STORAGE_READ_ONLY_ROOT, undefined);
  assert.match(config.PRIVATE_STORAGE_ROOT, /\.private-storage\/demo$/);
});
