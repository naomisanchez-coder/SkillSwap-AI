# Reservas, sesiones y créditos — incremento 1.10

## Estado y decisiones confirmadas

La migración `007_sessions_booking_credits.sql` está aplicada y validada en `skillswap_ai_test_auth` y `skillswap_ai`. Mientras un esquema de ejecución no contenga `007_sessions_booking_credits`, el servidor no compone este módulo y sus rutas responden `503 SERVICE_UNAVAILABLE`; las rutas ya publicadas continúan funcionando.

El flujo funcional confirmado por Figma es:

`UPCOMING → ACTIVE → AWAITING_VALIDATION → COMPLETED`, seguido opcionalmente por el evento `REVIEWED` (la sesión permanece `COMPLETED`).

- El estudiante reserva una oferta activa vinculada a una habilidad aprobada del mentor.
- El mentor configura un enlace HTTPS admitido, inicia la sesión y la marca como realizada.
- El estudiante valida la sesión realizada; solo entonces la retención se liquida al mentor y la sesión queda completada.
- El estudiante puede registrar una única valoración de 1 a 5 después de completar la sesión.
- Duraciones y costos son inmutables desde el backend: 30 minutos/5 créditos, 60/10 y 90/15.
- No se permite reservar consigo mismo ni superponer sesiones activas de ninguno de los participantes.
- La agenda semanal usa `America/Lima`; cada sesión debe comenzar y terminar el mismo día local.

La cancelación está permitida únicamente mientras la sesión permanezca `UPCOMING` y la hora UTC de MySQL sea anterior a su inicio. Con 013, cada sesión conserva una `termsVersion` inmutable. La política se calcula exclusivamente en el backend:

- reserva 1.1.0 cancelada por el estudiante antes de iniciar: `LEGACY`, reembolso completo;
- reserva 1.2.0 con 12 horas o más —incluido el instante exacto—: `EARLY`, reembolso completo;
- reserva 1.2.0 con menos de 12 horas: `LATE`, sin reembolso y liquidación completa al mentor;
- mentor antes del inicio: `MENTOR`, reembolso completo sin compensación, cualquiera sea la anticipación.

La operación bloquea sesión y retención, elige exactamente un movimiento (`SESSION_REFUND` o `SESSION_EARNING`), cambia la retención a `REFUNDED` o `SETTLED`, persiste actor/clasificación/montos y conserva la sesión como `CANCELLED`. Reintentos y solicitudes concurrentes devuelven el mismo resultado sin duplicar créditos. No se implementan multas, reprogramación, compra de créditos ni pagos monetarios.

## Modelo preparado

- `mentor_offers`: publica o pausa una habilidad que ya tiene una solicitud `APPROVED`.
- `mentor_availability`: bloques semanales no superpuestos, de lunes a domingo, en `America/Lima`.
- `mentoring_sessions`: propietario estudiante/mentor, oferta aprobada, intervalo, duración, costo, estado y,
  desde 013, versión contractual inmutable.
- `session_credit_holds`: relación uno a uno entre sesión y retención, con liquidación o reembolso mutuamente excluyentes.
- `mentoring_session_events`: historial mínimo e idempotente de transiciones.
- `session_reviews`: una valoración del estudiante por sesión completada.
- `session_cancellations` (011): resultado económico inmutable de una cancelación y referencias a sus movimientos.
- `session_incidents` y `session_incident_events` (011): revisión operativa y auditoría administrativa.

Las restricciones únicas cubren la clave de reintento por estudiante y los inicios idénticos. Los solapamientos de intervalos se comprueban dentro de la transacción después de bloquear ambos usuarios en orden determinista; MySQL no ofrece una restricción de exclusión temporal nativa equivalente.

## Créditos y atomicidad

`credit_transactions` sigue siendo la única fuente contable. Al reservar se registra un movimiento negativo `SESSION_HOLD`; por ello:

- `available`: suma actual de movimientos del usuario;
- `held`: valor positivo de movimientos de retención cuyo estado continúa `HELD`;
- `total`: `available + held`.

Al validar una sesión, una única transacción inserta `SESSION_EARNING` para el mentor, cambia la retención a `SETTLED`, completa la sesión y registra el evento. Las claves únicas de operación y evento impiden dobles cargos o liquidaciones ante reintentos. Login, verificación de correo y reserva no vuelven a conceder créditos iniciales.

## Contratos HTTP preparados

Todas las rutas exigen una sesión `STUDENT`; las mutaciones además exigen origen permitido, JSON y CSRF vinculado a la sesión.

- `GET /api/student/explore/mentors/:mentorId/availability`
- `GET /api/student/mentor/dashboard`: agrega capacidades aprobadas, ofertas, agenda, sesiones,
  ganancias, liquidaciones pendientes y valoraciones reales del mentor autenticado.
- `GET|PUT /api/student/mentor/availability`
- `GET /api/student/mentor/offers`
- `PUT /api/student/mentor/offers/:skillId`
- `POST /api/student/bookings`
- `GET /api/student/sessions`
- `GET /api/student/sessions/:sessionId`
- `PUT /api/student/sessions/:sessionId/meeting-link`
- `POST /api/student/sessions/:sessionId/start`
- `POST /api/student/sessions/:sessionId/performed`
- `POST /api/student/sessions/:sessionId/validate`
- `POST /api/student/sessions/:sessionId/cancel` con `{ "reason": "opcional" }`
- `POST /api/student/sessions/:sessionId/reviews`
- `GET /api/student/session-incidents`
- `POST /api/student/sessions/:sessionId/incidents`
- `GET /api/student/session-credits`
- `GET /api/student/dashboard`: añade próximas sesiones, completadas, progreso derivado y los movimientos recientes.
- `GET /api/student/credits`: conserva paginación y añade `total`, `held` y `available` al saldo contable.

El cliente aporta una `requestId` UUID estable por intención de reserva. No aporta costo, estado económico, estudiante ni mentor. Las lecturas filtran siempre por el participante autenticado y no exponen certificados, notas administrativas o datos privados.
Cuando 1.2.0 esté activa, estudiante y mentor deben haberla aceptado antes de crear la reserva; el rechazo es
`428 LEGAL_ACCEPTANCE_REQUIRED`. Login, lectura de documentos, aceptación y resolución de sesiones previas no se
bloquean por esa condición.

## Validación real con MySQL aislado

El checksum aplicado es `aafc96679930a69496175c1904e2a240e412c28e75181a1a4f558cd14bd1c6c6`. El postcheck confirmó seis tablas InnoDB, 15 claves foráneas, 18 restricciones CHECK habilitadas, índices, historial e idempotencia. Las integraciones usan `skillswap_test_app` y comprobaron tarifas, saldo insuficiente, intervalos solapados, reintento por clave, concurrencia con inicios idénticos, transiciones, permisos, liquidación única, valoración y limpieza selectiva. Ninguna prueba de escritura se ejecutó en `skillswap_ai`.

La política 011 se validó en MySQL aislado en 12 horas y 1 segundo, exactamente 12 horas y 11:59:59; también se comprobaron cancelación del mentor, repetición, concurrencia, rechazo después del inicio y exclusión mutua entre reembolso y liquidación. El progreso del dashboard cuenta únicamente sesiones `COMPLETED`; no usa reservas, cancelaciones ni estados intermedios.

La disponibilidad podrá alimentar el 25 % del ranking de recomendaciones después de poblar datos reales. La calidad (10 %) requiere sesiones completadas y valoraciones reales. El nivel por habilidad continúa sin modelo confirmado; no debe inferirse del texto de onboarding.
