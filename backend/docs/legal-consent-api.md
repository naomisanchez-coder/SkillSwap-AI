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

## `GET /api/auth/legal-status`

Requiere cookie de sesión activa y origen permitido cuando se envía `Origin`. Devuelve `Cache-Control:no-store`:

```json
{
  "terms": {
    "currentVersion": "1.1.0",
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
