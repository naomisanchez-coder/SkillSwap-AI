# Operaciones seguras 011 y preparación ADMIN demo

## Estado de migración

`011_operations_safety.sql` es incremental y no modifica 001–010. Su checksum aprobado es
`eb5b78a5a53185168d4b2ecca5637b95490c1135f89542ef942f7a7f8a400c2b`.

Está aplicada e idempotente únicamente en `skillswap_ai_test_auth`. No está autorizada todavía en
`skillswap_ai_demo`; tampoco debe aplicarse a `skillswap_ai` o `skillswap_ai_restore_20261130` en este cierre.

Añade siete tablas: `session_cancellations`, `session_incidents`, `session_incident_events`,
`account_status_events`, `admin_provision_events`, `mentor_application_observations` y
`mentor_offer_details`. No crea otra billetera: toda operación económica sigue en `credit_transactions`.

## Semántica de incidencia

Una incidencia activa conserva la retención y bloquea transiciones incompatibles. `REFUND` y `RELEASE`
son terminales y mutuamente excluyentes. `NO_ADJUSTMENT` cierra la revisión, deja la retención `HELD` y
restaura el recorrido operativo previo; la sesión debe terminar después por cancelación o validación normal.
Esta es la semántica observada en el prototipo y evita inventar un ajuste contable.

## Aplicación futura en demo

Antes de autorizar DDL en demo:

1. verificar el backup definitivo documentado en `local-backup-plan.md` y su SHA-256;
2. confirmar `skillswap_demo_migrator@127.0.0.1`, destino exacto e historial 001–010;
3. conceder solo los privilegios adicionales que indique el preflight oficial;
4. ejecutar `--check --through=011_operations_safety` y revisar el checksum;
5. aplicar con el migrador oficial y `MIGRATION_ALLOW_DDL=yes`;
6. repetir el preflight, comprobar siete tablas e integridad de cuentas, créditos, sesiones y archivos.

No se ejecutó este procedimiento porque requiere autorización específica para demo.

## Provisionamiento privado de ADMIN demo

Después de aplicar 011 en demo, desde una terminal interactiva y con `.env.demo.local` privado (`0600`):

```sh
DEMO_ADMIN_ALLOW_WRITE=yes npm run demo:admin -- .env.demo.local
```

El comando solicita correo y contraseña localmente; la contraseña no se muestra ni se acepta por argumento.
Valida el esquema y la identidad `skillswap_demo_app`, aplica la política vigente de contraseña, usa `scrypt`,
crea una cuenta nueva `ADMIN`, `ACTIVE` y verificada dentro de una transacción y registra un evento sin secretos.
No reemplaza la cuenta técnica con señuelo, no habilita registro público y rechaza un segundo provisionamiento.

Tras provisionar deben comprobarse `POST /api/auth/login`, `GET /api/auth/me` y una ruta `/api/admin/*`,
además del rechazo de una cuenta `STUDENT`. En esta entrega el provisionador queda preparado, no ejecutado.

## Decisión legal pendiente

El texto versionado `terms-1.1.0.md` describe todavía el reembolso completo de toda cancelación previa al
inicio. La nueva liquidación por cancelación estudiantil tardía es un cambio material y no debe introducirse
retroactivamente en una versión ya aceptada. Antes de habilitar la política públicamente debe aprobarse una
nueva versión legal (por ejemplo, 1.2.0), actualizar el contrato de registro y definir la reaceptación. Hasta esa
decisión, la API queda técnicamente validada en el entorno aislado, pero demo no recibe 011.
