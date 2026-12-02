import dotenv from 'dotenv';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createDatabase } from '../src/config/db.js';
import { applyHistoricalCreditComplements, historicalComplementConfiguration,
  inspectHistoricalCreditComplements } from '../database/historical-credit-complement.js';

let database;
try {
  const [envPath, ...extra] = process.argv.slice(2);
  if (!envPath || extra.length) throw Object.assign(new Error('Private configuration required'),
    { code: 'HISTORICAL_COMPLEMENT_ARGUMENTS_INVALID' });
  const absolute = resolve(envPath);
  const status = await stat(absolute);
  if (!status.isFile() || (status.mode & 0o077) !== 0) throw Object.assign(
    new Error('Private configuration must use mode 0600'), { code: 'HISTORICAL_COMPLEMENT_PRIVATE_CONFIG_INVALID' });
  const privateEnv = dotenv.config({ path: absolute, override: true, quiet: true }).parsed ?? {};
  const config = historicalComplementConfiguration(privateEnv);
  database = createDatabase(config);
  const result = process.env.HISTORICAL_CREDIT_COMPLEMENT_ALLOW_WRITE === 'yes'
    ? await applyHistoricalCreditComplements(database, config)
    : await inspectHistoricalCreditComplements(database, config);
  console.info(JSON.stringify(result));
} catch (error) {
  const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'HISTORICAL_COMPLEMENT_FAILED';
  console.error(`Historical credit complement stopped (${code}); no automatic cleanup.`);
  process.exitCode = 1;
} finally {
  try { await database?.close(); } catch { process.exitCode = 1; }
}
