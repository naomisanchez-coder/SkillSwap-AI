-- SkillSwap AI: 012_legal_acceptance_history. Historial inmutable de consentimientos legales.
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE user_legal_acceptances (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_type VARCHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  document_version VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  accepted_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_legal_acceptance (user_id, document_type, document_version),
  KEY ix_user_legal_acceptance_user_date (user_id, accepted_at),
  CONSTRAINT fk_user_legal_acceptance_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT chk_user_legal_acceptance_type CHECK (document_type IN ('TERMS', 'PRIVACY')),
  CONSTRAINT chk_user_legal_acceptance_version CHECK (CHAR_LENGTH(TRIM(document_version)) BETWEEN 1 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO user_legal_acceptances (id, user_id, document_type, document_version, accepted_at)
SELECT UUID(), id, 'TERMS', terms_version, terms_accepted_at
FROM users
WHERE terms_accepted_at IS NOT NULL AND terms_version IS NOT NULL;

INSERT INTO user_legal_acceptances (id, user_id, document_type, document_version, accepted_at)
SELECT UUID(), id, 'PRIVACY', privacy_version, terms_accepted_at
FROM users
WHERE terms_accepted_at IS NOT NULL AND privacy_version IS NOT NULL;

INSERT INTO schema_migrations (version, checksum)
VALUES (@skillswap_migration_version, @skillswap_migration_checksum);
