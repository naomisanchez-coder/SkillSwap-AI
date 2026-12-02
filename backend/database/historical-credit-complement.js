import { createHash, randomUUID } from 'node:crypto';

export const HISTORICAL_COMPLEMENT_REASON = 'HISTORICAL_INITIAL_CREDIT_COMPLEMENT';
export const HISTORICAL_COMPLEMENT_AMOUNT = 20;

const identities = Object.freeze({
  skillswap_ai_test_auth: 'skillswap_test_app',
  skillswap_ai_demo: 'skillswap_demo_app',
});

function failure(code) {
  return Object.assign(new Error(code), { code });
}

function reference(userId) {
  return `historical-initial-credit-complement:${userId}`;
}

function alias(userId) {
  return `STU-${createHash('sha256').update(userId).digest('hex').slice(0, 10).toUpperCase()}`;
}

export function historicalComplementConfiguration(source) {
  const database = source.DB_NAME;
  const user = source.DB_USER;
  if (source.DB_HOST !== '127.0.0.1' || source.DB_PORT !== '3306' || !source.DB_PASSWORD ||
      !identities[database] || identities[database] !== user) {
    throw failure('HISTORICAL_COMPLEMENT_CONFIG_INVALID');
  }
  return Object.freeze({ host: source.DB_HOST, port: 3306, database, user, password: source.DB_PASSWORD });
}

async function assertIdentity(database, expected) {
  const [[identity]] = await database.execute('SELECT DATABASE() db,CURRENT_USER() account', []);
  if (identity?.db !== expected.database || identity?.account !== `${expected.user}@127.0.0.1`) {
    throw failure('HISTORICAL_COMPLEMENT_IDENTITY_INVALID');
  }
  const [migration] = await database.execute(
    "SELECT checksum FROM schema_migrations WHERE version='010_initial_credit_policy'", []);
  if (migration.length !== 1) throw failure('HISTORICAL_COMPLEMENT_SCHEMA_NOT_READY');
}

function validateExisting(row, userId) {
  if (Number(row.amount) !== HISTORICAL_COMPLEMENT_AMOUNT || row.operation_reference !== reference(userId) ||
      row.verification_id !== null) throw failure('HISTORICAL_COMPLEMENT_LEDGER_CONFLICT');
}

const grantsSql = `SELECT u.id user_id,u.role,u.status,u.email_verified_at,ig.amount initial_amount,
  ig.verification_id,ev.status verification_status
  FROM credit_transactions ig JOIN users u ON u.id=ig.user_id
  LEFT JOIN email_verifications ev ON ev.id=ig.verification_id AND ev.user_id=ig.user_id
  WHERE ig.reason='INITIAL_EMAIL_VERIFICATION' ORDER BY u.id`;

export async function inspectHistoricalCreditComplements(database, expected) {
  await assertIdentity(database, expected);
  const [grants] = await database.execute(grantsSql, []);
  const [complements] = await database.execute(`SELECT user_id,amount,operation_reference,verification_id
    FROM credit_transactions WHERE reason=? ORDER BY user_id`, [HISTORICAL_COMPLEMENT_REASON]);
  const [[accounts]] = await database.execute("SELECT COUNT(*) administrators FROM users WHERE role='ADMIN'", []);
  const byUser = new Map();
  for (const row of complements) {
    if (byUser.has(row.user_id)) throw failure('HISTORICAL_COMPLEMENT_LEDGER_CONFLICT');
    validateExisting(row, row.user_id);
    byUser.set(row.user_id, row);
  }
  const eligible = grants.filter(row => row.role === 'STUDENT' && Number(row.initial_amount) === 20 &&
    row.verification_id && row.verification_status === 'CONSUMED' && row.email_verified_at);
  return Object.freeze({
    database: expected.database,
    mode: 'dry-run',
    historicalInitial20: eligible.length,
    currentInitial40: grants.filter(row => row.role === 'STUDENT' && Number(row.initial_amount) === 40).length,
    administratorsExcluded: Number(accounts.administrators),
    alreadyComplemented: eligible.filter(row => byUser.has(row.user_id)).length,
    pending: eligible.filter(row => !byUser.has(row.user_id)).map(row => alias(row.user_id)),
    projectedCredits: eligible.filter(row => !byUser.has(row.user_id)).length * HISTORICAL_COMPLEMENT_AMOUNT,
  });
}

export async function applyHistoricalCreditComplements(database, expected, { idFactory = randomUUID } = {}) {
  await assertIdentity(database, expected);
  return database.transaction(async tx => {
    // Lock the immutable source grants in a deterministic order. This serializes competing executions per user.
    const [eligible] = await tx.execute(`${grantsSql.replace(' ORDER BY u.id', '')}
      AND u.role='STUDENT' AND ig.amount=20 AND ig.verification_id IS NOT NULL
      AND ev.status='CONSUMED' AND u.email_verified_at IS NOT NULL ORDER BY u.id FOR UPDATE`, []);
    const inserted = [], existing = [];
    for (const row of eligible) {
      const [prior] = await tx.execute(`SELECT amount,operation_reference,verification_id
        FROM credit_transactions WHERE user_id=? AND reason=? FOR UPDATE`,
      [row.user_id, HISTORICAL_COMPLEMENT_REASON]);
      if (prior.length > 1) throw failure('HISTORICAL_COMPLEMENT_LEDGER_CONFLICT');
      if (prior.length === 1) {
        validateExisting(prior[0], row.user_id);
        existing.push(alias(row.user_id));
        continue;
      }
      const operationReference = reference(row.user_id);
      await tx.execute(`INSERT INTO credit_transactions
        (id,user_id,amount,reason,operation_reference) VALUES (?,?,?,?,?)`,
      [idFactory(), row.user_id, HISTORICAL_COMPLEMENT_AMOUNT, HISTORICAL_COMPLEMENT_REASON,
        operationReference]);
      inserted.push(alias(row.user_id));
    }
    return Object.freeze({ database: expected.database, mode: 'apply', eligible: eligible.length,
      inserted, alreadyApplied: existing, creditsInserted: inserted.length * HISTORICAL_COMPLEMENT_AMOUNT });
  });
}
