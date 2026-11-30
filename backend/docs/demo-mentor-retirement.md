# Retirada reversible de mentores sintéticos

El preflight del 30 de noviembre de 2026 confirmó MySQL 8.4.13, identidad `skillswap_demo_app@127.0.0.1` y estos objetivos estables:

- Andrés Castillo Vega: `9f447b3a-ba66-473a-b19f-0f0d15af47e2`.
- Diego Ramírez Torres: `68638fa4-0906-4b3a-a01e-594ac37c6475`.
- Valeria Mendoza Flores: `94843c4b-b28d-43c2-b0ec-4081374d672c`.

Cada objetivo tiene perfil, detalle, fotografía, habilidad, solicitud aprobada, oferta, nivel, disponibilidad, verificación, concesión inicial histórica y dos archivos privados. No se deben seleccionar por comodines de correo o nombre: cualquier futura ejecución debe exigir simultáneamente los tres UUID, nombres esperados, rol `STUDENT`, estado `ACTIVE`, esquema e identidad exactos.

## Retirada ejecutada

La operación autorizada fue exclusivamente reversible. `npm run demo:retire-mentors -- .env.demo.local`, con `DEMO_RETIRE_ALLOW_WRITE=yes` solo durante la ejecución, valida esquema, identidad, UUID, nombre, carrera, ciclo, habilidad, aprobación y ausencia de sesiones activas. Después bloquea las filas y, en una sola transacción:

- cambia las tres ofertas de `ACTIVE` a `PAUSED`;
- cambia los tres horarios de `is_active=TRUE` a `FALSE`;
- conserva cuentas `ACTIVE`, perfiles, solicitudes `APPROVED`, niveles, fotografías y certificados;
- conserva créditos, sesiones, retenciones y eventos históricos.

La primera ejecución modificó tres ofertas y tres horarios. La segunda modificó cero filas, confirmando idempotencia. Las consultas reales de Explorar, recomendaciones y contexto público de IA devolvieron cero mentores; la disponibilidad pública de los tres devuelve `FORBIDDEN`. Los campos `updated_at` de ofertas y horarios, el resultado técnico de ejecución y este registro versionado aportan trazabilidad sin crear una fuente paralela de auditoría.

## Bloqueo de borrado completo

Diego es mentor de la sesión cancelada `57187275-d121-4ef9-933b-8ea63fe88a66`, perteneciente a otra cuenta. La sesión conserva una retención `REFUNDED`, dos eventos y movimientos contables del estudiante. Borrar esa sesión, su retención, sus eventos o los movimientos asociados alteraría historial legítimo y queda fuera del alcance. Las claves foráneas impiden eliminar la oferta, solicitud, perfil o usuario de Diego mientras se preserve dicho historial.

No se deshabilitaron cuentas porque las consultas públicas y las reservas ya exigen ofertas `ACTIVE`; pausarlas elimina la elegibilidad sin alterar la identidad estudiantil ni el historial. Cualquier eliminación futura de Andrés, Valeria o Diego requiere una autorización nueva y un nuevo análisis de referencias. No usar `TRUNCATE`, `DROP`, cascadas añadidas, desactivar claves foráneas ni limpiezas por patrón.

## Verificación posterior

- Los tres mentores dejan de aparecer en Explorar, recomendaciones y contexto de IA.
- Los tres conservan filas y objetos privados; ninguno puede aceptar nuevas reservas mientras su oferta esté `PAUSED`.
- La sesión cancelada, la retención reembolsada y los movimientos de la otra cuenta conservan sus importes y referencias.
- No cambian `schema_migrations`, carreras, ciclos, catálogos ni cuentas ajenas.
- Los seis objetos `READY` permanecen en el almacenamiento privado con los mismos metadatos; dos registros adicionales de otra cuenta estaban previamente en estado `DELETED` y su ausencia física es coherente.

Cualquier reactivación o borrado definitivo requiere autorización nueva.
