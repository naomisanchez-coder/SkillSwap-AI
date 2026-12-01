-- SkillSwap AI: 011_operations_safety. Cancelaciones, incidencias, cuentas y revisión mentor.
SET SESSION time_zone = '+00:00';
SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

CREATE TABLE session_cancellations (
  session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_role VARCHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  classification VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  held_amount INT NOT NULL,
  refunded_amount INT NOT NULL,
  settled_amount INT NOT NULL,
  refund_transaction_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  settlement_transaction_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reason VARCHAR(1000) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (session_id),
  UNIQUE KEY uq_session_cancellation_refund (refund_transaction_id),
  UNIQUE KEY uq_session_cancellation_settlement (settlement_transaction_id),
  KEY ix_session_cancellations_actor_created (actor_user_id, created_at),
  CONSTRAINT fk_session_cancellation_session FOREIGN KEY (session_id) REFERENCES mentoring_sessions (id),
  CONSTRAINT fk_session_cancellation_actor FOREIGN KEY (actor_user_id) REFERENCES users (id),
  CONSTRAINT fk_session_cancellation_refund FOREIGN KEY (refund_transaction_id) REFERENCES credit_transactions (id),
  CONSTRAINT fk_session_cancellation_settlement FOREIGN KEY (settlement_transaction_id) REFERENCES credit_transactions (id),
  CONSTRAINT chk_session_cancellation_actor CHECK (actor_role IN ('STUDENT', 'MENTOR')),
  CONSTRAINT chk_session_cancellation_class CHECK (classification IN ('EARLY', 'LATE', 'MENTOR')),
  CONSTRAINT chk_session_cancellation_amounts CHECK (
    held_amount > 0 AND refunded_amount >= 0 AND settled_amount >= 0 AND
    refunded_amount + settled_amount = held_amount AND
    ((classification IN ('EARLY', 'MENTOR') AND refunded_amount = held_amount AND settled_amount = 0 AND refund_transaction_id IS NOT NULL AND settlement_transaction_id IS NULL) OR
     (classification = 'LATE' AND refunded_amount = 0 AND settled_amount = held_amount AND refund_transaction_id IS NULL AND settlement_transaction_id IS NOT NULL))
  ),
  CONSTRAINT chk_session_cancellation_reason CHECK (reason IS NULL OR CHAR_LENGTH(TRIM(reason)) BETWEEN 2 AND 1000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE session_incidents (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reporter_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  category VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(2000) NOT NULL,
  status VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'OPEN',
  active_marker BOOLEAN NULL DEFAULT TRUE,
  previous_session_status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reviewed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reviewed_at DATETIME(6) NULL,
  resolution VARCHAR(14) CHARACTER SET ascii COLLATE ascii_bin NULL,
  resolution_reason VARCHAR(2000) NULL,
  resolved_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  resolved_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_session_incident_active (session_id, active_marker),
  KEY ix_session_incidents_status_created (status, created_at),
  KEY ix_session_incidents_reporter_created (reporter_user_id, created_at),
  CONSTRAINT fk_session_incident_session FOREIGN KEY (session_id) REFERENCES mentoring_sessions (id),
  CONSTRAINT fk_session_incident_reporter FOREIGN KEY (reporter_user_id) REFERENCES users (id),
  CONSTRAINT fk_session_incident_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id),
  CONSTRAINT fk_session_incident_resolver FOREIGN KEY (resolved_by) REFERENCES users (id),
  CONSTRAINT chk_session_incident_category CHECK (category IN ('MENTOR_ABSENT', 'STUDENT_ABSENT', 'CONNECTION', 'NOT_HELD', 'COMPLETION_DISPUTE', 'OTHER')),
  CONSTRAINT chk_session_incident_status CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED')),
  CONSTRAINT chk_session_incident_previous CHECK (previous_session_status IN ('UPCOMING', 'ACTIVE', 'AWAITING_VALIDATION')),
  CONSTRAINT chk_session_incident_reason CHECK (CHAR_LENGTH(TRIM(reason)) BETWEEN 2 AND 2000),
  CONSTRAINT chk_session_incident_state CHECK (
    (status = 'OPEN' AND active_marker = TRUE AND reviewed_by IS NULL AND reviewed_at IS NULL AND resolution IS NULL AND resolved_by IS NULL AND resolved_at IS NULL) OR
    (status = 'IN_REVIEW' AND active_marker = TRUE AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND resolution IS NULL AND resolved_by IS NULL AND resolved_at IS NULL) OR
    (status IN ('RESOLVED', 'CLOSED') AND active_marker IS NULL AND resolution IS NOT NULL AND resolution_reason IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  ),
  CONSTRAINT chk_session_incident_resolution CHECK (resolution IS NULL OR resolution IN ('REFUND', 'RELEASE', 'NO_ADJUSTMENT'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE session_incident_events (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  incident_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_type VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_status VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NULL,
  to_status VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  notes VARCHAR(2000) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_incident_events_incident_created (incident_id, created_at),
  KEY ix_incident_events_actor_created (actor_user_id, created_at),
  CONSTRAINT fk_incident_event_incident FOREIGN KEY (incident_id) REFERENCES session_incidents (id),
  CONSTRAINT fk_incident_event_actor FOREIGN KEY (actor_user_id) REFERENCES users (id),
  CONSTRAINT chk_incident_event_type CHECK (event_type IN ('REPORTED', 'REVIEWED', 'RESOLVED')),
  CONSTRAINT chk_incident_event_status CHECK ((from_status IS NULL OR from_status IN ('OPEN', 'IN_REVIEW')) AND to_status IN ('OPEN', 'IN_REVIEW', 'RESOLVED', 'CLOSED')),
  CONSTRAINT chk_incident_event_notes CHECK (notes IS NULL OR CHAR_LENGTH(TRIM(notes)) BETWEEN 2 AND 2000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE account_status_events (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  administrator_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  to_status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_account_status_user_created (user_id, created_at),
  KEY ix_account_status_admin_created (administrator_user_id, created_at),
  CONSTRAINT fk_account_status_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_account_status_admin FOREIGN KEY (administrator_user_id) REFERENCES users (id),
  CONSTRAINT chk_account_status_transition CHECK ((from_status = 'ACTIVE' AND to_status = 'SUSPENDED') OR (from_status = 'SUSPENDED' AND to_status = 'ACTIVE')),
  CONSTRAINT chk_account_status_reason CHECK (CHAR_LENGTH(TRIM(reason)) BETWEEN 2 AND 1000),
  CONSTRAINT chk_account_status_distinct CHECK (user_id <> administrator_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE admin_provision_events (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  admin_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  action VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'PROVISIONED',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_admin_provision_user (admin_user_id),
  CONSTRAINT fk_admin_provision_user FOREIGN KEY (admin_user_id) REFERENCES users (id),
  CONSTRAINT chk_admin_provision_action CHECK (action = 'PROVISIONED')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE mentor_application_observations (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  administrator_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  status VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'OPEN',
  addressed_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY ix_mentor_observations_application_created (application_id, created_at),
  CONSTRAINT fk_mentor_observation_application FOREIGN KEY (application_id) REFERENCES mentor_applications (id),
  CONSTRAINT fk_mentor_observation_admin FOREIGN KEY (administrator_user_id) REFERENCES users (id),
  CONSTRAINT chk_mentor_observation_status CHECK (status IN ('OPEN', 'ADDRESSED')),
  CONSTRAINT chk_mentor_observation_reason CHECK (CHAR_LENGTH(TRIM(reason)) BETWEEN 2 AND 1000),
  CONSTRAINT chk_mentor_observation_dates CHECK ((status = 'OPEN' AND addressed_at IS NULL) OR (status = 'ADDRESSED' AND addressed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE mentor_offer_details (
  offer_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  topic VARCHAR(200) NOT NULL,
  description VARCHAR(2000) NOT NULL,
  allows_30 BOOLEAN NOT NULL DEFAULT TRUE,
  allows_60 BOOLEAN NOT NULL DEFAULT TRUE,
  allows_90 BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (offer_id),
  CONSTRAINT fk_mentor_offer_details_offer FOREIGN KEY (offer_id) REFERENCES mentor_offers (id),
  CONSTRAINT chk_mentor_offer_topic CHECK (CHAR_LENGTH(TRIM(topic)) BETWEEN 2 AND 200),
  CONSTRAINT chk_mentor_offer_description CHECK (CHAR_LENGTH(TRIM(description)) BETWEEN 2 AND 2000),
  CONSTRAINT chk_mentor_offer_durations CHECK (allows_30 IN (0, 1) AND allows_60 IN (0, 1) AND allows_90 IN (0, 1) AND (allows_30 + allows_60 + allows_90) >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO schema_migrations (version, checksum)
VALUES (@skillswap_migration_version, @skillswap_migration_checksum);
