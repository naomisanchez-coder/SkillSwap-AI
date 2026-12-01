import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import dotenv from 'dotenv';
import { createDatabase } from '../src/config/db.js';
import { hashPassword } from '../src/modules/auth/password.service.js';

async function hidden(prompt) {
  if (!process.stdin.isTTY || !process.stdout.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Interactive terminal required');
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  let value = '';
  try {
    return await new Promise((resolveValue, reject) => {
      const receive = chunk => {
        for (const character of chunk) {
          if (character === '\u0003') { process.stdin.off('data', receive); reject(new Error('Cancelled')); return; }
          if (character === '\r' || character === '\n') { process.stdin.off('data', receive); resolveValue(value); return; }
          if (character === '\u007f') value = value.slice(0, -1);
          else if (character >= ' ') value += character;
        }
      };
      process.stdin.on('data', receive);
    });
  } finally { process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); }
}

let database;
try {
  const [envPath, ...extra] = process.argv.slice(2);
  if (!envPath || extra.length || process.env.DEMO_ADMIN_ALLOW_WRITE !== 'yes') throw new Error('Authorization required');
  const config = dotenv.config({ path: resolve(envPath), override: true, quiet: true }).parsed ?? {};
  if (config.DB_HOST !== '127.0.0.1' || config.DB_PORT !== '3306' || config.DB_NAME !== 'skillswap_ai_demo' ||
      config.DB_USER !== 'skillswap_demo_app' || !config.DB_PASSWORD) throw new Error('Invalid demo configuration');
  database = createDatabase({ host: config.DB_HOST, port: 3306, database: config.DB_NAME,
    user: config.DB_USER, password: config.DB_PASSWORD });
  const [[identity]] = await database.execute('SELECT DATABASE() db,CURRENT_USER() account');
  const [migration] = await database.execute("SELECT checksum FROM schema_migrations WHERE version='011_operations_safety'", []);
  if (identity.db !== 'skillswap_ai_demo' || identity.account !== 'skillswap_demo_app@127.0.0.1' || migration.length !== 1) {
    throw new Error('Demo schema is not ready');
  }
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  const email = (await reader.question('Correo ADMIN autorizado: ')).trim().toLowerCase();
  reader.close();
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254 || /[\r\n\0]/.test(email)) throw new Error('Invalid email');
  const password = await hidden('Contraseña (entrada oculta): ');
  const confirmation = await hidden('Confirmar contraseña (entrada oculta): ');
  if (password !== confirmation || [...password].length < 8 || [...password].length > 128 ||
      Buffer.byteLength(password, 'utf8') > 512) throw new Error('Invalid password');
  const passwordHash = await hashPassword(password);
  const userId = randomUUID(), eventId = randomUUID();
  await database.transaction(async tx => {
    const [provisioned] = await tx.execute('SELECT admin_user_id FROM admin_provision_events FOR UPDATE', []);
    if (provisioned.length) throw new Error('Demo administrator already provisioned');
    const [existing] = await tx.execute('SELECT id FROM users WHERE email=? FOR UPDATE', [email]);
    if (existing.length) throw new Error('Email already registered');
    await tx.execute(`INSERT INTO users (id,first_name,last_name,email,password_hash,role,status,email_verified_at)
      VALUES (?,?,?,?,?,'ADMIN','ACTIVE',UTC_TIMESTAMP(6))`,
    [userId, 'Administración', 'Demostración', email, passwordHash]);
    await tx.execute(`INSERT INTO admin_provision_events (id,admin_user_id) VALUES (?,?)`, [eventId, userId]);
  });
  console.info(`Cuenta ADMIN demo provisionada de forma auditable. Identificador: ${userId}`);
} catch {
  console.error('No se provisionó la cuenta ADMIN; no se expusieron credenciales.');
  process.exitCode = 1;
} finally { await database?.close(); }
