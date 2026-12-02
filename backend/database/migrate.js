import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';

const version = '001_auth_foundation';
const otpMigration = '002_otp_delivery_safety';
const loginMigration = '003_login_rate_limits';
const recoveryMigration = '004_password_recovery';
const profileMigration = '005_student_profile';
const mentorMigration = '006_mentor_skills_files';
const sessionsMigration = '007_sessions_booking_credits';
const levelMigration = '008_mentor_skill_levels';
const mentorDetailsMigration = '009_mentor_application_details';
const creditPolicyMigration = '010_initial_credit_policy';
const operationsMigration = '011_operations_safety';
const legalMigration = '012_legal_acceptance_history';
export const latestMigration = '013_session_legal_terms';
const versions = [version, otpMigration, loginMigration, recoveryMigration, profileMigration, mentorMigration,
  sessionsMigration, levelMigration, mentorDetailsMigration, creditPolicyMigration, operationsMigration,
  legalMigration, latestMigration];
const allowedSchemas = new Set(['skillswap_ai', 'skillswap_ai_test_auth', 'skillswap_ai_demo']);
const expectedTables = ['schema_migrations', 'careers', 'career_cycles', 'users',
  'student_profiles', 'email_verifications', 'auth_sessions', 'credit_transactions'].sort();

function ensure(condition, code) {
  if (!condition) throw Object.assign(new Error('Migration safety check failed'), { code });
}

export function migrationConfiguration(env, apply = false) {
  const database = env.MIGRATION_DB;
  ensure(typeof database === 'string' && database.length <= 64 &&
    allowedSchemas.has(database), 'MIGRATION_TARGET_INVALID');
  ensure(!env.MIGRATION_HOST || env.MIGRATION_HOST === '127.0.0.1', 'MIGRATION_HOST_INVALID');
  ensure(!env.MIGRATION_PORT || env.MIGRATION_PORT === '3306', 'MIGRATION_PORT_INVALID');
  ensure(typeof env.MIGRATION_USER === 'string' && env.MIGRATION_USER.trim() &&
    !['skillswap_app', 'skillswap_test_app', 'skillswap_demo_app'].includes(env.MIGRATION_USER),
  'MIGRATION_ACCOUNT_REQUIRED');
  ensure(typeof env.MIGRATION_PASSWORD === 'string' && env.MIGRATION_PASSWORD.length > 0,
    'MIGRATION_SECRET_REQUIRED');
  if (apply) ensure(env.MIGRATION_ALLOW_DDL === 'yes', 'MIGRATION_DDL_NOT_AUTHORIZED');
  return { host: '127.0.0.1', port: 3306, database, user: env.MIGRATION_USER,
    password: env.MIGRATION_PASSWORD, multipleStatements: false,
    connectTimeout: 5000, timezone: 'Z', dateStrings: true };
}

export async function readMigration(selected = version) {
  ensure(versions.includes(selected), 'MIGRATION_VERSION_INVALID');
  const bytes = await readFile(new URL(`./migrations/${selected}.sql`, import.meta.url));
  const statements = bytes.toString('utf8').replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
  ensure(statements[0] === "SET SESSION time_zone = '+00:00'" && statements[1] === "SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'", 'MIGRATION_FORMAT_INVALID');
  const history = 'INSERT INTO schema_migrations (version, checksum)\nVALUES (@skillswap_migration_version, @skillswap_migration_checksum)';
  ensure(statements.at(-1) === history, 'MIGRATION_HISTORY_INVALID');
  const created = statements.filter(s => s.startsWith('CREATE TABLE '));
  const tables = selected === version ? expectedTables : selected === otpMigration ? ['otp_request_limits'] :
    selected === loginMigration ? ['login_rate_limits'] :
      selected === recoveryMigration ? ['password_recovery_challenges', 'password_recovery_limits'] :
        selected === profileMigration ? ['student_interests', 'student_profile_details'] :
          selected === mentorMigration ? ['mentor_application_documents', 'mentor_application_events',
            'mentor_applications', 'private_files', 'skill_catalog', 'student_profile_photos', 'student_skills'] :
            selected === sessionsMigration ? ['mentor_availability', 'mentor_offers', 'mentoring_session_events',
              'mentoring_sessions', 'session_credit_holds', 'session_reviews'] :
              selected === levelMigration ? ['mentor_skill_levels', 'skill_level_catalog'] :
                selected === mentorDetailsMigration ? ['mentor_application_details'] :
                  selected === operationsMigration ? ['account_status_events', 'admin_provision_events', 'mentor_application_observations',
                    'mentor_offer_details', 'session_cancellations', 'session_incident_events', 'session_incidents'] :
                    selected === legalMigration ? ['user_legal_acceptances'] : [];
  ensure(JSON.stringify(created.map(s => s.match(/^CREATE TABLE ([a-z_]+) /)?.[1]).sort()) === JSON.stringify(tables), 'MIGRATION_TABLES_INVALID');
  const alter = "ALTER TABLE email_verifications\n  DROP CHECK chk_verifications_status,\n  ADD CONSTRAINT chk_verifications_status CHECK (status IN ('SENDING', 'PENDING', 'CONSUMED', 'REVOKED', 'EXPIRED', 'EXHAUSTED')),\n  ALTER COLUMN status SET DEFAULT 'SENDING'";
  const creditAlter = "ALTER TABLE credit_transactions\n  DROP CHECK chk_credit_initial_amount,\n  ADD CONSTRAINT chk_credit_initial_amount CHECK (\n    reason <> 'INITIAL_EMAIL_VERIFICATION' OR\n    (amount IN (20, 40) AND verification_id IS NOT NULL)\n  )";
  const sessionTermsAlter = "ALTER TABLE mentoring_sessions\n  ADD COLUMN terms_version VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '1.1.0' AFTER credit_cost,\n  ADD CONSTRAINT chk_session_terms_version CHECK (\n    REGEXP_LIKE(terms_version, '^[0-9]+[.][0-9]+[.][0-9]+$', 'c')\n  )";
  const sessionTermsDefault = 'ALTER TABLE mentoring_sessions\n  ALTER COLUMN terms_version DROP DEFAULT';
  const cancellationTermsAlter = "ALTER TABLE session_cancellations\n  DROP CHECK chk_session_cancellation_class,\n  DROP CHECK chk_session_cancellation_amounts,\n  ADD CONSTRAINT chk_session_cancellation_class CHECK (classification IN ('EARLY', 'LATE', 'MENTOR', 'LEGACY')),\n  ADD CONSTRAINT chk_session_cancellation_amounts CHECK (\n    held_amount > 0 AND refunded_amount >= 0 AND settled_amount >= 0 AND\n    refunded_amount + settled_amount = held_amount AND\n    ((classification IN ('EARLY', 'MENTOR', 'LEGACY') AND refunded_amount = held_amount AND settled_amount = 0 AND refund_transaction_id IS NOT NULL AND settlement_transaction_id IS NULL) OR\n     (classification = 'LATE' AND refunded_amount = 0 AND settled_amount = held_amount AND refund_transaction_id IS NULL AND settlement_transaction_id IS NOT NULL))\n  )";
  const lengths = { [version]: expectedTables.length + 3, [otpMigration]: 5,
    [loginMigration]: 4, [recoveryMigration]: 5, [profileMigration]: 5,
    [mentorMigration]: 10, [sessionsMigration]: 9, [levelMigration]: 5,
    [mentorDetailsMigration]: 4, [creditPolicyMigration]: 4, [operationsMigration]: 10,
    [legalMigration]: 6, [latestMigration]: 6 };
  const legalBackfill = selected === legalMigration && statements.slice(3, 5).every((statement, index) =>
    statement === [`INSERT INTO user_legal_acceptances (id, user_id, document_type, document_version, accepted_at)\nSELECT UUID(), id, 'TERMS', terms_version, terms_accepted_at\nFROM users\nWHERE terms_accepted_at IS NOT NULL AND terms_version IS NOT NULL`,
      `INSERT INTO user_legal_acceptances (id, user_id, document_type, document_version, accepted_at)\nSELECT UUID(), id, 'PRIVACY', privacy_version, terms_accepted_at\nFROM users\nWHERE terms_accepted_at IS NOT NULL AND privacy_version IS NOT NULL`][index]);
  ensure(statements.length === lengths[selected], 'MIGRATION_FORMAT_INVALID');
  ensure(statements.every(s => /^(SET SESSION |CREATE TABLE |INSERT INTO schema_migrations )/.test(s) ||
    (selected === otpMigration && s === alter) || (selected === creditPolicyMigration && s === creditAlter) ||
    (selected === legalMigration && legalBackfill && statements.slice(3, 5).includes(s)) ||
    (selected === latestMigration && [sessionTermsAlter, sessionTermsDefault, cancellationTermsAlter].includes(s))),
  'MIGRATION_FORMAT_INVALID');
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const immutable = {
    [version]: 'a544084c180a8c8ce701bd506bc98819d4e433b61460b1b20b7dbe4f0e1061c8',
    [otpMigration]: 'bd3cdf30528264baad434993caf1c0334a64bb6ca4d71bcc6518cc3b7d974c8e',
    [loginMigration]: '46866a4e7d745276542b1276445b40bc5424ae9667716f864d562d05693eebc2',
    [recoveryMigration]: '7de62a5ab27fc01dc59155908be5eb3fbe1fd73bb6c3f3a7327caddd67c8abba',
    [profileMigration]: 'adf668d8ef24c9b9cc21808f7c46491fd608182c36170325dc2cd682faadf4dd',
    [mentorMigration]: '8494f88eec39e615ec44b14e2970f6c017479ab00d2e6769d4a2e39fda8aede3',
    [sessionsMigration]: 'aafc96679930a69496175c1904e2a240e412c28e75181a1a4f558cd14bd1c6c6',
    [levelMigration]: '9f1cdc5fa257d9c2695bb4bc72a86566b26b7198ba5187f47f78a96083579cae',
    [mentorDetailsMigration]: '493aa47a3927b100c1833c3354e5ebd36edba89e9e879278061137b5d8b04f26',
    [creditPolicyMigration]: '488ddab912480f496f68a3a28eeaca79f97a0cad5f29895b3058568b6d072757',
    [operationsMigration]: 'eb5b78a5a53185168d4b2ecca5637b95490c1135f89542ef942f7a7f8a400c2b',
    [legalMigration]: 'e6df3fa85995df0e2ffd474f497a4eaa3173d41ebc20b159b48ec1ecc11371ae',
    [latestMigration]: '4f8177f45195fd730d9caad3059077ba98d476a60c47e32d266d4d710266a2a5',
  };
  ensure(checksum === immutable[selected], 'MIGRATION_IMMUTABLE_CHECKSUM');
  return { version: selected, checksum, statements };
}

export async function readMigrations(through = version) {
  ensure(versions.includes(through), 'MIGRATION_VERSION_INVALID');
  return Promise.all(versions.slice(0, versions.indexOf(through) + 1).map(v => readMigration(v)));
}

export function parseMigrationArguments(args) {
  const throughArgument = args[1]?.match(/^--through=([0-9]{3}_[a-z0-9_]+)$/);
  ensure(args.length <= 2 && (args.length === 0 || ['--check', '--apply'].includes(args[0])) &&
    (args.length < 2 || (throughArgument && versions.includes(throughArgument[1]))), 'MIGRATION_ARGUMENT_INVALID');
  return { apply: args[0] === '--apply', through: throughArgument?.[1] ?? version };
}

export async function executeMigrationStatements(connection, statements) {
  // A failed statement must prevent the final completion record from running.
  for (const statement of statements) await connection.query(statement);
}

// Conservative parser for direct SHOW GRANTS output, not arbitrary GRANT SQL.
// Never infer minimum privileges from global rights, roles or wildcard scopes.
export function checkMigrationPrivileges(rows, database, partialRevokes, {
  requireUpdate = false, requireAlter = false, allowAlter = requireAlter, requireReferences = true,
  requireCreditAlter = false, allowCreditAlter = requireCreditAlter,
  requireSessionTermsAlter = false, allowSessionTermsAlter = requireSessionTermsAlter,
} = {}) {
  ensure(allowedSchemas.has(database), 'MIGRATION_TARGET_INVALID');
  ensure([0, 1, '0', '1'].includes(partialRevokes), 'MIGRATION_PRIVILEGE_MODE_UNKNOWN');
  ensure(Array.isArray(rows) && rows.length > 0, 'MIGRATION_PRIVILEGES_MISSING');
  const literalMode = Number(partialRevokes) === 1;
  const targetPrivileges = new Set();
  let tableAlter = false;
  let creditTableAlter = false;
  const sessionAlterTables = new Set();
  for (const row of rows) {
    const values = Object.values(row);
    ensure(values.length === 1 && typeof values[0] === 'string', 'MIGRATION_GRANT_AMBIGUOUS');
    // Table-level grants use literal schema names, not database-level patterns.
    const alterGrant = values[0].match(/^GRANT ALTER ON `(skillswap_ai|skillswap_ai_test_auth|skillswap_ai_demo)`\.`(email_verifications|credit_transactions|mentoring_sessions|session_cancellations)` TO `(?:``|[^`])+`@`(?:``|[^`])+`$/);
    if (alterGrant) {
      const emailTable = alterGrant[2] === 'email_verifications';
      const creditTable = alterGrant[2] === 'credit_transactions';
      ensure(emailTable ? allowAlter : creditTable ? allowCreditAlter : allowSessionTermsAlter,
        'MIGRATION_EXCESS_PRIVILEGES_REJECTED');
      if (alterGrant[1] === database) {
        if (emailTable) tableAlter = true;
        else if (creditTable) creditTableAlter = true;
        else sessionAlterTables.add(alterGrant[2]);
      }
      continue;
    }
    const match = values[0].match(/^GRANT ([A-Z_, ]+) ON (\*\.\*|`(?:``|[^`])+`\.\*) TO `(?:``|[^`])+`@`(?:``|[^`])+`$/);
    ensure(match, 'MIGRATION_GRANT_AMBIGUOUS');
    const privileges = match[1].split(', ');
    if (match[2] === '*.*') {
      ensure(privileges.length === 1 && privileges[0] === 'USAGE', 'MIGRATION_GLOBAL_PRIVILEGES_REJECTED');
      continue;
    }
    const encoded = match[2].slice(1, -3).replaceAll('``', '`');
    let schema = '';
    for (let index = 0; index < encoded.length; index++) {
      const char = encoded[index];
      if (char === '\\') {
        // With partial_revokes ON, backslashes are not interpreted as a
        // wildcard escape here; reject that representation rather than guess.
        ensure(!literalMode && ['_', '%'].includes(encoded[index + 1]), 'MIGRATION_GRANT_AMBIGUOUS');
        schema += encoded[++index];
      } else {
        ensure(literalMode || !['_', '%'].includes(char), 'MIGRATION_WILDCARD_PRIVILEGES_REJECTED');
        schema += char;
      }
    }
    ensure(allowedSchemas.has(schema), 'MIGRATION_SCHEMA_PRIVILEGES_REJECTED');
    const allowed = new Set(['CREATE', 'REFERENCES', 'SELECT', 'INSERT']);
    if (schema === 'skillswap_ai_test_auth') allowed.add('UPDATE');
    ensure(privileges.every((privilege) => allowed.has(privilege)), 'MIGRATION_EXCESS_PRIVILEGES_REJECTED');
    if (schema === database) for (const privilege of privileges) targetPrivileges.add(privilege);
  }
  const required = ['CREATE', 'SELECT', 'INSERT'];
  if (requireReferences) required.push('REFERENCES');
  if (requireUpdate) required.push('UPDATE');
  if (requireAlter) ensure(tableAlter, 'MIGRATION_PRIVILEGES_MISSING');
  if (requireCreditAlter) ensure(creditTableAlter, 'MIGRATION_PRIVILEGES_MISSING');
  if (requireSessionTermsAlter) ensure(['mentoring_sessions', 'session_cancellations'].every(table =>
    sessionAlterTables.has(table)), 'MIGRATION_PRIVILEGES_MISSING');
  ensure(required.every((privilege) => targetPrivileges.has(privilege)), 'MIGRATION_PRIVILEGES_MISSING');
}

async function inspect(connection, config, migrations) {
  const [[instance]] = await connection.query(
    'SELECT VERSION() AS version, DATABASE() AS db, @@port AS port, CURRENT_USER() AS account, @@GLOBAL.partial_revokes AS partialRevokes');
  ensure(/^8\.4\./.test(instance.version) && instance.db === config.database && instance.port === 3306,
    'MIGRATION_INSTANCE_INVALID');
  const account = instance.account.slice(0, instance.account.lastIndexOf('@'));
  ensure(account === config.user && account !== 'skillswap_app', 'MIGRATION_IDENTITY_INVALID');
  const [objects] = await connection.execute(
    'SELECT TABLE_NAME AS name, TABLE_TYPE AS type, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
    [config.database]);
  // Even a routine/event in an otherwise empty schema needs explicit review.
  const [[other]] = await connection.execute(
    'SELECT (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?) + (SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ?) AS count',
    [config.database, config.database]);
  ensure(Number(other.count) === 0, 'MIGRATION_UNEXPECTED_OBJECTS');
  const history = objects.length ? (await connection.query('SELECT version, checksum FROM schema_migrations ORDER BY version'))[0] : [];
  if (objects.length) ensure(history.length > 0 && history.length <= migrations.length &&
    history.every((row, i) => row.version === migrations[i].version && row.checksum === migrations[i].checksum), 'MIGRATION_HISTORY_MISMATCH');
  const pending = migrations.slice(history.length);
  const [grants] = await connection.query('SHOW GRANTS FOR CURRENT_USER()');
  checkMigrationPrivileges(grants, config.database, instance.partialRevokes, {
    requireAlter: pending.some(item => item.version === otpMigration),
    allowAlter: migrations.some(item => item.version === otpMigration),
    requireCreditAlter: pending.some(item => item.version === creditPolicyMigration),
    allowCreditAlter: migrations.some(item => item.version === creditPolicyMigration),
    requireSessionTermsAlter: pending.some(item => item.version === latestMigration),
    allowSessionTermsAlter: migrations.some(item => item.version === latestMigration),
    requireReferences: pending.some(item => [version, recoveryMigration, profileMigration, sessionsMigration,
      levelMigration, mentorDetailsMigration, operationsMigration, legalMigration].includes(item.version)),
  });
  if (!objects.length) return 0;
  const applied = migrations.slice(0, history.length);
  const tables = [...expectedTables, ...(history.length > 1 ? ['otp_request_limits'] : []),
    ...(history.length > 2 ? ['login_rate_limits'] : []),
    ...(history.length > 3 ? ['password_recovery_challenges', 'password_recovery_limits'] : []),
    ...(history.length > 4 ? ['student_interests', 'student_profile_details'] : []),
    ...(history.length > 5 ? ['mentor_application_documents', 'mentor_application_events', 'mentor_applications',
      'private_files', 'skill_catalog', 'student_profile_photos', 'student_skills'] : []),
    ...(history.length > 6 ? ['mentor_availability', 'mentor_offers', 'mentoring_session_events',
      'mentoring_sessions', 'session_credit_holds', 'session_reviews'] : []),
    ...(history.length > 7 ? ['mentor_skill_levels', 'skill_level_catalog'] : []),
    ...(history.length > 8 ? ['mentor_application_details'] : []),
    ...(history.length > 10 ? ['account_status_events', 'admin_provision_events', 'mentor_application_observations', 'mentor_offer_details',
      'session_cancellations', 'session_incident_events', 'session_incidents'] : []),
    ...(history.length > 11 ? ['user_legal_acceptances'] : [])].sort();
  ensure(JSON.stringify(objects.map((o) => o.name).sort()) === JSON.stringify(tables) &&
    objects.every((o) => o.type === 'BASE TABLE' && o.engine === 'InnoDB'), 'MIGRATION_PARTIAL_OR_FOREIGN_SCHEMA');
  await checkStructure(connection, config.database, { statements: applied.flatMap(m => m.statements) });
  {
    const [status] = await connection.execute("SELECT COLUMN_DEFAULT AS value FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'email_verifications' AND COLUMN_NAME = 'status'", [config.database]);
    ensure(status.length === 1 && status[0].value === (history.length > 1 ? 'SENDING' : 'PENDING'), 'MIGRATION_STATUS_DEFAULT_MISMATCH');
    const [checks] = await connection.execute("SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_NAME = 'chk_verifications_status'", [config.database]);
    // MySQL exposes charset introducers and backslash-escaped quotes in this
    // metadata. Match the entire known IN expression, never just extract words
    // from an arbitrary CHECK (which could contain an additional OR predicate).
    const clause = checks.length === 1 ? checks[0].clause.replaceAll("\\'", "'")
      .replace(/_(?:utf8mb4|utf8mb3|ascii|latin1|binary)(?=')/gi, '')
      .replaceAll('`status`', 'status').replace(/\s/g, '') : '';
    const expression = clause.match(/^\(statusin\((.*)\)\)$/i) ?? clause.match(/^statusin\((.*)\)$/i);
    const values = expression ? expression[1].split(',') : [];
    const states = values.length && values.every(value => /^'[A-Z_]+'$/.test(value))
      ? values.map(value => value.slice(1, -1)).sort() : [];
    ensure(JSON.stringify(states) === JSON.stringify([...(history.length > 1 ? ['SENDING'] : []),'PENDING','CONSUMED','REVOKED','EXPIRED','EXHAUSTED'].sort()), 'MIGRATION_STATUS_CHECK_MISMATCH');
  }
  if (migrations.some(item => item.version === otpMigration) && history.length === 1) {
    const [[active]] = await connection.query("SELECT COUNT(*) AS count FROM email_verifications WHERE created_at > DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 HOUR) OR (status = 'PENDING' AND expires_at > UTC_TIMESTAMP(6))");
    ensure(Number(active.count) === 0, 'MIGRATION_LEGACY_REQUESTS_REVIEW_REQUIRED');
  }
  if (history.length > 12) {
    const [termsColumns] = await connection.execute(`SELECT COLUMN_TYPE AS type,IS_NULLABLE AS nullable,
      COLUMN_DEFAULT AS defaultValue FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=?
      AND TABLE_NAME='mentoring_sessions' AND COLUMN_NAME='terms_version'`, [config.database]);
    ensure(termsColumns.length === 1 && termsColumns[0].type.toLowerCase() === 'varchar(100)' &&
      termsColumns[0].nullable === 'NO' && termsColumns[0].defaultValue === null,
    'MIGRATION_SESSION_TERMS_COLUMN_MISMATCH');
    const [termsChecks] = await connection.execute(`SELECT CONSTRAINT_NAME AS name,ENFORCED AS enforced
      FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=? AND CONSTRAINT_TYPE='CHECK'
      AND CONSTRAINT_NAME IN ('chk_session_terms_version','chk_session_cancellation_class',
      'chk_session_cancellation_amounts') ORDER BY CONSTRAINT_NAME`, [config.database]);
    ensure(termsChecks.length === 3 && termsChecks.every(check => check.enforced === 'YES'),
    'MIGRATION_SESSION_TERMS_CHECK_MISMATCH');
  }
  return history.length;
}

async function checkStructure(connection, database, migration) {
  const [columns] = await connection.execute(
    'SELECT TABLE_NAME AS t, COLUMN_NAME AS c, COLUMN_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION', [database]);
  const [constraints] = await connection.execute(
    'SELECT TABLE_NAME AS t, CONSTRAINT_NAME AS name FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ?', [database]);
  const [checks] = await connection.execute(
    "SELECT CONSTRAINT_NAME AS name, ENFORCED AS enforced FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = 'CHECK'", [database]);
  ensure(checks.every((c) => c.enforced === 'YES'), 'MIGRATION_CHECK_DISABLED');
  const sessionTermsApplied = migration.statements.some(statement =>
    statement.startsWith('ALTER TABLE mentoring_sessions\n  ADD COLUMN terms_version '));
  for (const statement of migration.statements.filter((s) => s.startsWith('CREATE TABLE '))) {
    const table = statement.match(/^CREATE TABLE ([a-z_]+) /)[1];
    const expected = [...statement.matchAll(/^  ([a-z_][a-z0-9_]*) (CHAR\(\d+\)|VARCHAR\(\d+\)|VARBINARY\(\d+\)|DATETIME\(6\)|TIME|TINYINT UNSIGNED|SMALLINT UNSIGNED|INT UNSIGNED|INT|BOOLEAN)/gm)];
    const actual = columns.filter((c) => c.t === table &&
      !(sessionTermsApplied && table === 'mentoring_sessions' && c.c === 'terms_version'));
    ensure(actual.length === expected.length, 'MIGRATION_COLUMNS_MISMATCH');
    expected.forEach((match, index) => {
      const type = match[2].toLowerCase().replace('boolean', 'tinyint(1)');
      ensure(actual[index].c === match[1] && actual[index].type.toLowerCase() === type,
        'MIGRATION_COLUMNS_MISMATCH');
    });
    const names = ['PRIMARY', ...[...statement.matchAll(/(?:CONSTRAINT|UNIQUE KEY) ([a-z_]+)/g)].map((m) => m[1])].sort();
    const actualNames = constraints.filter((c) => c.t === table &&
      !(sessionTermsApplied && table === 'mentoring_sessions' && c.name === 'chk_session_terms_version'))
      .map((c) => c.name).sort();
    ensure(JSON.stringify(names) === JSON.stringify(actualNames), 'MIGRATION_CONSTRAINTS_MISMATCH');
  }
  // This detects basic structural drift, not arbitrary edits to CHECK expressions,
  // defaults or index definitions under unchanged names. Never claim full equivalence.
}

export async function runMigration(connection, config, {
  apply = false, allowDdl = false, validatedChecksum, validatedChecksums = {}, through = version,
} = {}) {
  ensure(config.host === '127.0.0.1' && config.port === 3306 && config.user !== 'skillswap_app' &&
    allowedSchemas.has(config.database), 'MIGRATION_TARGET_INVALID');
  const migrations = await readMigrations(through);
  const migration = migrations.at(-1);
  if (apply) {
    ensure(allowDdl === true, 'MIGRATION_DDL_NOT_AUTHORIZED');
    ensure(validatedChecksums && typeof validatedChecksums === 'object' && !Array.isArray(validatedChecksums), 'MIGRATION_VALIDATION_MAP_INVALID');
    if (config.database !== 'skillswap_ai_test_auth') for (const item of migrations) {
      const checksum = through === version ? validatedChecksum : validatedChecksums[item.version];
      ensure(checksum === item.checksum, 'MIGRATION_ISOLATED_VALIDATION_REQUIRED');
    }
  }
  const report = (count, applied) => ({ state: count === migrations.length ? 'applied' : 'pending', checksum: migration.checksum, applied,
    ...(migrations.length > 1 ? { migrations: migrations.map((m,i) => ({ version: m.version, checksum: m.checksum, state: i < count ? 'applied' : 'pending' })) } : {}) });
  if (!apply) return report(await inspect(connection, config, migrations), false);
  const lockName = `skillswap-migrations:${createHash('sha256').update(config.database).digest('hex').slice(0, 32)}`;
  const [[lock]] = await connection.execute('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
  ensure(lock.acquired === 1, 'MIGRATION_LOCK_UNAVAILABLE');
  try {
    let count = await inspect(connection, config, migrations);
    const initial = count;
    while (count < migrations.length) {
      const item = migrations[count];
      await connection.execute('SET @skillswap_migration_version = ?, @skillswap_migration_checksum = ?', [item.version, item.checksum]);
      await executeMigrationStatements(connection, item.statements);
      ensure(await inspect(connection, config, migrations) === count + 1, 'MIGRATION_POSTCHECK_FAILED');
      count++;
    }
    return report(count, count > initial);
  } finally { await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]); }
}

const direct = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (direct) {
  let connection;
  try {
    const args = process.argv.slice(2);
    const { apply, through } = parseMigrationArguments(args);
    // Deliberately no dotenv or DB_* fallback: migration identity is separate.
    const config = migrationConfiguration(process.env, apply);
    connection = await mysql.createConnection(config);
    const result = await runMigration(connection, config, {
      apply, allowDdl: process.env.MIGRATION_ALLOW_DDL === 'yes',
      validatedChecksum: process.env.MIGRATION_VALIDATED_CHECKSUM,
      through,
      validatedChecksums: process.env.MIGRATION_VALIDATED_CHECKSUMS ? JSON.parse(process.env.MIGRATION_VALIDATED_CHECKSUMS) : {},
    });
    console.info(JSON.stringify(result));
  } catch (error) {
    const code = /^[A-Z0-9_]+$/.test(error.code ?? '') ? error.code : 'MIGRATION_FAILED';
    console.error(`Migration stopped (${code}). Review local configuration/state; no automatic cleanup.`);
    process.exitCode = 1;
  } finally {
    try { await connection?.end(); } catch {
      console.error('Migration connection could not close cleanly.');
      process.exitCode = 1;
    }
  }
}
