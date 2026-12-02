# Entrega del backend estudiantil para integración con React

## Estado de la entrega

El backend estudiantil está implementado y cubierto por pruebas automatizadas y validaciones reales sobre MySQL aislado. La base local `skillswap_ai_demo` conserva migraciones 001–012 y catálogos; la migración legal 012 está aplicada, pero los términos 1.2.0 continúan inactivos. Los tres mentores ficticios permanecen como historial, pero sus ofertas y horarios están desactivados y no son descubribles. Esto no significa que las pantallas React estén integradas o validadas visualmente: esa comprobación debe realizarse posteriormente en `develop`.

Funcionalidades disponibles:

- registro institucional, envío y verificación OTP, activación y concesión única de 40 créditos para cuentas nuevas;
- login, sesiones persistentes, `/me`, logout, CSRF y límites de intentos;
- recuperación de contraseña con revocación de sesiones;
- perfil, onboarding, fotografía, intereses y habilidades del estudiante;
- solicitud de mentor con documentos privados y aprobación administrativa mínima;
- dashboard, libro de créditos y saldos total, retenido y disponible;
- Explorar, detalle público de mentores y recomendaciones deterministas;
- disponibilidad, reservas, sesiones, cancelación, reembolso y valoraciones;
- chatbot informativo con adaptadores sustituibles para Gemini y OpenAI.

El ranking puede devolver `PARTIAL` cuando falte evidencia de nivel, disponibilidad o calidad. Con los mentores demo retirados, Explorar y Para ti devuelven resultados vacíos hasta que ADMIN apruebe mentores reales o se autorice una nueva demostración; React debe representar ese estado sin inventar perfiles.

## Arranque local con demo y Gemini

Desde `backend/`, los archivos privados deben estar ignorados, no versionados y con modo `0600`:

- `.env.demo.local`: conexión de aplicación a `skillswap_ai_demo`, claves de sesión/CSRF/recuperación y `CORS_ORIGIN`;
- `.env.ai.local`: proveedor, modelo, clave API y límites del chatbot;
- `.env.smtp.local`: SMTP y claves OTP, solo cuando se autorice una prueba real de correo.

Arranque sin habilitar SMTP:

```sh
node --env-file=.env.ai.local --env-file=.env.demo.local src/server.js
```

Las variables ya cargadas por Node tienen precedencia sobre `backend/.env`; por ello la conexión demo y Gemini no son sustituidas cuando `src/config/env.js` carga la configuración base. No incluir secretos en comandos, React, capturas o variables `VITE_*`.

Antes de volver a usar Gemini debe existir una clave vigente no expuesta. El proyecto verificado en Google AI Studio figura en nivel gratuito y sin cuenta de facturación; el modelo configurado debe continuar apareciendo en el catálogo del proyecto con soporte para `generateContent`. No habilitar herramientas, búsqueda ni facturación.

## Sesión, cookies, CORS y CSRF

- Cookie: `skillswap_session`, `HttpOnly`, `Path=/`, `SameSite=Lax`; `Secure=true` bajo HTTPS.
- React debe usar `credentials: 'include'` en todas las solicitudes autenticadas.
- Login: `POST /api/auth/login` con `X-CSRF-Protection: 1`.
- Estado de sesión: `GET /api/auth/me`; su respuesta entrega el `csrfToken` que React conserva solo en memoria.
- Mutaciones autenticadas: enviar `X-CSRF-Token` con el valor de `/me`.
- Recuperación pública y login también requieren `X-CSRF-Protection: 1` para impedir formularios cross-site simples.
- `CORS_ORIGIN` debe contener los orígenes locales exactos, por ejemplo `http://localhost:5173`; no se permite `*` con credenciales.
- Si en despliegue React y API fueran verdaderamente cross-site, se requerirían HTTPS, `SameSite=None` y `Secure=true`; esa variante no está habilitada por defecto.

## Endpoints que React debe integrar

Autenticación:

- `POST /api/auth/register`
- `POST /api/auth/email/send-code`
- `POST /api/auth/email/verify`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `POST /api/auth/password-recovery/request`
- `POST /api/auth/password-recovery/reset`
- `GET /api/auth/legal-documents` (público, solo versiones vigentes; no registra aceptación)
- `GET /api/auth/legal-status` (sesión requerida)
- `POST /api/auth/legal-acceptance` (sesión y CSRF; solo aceptación explícita)

Estudiante:

- `GET|PATCH /api/student/profile`
- `GET|PUT /api/student/onboarding`
- `GET /api/student/catalog`
- `GET /api/student/dashboard`
- `GET /api/student/credits`
- `GET /api/student/skills/catalog`
- `GET /api/student/skills`
- `PUT /api/student/skills/:skillId`
- `GET /api/student/mentor-application/requirements`
- `GET|POST /api/student/mentor-applications`
- `PUT /api/student/mentor-applications/:applicationId/certificate`
- `POST /api/student/mentor-applications/:applicationId/resubmit`
- `GET /api/student/mentor-applications/:applicationId/documents/:type`
- `GET|PUT|DELETE /api/student/profile/photo`
- `GET /api/student/explore/skills`
- `GET /api/student/explore/mentors`
- `GET /api/student/explore/mentors/:mentorId`
- `GET /api/student/recommendations`
- `GET /api/student/explore/mentors/:mentorId/availability`
- `GET /api/student/mentor/dashboard`
- `GET|PUT /api/student/mentor/offers[/:skillId]`
- `GET|PUT /api/student/mentor/availability`
- `POST /api/student/bookings`
- `GET /api/student/sessions`
- `GET /api/student/sessions/:sessionId`
- `POST /api/student/sessions/:sessionId/cancel`
- `POST /api/student/sessions/:sessionId/validate`
- `PUT /api/student/sessions/:sessionId/meeting-link`
- `POST /api/student/sessions/:sessionId/start`
- `POST /api/student/sessions/:sessionId/performed`
- `POST /api/student/sessions/:sessionId/reviews`
- `GET /api/student/session-incidents`
- `POST /api/student/sessions/:sessionId/incidents`
- `GET /api/student/session-credits`
- `POST /api/student/ai/chat`

Las rutas de oferta, agenda e inicio/finalización de sesiones son capacidades mentor de la misma cuenta `STUDENT`; no existe un rol o perfil académico paralelo. Su contrato completo está en [mentor-backend.md](mentor-backend.md). Sus pantallas permanecen pendientes de integración. El contrato del panel ADMIN —dashboard, solicitudes, usuarios, supervisión, contabilidad y auditoría— está en [admin-mentor-approval.md](admin-mentor-approval.md).

ADMIN:

- `GET /api/admin/dashboard`
- `GET /api/admin/mentor-applications`
- `GET /api/admin/mentor-applications/:applicationId`
- `GET /api/admin/mentor-applications/:applicationId/events`
- `GET /api/admin/mentor-applications/:applicationId/documents/:type`
- `POST /api/admin/mentor-applications/:applicationId/decision`
- `PUT /api/admin/mentor-offers/:offerId/level`
- `GET /api/admin/users` y `GET /api/admin/users/:userId`
- `GET /api/admin/mentor-offers` y `GET /api/admin/mentor-availability`
- `GET /api/admin/sessions` y `GET /api/admin/sessions/:sessionId`
- `PUT /api/admin/users/:userId/status`
- `GET /api/admin/incidents` y `GET /api/admin/incidents/:incidentId`
- `POST /api/admin/incidents/:incidentId/review`
- `POST /api/admin/incidents/:incidentId/resolve`
- `GET /api/admin/credit-transactions`
- `GET /api/admin/audit-events`

## Contratos que deben contrastarse con React

1. Usar los nombres JSON documentados; no adaptar silenciosamente `career`, `cycle`, `skillId`, `mentorId`, `sessionId`, `verificationId`, `remember` ni los campos de consentimiento.
   React debe obtener el texto vigente desde `GET /api/auth/legal-documents` y usar las versiones devueltas. En `POST /api/auth/register`, debe enviar `termsVersion`, `privacyVersion` y `termsAccepted: true` solo después de una aceptación explícita; el backend rechaza versiones distintas. `1.2.0` sigue inactiva hasta aprobación. Para usuarios autenticados debe consultar `legal-status` y nunca registrar `legal-acceptance` sin una acción explícita y casillas no preseleccionadas. Al recibir `428 LEGAL_ACCEPTANCE_REQUIRED` al reservar, debe mostrar el documento y solicitar aceptación, no reenviar automáticamente.
2. Tratar identificadores como cadenas opacas y fechas como ISO-8601 UTC; la presentación local corresponde a la UI.
3. No calcular en el navegador costos, estados, saldo, retenciones, reembolsos ni permisos. El backend es la fuente de verdad.
4. Presentar los códigos de error de `{error:{code,message,fields}}`; `fields` solo aparece en validaciones.
5. No exponer certificados, rutas privadas, correos, notas administrativas ni claves en vistas públicas.
6. Mostrar las recomendaciones como parciales cuando `status` o la cobertura de evidencia lo indiquen.
7. El chatbot orienta, pero no confirma reservas, créditos o cambios de perfil.
8. Una cancelación devuelve `cancellation.actor`, `classification`, `result`, `heldAmount`, `refundedAmount`,
   `settledAmount`, `movements` y `cancelledAt`; la sesión incluye `termsVersion`. React no calcula el umbral de
   12 horas ni cambia la versión contractual. `legacy` identifica una reserva 1.1.0 reembolsada antes del inicio.
9. Una sesión con incidencia activa conserva su estado histórico y expone `operationalStatus: "IN_REVIEW"`;
   las acciones incompatibles deben ocultarse hasta la resolución.
10. `/api/auth/me` entrega `user.role: "admin"` o `"student"`; React redirige por ese valor y nunca por correo.

## Plan manual de integración

1. Verificar `/api/health` y `/api/health/db` con la configuración demo.
2. Registrar un estudiante institucional real desde React, solicitar un único OTP autorizado y completar la verificación.
3. Confirmar activación, concesión única de 40 créditos y login con cookie HttpOnly.
4. Recargar la aplicación y recuperar usuario/CSRF mediante `/api/auth/me`.
5. Completar perfil y onboarding; subir una fotografía y declarar intereses/habilidades.
6. Recorrer Explorar y Para ti, comprobando el estado vacío actual; repetir el ranking parcial cuando existan mentores aprobados y ofertas activas autorizadas.
7. Reservar una sesión, comprobar la retención, cancelar antes del inicio y verificar el reembolso único.
8. Consultar dashboard, sesiones y movimientos de créditos antes y después de las operaciones.
9. Ejecutar una conversación académica breve con el chatbot, sin datos privados, y comprobar errores de cuota/indisponibilidad sin reintentos automáticos.
10. Probar logout y confirmar que la sesión revocada ya no permite `/me`.

La integración debe detenerse ante discrepancias de campos o flujos y corregir el contrato conscientemente; no debe modificar el diseño aprobado ni sustituir datos reales por mocks del frontend.
