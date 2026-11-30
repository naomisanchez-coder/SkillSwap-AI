-- SkillSwap AI: 010_initial_credit_policy. Preparada, NO aplicada automáticamente.
-- Conserva concesiones históricas de 20 y permite la política vigente de 40 para nuevas verificaciones.
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

ALTER TABLE credit_transactions
  DROP CHECK chk_credit_initial_amount,
  ADD CONSTRAINT chk_credit_initial_amount CHECK (
    reason <> 'INITIAL_EMAIL_VERIFICATION' OR
    (amount IN (20, 40) AND verification_id IS NOT NULL)
  );

INSERT INTO schema_migrations (version, checksum)
VALUES (@skillswap_migration_version, @skillswap_migration_checksum);
