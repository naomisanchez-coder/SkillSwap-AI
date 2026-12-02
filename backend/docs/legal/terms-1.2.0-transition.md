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

Se preparó `012_legal_acceptance_history.sql`, todavía no aplicada, para registrar aceptaciones inmutables por
usuario, tipo de documento y versión. Incluye:

- identificador y usuario con clave foránea;
- tipo de documento (`TERMS` o `PRIVACY`) y versión;
- fecha UTC de aceptación;
- unicidad por usuario, tipo y versión;
- carga histórica controlada desde los campos existentes, sin inventar aceptaciones;
- escritura transaccional del historial para registros nuevos únicamente cuando el servidor detecta 012.

La migración es aditiva: no modifica 001–011 ni activa `1.2.0`. Debe validarse primero mediante el migrador
oficial en `skillswap_ai_test_auth`, con autorización explícita de DDL. Permanece pendiente en demo y principal.

## Contrato API preparado, condicionado a 012

El backend expone, después de aplicar 012:

- `GET /api/auth/legal-status`: requiere sesión y devuelve versiones vigentes, historial aceptado y
  `requiresAcceptance`;
- `POST /api/auth/legal-acceptance`: requiere sesión, origen permitido, JSON y `X-CSRF-Token`; exige
  `termsAccepted:true`, `privacyAccepted:true` y las versiones exactas que el servidor declare vigentes.

El cliente no puede elegir versiones arbitrarias ni asumir la aceptación. El backend continúa
determinando las versiones vigentes. Mientras 012 no exista en un esquema, ambos contratos fallan cerrados
con `503` y el registro anterior sigue compatible. El registro de cuentas nuevas enviaría `termsVersion: "1.2.0"` solo
después de la activación coordinada; hasta entonces conserva `1.1.0`.

## Usuarios existentes y operaciones

Por ser un cambio material en cancelaciones y liquidaciones, la opción prudente es solicitar aceptación
expresa antes de permitir nuevas reservas u otras operaciones sometidas a la política nueva. No debe bloquearse
el acceso a los textos, a la sesión ni a información necesaria para decidir. Tampoco debe cerrarse, suspenderse
o alterar créditos automáticamente por falta de aceptación.

La lista exacta de operaciones bloqueadas, el plazo y el aviso deben aprobarse jurídica y funcionalmente antes
de implementarse. Las reservas e incidencias preexistentes necesitan una regla de transición explícita; este
documento no presume aplicación retroactiva.

## Secuencia de activación pendiente

1. Completar responsable, contacto, fecha de vigencia y revisión jurídica del texto.
2. Aprobar la regla de transición para operaciones ya existentes.
3. Autorizar y validar 012 en MySQL aislado; después autorizarla por separado en demo.
4. Habilitar los contratos ya preparados al quedar disponible la tabla.
5. Coordinar React para mostrar el texto y capturar consentimiento no preseleccionado.
6. Comunicar el cambio a usuarios existentes.
7. Cambiar la política del servidor a `1.2.0` únicamente en un incremento autorizado.
