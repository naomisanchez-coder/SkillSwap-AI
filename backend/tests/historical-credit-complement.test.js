import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHistoricalCreditComplements, HISTORICAL_COMPLEMENT_REASON,
  historicalComplementConfiguration, inspectHistoricalCreditComplements } from
  '../database/historical-credit-complement.js';

function fakeDatabase(initialGrants) {
  const state = { complements: [], ids: new Set(), otherMovements: 2 };
  let queue = Promise.resolve();
  const execute = async (sql, values = []) => {
    if (sql.startsWith('SELECT DATABASE()')) return [[{ db: 'skillswap_ai_demo',
      account: 'skillswap_demo_app@127.0.0.1' }]];
    if (sql.includes("version='010_initial_credit_policy'")) return [[{ checksum: 'valid' }]];
    if (sql.includes("WHERE ig.reason='INITIAL_EMAIL_VERIFICATION'")) return [initialGrants];
    if (sql.includes('FROM credit_transactions WHERE reason=? ORDER BY')) return [state.complements];
    if (sql.includes("FROM users WHERE role='ADMIN'")) {
      return [[{ administrators: initialGrants.filter(row => row.role === 'ADMIN').length }]];
    }
    throw new Error(`Unexpected query: ${sql} ${values.length}`);
  };
  const database = { state, execute,
    transaction(work) {
      const run = async () => {
        const snapshot = structuredClone(state.complements);
        const ids = new Set(state.ids);
        const tx = { async execute(sql, values = []) {
          if (sql.includes("WHERE ig.reason='INITIAL_EMAIL_VERIFICATION'") && sql.includes('FOR UPDATE')) {
            return [initialGrants.filter(row => row.role === 'STUDENT' && Number(row.initial_amount) === 20 &&
              row.verification_id && row.verification_status === 'CONSUMED' && row.email_verified_at)];
          }
          if (sql.includes('WHERE user_id=? AND reason=? FOR UPDATE')) {
            return [state.complements.filter(row => row.user_id === values[0])];
          }
          if (sql.startsWith('INSERT INTO credit_transactions')) {
            const [id, userId, amount, reason, operationReference] = values;
            if (state.ids.has(id) || state.complements.some(row => row.operation_reference === operationReference)) {
              throw new Error('Synthetic duplicate');
            }
            state.ids.add(id);
            state.complements.push({ id, user_id: userId, amount, reason,
              operation_reference: operationReference, verification_id: null });
            return [{ affectedRows: 1 }];
          }
          throw new Error(`Unexpected transaction query: ${sql}`);
        } };
        try { return await work(tx); }
        catch (error) { state.complements = snapshot; state.ids = ids; throw error; }
      };
      const result = queue.then(run, run);
      queue = result.catch(() => {});
      return result;
    } };
  return database;
}

const expected = { database: 'skillswap_ai_demo', user: 'skillswap_demo_app' };
const grant = (id, patch = {}) => ({ user_id: id, role: 'STUDENT', status: 'ACTIVE',
  email_verified_at: new Date(), initial_amount: 20, verification_id: `verification-${id}`,
  verification_status: 'CONSUMED', ...patch });

test('configuración privada admite solo las identidades aislada y demo exactas', () => {
  const valid = { DB_HOST: '127.0.0.1', DB_PORT: '3306', DB_NAME: 'skillswap_ai_demo',
    DB_USER: 'skillswap_demo_app', DB_PASSWORD: 'private-test-value' };
  assert.equal(historicalComplementConfiguration(valid).database, 'skillswap_ai_demo');
  assert.equal(historicalComplementConfiguration({ ...valid, DB_NAME: 'skillswap_ai_test_auth',
    DB_USER: 'skillswap_test_app' }).database, 'skillswap_ai_test_auth');
  for (const patch of [{ DB_NAME: 'skillswap_ai' }, { DB_USER: 'skillswap_app' },
    { DB_HOST: 'localhost' }, { DB_PASSWORD: '' }]) {
    assert.throws(() => historicalComplementConfiguration({ ...valid, ...patch }));
  }
});

test('simulación separa 20, 40, ADMIN y complementos existentes sin escribir', async () => {
  const database = fakeDatabase([grant('historical'), grant('current', { initial_amount: 40 }),
    grant('admin', { role: 'ADMIN' })]);
  const result = await inspectHistoricalCreditComplements(database, expected);
  assert.deepEqual({ historical: result.historicalInitial20, current: result.currentInitial40,
    administrators: result.administratorsExcluded, pending: result.pending.length,
    projected: result.projectedCredits }, { historical: 1, current: 1, administrators: 1, pending: 1, projected: 20 });
  assert.equal(database.state.complements.length, 0);
});

test('aplicación es transaccional, concurrente e idempotente sin tocar otros movimientos', async () => {
  const database = fakeDatabase([grant('historical')]);
  const [first, second] = await Promise.all([
    applyHistoricalCreditComplements(database, expected, { idFactory: () => 'movement-a' }),
    applyHistoricalCreditComplements(database, expected, { idFactory: () => 'movement-b' }),
  ]);
  assert.equal(first.inserted.length + second.inserted.length, 1);
  assert.equal(database.state.complements.length, 1);
  assert.equal(database.state.complements[0].reason, HISTORICAL_COMPLEMENT_REASON);
  assert.equal(database.state.complements[0].amount, 20);
  assert.equal(database.state.otherMovements, 2);
  const repeated = await applyHistoricalCreditComplements(database, expected);
  assert.equal(repeated.inserted.length, 0);
  assert.equal(repeated.alreadyApplied.length, 1);
});

test('un fallo revierte todos los complementos de la ejecución', async () => {
  const database = fakeDatabase([grant('one'), grant('two')]);
  await assert.rejects(applyHistoricalCreditComplements(database, expected,
    { idFactory: () => 'same-movement-id' }));
  assert.equal(database.state.complements.length, 0);
});
