import { randomUUID } from 'node:crypto';

export function createLegalRepository(database) {
  return Object.freeze({
    async status(userId) {
      const [users] = await database.execute(
        `SELECT terms_version, privacy_version, terms_accepted_at
         FROM users WHERE id=? LIMIT 1`, [userId]);
      const [rows] = await database.execute(
        `SELECT document_type, document_version, accepted_at
         FROM user_legal_acceptances WHERE user_id=?
         ORDER BY accepted_at, document_type, document_version`, [userId]);
      return { user: users[0] ?? null, acceptances: rows };
    },
    async accept(userId, versions, acceptedAt) {
      return database.transaction(async tx => {
        const [users] = await tx.execute(
          `SELECT terms_version, privacy_version, terms_accepted_at
           FROM users WHERE id=? LIMIT 1 FOR UPDATE`, [userId]);
        if (!users.length) return null;
        const user = users[0];
        for (const [type, version] of [['TERMS', user.terms_version], ['PRIVACY', user.privacy_version]]) {
          if (version && user.terms_accepted_at) await tx.execute(
            `INSERT INTO user_legal_acceptances
              (id, user_id, document_type, document_version, accepted_at)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE id=id`,
            [randomUUID(), userId, type, version, user.terms_accepted_at]);
        }
        for (const [type, version] of [['TERMS', versions.termsVersion], ['PRIVACY', versions.privacyVersion]]) {
          await tx.execute(
            `INSERT INTO user_legal_acceptances
              (id, user_id, document_type, document_version, accepted_at)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE id=id`,
            [randomUUID(), userId, type, version, acceptedAt]);
        }
        await tx.execute(
          `UPDATE users SET terms_version=?, privacy_version=?, terms_accepted_at=? WHERE id=?`,
          [versions.termsVersion, versions.privacyVersion, acceptedAt, userId]);
        return true;
      });
    },
  });
}
