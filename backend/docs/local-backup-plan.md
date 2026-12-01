# Backup y restauración local de `skillswap_ai_demo`

Este procedimiento usa MySQL Community 8.4.13 y conserva la copia fuera del repositorio. No respalda ni modifica `skillswap_ai` o `skillswap_ai_test_auth`. Las migraciones 009 y 010 no se aplican como parte del backup.

## Condiciones previas

- Detener Express y cualquier proceso que escriba en demo. La cuenta limitada no posee `PROCESS` ni `BACKUP_ADMIN`, por lo que no puede congelar u observar transacciones de otros usuarios.
- `.env.demo.local` debe permanecer ignorado, con modo `0600`, destino `skillswap_ai_demo` e identidad `skillswap_demo_app`.
- El almacenamiento privado debe ser un directorio real `0700`, sin archivos en staging.
- `/Users/naomisanchez/SkillSwap-backups` debe estar fuera del repositorio y tener modo `0700`.

El script toma un dump InnoDB con `--single-transaction` y compara tablas, conteos, migraciones y el inventario de archivos antes y después. También compara tamaño y SHA-256 de cada objeto con `private_files`. Si algo cambia, deja el directorio marcado como incompleto y no lo presenta como respaldo válido. Esta comprobación es adecuada para el entorno local detenido; no sustituye una barrera de backup coordinada para producción con múltiples escritores.

## Crear y verificar

Desde `backend/`:

```sh
npm run backup:demo -- .env.demo.local /Users/naomisanchez/SkillSwap-backups
npm run backup:verify -- /Users/naomisanchez/SkillSwap-backups/skillswap-ai-demo-<fecha>
```

La copia final contiene solamente:

- `skillswap_ai_demo.sql`, con estructura, datos, restricciones e historial, sin `DROP`, `TRUNCATE`, selección/creación de esquema, bloqueos de tablas ni desactivación de índices;
- los objetos `READY` referenciados por `private_files`, con rutas opacas y permisos `0600`;
- `manifest.json` y `manifest.sha256`, sin contraseñas, claves API ni archivos `.env`.

El manifiesto registra versión, esquema, identidad técnica, tablas, conteos, claves foráneas, migraciones, tamaños y hashes. No debe publicarse: sigue siendo parte de un backup privado.

## Autorización mínima para restaurar

La restauración requiere un cuarto esquema vacío y una cuenta distinta. Las cuentas demo actuales no pueden crearlos. Una cuenta administrativa autorizada debe ejecutar manualmente, con una contraseña introducida localmente:

```sql
CREATE DATABASE `skillswap_ai_restore_20261130`
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'skillswap_restore_app'@'127.0.0.1' IDENTIFIED BY '<contraseña-local>';
GRANT SELECT, INSERT, CREATE, REFERENCES
  ON `skillswap\_ai\_restore\_20261130`.*
  TO 'skillswap_restore_app'@'127.0.0.1';
```

No conceder privilegios globales, `DROP`, `TRUNCATE`, administración ni acceso a los tres esquemas existentes. Antes de restaurar, comprobar `SHOW GRANTS` y que el esquema objetivo no tenga tablas.

## Restaurar sin sobrescribir

Crear un archivo privado ignorado `backend/.env.restore.local`, modo `0600`, con las variables `RESTORE_DB_HOST`, `RESTORE_DB_PORT`, `RESTORE_DB_NAME`, `RESTORE_DB_USER` y `RESTORE_DB_PASSWORD`. El nombre debe seguir `skillswap_ai_restore_YYYYMMDD` o incluir `_HHMMSS`.

Crear además una opción temporal MySQL `0600`, fuera del repositorio:

```ini
[client]
password="<contraseña-local>"
```

Después de confirmar que el esquema está vacío:

```sh
/usr/local/mysql/bin/mysql \
  --defaults-extra-file=/ruta/privada/restore-client.cnf \
  --host=127.0.0.1 --port=3306 --user=skillswap_restore_app \
  --database=skillswap_ai_restore_20261130 \
  < /Users/naomisanchez/SkillSwap-backups/skillswap-ai-demo-<fecha>/skillswap_ai_demo.sql
```

Copiar `private-files/` a una ruta nueva, externa al repositorio, con directorios `0700` y archivos `0600`; no sustituir el almacenamiento demo original. Validar únicamente mediante lecturas:

```sh
npm run backup:verify-restore -- \
  /Users/naomisanchez/SkillSwap-backups/skillswap-ai-demo-<fecha> \
  .env.restore.local \
  /ruta/privada/restauracion/private-files
```

El verificador compara tablas, conteos, historial, claves foráneas y hashes de archivos. No crea esquemas, no escribe datos y rechaza `root`, las cuentas aplicativas existentes y cualquier destino que no tenga el prefijo aislado aprobado.

## Limitaciones

Un respaldo local no protege frente a pérdida simultánea del equipo, malware o acceso al usuario de macOS. Debe copiarse posteriormente a un medio cifrado independiente y probarse periódicamente. No eliminar el backup ni el esquema restaurado hasta recibir autorización expresa.

## Validación real del 30 de noviembre de 2026

La copia definitiva `skillswap-ai-demo-2026-11-30T092045-723Z`, ubicada en el directorio privado externo documentado, fue restaurada con `skillswap_restore_app@127.0.0.1` exclusivamente en `skillswap_ai_restore_20261130`. Antes de cargarla se comprobó esquema vacío, permisos mínimos, checksum SHA-256 `7d2b71f8bf8297fc6b5493828a215fe12ffe5351909b61fdbf1b89a743236e17` y ausencia de operaciones destructivas o selección de esquema.

La verificación de solo lectura recuperó 29 tablas, historial 001–008, el mismo número de filas por tabla, el mismo inventario de claves foráneas y seis archivos privados con tamaño y hash coincidentes. La huella agregada de tablas, conteos e historial fue idéntica entre demo y restauración. Las bases `skillswap_ai`, `skillswap_ai_test_auth` y `skillswap_ai_demo` conservaron sus huellas iniciales. El esquema y los archivos restaurados permanecen disponibles; no se ejecutó limpieza ni se aplicaron 009 o 010.

## Validación del respaldo actual del 1 de diciembre de 2026

El verificador ya no supone una cantidad fija de migraciones. Comprueba que el historial del manifiesto sea un
prefijo ordenado y compatible de las migraciones oficiales del repositorio, valida cada checksum contra su SQL
versionado y exige que el historial incluido en el dump coincida exactamente con el manifiesto. El resultado
declara la última migración del respaldo y si es `CURRENT` o `HISTORICAL` frente al repositorio, sin invalidar por
ese único motivo una copia antigua íntegra.

Se verificaron sin modificar sus manifiestos:

- respaldo histórico `skillswap-ai-demo-2026-11-30T092045-723Z`: 29 tablas, 001–008 y seis archivos;
- respaldo actual `skillswap-ai-demo-2026-12-01T202907-881Z`: 30 tablas, 001–010 y seis archivos.

El respaldo actual conserva el SHA-256 SQL
`2fc48329687fd26ec11f1b9c8c7a701f358b97f538b9f1ae98a804e3f4d2acf9`.
Ambos son históricos respecto a 011, que aún no está aplicada en demo. La restauración real de la copia actual
requiere un esquema temporal nuevo y una cuenta limitada específica; no debe reutilizarse ni vaciarse
`skillswap_ai_restore_20261130`.
