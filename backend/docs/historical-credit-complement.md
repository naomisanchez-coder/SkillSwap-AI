# Complemento histórico de créditos

Estado: procedimiento preparado y validado; no aplicado en `skillswap_ai_demo` sin autorización expresa.

## Política y elegibilidad

El procedimiento concede una sola vez 20 créditos con motivo
`HISTORICAL_INITIAL_CREDIT_COMPLEMENT` a una cuenta que cumpla simultáneamente:

- rol `STUDENT` y correo verificado;
- una concesión original `INITIAL_EMAIL_VERIFICATION` de 20;
- vínculo de esa concesión con un desafío `CONSUMED` del mismo usuario;
- ausencia de cualquier complemento histórico anterior.

Las concesiones originales de 40, las cuentas ADMIN y las verificaciones inválidas quedan fuera. La selección
no depende del saldo actual: reservas, retenciones, reembolsos y ganancias se conservan sin alteración.

## Seguridad e idempotencia

`database/historical-credit-complement.js` bloquea las concesiones fuente en orden de usuario dentro de una
transacción. Antes de insertar vuelve a consultar el motivo complementario bajo bloqueo. Cada movimiento usa
importe +20 y la referencia determinista única
`historical-initial-credit-complement:<userId>`. La restricción `uq_credit_operation` y la serialización evitan
duplicados incluso ante ejecuciones concurrentes. Un conflicto o error revierte toda la ejecución.

El movimiento conserva `verification_id = NULL`: no se presenta como una segunda verificación. El motivo,
referencia, importe y fecha de `credit_transactions` constituyen el registro contable auditable. No se crea una
billetera, tabla o endpoint paralelo. La consulta ADMIN reconoce el motivo como categoría separada.

## Comandos privados

El archivo indicado debe permanecer ignorado y con modo `0600`. Sin la variable de autorización el comando es
siempre de solo lectura:

```sh
cd backend
npm run credits:historical-complement -- .env.demo.local
```

La salida contiene únicamente cantidades y alias no personales. La aplicación futura requiere autorización
independiente y explícita:

```sh
HISTORICAL_CREDIT_COMPLEMENT_ALLOW_WRITE=yes \
  npm run credits:historical-complement -- .env.demo.local
```

Antes de aplicar en demo deben existir respaldo verificado, inventario previo, ausencia de escritores y
autorización expresa para los cinco movimientos. Después se comparan cantidad de complementos, suma +100,
saldos derivados y ausencia de cambios en sesiones, retenciones, ADMIN y movimientos anteriores.

## Esquema

No se requiere migración adicional: `reason` admite el código estable, `amount` permite +20 para movimientos
distintos de la concesión inicial y `operation_reference` ya es única. Sería necesaria una migración solo si se
decidiera registrar en MySQL una entidad de aprobación distinta del propio movimiento contable.
