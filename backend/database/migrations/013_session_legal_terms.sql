-- SkillSwap AI: 013_session_legal_terms. Version contractual inmutable por reserva.
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

-- Todas las reservas existentes fueron creadas mientras 1.1.0 era la version activa.
-- El DEFAULT sirve solo para el backfill del ALTER y se elimina inmediatamente.
ALTER TABLE mentoring_sessions
  ADD COLUMN terms_version VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '1.1.0' AFTER credit_cost,
  ADD CONSTRAINT chk_session_terms_version CHECK (
    REGEXP_LIKE(terms_version, '^[0-9]+[.][0-9]+[.][0-9]+$', 'c')
  );

ALTER TABLE mentoring_sessions
  ALTER COLUMN terms_version DROP DEFAULT;

-- LEGACY identifica un reembolso anterior al inicio bajo 1.1.0, sin fingir que supero la frontera de 12 horas.
ALTER TABLE session_cancellations
  DROP CHECK chk_session_cancellation_class,
  DROP CHECK chk_session_cancellation_amounts,
  ADD CONSTRAINT chk_session_cancellation_class CHECK (classification IN ('EARLY', 'LATE', 'MENTOR', 'LEGACY')),
  ADD CONSTRAINT chk_session_cancellation_amounts CHECK (
    held_amount > 0 AND refunded_amount >= 0 AND settled_amount >= 0 AND
    refunded_amount + settled_amount = held_amount AND
    ((classification IN ('EARLY', 'MENTOR', 'LEGACY') AND refunded_amount = held_amount AND settled_amount = 0 AND refund_transaction_id IS NOT NULL AND settlement_transaction_id IS NULL) OR
     (classification = 'LATE' AND refunded_amount = 0 AND settled_amount = held_amount AND refund_transaction_id IS NULL AND settlement_transaction_id IS NOT NULL))
  );

INSERT INTO schema_migrations (version, checksum)
VALUES (@skillswap_migration_version, @skillswap_migration_checksum);
