# Plan controlado de retirada de mentores sintéticos

Este documento prepara una operación futura exclusivamente sobre `skillswap_ai_demo`. No autoriza DML, DDL ni eliminación de archivos. El preflight de lectura del 30 de noviembre de 2026 confirmó MySQL 8.4.13, identidad `skillswap_demo_app@127.0.0.1` y estos objetivos estables:

- Andrés Castillo Vega: `9f447b3a-ba66-473a-b19f-0f0d15af47e2`.
- Diego Ramírez Torres: `68638fa4-0906-4b3a-a01e-594ac37c6475`.
- Valeria Mendoza Flores: `94843c4b-b28d-43c2-b0ec-4081374d672c`.

Cada objetivo tiene perfil, detalle, fotografía, habilidad, solicitud aprobada, oferta, nivel, disponibilidad, verificación, concesión inicial histórica y dos archivos privados. No se deben seleccionar por comodines de correo o nombre: cualquier futura ejecución debe exigir simultáneamente los tres UUID, nombres esperados, rol `STUDENT`, estado `ACTIVE`, esquema e identidad exactos.

## Bloqueo de borrado completo

Diego es mentor de la sesión cancelada `57187275-d121-4ef9-933b-8ea63fe88a66`, perteneciente a otra cuenta. La sesión conserva una retención `REFUNDED`, dos eventos y movimientos contables del estudiante. Borrar esa sesión, su retención, sus eventos o los movimientos asociados alteraría historial legítimo y queda fuera del alcance. Las claves foráneas impiden eliminar la oferta, solicitud, perfil o usuario de Diego mientras se preserve dicho historial.

Por ello, la retirada segura no es un borrado uniforme:

1. Para los tres perfiles, una fase transaccional futura debe pausar las ofertas y desactivar la disponibilidad; para Diego debe además deshabilitarse la cuenta para excluirla de Explorar y recomendaciones, conservando usuario, perfil, solicitud y oferta como referencias históricas.
2. Andrés y Valeria, que no tienen sesiones como estudiante ni mentor en el preflight, pueden eliminarse selectivamente después de repetir el preflight y confirmar que siguen sin sesiones ni referencias nuevas.
3. La cuenta ADMIN de demostración, catálogos académicos, catálogos `DEMO_ONLY`, migraciones y la cuenta propietaria de la sesión quedan fuera del conjunto objetivo.

## Secuencia futura para Andrés y Valeria

Después de un respaldo validado, abrir una transacción con la cuenta DML demo y bloquear los dos usuarios. Revalidar la ausencia de sesiones. Capturar los identificadores de `private_files` sin exponer rutas. Eliminar en orden: niveles, disponibilidad, ofertas, eventos y documentos de solicitud, solicitudes, fotografías, habilidades/intereses/detalles, sesiones de autenticación y recuperación ligadas por usuario, verificaciones, concesiones sintéticas, perfiles y usuarios. Los archivos físicos deben moverse a una cuarentena privada después del commit, no borrarse; si el commit falla, no se tocan.

No eliminar filas HMAC de límites por aproximación: solo pueden incluirse si una clave local vigente permite derivar exactamente el identificador y el preflight prueba que pertenece al objetivo. No usar `TRUNCATE`, `DROP`, cascadas añadidas, desactivar claves foráneas ni limpiezas por patrón.

## Verificación posterior

- Los tres mentores dejan de aparecer en Explorar y recomendaciones.
- Andrés y Valeria no conservan filas ni objetos privados; Diego conserva únicamente las referencias exigidas por el historial y no puede aceptar nuevas reservas.
- La sesión cancelada, la retención reembolsada y los movimientos de la otra cuenta conservan sus importes y referencias.
- No cambian `schema_migrations`, carreras, ciclos, catálogos ni cuentas ajenas.
- El inventario de la cuarentena coincide con los identificadores capturados y dispone de checksum.

La ejecución y cualquier decisión de borrado definitivo requieren una autorización nueva.
