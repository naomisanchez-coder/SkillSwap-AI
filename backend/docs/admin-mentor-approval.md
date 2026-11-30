# Aprobación mínima de mentores — cierre 1.12

Este módulo ofrece la API reutilizable del panel administrativo. No crea administradores, no cambia permisos de estudiantes y no constituye un panel visual ni una autorización para modificar datos históricos.

Todas las rutas exigen una sesión `ADMIN` activa y verificada. Las mutaciones exigen origen permitido, cookie de sesión, CSRF vinculado a la sesión y JSON. Los documentos se leen desde almacenamiento privado, se verifica tamaño y SHA-256 antes de responder, y se entregan como adjuntos con `no-store`, `nosniff`, política same-origin y CSP `sandbox`. Ninguna lista devuelve correo, URL interna, clave de almacenamiento, certificado o notas privadas.

## Contratos HTTP

- `GET /api/admin/dashboard`: conteos reales de usuarios, solicitudes, mentores habilitados, catálogo, ofertas, sesiones y movimientos contables. Incluye todos los estados conocidos con cero cuando no hay filas. `incidents.available` permanece `false` porque no existe un modelo aprobado.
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

Solo acepta `APPROVED` o `REJECTED` y motivo de 2 a 1000 caracteres. La transacción bloquea la solicitud; solo `PENDING` puede decidirse. Aprobar exige certificado privado `READY`. Se registran `decided_by`, `decided_at`, notas y un evento de auditoría. Se rechaza la autoaprobación y una segunda decisión concurrente recibe conflicto.

- `PUT /api/admin/mentor-offers/:offerId/level`

```json
{ "levelCode": "codigo-administrado" }
```

La oferta debe corresponder a una solicitud aprobada. El nivel debe existir y estar activo en `skill_level_catalog`. La asignación guarda administrador y fecha. Repetir exactamente la misma asignación es idempotente; cambiarla silenciosamente se rechaza para conservar trazabilidad. Una futura política de reclasificación deberá definir un historial explícito antes de permitir cambios.

## Usuarios y capacidades

- `GET /api/admin/users?role=STUDENT&status=ACTIVE&mentor=true&search=...&limit=20&offset=0`
- `GET /api/admin/users/:userId`

El listado expone identidad, correo, estado, verificación, perfil académico y resumen de capacidad mentor. El detalle añade habilidades declaradas, solicitudes y conteos de actividad. No devuelve hash de contraseña, sesiones, OTP, documentos, tokens ni claves. No existen mutaciones administrativas para cambiar identidad, rol, contraseña, saldo, suspensión o eliminación porque esas políticas no están aprobadas.

## Supervisión académica y contable

- `GET /api/admin/mentor-offers?status=ACTIVE&mentorId=...&limit=20&offset=0`
- `GET /api/admin/mentor-availability?mentorId=...&limit=20&offset=0`
- `GET /api/admin/sessions?status=UPCOMING&userId=...&limit=20&offset=0`
- `GET /api/admin/sessions/:sessionId`
- `GET /api/admin/credit-transactions?userId=...&reason=SESSION_EARNING&limit=20&offset=0`

Estas rutas son de solo lectura. El detalle de sesión incluye transiciones auditadas, pero ADMIN no puede iniciarla, marcarla realizada, validarla, cancelarla ni alterar retenciones. `credit_transactions` sigue siendo la fuente contable única; la API no implementa ajustes, compensaciones ni disputas.

## Auditoría

- `GET /api/admin/audit-events?scope=MENTOR_APPLICATION&actorId=...&limit=20&offset=0`

`scope` admite `MENTOR_APPLICATION` o `SESSION`. Cada fila contiene actor, acción, recurso, fecha y estados anterior/posterior disponibles. Los motivos solo aparecen cuando el flujo ya los registra. No se incluyen cuerpos de documentos, credenciales ni contenido privado.

## Contrato HTTP y React

Todas las respuestas usan `Cache-Control: no-store`. React debe enviar `credentials: 'include'`; las mutaciones requieren `Origin` permitido, JSON y `X-CSRF-Token` recuperado desde `/api/auth/me`. Los identificadores son UUID opacos y las fechas se entregan en UTC ISO-8601.

Errores relevantes: `SESSION_REQUIRED` (401), `FORBIDDEN` o `CSRF_INVALID` (403), `CONFLICT` (409), `VALIDATION_ERROR` (422) y `SERVICE_UNAVAILABLE` (503). React no debe inferir permisos ni representar acciones que no estén publicadas por estos contratos.

## Dependencias pendientes

No existe modelo aprobado para incidencias, disputas, apelaciones, plazos, suspensión, eliminación, correcciones contables o resolución con créditos. Tampoco existe política de reclasificación de nivel. Estas funciones requieren reglas y, posiblemente, una migración incremental antes de implementarse; no se simulan ni se resuelven mediante actualizaciones directas.

## Migración y compatibilidad

`008_mentor_skill_levels.sql` añade `skill_level_catalog` y `mentor_skill_levels`; 009 añade declaraciones de solicitud. No se necesitó una migración nueva para estas consultas. El servidor detecta el historial de 008: sin ella, Explorar continúa operativo con nivel no disponible y las rutas ADMIN quedan cerradas con `503`. Con 008, el ranking usa `rank_value / 100` para el 20 % de nivel solo cuando todas las habilidades coincidentes tienen asignación auditada. Los componentes faltantes siguen en cero y nunca se renormalizan.
