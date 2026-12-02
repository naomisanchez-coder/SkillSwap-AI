# Transición propuesta a términos 1.2.0

Estado: **diseño técnico pendiente de aprobación jurídica y funcional**. Los términos vigentes continúan siendo
`1.1.0` y la política de privacidad continúa en `1.0.0`. Este documento no activa una versión, no exige una
nueva aceptación y no modifica cuentas existentes.

## Diferencias materiales respecto de 1.1.0

El borrador `1.2.0` incorpora expresamente:

- cancelación del estudiante con 12 horas o más, incluida la frontera exacta, con reembolso completo;
- cancelación del estudiante con menos de 12 horas, con liquidación total de la retención al mentor;
- cancelación del mentor antes del inicio, siempre con reembolso completo al estudiante;
- tratamiento de incidencias mediante revisión administrativa y decisiones auditadas;
- aclaración de que los créditos son académicos, internos y sin valor monetario;
- suspensión administrativa sin borrado de cuenta ni alteración contable automática.

La versión `1.1.0` debe conservarse inmutable como evidencia histórica. La privacidad `1.0.0` no requiere un
cambio derivado únicamente de esta política de cancelación; cualquier revisión futura deberá publicarse con
su propia versión.

## Evidencia de aceptación

La tabla `users` conserva solo la última versión aceptada y su fecha. Sobrescribir esos campos perdería la
evidencia histórica, por lo que no es suficiente para una reaceptación segura.

Se preparó `012_legal_acceptance_history.sql` para registrar aceptaciones inmutables por usuario, tipo de
documento y versión. Incluye:

- identificador y usuario con clave foránea;
- tipo de documento (`TERMS` o `PRIVACY`) y versión;
- fecha UTC de aceptación;
- unicidad por usuario, tipo y versión;
- carga histórica controlada desde los campos existentes, sin inventar aceptaciones;
- escritura transaccional del historial para registros nuevos únicamente cuando el servidor detecta 012.

La migración es aditiva: no modifica 001–011 ni activa `1.2.0`. Fue validada primero en
`skillswap_ai_test_auth` y después aplicada de forma controlada en `skillswap_ai_demo`, con checksum
`e6df3fa85995df0e2ffd474f497a4eaa3173d41ebc20b159b48ec1ecc11371ae`. Permanece pendiente en la base
principal. Su aplicación en un esquema habilita el historial y los contratos, pero no cambia la versión
configurada por el servidor.

## Contrato API preparado, condicionado a 012

El backend expone en los esquemas que ya tienen 012:

- `GET /api/auth/legal-status`: requiere sesión y devuelve versiones vigentes, historial aceptado y
  `requiresAcceptance`;
- `POST /api/auth/legal-acceptance`: requiere sesión, origen permitido, JSON y `X-CSRF-Token`; exige
  `termsAccepted:true`, `privacyAccepted:true` y las versiones exactas que el servidor declare vigentes.

El cliente no puede elegir versiones arbitrarias ni asumir la aceptación. El backend continúa
determinando las versiones vigentes. Mientras 012 no exista en un esquema, ambos contratos fallan cerrados
con `503` y el registro anterior sigue compatible. El registro de cuentas nuevas enviaría `termsVersion: "1.2.0"` solo
después de la activación coordinada; hasta entonces conserva `1.1.0`.

## Versión contractual de reservas

Los términos `1.1.0` describen reembolso para toda cancelación ordinaria anterior al inicio. La transición no
puede imponer retroactivamente la frontera de 12 horas. La migración aditiva
`013_session_legal_terms.sql` incorpora `mentoring_sessions.terms_version`: asigna `1.1.0` a las reservas
existentes durante el cambio y elimina inmediatamente el valor por defecto para obligar a que cada reserva
nueva declare la versión activa. También añade la clasificación auditada `LEGACY` para representar el
reembolso anterior al inicio bajo 1.1.0 sin afirmar falsamente que superó la frontera de 12 horas.

La versión queda inmutable en la sesión. Las cancelaciones 1.1.0 reembolsan antes del inicio; las 1.2.0 usan la
frontera exacta de 12 horas; las cancelaciones del mentor reembolsan en ambas versiones. No se reescriben
sesiones, movimientos ni aceptaciones históricas. La migración 013 debe validarse primero en MySQL aislado y
requiere autorización separada antes de aplicarse en demo.

## Usuarios existentes y operaciones

Por ser un cambio material en cancelaciones y liquidaciones, la opción prudente es solicitar aceptación
expresa antes de permitir nuevas reservas u otras operaciones sometidas a la política nueva. No debe bloquearse
el acceso a los textos, a la sesión ni a información necesaria para decidir. Tampoco debe cerrarse, suspenderse
o alterar créditos automáticamente por falta de aceptación.

Política técnica preparada para aprobación: una vez activa `1.2.0`, una reserva nueva solo podrá crearse si estudiante
y mentor han aceptado esa versión. No se bloquearán login, logout, recuperación, consulta del texto,
`legal-status`, registro de aceptación, consultas de perfil/créditos ni las acciones necesarias para resolver
una reserva o incidencia preexistente. React debe mostrar la acción pendiente, pero el backend debe comprobarla
de nuevo y no confiar en estado local.

Las reservas existentes conservarán `1.1.0`; podrán iniciarse, validarse, cancelarse o resolverse por incidencia
sin una aceptación ficticia de 1.2.0. La falta de aceptación solo impide una reserva nueva sometida a la versión
activa. El backend devuelve `428 LEGAL_ACCEPTANCE_REQUIRED` y React debe dirigir a la lectura y aceptación
explícita, nunca ejecutar la aceptación en segundo plano.

## Secuencia de activación pendiente

1. Completar responsable, contacto, fecha de vigencia y revisión jurídica del texto.
2. Aprobar la regla de transición para reservas ya existentes y el alcance de bloqueo propuesto.
3. Validar 013 en `skillswap_ai_test_auth` y autorizar por separado su aplicación en demo.
4. Coordinar React para mostrar el texto y capturar consentimiento no preseleccionado.
5. Comunicar el cambio a usuarios existentes.
6. Configurar `LEGAL_TERMS_VERSION=1.2.0` y `LEGAL_TERMS_EFFECTIVE_AT=<fecha-UTC-aprobada>` únicamente cuando
   el documento, la fecha y el esquema estén aprobados; la privacidad permanece en `1.0.0`.
7. Probar reaceptación y bloqueo en MySQL aislado antes de trasladarlos a demo.
