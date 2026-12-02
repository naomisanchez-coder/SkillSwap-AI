# Guía de estudio para la sustentación del backend

## 1. Explicación de un minuto

SkillSwap AI es una plataforma académica de mentorías entre estudiantes. El backend es una API REST construida con Node.js y Express que valida las solicitudes, autentica mediante sesiones seguras y conserva el estado en MySQL 8.4. Un estudiante puede registrarse, verificar su correo, declarar habilidades, encontrar mentores aprobados y reservar sesiones usando créditos internos. Un mentor es la misma cuenta estudiantil con una capacidad aprobada por habilidad. El administrador revisa evidencias, asigna niveles, supervisa operaciones y resuelve incidencias. Gemini solo apoya al chatbot; las recomendaciones y la contabilidad son determinísticas.

## 2. Diez conceptos que conviene dominar

1. **API REST:** conjunto de rutas HTTP que React consume. El backend devuelve JSON y no genera pantallas.
2. **Arquitectura por capas:** ruta protege el acceso, controlador adapta HTTP, servicio aplica reglas y repositorio ejecuta SQL.
3. **Sesión opaca:** el navegador guarda una cookie aleatoria; MySQL guarda solo su hash. El servidor revalida estado y expiración.
4. **CSRF:** token ligado por HMAC a una sesión. Evita que otro sitio provoque mutaciones con la cookie de la usuaria.
5. **Transacción:** varias escrituras se confirman juntas con `COMMIT` o se revierten con `ROLLBACK`.
6. **Idempotencia:** repetir una petición no duplica reserva, crédito, reembolso o liquidación.
7. **Integridad referencial:** las FK impiden apuntar a usuarios, habilidades o sesiones inexistentes.
8. **Libro contable:** el saldo se calcula sumando movimientos; no se sobrescribe una cifra de saldo.
9. **HMAC frente a hash:** HMAC usa una clave secreta para proteger OTP e identificadores; scrypt deriva hashes costosos para contraseñas.
10. **Migración:** cambio de esquema ordenado, con checksum e historial; permite reproducir y auditar la base.

## 3. Arquitectura en lenguaje sencillo

```text
Pantalla React
   ↓ petición HTTP + cookie
Express comprueba origen, sesión, rol y CSRF
   ↓
Controlador interpreta URL/cuerpo
   ↓
Servicio valida y aplica reglas
   ↓
Repositorio consulta o modifica MySQL en transacción
   ↓
Express devuelve solo los datos públicos necesarios
```

No todas las peticiones escriben. Un `GET` de perfil solo consulta. Una reserva necesita varias escrituras atómicas: sesión, retención, movimiento y evento.

## 4. Recorrido de una petición HTTP

Ejemplo: `POST /api/student/bookings`.

1. React envía `requestId`, `offerId`, `startsAt` UTC y `durationMinutes`, además de cookie y CSRF.
2. CORS rechaza un origen no autorizado.
3. El middleware recupera la sesión y exige rol estudiante activo/verificado.
4. `booking.validation.js` acepta únicamente campos conocidos, fecha UTC y duración 30/60/90.
5. El servicio deriva costo y hora final; el cliente no puede indicar créditos.
6. El repositorio bloquea filas relevantes y comprueba oferta aprobada, legalidad, disponibilidad, solapamientos y saldo disponible.
7. La transacción crea sesión, resta el monto en `credit_transactions`, crea retención y evento.
8. Restricciones únicas impiden que una repetición cree otra reserva.
9. El controlador responde con un DTO de sesión; nunca devuelve SQL interno.

## 5. Ejemplo completo de registro

1. React obtiene términos/privacidad vigentes.
2. La persona completa nombres, correo institucional, carrera, ciclo y contraseña, y acepta expresamente.
3. `POST /api/auth/register` valida formato `nombre.apellido@tecsup.edu.pe`, catálogo académico y versiones legales.
4. scrypt genera un hash con sal; MySQL crea `users`, `student_profiles` y aceptaciones en una transacción.
5. La cuenta queda `PENDING_VERIFICATION`, sin créditos.
6. `send-code` crea un OTP aleatorio, guarda solo HMAC y envía por SMTP. La respuesta nunca incluye el código.
7. `verify` compara HMAC, consume el desafío, activa la cuenta y registra +40 exactamente una vez.

Idea clave para el jurado: **crear la cuenta no concede créditos; verificar correctamente el correo sí**.

## 6. Ejemplo completo de reserva

Supóngase una estudiante con 40 créditos que reserva 60 minutos:

- costo derivado: 10;
- movimiento estudiante: -10;
- saldo contable después de reservar: 30;
- retención: 10 en estado `HELD`;
- sesión: `UPCOMING`.

El mentor inicia (`ACTIVE`) y marca realizada (`AWAITING_VALIDATION`). Cuando la estudiante confirma:

- sesión pasa a `COMPLETED`;
- retención pasa a `SETTLED`;
- mentor recibe +10;
- estudiante no vuelve a ser debitada.

## 7. Ejemplo de cancelación

Para una reserva bajo términos 1.2.0:

- a 12 horas exactas: `EARLY`, +10 de reembolso, mentor recibe 0;
- a 11:59:59: `LATE`, estudiante recibe 0, mentor recibe +10;
- si cancela el mentor antes del inicio: `MENTOR`, estudiante recibe +10.

Para una reserva histórica 1.1.0, cualquier cancelación ordinaria anterior al inicio es `LEGACY` y devuelve todo. La versión está guardada en la sesión, por lo que un cambio de términos no reescribe el pasado.

## 8. Cómo explicar los créditos

Un movimiento es un hecho; el saldo es la suma de hechos.

| Hecho | Movimiento estudiante | Movimiento mentor |
|---|---:|---:|
| Verificación nueva | +40 | — |
| Complemento histórico elegible | +20 | — |
| Reserva 30 min | -5 | — |
| Reembolso | +5 | — |
| Sesión validada | ya fue debitado | +5 |

No se fija el saldo en 40 porque eso borraría el efecto de reservas, ganancias o reembolsos. El complemento histórico agrega un movimiento auditable sin alterar el original.

## 9. Cómo explicar el modelo ER

Comenzar por `users`, la entidad de identidad. `student_profiles` añade carrera/ciclo solo para estudiantes. Luego explicar tres ramas:

1. **Seguridad:** sesiones, OTP, recuperación y aceptaciones.
2. **Mentoría:** catálogo, solicitudes, documentos, ofertas, niveles y disponibilidad.
3. **Operación:** sesiones, retenciones, movimientos, cancelaciones, reseñas e incidencias.

Ejemplos de cardinalidad:

- Una cuenta tiene muchas sesiones: 1:N.
- Una sesión tiene una sola retención: 1:1.
- Muchos estudiantes declaran muchas habilidades: N:M resuelta por `student_skills`.
- Una oferta pertenece a una combinación mentor/habilidad aprobada.

## 10. Recomendador frente a Gemini

El recomendador suma evidencia estructurada:

- habilidad: 45;
- nivel aprobado: 20;
- disponibilidad real: 25;
- valoración de sesiones completadas: 10.

No llama a Gemini. Es reproducible y explica cada componente. Gemini genera conversación y puede equivocarse; por eso solo recibe contexto público mínimo y no puede reservar, mover créditos o aprobar mentores.

## 11. Estados que conviene recordar

- Usuario: `PENDING_VERIFICATION`, `ACTIVE`, `SUSPENDED`, `DISABLED`.
- OTP/recuperación: `SENDING`, `PENDING`, `CONSUMED`, `REVOKED`, `EXPIRED`, `EXHAUSTED`.
- Solicitud mentor: `PENDING`, `APPROVED`, `REJECTED`; observación `OPEN`/`ADDRESSED`.
- Oferta: `ACTIVE`, `PAUSED`.
- Sesión: `UPCOMING`, `ACTIVE`, `AWAITING_VALIDATION`, `COMPLETED`, `CANCELLED`.
- Retención: `HELD`, `SETTLED`, `REFUNDED`.
- Incidencia: `OPEN`, `IN_REVIEW`, `RESOLVED`, `CLOSED`.

## 12. Preguntas probables del jurado

**¿Por qué MySQL?**

Porque el dominio exige transacciones, relaciones y restricciones fuertes para sesiones, créditos y auditoría.

**¿Por qué no guardar el saldo en users?**

Porque el libro de movimientos conserva trazabilidad. El saldo se deriva y no se desincroniza de su historia.

**¿Cómo evitan doble cobro?**

Con transacciones, bloqueo de filas, claves únicas, referencia de operación e idempotencia por `requestId`.

**¿Mentor es otro rol?**

No. Es una capacidad aprobada por habilidad de una cuenta estudiante. Solo ADMIN es rol separado.

**¿Cómo se protege una contraseña?**

Con scrypt, sal aleatoria y comparación de tiempo constante; nunca se almacena la contraseña.

**¿Qué diferencia hay entre autenticación y autorización?**

Autenticación demuestra qué cuenta usa la sesión; autorización comprueba rol, propiedad y estado para una operación.

**¿Por qué CSRF si ya hay cookie?**

Porque el navegador puede adjuntar cookies automáticamente. El token demuestra que la mutación proviene de la aplicación legítima.

**¿Cómo funciona Recordarme?**

Usa sesión persistente con 7 días de inactividad, máximo absoluto de 30 días. Sin Recordarme son 30 minutos y 8 horas.

**¿Se guarda el OTP?**

No en claro. Se guarda un HMAC ligado al desafío y correo; expira en 10 minutos.

**¿Gemini recomienda mentores?**

No. La recomendación es determinística; Gemini es solo chatbot.

**¿Qué ocurre si faltan valoraciones?**

El componente de calidad aporta cero y el resultado declara evidencia parcial; no se inventan datos.

**¿Cómo protegen archivos?**

Almacenamiento privado, ruta opaca, hash, validación de firma/tamaño y autorización por propietario o ADMIN.

**¿Qué hace una migración?**

Evoluciona el esquema de forma ordenada y verificable. El checksum detecta cambios posteriores.

**¿Por qué existen demo, test y principal?**

Test admite fixtures y pruebas; demo conserva datos de sustentación; principal es el desarrollo ordinario. Las identidades y permisos están separados.

**¿Los términos 1.2 están activos?**

No. El backend los soporta, pero 1.1.0 sigue vigente hasta aprobación, fecha y coordinación con React.

**¿Qué se probó realmente?**

Código, contratos, restricciones y migraciones tienen pruebas. En esta auditoría: 271 aprobadas y 19 integraciones omitidas por no habilitar escritura. La integración React completa sigue pendiente.

## 13. Plan de estudio prioritario

1. Explicar registro -> OTP -> +40.
2. Explicar sesión/cookie/CSRF.
3. Dibujar las entidades centrales y cardinalidades.
4. Dominar reserva -> retención -> validación -> liquidación.
5. Comparar cancelación 1.1 y 1.2.
6. Explicar transacción, rollback e idempotencia con un ejemplo.
7. Diferenciar mentor-capacidad de ADMIN-rol.
8. Diferenciar recomendador determinístico de chatbot Gemini.
9. Reconocer qué fue validado y qué queda para integración React/proveedores.
10. Evitar memorizar archivos: explicar primero la regla y después señalar dónde vive.
