import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createDatabase } from '../src/config/db.js';
import { dummyPasswordHash } from '../src/modules/auth/password.service.js';
import { applyHistoricalCreditComplements, HISTORICAL_COMPLEMENT_REASON,
  inspectHistoricalCreditComplements } from '../database/historical-credit-complement.js';

const requested = process.env.DB_NAME === 'skillswap_ai_test_auth' && process.env.DB_USER === 'skillswap_test_app';

test('MySQL aislado complementa una vez, conserva movimientos y revierte fallos', {
  skip: requested ? false : 'historical complement isolated integration pending', timeout: 60000,
}, async () => {
  assert.equal(process.env.DB_HOST, '127.0.0.1');
  assert.equal(process.env.DB_PORT, '3306');
  assert.ok(process.env.DB_PASSWORD);
  const config = { host: process.env.DB_HOST, port: 3306, database: process.env.DB_NAME,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD };
  const expected = { database: config.database, user: config.user };
  const first = createDatabase(config), second = createDatabase(config);
  const userIds = [];
  const suffix = randomBytes(8).toString('hex');

  async function fixture({ role = 'STUDENT', amount = 20 } = {}) {
    const userId = randomUUID(), verificationId = randomUUID();
    userIds.push(userId);
    await first.transaction(async tx => {
      await tx.execute(`INSERT INTO users
        (id,first_name,last_name,email,password_hash,role,status,email_verified_at,
         terms_accepted_at,terms_version,privacy_version)
        VALUES (?,?,?,?,?,?,'ACTIVE',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),'1.1.0','1.0.0')`,
      [userId, 'Crédito', 'Aislado', role === 'STUDENT'
        ? `credito.${suffix}.${userIds.length}@tecsup.edu.pe` : `admin-${suffix}-${userIds.length}@example.test`,
      dummyPasswordHash, role]);
      await tx.execute(`INSERT INTO email_verifications
        (id,user_id,code_hmac,hmac_key_version,status,max_attempts,expires_at,consumed_at)
        VALUES (?,?,?,'integration-v1','CONSUMED',5,DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 1 HOUR),UTC_TIMESTAMP(6))`,
      [verificationId, userId, randomBytes(32)]);
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference,verification_id)
        VALUES (?,?,?,'INITIAL_EMAIL_VERIFICATION',?,?)`,
      [randomUUID(), userId, amount, `isolated-initial:${userId}`, verificationId]);
    });
    return userId;
  }

  try {
    const historical = await fixture();
    await fixture({ amount: 40 });
    await fixture({ role: 'ADMIN' });
    await first.transaction(async tx => {
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference) VALUES (?,?,-5,'SESSION_HOLD',?)`,
      [randomUUID(), historical, `isolated-hold:${historical}`]);
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference) VALUES (?,?,5,'SESSION_REFUND',?)`,
      [randomUUID(), historical, `isolated-refund:${historical}`]);
    });
    const plan = await inspectHistoricalCreditComplements(first, expected);
    assert.equal(plan.pending.length, 1);
    const raced = await Promise.all([
      applyHistoricalCreditComplements(first, expected), applyHistoricalCreditComplements(second, expected),
    ]);
    assert.equal(raced.flatMap(result => result.inserted).length, 1);
    const [[ledger]] = await first.execute(`SELECT COUNT(*) movements,SUM(amount) balance,
      SUM(reason='SESSION_HOLD') holds,SUM(reason='SESSION_REFUND') refunds,
      SUM(reason=?) complements FROM credit_transactions WHERE user_id=?`,
    [HISTORICAL_COMPLEMENT_REASON, historical]);
    assert.deepEqual({ movements: Number(ledger.movements), balance: Number(ledger.balance),
      holds: Number(ledger.holds), refunds: Number(ledger.refunds), complements: Number(ledger.complements) },
    { movements: 4, balance: 40, holds: 1, refunds: 1, complements: 1 });
    assert.equal((await applyHistoricalCreditComplements(first, expected)).inserted.length, 0);

    const rollbackOne = await fixture(), rollbackTwo = await fixture();
    await assert.rejects(applyHistoricalCreditComplements(first, expected,
      { idFactory: () => '00000000-0000-4000-8000-000000000001' }));
    const [[rolledBack]] = await first.execute(`SELECT COUNT(*) count FROM credit_transactions
      WHERE user_id IN (?,?) AND reason=?`, [rollbackOne, rollbackTwo, HISTORICAL_COMPLEMENT_REASON]);
    assert.equal(Number(rolledBack.count), 0);
  } finally {
    try {
      if (userIds.length) await first.transaction(async tx => {
        const placeholders = userIds.map(() => '?').join(',');
        await tx.execute(`DELETE FROM credit_transactions WHERE user_id IN (${placeholders})`, userIds);
        await tx.execute(`DELETE FROM email_verifications WHERE user_id IN (${placeholders})`, userIds);
        await tx.execute(`DELETE FROM users WHERE id IN (${placeholders})`, userIds);
      });
    } finally { await first.close(); await second.close(); }
  }
});
