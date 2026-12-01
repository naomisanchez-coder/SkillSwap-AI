# Backend mentor: contratos para React

## Identidad y autorización

SkillSwap AI conserva una sola cuenta `STUDENT`. Ser mentor es una capacidad por habilidad, no un rol ni una cuenta adicional. La capacidad aparece únicamente cuando ADMIN cambia una solicitud de esa habilidad a `APPROVED`; una aprobación no habilita otras habilidades y nunca concede permisos `ADMIN`.

Todas las rutas siguientes requieren la cookie `skillswap_session` de una cuenta activa y verificada. Las mutaciones requieren además un `Origin` permitido y `X-CSRF-Token` obtenido mediante `GET /api/auth/me`. React debe usar `credentials: 'include'` y no debe calcular permisos, estados, costos o créditos.

## Lectura agregada del dashboard

`GET /api/student/mentor/dashboard`

Devuelve `{ "dashboard": ... }` con:

- `mentor`: identidad académica propia, `enabled` y `approvedSkills`; cada habilidad puede incluir el nivel administrado o `null`;
- `offers`: ofertas propias activas o pausadas, sin ocultar las históricas;
- `availability`: zona `America/Lima` y franjas activas;
- `sessions`: arreglos `upcoming`, `pendingValidation`, `completed` y `cancelled`;
- `credits`: `total`, `held`, `available`, `earned` y `pendingSettlement`;
- `ratings`: promedio, cantidad y hasta 20 valoraciones reales recientes.

Los arreglos se devuelven vacíos, los contadores en cero y el promedio como `null` cuando no existen datos. No se fabrican estadísticas. `pendingSettlement` suma únicamente sesiones `AWAITING_VALIDATION` cuya retención sigue `HELD`; `earned` suma movimientos `SESSION_EARNING` ya liquidados.

Una cuenta sin solicitudes aprobadas recibe `mentor.enabled: false`. Puede completar el flujo de solicitud, pero no puede crear ofertas ni agenda de mentor.

## Solicitud y aprobación

- `GET /api/student/mentor-application/requirements`
- `GET /api/student/skills/catalog`
- `GET|PUT /api/student/skills[/:skillId]`
- `GET|POST /api/student/mentor-applications`
- `PATCH /api/student/mentor-applications/:applicationId`
- `PUT /api/student/mentor-applications/:applicationId/certificate`
- `POST /api/student/mentor-applications/:applicationId/resubmit`
- `GET /api/student/mentor-applications/:applicationId/documents/:type`

La solicitud inicial es `multipart/form-data`; exige `skillId`, certificado PDF y las declaraciones vigentes (`declaredLevel`, `experience`, `topics`). El portafolio puede ser URL HTTPS o PDF, no ambos. Los documentos son privados: solo su propietario y ADMIN pueden leerlos mediante rutas autenticadas; nunca aparecen en Explorar o en el dashboard.

Estados públicos: `PENDING`, `OBSERVATION`, `APPROVED`, `REJECTED`. `OBSERVATION` conserva la fila histórica en `PENDING`, añade una observación auditada y muestra el motivo al propietario; después de corregir datos o certificado, el solicitante debe reenviar explícitamente. Una solicitud rechazada también puede corregirse y reenviarse. La decisión y el nivel definitivo pertenecen a ADMIN.

Dependencias administrativas mínimas ya disponibles:

- `GET /api/admin/mentor-applications?limit=...`
- `GET /api/admin/mentor-applications/:applicationId/documents/:type`
- `POST /api/admin/mentor-applications/:applicationId/decision`
- `PUT /api/admin/mentor-offers/:offerId/level`

Estas operaciones no constituyen el panel ADMIN completo.

## Ofertas y disponibilidad

- `GET /api/student/mentor/offers`
- `PUT /api/student/mentor/offers/:skillId` con `active` y, opcionalmente, `topic`, `description` y `durations` (subconjunto no vacío de 30, 60 y 90)
- `GET /api/student/mentor/availability`
- `PUT /api/student/mentor/availability` con `{ "slots": [{ "weekday": 1, "start": "09:00", "end": "12:00" }] }`

Solo una habilidad `APPROVED` puede tener oferta. La operación por habilidad es idempotente y conserva el mismo registro al activar o pausar. La migración 011 persiste tema, descripción y duraciones permitidas; los costos siguen siendo inmutables en el backend. Pausar una oferta no borra reservas ni historial.

La disponibilidad reemplaza el conjunto activo y rechaza duplicados, cruces y horas inválidas. `weekday` usa 1–7 y los intervalos pertenecen a `America/Lima`. Cambiar la agenda no modifica sesiones comprometidas; los horarios ocupados se publican aparte al reservar.

## Sesiones, créditos y valoraciones

- `GET /api/student/sessions[?status=UPCOMING|ACTIVE|AWAITING_VALIDATION|COMPLETED|CANCELLED&limit=...]`
- `GET /api/student/sessions/:sessionId`
- `PUT /api/student/sessions/:sessionId/meeting-link` con `{ "url": "https://..." }`
- `POST /api/student/sessions/:sessionId/start` con `{}`
- `POST /api/student/sessions/:sessionId/performed` con `{}`
- `POST /api/student/sessions/:sessionId/cancel` con `{}`
- `GET /api/student/session-credits`

El mentor propietario configura un enlace HTTPS admitido, inicia en el intervalo reservado y marca la realización después del final. El flujo es:

`UPCOMING → ACTIVE → AWAITING_VALIDATION → COMPLETED`

La última transición corresponde exclusivamente al estudiante mediante `POST /api/student/sessions/:sessionId/validate`. Solo entonces se crea un único `SESSION_EARNING` para el mentor. La valoración opcional también pertenece al estudiante y solo se admite una vez para una sesión `COMPLETED`.

La cancelación se admite antes del inicio desde `UPCOMING`. La cancelación del mentor siempre reembolsa; la del estudiante reembolsa con 12 horas o más y liquida al mentor si faltan menos de 12 horas. El backend entrega clasificación, montos y referencias y conserva sesión/eventos como historial.

El estudiante o mentor participante puede abrir una incidencia con `POST /api/student/sessions/:sessionId/incidents`; `GET /api/student/session-incidents` lista sus casos. Una incidencia abierta publica `operationalStatus: "IN_REVIEW"`, conserva la retención y bloquea cancelación, inicio, realización y validación incompatibles hasta una resolución ADMIN.

Duraciones y costos los determina el backend: 30/5, 60/10 y 90/15. `credit_transactions` es la única fuente contable; no existe una billetera mentor separada.

## Errores y estados vacíos

Los errores usan `{ "error": { "code": "...", "message": "...", "fields": {...} } }`. React debe contemplar especialmente:

- `401 SESSION_REQUIRED`;
- `403 FORBIDDEN` o `CSRF_INVALID` para identidad, propiedad o autorización insuficiente;
- `409 CONFLICT` para estados/transiciones, cruces o reintentos incompatibles;
- `422 VALIDATION_ERROR` con `fields`;
- `503 SERVICE_UNAVAILABLE` si el esquema o módulo requerido no está configurado.

Las lecturas devuelven arreglos vacíos en ausencia de actividad. React no debe sustituirlos por mentores, sesiones, ganancias o valoraciones simuladas.

## Pendientes de validación manual

La API y MySQL aislado están probados, pero las pantallas mentor aún no se han conectado ni validado visualmente en React. El diseño no define campos editables adicionales para una oferta, reprogramación, penalizaciones, ausencias o videoconferencia propia; esos comportamientos requieren una decisión posterior y no se implementan implícitamente.
