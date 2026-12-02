# Consentimiento legal versionado

Estado técnico: preparado, no activado. Los términos vigentes continúan en `1.1.0` y privacidad en `1.0.0`.
El texto `1.2.0` es un borrador pendiente de aprobación de la titular y revisión jurídica; no existe una
afirmación de aprobación legal externa.

## Dependencia de esquema

`012_legal_acceptance_history.sql` crea `user_legal_acceptances`, con una fila inmutable por usuario, tipo
(`TERMS` o `PRIVACY`) y versión. Su carga histórica copia solamente versiones y fechas ya registradas en
`users`. No atribuye aceptación de `1.2.0`, no cambia la política activa y no sobrescribe 001–011.

El servidor detecta 012 al iniciar. Sin ella, el registro conserva el contrato vigente y los endpoints legales
responden `503 SERVICE_UNAVAILABLE`; no se intenta escribir en una tabla ausente. Con ella, registros nuevos
guardan ambas aceptaciones dentro de la misma transacción que crea usuario y perfil.

La migración 012 está aplicada en `skillswap_ai_test_auth` y `skillswap_ai_demo`. Su aplicación futura en
otros esquemas continúa siendo una operación independiente. Ningún esquema activa por ello los términos 1.2.0.

## `GET /api/auth/legal-documents`

Es una consulta pública de solo lectura, validada por origen cuando el navegador envía `Origin`. Devuelve
`Cache-Control:no-store` y exclusivamente el texto de las versiones vigentes controladas por el servidor:

```json
{
  "terms": { "version": "1.1.0", "effectiveAt": null, "content": "<Markdown vigente>" },
  "privacy": { "version": "1.0.0", "content": "<Markdown vigente>" }
}
```

No requiere sesión y no registra consentimiento. El borrador 1.2.0 no se publica mediante este contrato
mientras la política activa siga en 1.1.0. Una versión activa sin documento permitido falla cerrada con 503.

## `GET /api/auth/legal-status`

Requiere cookie de sesión activa y origen permitido cuando se envía `Origin`. Devuelve `Cache-Control:no-store`:

```json
{
  "terms": {
    "currentVersion": "1.1.0",
    "currentEffectiveAt": null,
    "accepted": [{ "version": "1.1.0", "acceptedAt": "<fecha-UTC>" }],
    "acceptedCurrent": true
  },
  "privacy": {
    "currentVersion": "1.0.0",
    "accepted": [{ "version": "1.0.0", "acceptedAt": "<fecha-UTC>" }],
    "acceptedCurrent": true
  },
  "requiresAcceptance": false
}
```

La respuesta no registra ni presume consentimiento.

## `POST /api/auth/legal-acceptance`

Requiere cookie, origen permitido, `Content-Type:application/json` y `X-CSRF-Token`. Cuerpo exacto mientras
las versiones actuales sigan vigentes:

```json
{
  "termsAccepted": true,
  "termsVersion": "1.1.0",
  "privacyAccepted": true,
  "privacyVersion": "1.0.0"
}
```

El servidor rechaza consentimientos falsos, campos adicionales y versiones arbitrarias. La transacción
preserva primero cualquier versión anterior registrada, inserta las versiones aceptadas y actualiza la vista
de compatibilidad en `users`. La unicidad evita duplicar una aceptación idéntica. La respuesta tiene el mismo
formato que `legal-status`.

## Activación futura de 1.2.0

La activación necesita una decisión separada que cambie la política del servidor, coordine React y defina
qué operaciones requieren reaceptación. React nunca debe preseleccionar casillas, enviar aceptación en segundo
plano ni calcular la política de cancelación. Hasta esa autorización, `1.2.0` no se acepta por la API.

La propuesta técnica de transición exige aceptación 1.2.0 de estudiante y mentor antes de crear una nueva
reserva. No bloquearía login, logout, recuperación, consulta de documentos/estado legal, aceptación explícita,
lecturas de perfil o créditos ni las acciones necesarias para resolver sesiones e incidencias ya existentes.
La migración 013 preparada persiste `termsVersion` en cada sesión. Las reservas 1.1.0 conservan reembolso total
antes del inicio; las reservas creadas después de activar 1.2.0 aplican la frontera de 12 horas. La respuesta de
sesión expone `termsVersion`. Si cualquiera de los participantes no aceptó la versión activa, crear la reserva
devuelve `428 LEGAL_ACCEPTANCE_REQUIRED`; React puede advertirlo, pero el backend vuelve a comprobarlo y nunca
infiere consentimiento de una navegación o casilla preseleccionada.

La activación es configuración explícita: `LEGAL_TERMS_VERSION=1.2.0`, privacidad `1.0.0` y
`LEGAL_TERMS_EFFECTIVE_AT` con una fecha UTC real aprobada y ya vigente. Sin fecha, con fecha futura o sin 012/013,
el servidor falla cerrado. Volver a 1.1.0 es reversible a nivel de configuración y no borra aceptaciones ni
cambia la versión de reservas ya creadas.
