# Auditoría técnica del backend de SkillSwap AI

> Estado auditado: rama `feature/backend`, revisión `e50b638984c7d3207e2474ea994e0500144d5722`, 2 de diciembre de 2026.
> Fuente de evidencia: código versionado, migraciones 001–013 y metadatos de solo lectura de `skillswap_ai_demo`.
> Alcance: backend. La integración visual con React todavía no forma parte de esta validación.

## 1. Resumen ejecutivo

SkillSwap AI es una plataforma académica independiente para que estudiantes encuentren habilidades, soliciten mentorías entre pares y administren reservas mediante créditos internos. No es una plataforma oficial de TECSUP. El backend implementado expone una API REST con Express, conserva el estado en MySQL y separa tres capacidades sobre el mismo sistema de identidad:

- **Estudiante:** registro institucional, verificación OTP, perfil, habilidades, exploración, recomendaciones, reservas, créditos, incidencias y chatbot.
- **Mentor:** no es un rol separado. Es una capacidad de una cuenta `STUDENT`, aprobada administrativamente por habilidad; permite ofertas, disponibilidad y gestión de sesiones.
- **Administrador:** rol `ADMIN` separado, provisionado de forma privada; revisa solicitudes y documentos, asigna niveles, supervisa operaciones, resuelve incidencias y suspende/reactiva cuentas.

La IA generativa se usa únicamente en el chatbot conversacional. La recomendación de mentores es un algoritmo determinístico, y registro, autenticación, créditos, reservas, administración y contabilidad funcionan sin Gemini.

### Implementado frente a pendiente

| Estado | Alcance |
|---|---|
| Implementado y cubierto por código/pruebas | Autenticación, OTP, recuperación, perfil, mentorías, archivos privados, exploración, recomendador, reservas, créditos, cancelaciones, incidencias, administración, consentimiento versionado y chatbot configurable. |
| Validado en MySQL demo | Esquema 001–013, 38 tablas, historial y restricciones. |
| Pendiente de integración | Consumo completo de los contratos desde React y pruebas visuales de extremo a extremo. |
| Pendiente de validación operativa externa | Entregabilidad pública de Brevo (SPF/DKIM/DMARC) y disponibilidad/cuota de Gemini en el entorno final. Los mocks no sustituyen estas comprobaciones. |
| Inactivo por decisión | Términos 1.2.0; la versión vigente sigue siendo 1.1.0. |

## 2. Tecnologías comprobadas

| Tecnología | Uso real y motivo | Evidencia principal |
|---|---|---|
| Node.js `^24.0.0 || ^26.0.0` | Runtime del servidor, criptografía, pruebas y scripts. | `backend/package.json` |
| Express `5.3.0` | API HTTP, enrutamiento y middleware. | `src/app.js`, `src/server.js` |
| MySQL 8.4.13 | Persistencia transaccional, integridad referencial y bloqueos concurrentes. | consulta `VERSION()` de demo; `src/config/db.js` |
| `mysql2/promise` `3.24.6` | Pool y consultas preparadas asíncronas. | `src/config/db.js` |
| `cors` `2.8.6` | Lista explícita de orígenes y credenciales del navegador. | `src/app.js` |
| `dotenv` `18.0.10` | Configuración local privada. | `src/config/env.js`, scripts demo |
| `nodemailer` `10.4.0` | Transporte SMTP STARTTLS/SMTPS para OTP y recuperación. | `src/adapters/smtp.js` |
| `busboy` `1.6.0` | Multipart controlado para fotos y PDF. | `src/middleware/multipart.js` |
| `node:test` | Suite unitaria, HTTP, contratos, seguridad e integración optativa. | `tests/*.test.js` |
| Migrador propio | Orden, checksum, permisos mínimos, preflight e idempotencia de SQL incremental. | `database/migrate.js`, `database/migrations/` |

### Seguridad criptográfica

- Contraseñas: `scrypt` nativo con `N=131072`, `r=8`, `p=1`, sal aleatoria de 16 bytes y clave derivada de 32 bytes (`password.service.js`).
- OTP, límites, recuperación y CSRF: claves HMAC independientes de 32 bytes configuradas de forma privada.
- Sesiones: identificador opaco; MySQL almacena `id_hash` y HMAC de CSRF, no la cookie en claro.
- Archivos: nombres físicos opacos, hash SHA-256, permisos privados y validación de firma/tipo.

## 3. Arquitectura real

El sistema sigue una arquitectura cliente-servidor y una organización modular por capas, aunque no todos los módulos necesitan exactamente las mismas piezas:

```text
React
  -> CORS + JSON/multipart + cookie
  -> ruta Express
  -> autenticación / rol / CSRF
  -> controlador (traduce HTTP)
  -> servicio (validación y reglas)
  -> repositorio (SQL preparado y transacciones)
  -> MySQL
  -> DTO explícito -> JSON
```

`src/server.js` es la raíz de composición: carga configuración, crea la conexión, detecta migraciones disponibles, construye adaptadores, repositorios y servicios, y finalmente crea el servidor HTTP. `src/app.js` monta rutas, CORS, límite JSON y manejo centralizado de errores.

Los repositorios ejecutan SQL con parámetros enlazados. `src/config/db.js` acepta únicamente sentencias de datos `SELECT`, `INSERT`, `UPDATE` o `DELETE`, inicializa cada conexión en UTC y ofrece transacciones con `commit`/`rollback`. El DDL está separado en el migrador.

### Recorrido de una petición

1. React envía la petición al prefijo `/api` con `credentials: "include"`.
2. CORS compara `Origin` con la lista configurada; no se admite comodín con cookies.
3. Express limita JSON a 100 KiB o procesa multipart con límites específicos.
4. Una ruta protegida extrae `skillswap_session`, resuelve su hash en `auth_sessions` y revalida usuario, estado y expiraciones.
5. Las mutaciones autenticadas validan el token CSRF ligado a esa misma sesión.
6. El controlador toma parámetros HTTP y delega al servicio.
7. El servicio valida el contrato exacto y aplica reglas; el repositorio usa una transacción cuando varias escrituras deben ser atómicas.
8. El controlador devuelve un DTO, no una fila MySQL.
9. `errorHandler.js` transforma solo errores públicos permitidos; errores internos se convierten en `500` genérico.

## 4. Estructura principal

```text
backend/
├── database/
│   ├── migrate.js                 # migrador oficial
│   └── migrations/001...013.sql   # evolución inmutable del esquema
├── docs/                           # contratos, seguridad y documentos legales
├── scripts/                        # demo, backups y operaciones privadas
├── src/
│   ├── adapters/                   # SMTP, Gemini/OpenAI, almacenamiento
│   ├── config/                     # entorno, DB, IA, correo, claves y políticas
│   ├── errors/                     # catálogo de errores públicos
│   ├── middleware/                 # error central y multipart
│   ├── modules/
│   │   ├── auth/                   # registro, OTP, login, recuperación, legal
│   │   ├── student/                # perfil, mentor, explorar, reservas, IA
│   │   └── admin/                  # operaciones administrativas
│   ├── routes/health.routes.js
│   ├── app.js                      # aplicación Express
│   └── server.js                   # composición y arranque
└── tests/                          # unitarias, HTTP e integraciones optativas
```

Los scripts privados no contienen contraseñas: leen archivos `.env*.local` ignorados por Git y exigen autorizaciones explícitas para operaciones de escritura.

## 5. Módulos funcionales

### 5.1 Registro institucional y OTP

- **Flujo:** registro `@tecsup.edu.pe` -> cuenta `PENDING_VERIFICATION` -> emisión OTP -> verificación atómica -> `ACTIVE` y concesión inicial única.
- **Código:** `auth.service.js`, `auth.validation.js`, `email*.js`, `email-verification*.js`.
- **Tablas:** `users`, `student_profiles`, `user_legal_acceptances`, `email_verifications`, `otp_request_limits`, `credit_transactions`.
- **Reglas:** formato conservador `nombre.apellido@tecsup.edu.pe`; OTP aleatorio de seis dígitos, HMAC, 10 minutos, cinco intentos, 60 segundos de espera y cinco solicitudes por hora. El código nunca sale por HTTP ni logs.
- **Créditos:** una verificación válida concede 40 una sola vez; la referencia y unicidad impiden duplicados.

### 5.2 Login, sesión y recuperación

- Login compartido por `STUDENT` y `ADMIN`; el rol viene de MySQL y se expone como `student`/`admin`.
- Límite persistente: 5 intentos por correo y 20 por IP en ventana fija de 15 minutos, identificadores HMAC.
- Sesión normal: 30 minutos inactiva y 8 horas absolutas. Recordarme: 7 días inactiva y 30 días absolutos.
- Cookie `skillswap_session`: HttpOnly, SameSite=Lax, Path `/`; Secure en producción.
- Recuperación: código de seis dígitos, 10 minutos, cinco intentos, límites EMAIL/IP; al cambiar contraseña revoca sesiones y no inicia una nueva.
- Tablas: `login_rate_limits`, `auth_sessions`, `password_recovery_limits`, `password_recovery_challenges`, `users`.

### 5.3 Perfil, habilidades y mentoría

- Perfil y onboarding pertenecen al usuario autenticado; cliente no selecciona propietario ni rol.
- Habilidades `LEARN`/`TEACH`; el catálogo es administrado y no se inventan habilidades en respuestas.
- Solicitud de mentor por habilidad con certificado PDF privado, portafolio opcional, nivel declarado, experiencia y temas.
- Estados persistidos: `PENDING`, `APPROVED`, `REJECTED`; las observaciones abiertas se guardan aparte y permiten corregir/reponer evidencia y reenviar.
- Una aprobación habilita únicamente la habilidad correspondiente. El nivel publicado proviene de `mentor_skill_levels` y fue asignado por ADMIN.
- Archivos: foto JPG/PNG/WebP hasta 2 MiB; evidencia PDF hasta 5 MiB, sin estructuras activas.

### 5.4 Explorar y recomendaciones

- Explorar lista catálogo activo y mentores activos/verificados con solicitud aprobada y oferta activa.
- Búsqueda, categoría, habilidad y cursor tienen validación y orden estable.
- El recomendador usa pesos fijos: habilidad 45, nivel 20, disponibilidad 25 y calidad 10.
- Componentes sin datos aportan 0 y se marcan `INSUFFICIENT_DATA`; los pesos no se renormalizan.
- Orden: puntuación, número de coincidencias, nombre, apellido e ID. El resultado declara `COMPLETE`, `PARTIAL` o `INSUFFICIENT_DATA`.

### 5.5 Reservas, sesiones y créditos

- Solo se reserva una oferta activa de una habilidad aprobada; no se permite autorreserva.
- Duraciones/costos: 30/5, 60/10 y 90/15. El backend deriva el costo.
- La reserva crea sesión, movimiento de retención, `session_credit_holds` y evento en una transacción.
- Estados: `UPCOMING -> ACTIVE -> AWAITING_VALIDATION -> COMPLETED`; `CANCELLED` es terminal del flujo ordinario.
- El mentor inicia y marca realizada; el estudiante valida. Solo la validación liquida una vez al mentor.
- `requestId`, restricciones únicas, bloqueos y referencias deterministas protegen reintentos y concurrencia.

### 5.6 Cancelaciones e incidencias

- Reserva contractual 1.1.0: cancelación ordinaria antes del inicio devuelve todo (`LEGACY`).
- 1.2.0: estudiante con >=12 horas recibe reembolso (`EARLY`); con <12 horas se liquida al mentor (`LATE`). Mentor siempre devuelve (`MENTOR`).
- Incidencia: participante reporta; estados `OPEN`, `IN_REVIEW`, `RESOLVED` o `CLOSED`; mientras está activa se conservan retenciones y se bloquean operaciones incompatibles.
- ADMIN resuelve `REFUND`, `RELEASE` o `NO_ADJUSTMENT` con motivo y auditoría.

### 5.7 Administración

- Dashboard, usuarios, solicitudes, documentos privados, ofertas, sesiones, movimientos y auditoría.
- Decisión por solicitud, nivel por oferta, suspensión/reactivación, revisión/resolución de incidencias.
- Solo rol `ADMIN`; no existe registro público ADMIN y el provisionador privado usa scrypt y auditoría.
- No se permite autosuspensión ni modificación administrativa de otra cuenta ADMIN con la política actual.

### 5.8 Chatbot IA

- Endpoint estudiantil autenticado, CSRF, historial máximo de 6 mensajes y 4.000 caracteres históricos; mensaje máximo 1.000.
- Contexto mínimo: catálogo público y mentores aprobados/activos, sin correos, créditos, certificados o reservas.
- Gemini y OpenAI son adaptadores alternativos; modelo, timeout, tokens (32–1000) y límite de frecuencia son configuración privada.
- No usa herramientas, no ejecuta operaciones y no persiste conversaciones.

### 5.9 Términos y consentimiento

- `GET` público del documento vigente; estado y aceptación requieren sesión, y aceptar requiere CSRF.
- `user_legal_acceptances` conserva una fila por usuario/tipo/versión.
- Vigente: términos 1.1.0, privacidad 1.0.0. El borrador 1.2.0 no está activo.
- Cada sesión guarda `terms_version`; la migración 013 asignó 1.1.0 solo a reservas históricas y exige versión explícita para nuevas reservas.

## 6. Inventario de API y seguridad

Leyenda: **S** sesión, **C** CSRF. Todos los endpoints de estudiante requieren rol `STUDENT`; todos los de administración, rol `ADMIN`.

### Salud y autenticación

| Método y ruta | Función | Rol / S / C | Tablas principales |
|---|---|---|---|
| GET `/api/health` | Liveness | Público / no / no | Ninguna |
| GET `/api/health/db` | Conectividad | Público / no / no | `SELECT 1` |
| POST `/api/auth/register` | Crear estudiante pendiente | Público / no / no | users, student_profiles, user_legal_acceptances |
| POST `/api/auth/email/send-code` | Reservar y enviar OTP | Público / no / no | users, email_verifications, otp_request_limits |
| POST `/api/auth/email/verify` | Activar y conceder créditos | Público / no / no | users, email_verifications, credit_transactions |
| POST `/api/auth/login` | Autenticar y crear sesión | Público / no / cabecera anti-simple | users, student_profiles, login_rate_limits, auth_sessions |
| POST `/api/auth/logout` | Revocar sesión | Usuario / S / C | auth_sessions |
| GET `/api/auth/me` | Recuperar usuario y CSRF | Usuario / S / no | auth_sessions, users, student_profiles |
| POST `/api/auth/password-recovery/request` | Solicitud uniforme | Público / no / cabecera anti-simple | users, password_recovery_limits, password_recovery_challenges |
| POST `/api/auth/password-recovery/reset` | Cambiar hash y revocar sesiones | Público / no / cabecera anti-simple | users, password_recovery_challenges, auth_sessions |
| GET `/api/auth/legal-documents` | Documento vigente | Público / no / no | Archivos Markdown permitidos |
| GET `/api/auth/legal-status` | Historial/pendientes | Usuario / S / no | users, user_legal_acceptances |
| POST `/api/auth/legal-acceptance` | Aceptación explícita | Usuario / S / C | users, user_legal_acceptances |

### Estudiante, perfil y mentoría

| Método y ruta | Función | S / C | Tablas principales |
|---|---|---|---|
| GET `/api/student/profile` | Leer perfil | sí / no | users, student_profiles, student_profile_details, student_interests |
| PATCH `/api/student/profile` | Editar perfil | sí / sí | student_profile_details, student_interests |
| GET `/api/student/onboarding` | Consultar onboarding | sí / no | student_profiles, student_profile_details, student_interests |
| PUT `/api/student/onboarding` | Completar onboarding | sí / sí | student_profiles, student_profile_details, student_interests |
| GET `/api/student/catalog` | Carreras/ciclos | sí / no | careers, career_cycles |
| GET `/api/student/credits` | Saldo y movimientos | sí / no | credit_transactions, session_credit_holds |
| GET `/api/student/dashboard` | Resumen del estudiante | sí / no | perfiles, sesiones, movimientos |
| GET `/api/student/skills/catalog` | Catálogo | sí / no | skill_catalog |
| GET `/api/student/skills` | Habilidades propias | sí / no | student_skills, skill_catalog |
| PUT `/api/student/skills/:skillId` | Declarar intención | sí / sí | student_skills, skill_catalog |
| GET `/api/student/mentor-application/requirements` | Requisitos | sí / no | Configuración/estado de módulo |
| GET `/api/student/mentor-applications` | Listar solicitudes propias | sí / no | mentor_applications, details, documents, observations |
| POST `/api/student/mentor-applications` | Crear solicitud | sí / sí | mentor_applications, details, documents, events, private_files |
| PATCH `/api/student/mentor-applications/:applicationId` | Corregir declaración | sí / sí | mentor_applications, details, events |
| PUT `/api/student/mentor-applications/:applicationId/certificate` | Sustituir PDF | sí / sí | private_files, application_documents, events |
| POST `/api/student/mentor-applications/:applicationId/resubmit` | Reenviar observada/rechazada | sí / sí | applications, observations, events |
| GET `/api/student/mentor-applications/:applicationId/documents/:type` | Descargar documento propio | sí / no | applications, documents, private_files |
| GET `/api/student/profile/photo` | Descargar foto propia | sí / no | student_profile_photos, private_files |
| PUT `/api/student/profile/photo` | Guardar/reemplazar foto | sí / sí | student_profile_photos, private_files |
| DELETE `/api/student/profile/photo` | Eliminar foto propia | sí / sí | student_profile_photos, private_files |

### Explorar, reservas e IA

| Método y ruta | Función | S / C | Tablas principales |
|---|---|---|---|
| GET `/api/student/explore/skills` | Buscar catálogo | sí / no | skill_catalog |
| GET `/api/student/explore/mentors` | Mentores públicos | sí / no | users, profiles, applications, offers, levels, skills |
| GET `/api/student/explore/mentors/:mentorId` | Detalle público | sí / no | mismas anteriores |
| GET `/api/student/recommendations` | Ranking determinístico | sí / no | student_skills, offers, levels, availability, sessions, reviews |
| GET `/api/student/explore/mentors/:mentorId/availability` | Horarios efectivos | sí / no | mentor_availability, mentoring_sessions |
| GET `/api/student/mentor/dashboard` | Resumen mentor | sí / no | offers, availability, sessions, holds, reviews |
| GET `/api/student/mentor/offers` | Consultar ofertas propias | sí / no | applications, mentor_offers, mentor_offer_details |
| PUT `/api/student/mentor/offers/:skillId` | Configurar oferta aprobada | sí / sí | applications, mentor_offers, mentor_offer_details |
| GET `/api/student/mentor/availability` | Consultar agenda propia | sí / no | mentor_availability, mentoring_sessions |
| PUT `/api/student/mentor/availability` | Reemplazar agenda propia | sí / sí | mentor_availability, mentoring_sessions |
| POST `/api/student/bookings` | Reservar y retener | sí / sí | mentoring_sessions, credit_transactions, session_credit_holds, events, legal acceptances |
| GET `/api/student/sessions` | Listar sesiones propias | sí / no | mentoring_sessions, offers, profiles, holds, cancellations, reviews |
| GET `/api/student/sessions/:sessionId` | Detalle de sesión propia | sí / no | mentoring_sessions, offers, profiles, holds, cancellations, reviews |
| PUT `/api/student/sessions/:sessionId/meeting-link` | Enlace del mentor | sí / sí | mentoring_sessions |
| POST `/api/student/sessions/:sessionId/start` | Iniciar | sí / sí | mentoring_sessions, events |
| POST `/api/student/sessions/:sessionId/performed` | Marcar realizada | sí / sí | mentoring_sessions, events |
| POST `/api/student/sessions/:sessionId/validate` | Confirmar y liquidar | sí / sí | sessions, holds, credit_transactions, events |
| POST `/api/student/sessions/:sessionId/cancel` | Cancelar/reembolsar/liquidar | sí / sí | sessions, cancellations, holds, credit_transactions, events |
| POST `/api/student/sessions/:sessionId/reviews` | Valorar completada | sí / sí | session_reviews, mentoring_sessions, events |
| GET `/api/student/session-incidents` | Incidencias propias | sí / no | session_incidents, events, sessions |
| POST `/api/student/sessions/:sessionId/incidents` | Reportar incidencia | sí / sí | session_incidents, incident_events, sessions |
| GET `/api/student/session-credits` | Retenciones y movimientos | sí / no | credit_transactions, session_credit_holds, sessions |
| POST `/api/student/ai/chat` | Asistente conversacional | sí / sí | catálogo/ofertas aprobadas/availability (lectura) |

### Administración

| Método y ruta | Función | S / C | Tablas principales |
|---|---|---|---|
| GET `/api/admin/dashboard` | Estadísticas | sí / no | usuarios, solicitudes, sesiones, incidencias, movimientos |
| GET `/api/admin/mentor-applications` | Listar solicitudes | sí / no | applications, details, observations, profiles, skills |
| GET `/api/admin/mentor-applications/:applicationId` | Detalle de solicitud | sí / no | applications, details, observations, profiles, skills |
| GET `/api/admin/mentor-applications/:applicationId/events` | Auditoría solicitud | sí / no | mentor_application_events |
| GET `/api/admin/mentor-applications/:applicationId/documents/:type` | Evidencia privada | sí / no | application_documents, private_files |
| POST `/api/admin/mentor-applications/:applicationId/decision` | Aprobar/rechazar/observar | sí / sí | applications, observations, events, offers |
| PUT `/api/admin/mentor-offers/:offerId/level` | Asignar nivel | sí / sí | mentor_skill_levels, skill_level_catalog, offers |
| GET `/api/admin/users` | Listar cuentas | sí / no | users, profiles, applications, sessions |
| GET `/api/admin/users/:userId` | Detalle de cuenta | sí / no | users, profiles, applications, sessions |
| PUT `/api/admin/users/:userId/status` | Suspender/reactivar | sí / sí | users, auth_sessions, account_status_events |
| GET `/api/admin/mentor-offers` | Supervisar ofertas | sí / no | offers, details, applications, levels |
| GET `/api/admin/mentor-availability` | Supervisar agenda | sí / no | mentor_availability |
| GET `/api/admin/sessions` | Listar sesiones | sí / no | sessions, holds, cancellations, reviews, events |
| GET `/api/admin/sessions/:sessionId` | Detalle de sesión | sí / no | sessions, holds, cancellations, reviews, events |
| GET `/api/admin/incidents` | Listar incidencias | sí / no | session_incidents, incident_events, sessions |
| GET `/api/admin/incidents/:incidentId` | Detalle de incidencia | sí / no | session_incidents, incident_events, sessions |
| POST `/api/admin/incidents/:incidentId/review` | Tomar revisión | sí / sí | incidents, incident_events |
| POST `/api/admin/incidents/:incidentId/resolve` | Resolver y ajustar | sí / sí | incidents, events, holds, transactions, sessions |
| GET `/api/admin/credit-transactions` | Libro contable | sí / no | credit_transactions |
| GET `/api/admin/audit-events` | Auditoría combinada | sí / no | eventos de solicitudes, sesiones, incidencias y cuentas |

### Métodos y respuestas

- `GET`: consulta; no requiere CSRF.
- `POST`: crea o ejecuta una transición; las mutaciones autenticadas requieren CSRF.
- `PUT`: reemplaza/configura un recurso completo o acción idempotente.
- `PATCH`: modificación parcial controlada.
- `DELETE`: eliminación lógica de foto; el archivo se marca y retira de almacenamiento.
- Códigos relevantes: 200/201/202, 400 JSON inválido, 401 sesión/credenciales, 403 rol/CSRF/estado, 409 conflicto, 415 tipo, 422 validación, 428 aceptación legal, 429 límite, 500 genérico y 503 dependencia no disponible.

## 7. Seguridad implementada

- CORS por orígenes exactos y `credentials: true`.
- Cookies HttpOnly; SameSite=Lax; Secure en producción.
- CSRF HMAC ligado a la sesión, recuperable por `/me`, válido entre pestañas/reinicios.
- Roles y propiedad revalidados en cada repositorio; no se confía en IDs de propietario enviados por el cliente.
- Consultas preparadas; `multipleStatements: false`; UTC en cada conexión.
- Rate limits persistentes para login, OTP y recuperación; límite en memoria por estudiante para IA.
- Idempotencia mediante claves únicas, referencias de operación, estados y bloqueos `FOR UPDATE`.
- Archivos fuera del árbol público, con tipo/firma/tamaño/hash y autorización antes de lectura.
- Logs y errores públicos sanitizados; no exponen SQL, claves, cookies, OTP ni cuerpos del proveedor.

Limitaciones: el limitador del chatbot es en memoria y no coordina varias instancias; TLS de MySQL depende del despliegue; SPF/DKIM/DMARC y cuota real de Gemini son controles externos aún por validar en el ambiente final.

## 8. Migraciones

| Migración | Aporte principal |
|---|---|
| 001 | Usuarios, carreras/ciclos, perfiles, OTP, sesiones, créditos y historial. |
| 002 | Cuotas OTP y estado `SENDING`. |
| 003 | Límites persistentes de login. |
| 004 | Recuperación de contraseña y límites. |
| 005 | Detalle de perfil e intereses. |
| 006 | Catálogo/habilidades, archivos y solicitudes de mentor. |
| 007 | Ofertas, disponibilidad, sesiones, retenciones, eventos y reseñas. |
| 008 | Catálogo y asignación de niveles. |
| 009 | Declaración de nivel, experiencia y temas del solicitante. |
| 010 | Política de concesión inicial de 40, conservando 20 históricos. |
| 011 | Cancelaciones, incidencias, auditoría de cuentas, ADMIN y observaciones. |
| 012 | Historial inmutable de aceptaciones legales. |
| 013 | Versión contractual por sesión y clase `LEGACY`. |

Una migración es un cambio de esquema ordenado y versionado. El checksum SHA-256 detecta alteraciones. La idempotencia significa que volver a ejecutar el migrador no repite una migración registrada y válida. Los respaldos permiten recuperación ante un DDL parcialmente aplicado. Demo reproduce una sustentación; test admite fixtures y pruebas; principal conserva el desarrollo ordinario. Una transacción agrupa escrituras: `COMMIT` las confirma y `ROLLBACK` las revierte ante fallo.

## 9. Créditos y contabilidad

`credit_transactions` es la única fuente contable. El saldo total de un usuario es la suma de `amount`; una fila es un hecho histórico, no un campo editable de saldo.

- Nueva cuenta verificada: `INITIAL_EMAIL_VERIFICATION`, +40 una vez.
- Histórica elegible: `HISTORICAL_INITIAL_CREDIT_COMPLEMENT`, +20 separado; no modifica su +20 original ni fija el saldo.
- Reserva de 60 minutos: movimiento de -10 al estudiante y retención `HELD`; disponible disminuye, retenido es 10.
- Validación: retención `SETTLED` y +10 al mentor; no vuelve a descontar al estudiante.
- Cancelación reembolsable: +10 al estudiante y retención `REFUNDED`.
- Cancelación tardía 1.2: +10 al mentor y retención `SETTLED`.

Unicidad de `operation_reference`, una sola retención por sesión y FK únicas para reembolso/liquidación impiden dobles movimientos. Ejemplo: saldo total 40, reserva de 10 -> saldo contable 30 y 10 retenidos. Si se reembolsa -> 40; si se liquida -> permanece 30 y el mentor suma 10.

## 10. Términos y consentimiento

- Privacidad 1.0.0: vigente.
- Términos 1.0.0: histórico.
- Términos 1.1.0: vigente.
- Términos 1.2.0: borrador inactivo; requiere responsable, contacto, fecha y aprobación.

La migración 012 conserva versiones aceptadas en `user_legal_acceptances`; no inventa aceptaciones. La 013 fija la versión de cada reserva. React debe mostrar el documento, obtener estado y enviar aceptación solo por acción explícita. La aprobación jurídica del texto, la aceptación técnica del usuario y la configuración de activación son actos distintos.

## 11. Inteligencia artificial

### Recomendador determinístico

Puntuación máxima 100: coincidencia de habilidades 45, nivel aprobado 20, disponibilidad efectiva 25 y calidad 10. Ejemplo: coincide 1 de 2 habilidades (22,5), nivel 80/100 (16), 60% del horario libre (15) y 4,5/5 con reseñas (9): **62,5**. Si no hay reseñas, calidad contribuye 0 y el resultado es parcial; no se inventa un promedio ni se renormaliza.

### Chatbot

`POST /api/student/ai/chat` construye instrucciones y un `REAL_DATA` mínimo. El proveedor recibe mensaje, historial acotado y catálogo/mentores públicos; no recibe correo, créditos, certificados, cookies ni contraseña. Gemini usa `generateContent` oficial por HTTP; OpenAI Responses permanece como alternativa. Errores 429 se traducen a indisponibilidad limitada y demás fallos a 503 seguro.

## 12. Pruebas de esta auditoría

La suite sin credenciales de escritura produjo:

- **290 pruebas** detectadas.
- **271 aprobadas**, **0 fallidas**, **19 omitidas**.
- Las 19 omisiones son integraciones MySQL reales que requieren autorización/credenciales de DML o DDL; no se ejecutaron para respetar el alcance de solo lectura.
- La consulta de metadatos MySQL fue real y de solo lectura: `skillswap_ai_demo`, identidad `skillswap_demo_app@127.0.0.1`, MySQL 8.4.13, 38 tablas y 13 migraciones.

Los resultados históricos documentan pruebas reales de SMTP y Gemini, pero esta auditoría no hizo llamadas externas. La futura prueba de integración React debe validar recorridos completos con cookies, CSRF y UI.

## 13. Fuentes trazables

- Arranque y composición: `src/server.js`, `src/app.js`.
- Rutas: `auth.routes.js`, `student.routes.js`, `admin.routes.js`.
- Persistencia: archivos `*.repository.js`, `src/config/db.js`.
- Reglas: archivos `*.service.js`, `*.validation.js`, `booking-terms.js`.
- Esquema: `database/migrations/001...013.sql`.
- Seguridad externa: `adapters/smtp.js`, `adapters/gemini-generate-content.js`.
- Contratos especializados: documentos de `backend/docs/`.
- Modelo físico detallado: `MODELO_ER_SKILLSWAP.md`.
