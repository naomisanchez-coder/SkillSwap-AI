# Operaciones administrativas y aprobación de mentores

Este módulo ofrece la API reutilizable del panel administrativo. No crea administradores, no cambia permisos de estudiantes y no constituye un panel visual ni una autorización para modificar datos históricos.

Todas las rutas exigen una sesión `ADMIN` activa y verificada. Las mutaciones exigen origen permitido, cookie de sesión, CSRF vinculado a la sesión y JSON. Los documentos se leen desde almacenamiento privado, se verifica tamaño y SHA-256 antes de responder, y se entregan como adjuntos con `no-store`, `nosniff`, política same-origin y CSP `sandbox`. Ninguna lista devuelve correo, URL interna, clave de almacenamiento, certificado o notas privadas.

## Contratos HTTP

- `GET /api/admin/dashboard`: conteos reales de usuarios, solicitudes, mentores habilitados, catálogo, ofertas, sesiones, movimientos e incidencias. `incidents.available` es `true` únicamente cuando 011 está aplicada.
- `GET /api/admin/mentor-applications?status=PENDING&skillId=...&search=...&limit=20&offset=0`: listado de 1 a 50 solicitudes. Sin `status` conserva el flujo prioritario `PENDING`; `ALL`, `APPROVED` y `REJECTED` son filtros explícitos.
- `GET /api/admin/mentor-applications/:applicationId`: detalle académico, documentos presentes, declaraciones 009 y decisión cerrada.
- `GET /api/admin/mentor-applications/:applicationId/events?limit=50`: historial de envío, corrección, aprobación o rechazo.
- `GET /api/admin/mentor-applications/:applicationId/documents/certificate`
- `GET /api/admin/mentor-applications/:applicationId/documents/portfolio`

Las dos rutas de documento son exclusivamente ADMIN. Un documento ausente, ajeno o no `READY` falla cerrado.

- `POST /api/admin/mentor-applications/:applicationId/decision`

```json
{ "decision": "APPROVED", "reason": "Evidencia revisada." }
```

Acepta `APPROVED`, `REJECTED` u `OBSERVATION` y motivo de 2 a 1000 caracteres. La transacción bloquea la solicitud; solo una solicitud pendiente sin observación abierta puede decidirse. Aprobar exige certificado privado `READY`. `OBSERVATION` no reescribe el estado histórico: crea una observación abierta auditada para que el solicitante corrija y reenvíe. Se rechaza la autoaprobación y una segunda decisión concurrente recibe conflicto.

- `PUT /api/admin/mentor-offers/:offerId/level`

```json
{ "levelCode": "codigo-administrado" }
```

La oferta debe corresponder a una solicitud aprobada. El nivel debe existir y estar activo en `skill_level_catalog`. La asignación guarda administrador y fecha. Repetir exactamente la misma asignación es idempotente; cambiarla silenciosamente se rechaza para conservar trazabilidad. Una futura política de reclasificación deberá definir un historial explícito antes de permitir cambios.

## Usuarios y capacidades

- `GET /api/admin/users?role=STUDENT&status=ACTIVE&mentor=true&search=...&limit=20&offset=0`
- `GET /api/admin/users/:userId`

El listado expone identidad, correo, estado, verificación, perfil académico y resumen de capacidad mentor. El detalle añade habilidades declaradas, solicitudes, actividad e historial de estado. No devuelve hash de contraseña, OTP, documentos, tokens ni claves.

- `PUT /api/admin/users/:userId/status` con `{ "status": "SUSPENDED|ACTIVE", "reason": "..." }`.

Solo ADMIN puede suspender o reactivar una cuenta `STUDENT`; no puede actuar sobre sí mismo ni sobre otra cuenta ADMIN. Suspender revoca las sesiones, pausa ofertas y desactiva agenda. Reactivar la cuenta no reactiva esos recursos automáticamente y no altera créditos ni sesiones académicas. Las repeticiones son idempotentes y cada cambio real se audita.

## Supervisión académica y contable

- `GET /api/admin/mentor-offers?status=ACTIVE&mentorId=...&limit=20&offset=0`
- `GET /api/admin/mentor-availability?mentorId=...&limit=20&offset=0`
- `GET /api/admin/sessions?status=UPCOMING&userId=...&limit=20&offset=0`
- `GET /api/admin/sessions/:sessionId`
- `GET /api/admin/credit-transactions?userId=...&reason=SESSION_EARNING&limit=20&offset=0`

Los motivos consultables incluyen `INITIAL_EMAIL_VERIFICATION`,
`HISTORICAL_INITIAL_CREDIT_COMPLEMENT`, `SESSION_HOLD`, `SESSION_EARNING` y `SESSION_REFUND`. El dashboard
presenta los complementos históricos separados de las concesiones iniciales.

Estas rutas son de solo lectura. ADMIN no inicia, realiza, valida ni cancela sesiones. `credit_transactions` sigue siendo la fuente contable única.

## Incidencias y resolución

- `GET /api/admin/incidents[?status=OPEN|IN_REVIEW|RESOLVED|CLOSED]`
- `GET /api/admin/incidents/:incidentId`
- `POST /api/admin/incidents/:incidentId/review` con `{}`
- `POST /api/admin/incidents/:incidentId/resolve` con `{ "resolution": "REFUND|RELEASE|NO_ADJUSTMENT", "reason": "..." }`

`REFUND` devuelve la retención al estudiante; `RELEASE` la liquida al mentor; ambas son finales. `NO_ADJUSTMENT` cierra el caso sin movimiento, mantiene la retención y devuelve la sesión a su recorrido operativo previo, que deberá concluir mediante cancelación o validación normal. Ninguna resolución puede reembolsar y liquidar a la vez. La respuesta contiene montos, referencia del movimiento cuando existe, administrador, motivo y fecha en el detalle auditado.

## Auditoría

- `GET /api/admin/audit-events?scope=MENTOR_APPLICATION&actorId=...&limit=20&offset=0`

`scope` admite `MENTOR_APPLICATION`, `SESSION`, `INCIDENT` o `ACCOUNT`. Cada fila contiene actor, acción, recurso, fecha y estados anterior/posterior disponibles. No se incluyen cuerpos de documentos, credenciales ni contenido privado.

## Contrato HTTP y React

Todas las respuestas usan `Cache-Control: no-store`. React debe enviar `credentials: 'include'`; las mutaciones requieren `Origin` permitido, JSON y `X-CSRF-Token` recuperado desde `/api/auth/me`. Los identificadores son UUID opacos y las fechas se entregan en UTC ISO-8601.

Errores relevantes: `SESSION_REQUIRED` (401), `FORBIDDEN` o `CSRF_INVALID` (403), `CONFLICT` (409), `VALIDATION_ERROR` (422) y `SERVICE_UNAVAILABLE` (503). React no debe inferir permisos ni representar acciones que no estén publicadas por estos contratos.

## Límites aprobados

No se implementan sanciones automáticas, multas, compra de créditos, eliminación física, jerarquías nuevas de administrador, apelaciones ni reclasificación silenciosa de nivel. Estas decisiones requieren una política posterior.

## Migración y compatibilidad

`008_mentor_skill_levels.sql` añade niveles; 009 añade declaraciones. `011_operations_safety.sql` añade auditoría de cancelaciones, incidencias, cambios de cuenta, observaciones, aprovisionamiento ADMIN y detalles de oferta. Sin 011, las operaciones nuevas fallan cerradas; los contratos anteriores permanecen compatibles. El ranking determinístico no cambia.
