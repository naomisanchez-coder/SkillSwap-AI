import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { demoRetirementConfiguration, retireDemoMentors } from '../database/demo-mentor-retirement.js';

let connection;
try {
  const [envPath, ...extra] = process.argv.slice(2);
  if (!envPath || extra.length || process.env.DEMO_RETIRE_ALLOW_WRITE !== 'yes') {
    throw Object.assign(new Error('Explicit demo retirement authorization required'),
      { code: 'DEMO_RETIRE_NOT_AUTHORIZED' });
  }
  const absolute = resolve(envPath);
  const status = await stat(absolute);
  if (!status.isFile() || (status.mode & 0o077) !== 0) {
    throw Object.assign(new Error('Private configuration must use mode 0600'),
      { code: 'DEMO_RETIRE_PRIVATE_CONFIG_INVALID' });
  }
  const env = dotenv.config({ path: absolute, override: true, quiet: true }).parsed ?? {};
  const config = demoRetirementConfiguration(env);
  connection = await mysql.createConnection(config);
  console.info(JSON.stringify(await retireDemoMentors(connection)));
} catch (error) {
  const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'DEMO_RETIRE_FAILED';
  console.error(`Demo mentor retirement stopped (${code}); no automatic cleanup.`);
  process.exitCode = 1;
} finally {
  try { await connection?.end(); } catch { process.exitCode = 1; }
}
