# Diagnóstico y plan de respaldo local

El diagnóstico encontró MySQL Community 8.4.13 en `/usr/local/mysql/bin`, además de `tar` y `shasum`. El almacenamiento privado está configurado, contiene seis objetos y su directorio tiene modo `0700`, pero actualmente se encuentra dentro del repositorio de trabajo (aunque ignorado). Esto evita publicación accidental, pero no ofrece independencia ante pérdida del directorio.

## Respaldo propuesto

1. Crear fuera del repositorio un directorio privado y fechado, por ejemplo `/Users/naomisanchez/SkillSwap-backups/AAAA-MM-DD_HHMMSS`, con modo `0700`.
2. Configurar las credenciales demo mediante un archivo temporal `--defaults-extra-file` con modo `0600`, o un login path de MySQL. No pasar la contraseña como argumento ni guardarla en el repositorio.
3. Ejecutar `/usr/local/mysql/bin/mysqldump` contra `skillswap_ai_demo` con `--single-transaction`, `--quick`, `--routines`, `--events`, `--triggers`, `--hex-blob`, `--set-gtid-purged=OFF` y `--no-tablespaces`. La cuenta usada necesita permisos de lectura y metadatos suficientes; no ampliar permisos automáticamente.
4. Archivar por separado el directorio privado completo, conservando permisos. Generar SHA-256 para el dump y el archivo; guardar un manifiesto con versión de MySQL, fecha, esquema y conteos, sin secretos ni rutas de objetos individuales.
5. Marcar el conjunto como solo lectura y conservarlo fuera del repositorio. Un dump sin su archivo privado asociado no es un respaldo completo de solicitudes y fotografías.

## Prueba de recuperación

Crear posteriormente un esquema aislado nuevo, nunca sobrescribir `skillswap_ai_demo`, restaurar allí el dump con una cuenta temporal limitada y extraer el archivo privado a una ruta de restauración separada. Comparar checksums, historial de migraciones, conteos, claves foráneas y lectura de los seis objetos. El respaldo solo se considera recuperable después de esta prueba. Esta intervención no ejecutó dump, restauración ni cambios de permisos MySQL.
