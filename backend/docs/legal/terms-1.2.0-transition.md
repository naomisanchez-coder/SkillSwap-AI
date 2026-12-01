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

Antes de activar `1.2.0` se propone, sujeto a autorización, una migración incremental posterior a `011` que
registre aceptaciones inmutables por usuario, tipo de documento y versión. Como mínimo debería incluir:

- identificador y usuario con clave foránea;
- tipo de documento (`TERMS` o `PRIVACY`) y versión;
- fecha UTC de aceptación;
- unicidad por usuario, tipo y versión;
- carga histórica controlada desde los campos existentes, sin inventar aceptaciones.

No se crea esa migración en esta preparación y no se modifican los campos actuales.

## Contrato API propuesto, no activo

Una activación futura necesita contratos coordinados con React, por ejemplo:

- `GET /api/auth/legal-status`: versiones vigentes y aceptadas, y si existe una acción pendiente;
- `POST /api/auth/legal-acceptance`: aceptación expresa, autenticada y protegida con CSRF, de las versiones
  que el servidor declare vigentes.

El cliente no debe elegir versiones arbitrarias ni asumir la aceptación. El backend deberá continuar
determinando las versiones vigentes. El registro de cuentas nuevas enviaría `termsVersion: "1.2.0"` solo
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
3. Autorizar y validar la persistencia histórica en MySQL aislado.
4. Implementar contratos de estado y aceptación con pruebas de sesión y CSRF.
5. Coordinar React para mostrar el texto y capturar consentimiento no preseleccionado.
6. Comunicar el cambio a usuarios existentes.
7. Cambiar la política del servidor a `1.2.0` únicamente en un incremento autorizado.
