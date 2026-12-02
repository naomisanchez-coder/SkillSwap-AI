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

## Discrepancia vigente que exige decisión

Los términos `1.1.0` describen reembolso para la cancelación ordinaria anterior al inicio. El backend actual,
en cambio, ya aplica la frontera de 12 horas descrita por el borrador `1.2.0`. No se modificó la contabilidad
para ocultar esta diferencia. Debe aprobarse y activarse el texto correcto antes de utilizar ese flujo con
usuarios, junto con una regla expresa para las reservas creadas antes de la activación.

## Usuarios existentes y operaciones

Por ser un cambio material en cancelaciones y liquidaciones, la opción prudente es solicitar aceptación
expresa antes de permitir nuevas reservas u otras operaciones sometidas a la política nueva. No debe bloquearse
el acceso a los textos, a la sesión ni a información necesaria para decidir. Tampoco debe cerrarse, suspenderse
o alterar créditos automáticamente por falta de aceptación.

Propuesta técnica para aprobación: una vez activa `1.2.0`, una reserva nueva solo podrá crearse si estudiante
y mentor han aceptado esa versión. No se bloquearán login, logout, recuperación, consulta del texto,
`legal-status`, registro de aceptación, consultas de perfil/créditos ni las acciones necesarias para resolver
una reserva o incidencia preexistente. React debe mostrar la acción pendiente, pero el backend debe comprobarla
de nuevo y no confiar en estado local.

Las reservas existentes necesitan una decisión separada: aplicar `1.2.0` a reservas ya creadas sería
retroactivo; conservar la regla aceptada al reservar exige persistir o derivar de manera auditable la versión
aplicable a cada sesión. El esquema actual no guarda una versión legal en `mentoring_sessions`. No se implementa
ninguno de esos comportamientos hasta que se apruebe la transición.

## Secuencia de activación pendiente

1. Completar responsable, contacto, fecha de vigencia y revisión jurídica del texto.
2. Aprobar la regla de transición para reservas ya existentes y el alcance de bloqueo propuesto.
3. Autorizar cualquier cambio de esquema adicional que la transición elegida requiera.
4. Coordinar React para mostrar el texto y capturar consentimiento no preseleccionado.
5. Comunicar el cambio a usuarios existentes.
6. Cambiar la política del servidor a `1.2.0` únicamente en un incremento autorizado.
7. Probar reaceptación y bloqueo en MySQL aislado antes de trasladarlos a demo.
