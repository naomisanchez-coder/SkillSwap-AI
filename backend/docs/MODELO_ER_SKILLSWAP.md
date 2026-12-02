# Modelo entidad–relación de SkillSwap AI

> Modelo físico corroborado el 2 de diciembre de 2026 mediante `information_schema` en `skillswap_ai_demo`.
> Resultado: **38 tablas**, MySQL **8.4.13**, migraciones **001–013**. No se consultaron datos personales.

## 1. Cómo leer el modelo

- **PK (clave primaria):** identifica inequívocamente una fila. Ejemplo: `users.id`.
- **FK (clave foránea):** obliga a que una referencia exista en otra tabla. Ejemplo: `auth_sessions.user_id -> users.id`.
- **UNIQUE:** impide combinaciones duplicadas. Ejemplo: `users.email` y `(mentor_user_id, skill_id)` en ofertas.
- **CHECK:** restringe valores y coherencia. Ejemplo: una sesión solo admite 30/60/90 minutos con 5/10/15 créditos.
- **1:1:** la fila dependiente comparte o hace única la identidad principal, como `student_profile_details` respecto a `student_profiles`.
- **1:N:** una cuenta puede tener muchas sesiones o movimientos.
- **N:M:** se resuelve con tabla intermedia, como estudiantes y habilidades mediante `student_skills`.

## 2. Modelo conceptual simplificado

```mermaid
erDiagram
  USERS ||--o| STUDENT_PROFILES : posee
  CAREERS ||--o{ CAREER_CYCLES : admite
  CAREER_CYCLES ||--o{ STUDENT_PROFILES : clasifica
  USERS ||--o{ AUTH_SESSIONS : inicia
  USERS ||--o{ CREDIT_TRANSACTIONS : registra
  STUDENT_PROFILES ||--o{ STUDENT_SKILLS : declara
  SKILL_CATALOG ||--o{ STUDENT_SKILLS : clasifica
  STUDENT_PROFILES ||--o{ MENTOR_APPLICATIONS : presenta
  SKILL_CATALOG ||--o{ MENTOR_APPLICATIONS : solicita
  MENTOR_APPLICATIONS ||--o| MENTOR_OFFERS : habilita
  MENTOR_OFFERS ||--o{ MENTORING_SESSIONS : reserva
  STUDENT_PROFILES ||--o{ MENTORING_SESSIONS : participa
  MENTORING_SESSIONS ||--|| SESSION_CREDIT_HOLDS : retiene
  MENTORING_SESSIONS ||--o| SESSION_CANCELLATIONS : cancela
  MENTORING_SESSIONS ||--o{ SESSION_INCIDENTS : reporta
  MENTORING_SESSIONS ||--o| SESSION_REVIEWS : valora
  USERS ||--o{ USER_LEGAL_ACCEPTANCES : acepta
```

La relación `STUDENT_PROFILES -> MENTORING_SESSIONS` aparece dos veces físicamente: `student_user_id` y `mentor_user_id`. Una persona mentora continúa siendo un estudiante con una oferta aprobada; no existe tabla ni rol independiente `mentor`.

## 3. Inventario físico completo

### 3.1 Identidad, academia, autenticación y legal

| Tabla | Propósito | PK | FK y cardinalidad | Restricciones destacadas |
|---|---|---|---|---|
| `users` | Identidad, rol, estado y vista legal compatible. | `id` | Referenciada 1:N por sesiones, movimientos, eventos, archivos y aceptaciones. | Email único; roles STUDENT/ADMIN; estados PENDING_VERIFICATION/ACTIVE/SUSPENDED/DISABLED; estudiante institucional; ACTIVE exige verificación. |
| `careers` | Catálogo de carreras. | `id` | 1:N con `career_cycles`. | `code` único; nombre no vacío; activo booleano. |
| `career_cycles` | Ciclos válidos por carrera. | `(career_id, cycle)` | N:1 `careers`; 1:N `student_profiles`. | Ciclo positivo. |
| `student_profiles` | Datos académicos confirmados y onboarding. | `user_id` | 1:1 `users`; N:1 `career_cycles`; padre de detalles, habilidades, mentorías y sesiones. | Solo `user_role=STUDENT`; onboarding booleano. |
| `auth_sessions` | Sesiones opacas, expiraciones y CSRF. | `id_hash` | N:1 `users`. | Hashes de 32 bytes; expiración inactiva/absoluta coherente; `remember` booleano. |
| `login_rate_limits` | Fuerza bruta persistente por correo/IP pseudonimizado. | `(scope, identifier_hmac)` | Sin FK deliberadamente. | Scope EMAIL/IP; HMAC 32 bytes; ventana fija 15 min; máximo estructural 20. |
| `email_verifications` | Desafíos OTP de registro. | `id` | N:1 `users`; referencia compuesta desde créditos iniciales. | Estados SENDING/PENDING/CONSUMED/REVOKED/EXPIRED/EXHAUSTED; intentos y fechas coherentes. |
| `otp_request_limits` | Cinco marcas temporales por correo HMAC. | `email_hmac` | Sin FK. | HMAC 32 bytes y orden temporal. |
| `password_recovery_limits` | Cuotas EMAIL/IP de recuperación. | `(scope, identifier_hmac)` | Sin FK. | Ventana de una hora, cooldown y contador acotado. |
| `password_recovery_challenges` | Desafíos protegidos para cambiar contraseña. | `id` | N:1 `users`. | Mismos estados terminales que OTP; cinco intentos; consumo/vencimiento coherentes. |
| `user_legal_acceptances` | Historial inmutable por documento y versión. | `id` | N:1 `users`. | UNIQUE `(user_id, document_type, document_version)`; TERMS/PRIVACY. |
| `schema_migrations` | Historial técnico y checksum. | `version` | Sin FK. | Versión `NNN_nombre`; SHA-256 hexadecimal de 64 caracteres. |

### 3.2 Perfil y habilidades

| Tabla | Propósito | PK | FK y cardinalidad | Restricciones destacadas |
|---|---|---|---|---|
| `student_profile_details` | Biografía, nivel, objetivos y horario preferido. | `user_id` | 1:1 `student_profiles`. | Longitudes acotadas; campos opcionales. |
| `student_interests` | Lista ordenada de intereses libres. | `(user_id, position)` | N:1 `student_profiles`. | Posiciones 1–10; UNIQUE usuario/interés. |
| `skill_catalog` | Habilidades buscables y categorizadas. | `id` | 1:N con habilidades, solicitudes y ofertas. | Código y nombre únicos; formato estable; activo booleano. |
| `student_skills` | Relación N:M estudiante–habilidad con intención. | `(user_id, skill_id, intent)` | N:1 perfiles; N:1 catálogo. | Intención LEARN/TEACH. |
| `skill_level_catalog` | Niveles administrables y rango 1–100. | `code` | 1:N `mentor_skill_levels`. | Nombre y rango únicos; activo booleano. |
| `private_files` | Metadatos de fotos y evidencias fuera del área pública. | `id` | N:1 propietario `users`; referenciada por fotos/documentos. | `storage_key` único; hash; propósito; READY/DELETED; tamaño/tipo coherentes. |
| `student_profile_photos` | Foto vigente de un perfil. | `user_id` | 1:1 perfil; 1:1 archivo por `file_id` único. | Un archivo no puede ser foto de dos perfiles. |

### 3.3 Solicitud y capacidad de mentor

| Tabla | Propósito | PK | FK y cardinalidad | Restricciones destacadas |
|---|---|---|---|---|
| `mentor_applications` | Solicitud por estudiante y habilidad. | `id` | N:1 perfil; N:1 habilidad; N:1 ADMIN decisor. | UNIQUE `(user_id, skill_id)`; PENDING/APPROVED/REJECTED; decisión obligatoria en terminales. |
| `mentor_application_details` | Nivel declarado, experiencia y temas. | `application_id` | 1:1 solicitud. | Nivel declarado Intermedio/Avanzado; textos no vacíos. |
| `mentor_application_documents` | Certificado/portafolio asociado. | `(application_id, document_type)` | N:1 solicitud y 1:1 archivo por UNIQUE. | Tipo CERTIFICATE/PORTFOLIO. |
| `mentor_application_events` | Historial de presentación, reenvío y decisión. | `id` | N:1 solicitud; N:1 actor `users`. | Tipos y estados controlados; notas acotadas. |
| `mentor_application_observations` | Observación ADMIN corregible. | `id` | N:1 solicitud; N:1 ADMIN. | OPEN/ADDRESSED; fecha coherente. |
| `mentor_offers` | Habilidad aprobada publicada por mentor. | `id` | N:1 perfil/habilidad; FK compuesta a solicitud correspondiente. | UNIQUE mentor/habilidad; ACTIVE/PAUSED; ID/propietario único para sesiones. |
| `mentor_offer_details` | Tema, descripción y duraciones ofrecidas. | `offer_id` | 1:1 oferta. | Al menos una de 30/60/90; textos acotados. |
| `mentor_skill_levels` | Nivel aprobado de una oferta. | `offer_id` | 1:1 oferta; N:1 nivel; N:1 ADMIN asignador. | Una asignación vigente por oferta. |
| `mentor_availability` | Bloques semanales en America/Lima. | `id` | N:1 perfil mentor. | UNIQUE mentor/día/inicio/fin; día 1–7; inicio < fin. |

### 3.4 Reservas, contabilidad e incidencias

| Tabla | Propósito | PK | FK y cardinalidad | Restricciones destacadas |
|---|---|---|---|---|
| `mentoring_sessions` | Reserva y ciclo de sesión. | `id` | N:1 estudiante; N:1 mentor; N:1 oferta. | No autorreserva; duración/costo 30/5, 60/10, 90/15; slots únicos; `request_key` idempotente; estados y fechas; términos 1.1/1.2. |
| `credit_transactions` | Libro contable único. | `id` | N:1 usuario; concesión inicial puede enlazar OTP. | `amount != 0`; `operation_reference` única; concesión inicial única por usuario; razones/importes controlados. |
| `session_credit_holds` | Estado de la retención de una sesión. | `session_id` | 1:1 sesión; 1:1 movimientos hold/refund/settlement por UNIQUE. | HELD/SETTLED/REFUNDED; exactamente un desenlace. |
| `mentoring_session_events` | Auditoría de transiciones. | `id` | N:1 sesión; N:1 actor. | UNIQUE sesión/tipo; tipos BOOKED/STARTED/PERFORMED/VALIDATED/CANCELLED/REVIEWED. |
| `session_reviews` | Valoración única del estudiante. | `session_id` | 1:1 sesión; FK compuestas prueban estudiante y mentor de esa sesión. | Rating 1–5; comentario opcional. |
| `session_cancellations` | Resultado económico y contractual. | `session_id` | 1:1 sesión; N:1 actor; FK únicas a movimientos. | Actor STUDENT/MENTOR; EARLY/LATE/MENTOR/LEGACY; refund y settlement mutuamente excluyentes. |
| `session_incidents` | Caso operativo/contable de una sesión. | `id` | N:1 sesión; N:1 reportante/revisor/resolutor. | Solo una activa por sesión; OPEN/IN_REVIEW/RESOLVED/CLOSED; REFUND/RELEASE/NO_ADJUSTMENT. |
| `session_incident_events` | Historial de la incidencia. | `id` | N:1 incidencia; N:1 actor. | REPORTED/REVIEWED/RESOLVED y estados compatibles. |

### 3.5 Administración

| Tabla | Propósito | PK | FK y cardinalidad | Restricciones destacadas |
|---|---|---|---|---|
| `account_status_events` | Auditoría de suspensión/reactivación. | `id` | N:1 usuario objetivo; N:1 ADMIN. | ACTIVE↔SUSPENDED; objetivo distinto del ADMIN; motivo obligatorio. |
| `admin_provision_events` | Evidencia de alta privada ADMIN. | `id` | N:1 `users`, pero usuario único. | Acción fija PROVISIONED; una evidencia por cuenta. |

## 4. Relaciones físicas relevantes

```mermaid
erDiagram
  CAREERS ||--o{ CAREER_CYCLES : fk_cycles_career
  USERS ||--o| STUDENT_PROFILES : fk_profiles_user
  CAREER_CYCLES ||--o{ STUDENT_PROFILES : fk_profiles_career_cycle
  USERS ||--o{ AUTH_SESSIONS : fk_sessions_user
  USERS ||--o{ EMAIL_VERIFICATIONS : fk_verifications_user
  USERS ||--o{ PASSWORD_RECOVERY_CHALLENGES : fk_password_recovery_user
  USERS ||--o{ CREDIT_TRANSACTIONS : fk_credit_user
  EMAIL_VERIFICATIONS ||--o| CREDIT_TRANSACTIONS : fk_credit_verification
  USERS ||--o{ USER_LEGAL_ACCEPTANCES : fk_user_legal_acceptance_user
  STUDENT_PROFILES ||--o| STUDENT_PROFILE_DETAILS : fk_profile_details_student
  STUDENT_PROFILES ||--o{ STUDENT_INTERESTS : fk_student_interests_profile
  STUDENT_PROFILES ||--o{ STUDENT_SKILLS : fk_student_skills_profile
  SKILL_CATALOG ||--o{ STUDENT_SKILLS : fk_student_skills_catalog
  USERS ||--o{ PRIVATE_FILES : fk_private_files_owner
  STUDENT_PROFILES ||--o| STUDENT_PROFILE_PHOTOS : fk_student_profile_photo_profile
  PRIVATE_FILES ||--o| STUDENT_PROFILE_PHOTOS : fk_student_profile_photo_file
  STUDENT_PROFILES ||--o{ MENTOR_APPLICATIONS : fk_mentor_application_profile
  SKILL_CATALOG ||--o{ MENTOR_APPLICATIONS : fk_mentor_application_skill
  USERS ||--o{ MENTOR_APPLICATIONS : fk_mentor_application_decider
  MENTOR_APPLICATIONS ||--o| MENTOR_APPLICATION_DETAILS : fk_mentor_application_details_application
  MENTOR_APPLICATIONS ||--o{ MENTOR_APPLICATION_DOCUMENTS : fk_mentor_document_application
  PRIVATE_FILES ||--o| MENTOR_APPLICATION_DOCUMENTS : fk_mentor_document_file
  MENTOR_APPLICATIONS ||--o{ MENTOR_APPLICATION_EVENTS : fk_mentor_event_application
  MENTOR_APPLICATIONS ||--o{ MENTOR_APPLICATION_OBSERVATIONS : fk_mentor_observation_application
  MENTOR_APPLICATIONS ||--o| MENTOR_OFFERS : fk_mentor_offer_application
  MENTOR_OFFERS ||--o| MENTOR_OFFER_DETAILS : fk_mentor_offer_details_offer
  MENTOR_OFFERS ||--o| MENTOR_SKILL_LEVELS : fk_mentor_skill_level_offer
  SKILL_LEVEL_CATALOG ||--o{ MENTOR_SKILL_LEVELS : fk_mentor_skill_level_catalog
  STUDENT_PROFILES ||--o{ MENTOR_AVAILABILITY : fk_mentor_availability_profile
  MENTOR_OFFERS ||--o{ MENTORING_SESSIONS : fk_session_offer_owner
  STUDENT_PROFILES ||--o{ MENTORING_SESSIONS : participante
  MENTORING_SESSIONS ||--|| SESSION_CREDIT_HOLDS : fk_session_hold_session
  MENTORING_SESSIONS ||--o{ MENTORING_SESSION_EVENTS : fk_session_event_session
  MENTORING_SESSIONS ||--o| SESSION_REVIEWS : fk_session_review_student
  MENTORING_SESSIONS ||--o| SESSION_CANCELLATIONS : fk_session_cancellation_session
  MENTORING_SESSIONS ||--o{ SESSION_INCIDENTS : fk_session_incident_session
  SESSION_INCIDENTS ||--o{ SESSION_INCIDENT_EVENTS : fk_incident_event_incident
  USERS ||--o{ ACCOUNT_STATUS_EVENTS : estado
  USERS ||--o| ADMIN_PROVISION_EVENTS : fk_admin_provision_user
```

El diagrama resume las FK. Las relaciones de actor (`assigned_by`, `actor_user_id`, `reviewed_by`, etc.) también apuntan a `users` y se detallan en el inventario; se omiten del dibujo para evitar cruces ilegibles.

## 5. Relaciones lógicas que no son FK directas

- El saldo es `SUM(credit_transactions.amount)`, no una columna ni tabla independiente.
- El saldo retenido se obtiene de movimientos vinculados a `session_credit_holds` con estado `HELD`.
- El recomendador une intereses `LEARN`, ofertas aprobadas, niveles, disponibilidad, sesiones y reseñas; no persiste una puntuación.
- El permiso de mentor se demuestra mediante solicitud `APPROVED` y oferta, no mediante `users.role`.
- Los HMAC de límites no tienen FK a usuarios para no guardar correo/IP en claro.

## 6. Ingeniería inversa en MySQL Workbench

1. Abrir Workbench con una cuenta de **solo lectura** sobre el esquema que se documentará.
2. Elegir **Database > Reverse Engineer**.
3. Seleccionar la conexión local y el esquema `skillswap_ai_demo`.
4. Incluir las 38 tablas y ejecutar la recuperación de objetos.
5. En el modelo generado, usar **Model > Create Diagram from Catalog Objects** si no aparece el EER automáticamente.
6. Organizar por dominios: autenticación, perfil, mentoría, sesiones/créditos y administración.
7. No editar ni sincronizar el modelo hacia la base; exportar el diagrama como evidencia.

Workbench mostrará FK físicas. Las relaciones lógicas anteriores deben anotarse aparte y no dibujarse como si fueran restricciones MySQL.
