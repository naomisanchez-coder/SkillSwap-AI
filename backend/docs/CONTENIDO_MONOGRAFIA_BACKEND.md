# Contenido técnico del backend para la monografía

> Texto base reutilizable. Debe ajustarse al formato, citas y tiempo verbal exigidos por la institución. Describe la revisión `e50b638984c7d3207e2474ea994e0500144d5722` y no acredita una validación visual completa con React.

## Arquitectura de la solución

El backend de SkillSwap AI fue desarrollado bajo una arquitectura cliente-servidor. La interfaz React actúa como cliente y consume una API REST implementada con Node.js y Express. La aplicación del servidor organiza sus responsabilidades en rutas, controladores, servicios y repositorios. Las rutas definen el contrato HTTP y aplican controles de sesión, rol, origen y CSRF; los controladores adaptan los parámetros y respuestas; los servicios contienen validaciones y reglas de negocio; y los repositorios encapsulan consultas preparadas y transacciones MySQL.

El archivo `src/server.js` funciona como raíz de composición. Este inicializa la configuración, el pool de base de datos, los adaptadores externos, repositorios y servicios. `src/app.js` construye la aplicación Express y monta los módulos de salud, autenticación, estudiante y administración. Esta separación permite sustituir dependencias en pruebas sin desactivar los controles utilizados en ejecución normal.

## Tecnologías empleadas

El runtime previsto corresponde a Node.js 24 o 26. Express 5.3 se emplea para enrutamiento y middleware. La persistencia utiliza MySQL 8.4 y el controlador `mysql2/promise`, que permite consultas asíncronas, parámetros enlazados y transacciones. La configuración privada se carga con `dotenv`; CORS restringe los orígenes del navegador; Busboy procesa archivos multipart; y Nodemailer implementa el transporte SMTP.

Las contraseñas se protegen con scrypt nativo, sal aleatoria y parámetros de costo explícitos. Los códigos temporales, identificadores de límites y tokens CSRF se protegen con HMAC y claves independientes. La suite usa el ejecutor integrado `node:test`, lo que evita depender de un framework adicional para pruebas unitarias y de integración.

## Organización funcional

El módulo de autenticación implementa registro institucional, verificación de correo, login, sesiones, recuperación de contraseña y consentimiento legal. El módulo estudiantil contiene perfil, onboarding, habilidades, solicitudes de mentor, almacenamiento privado, exploración, recomendaciones, reservas, sesiones, créditos e inteligencia artificial. El módulo administrativo proporciona consultas de supervisión, decisiones de solicitudes, asignación de niveles, gestión del estado de cuentas y resolución de incidencias.

La capacidad de mentor no se modela como un rol adicional. Una cuenta estudiantil obtiene dicha capacidad por habilidad después de una aprobación administrativa. Esta decisión evita duplicar identidades y permite que una persona aprenda y enseñe con la misma cuenta. El rol `ADMIN` permanece separado y no se puede obtener mediante el registro público.

## Diseño de la base de datos

El esquema de demostración auditado contiene 38 tablas después de 13 migraciones. El diseño se agrupa en identidad y seguridad, perfil académico, mentoría, sesiones y créditos, e infraestructura administrativa. La tabla `users` constituye la identidad central; `student_profiles` añade carrera y ciclo; y `auth_sessions` conserva sesiones opacas y revocables.

El catálogo y las relaciones de habilidades se representan mediante `skill_catalog` y `student_skills`. Las solicitudes se almacenan en `mentor_applications`, mientras que los documentos, detalles, observaciones y eventos se conservan en tablas específicas. Una solicitud aprobada puede originar una oferta; sus detalles, nivel y disponibilidad se mantienen de forma independiente para facilitar auditoría y consultas.

Las reservas se representan mediante `mentoring_sessions`. Cada sesión referencia a estudiante, mentor y oferta aprobada. `session_credit_holds` mantiene el estado de la retención; `mentoring_session_events` registra transiciones; `session_reviews` conserva una valoración; `session_cancellations` registra el resultado económico; y `session_incidents` junto con sus eventos conserva la revisión administrativa.

Las claves primarias identifican las filas, las claves foráneas impiden referencias inexistentes y las restricciones únicas evitan duplicados funcionales. Las restricciones `CHECK` validan estados, importes, fechas y combinaciones económicas. Las relaciones de muchos a muchos se resuelven mediante tablas intermedias, como `student_skills` para estudiantes y habilidades.

## Autenticación y seguridad

El registro público admite cuentas estudiantiles con correo institucional en formato controlado. La cuenta permanece pendiente hasta validar un OTP aleatorio de seis dígitos. El código no se almacena en texto plano; se guarda un HMAC ligado al desafío y a la dirección. La vigencia es de diez minutos, con límites persistentes de reenvío e intentos.

El login utiliza una respuesta uniforme ante credenciales inválidas para reducir enumeración. Los intentos se limitan de manera persistente por correo e IP pseudonimizados. Una sesión normal admite treinta minutos de inactividad y ocho horas absolutas; una sesión con “Recordarme” admite siete y treinta días, respectivamente. La cookie es HttpOnly y SameSite=Lax; bajo producción HTTPS debe marcarse Secure.

Las mutaciones autenticadas requieren un token CSRF unido a la sesión. El backend revalida en cada petición la vigencia de la sesión, el estado de la cuenta y su rol. Las consultas SQL utilizan parámetros enlazados y el pool opera en UTC. Los errores públicos pertenecen a un catálogo cerrado, por lo cual mensajes del controlador MySQL o de proveedores externos no atraviesan la frontera HTTP.

Los archivos se almacenan fuera del área pública. Cada registro conserva propietario, propósito, tipo, tamaño, hash y estado. El servidor valida la firma de fotos y PDF, impone límites de tamaño y comprueba propiedad o rol administrativo antes de entregar contenido.

## Créditos académicos y sesiones

SkillSwap AI usa créditos internos sin valor monetario. Una nueva cuenta estudiantil recibe 40 créditos una sola vez después de verificar el correo. Las cuentas históricas elegibles que originalmente recibieron 20 conservaron ese movimiento y obtuvieron un complemento independiente de 20. No se fijó su saldo actual en 40, porque el saldo debe conservar el efecto de reservas, reembolsos y ganancias.

La tabla `credit_transactions` es la fuente contable única. El saldo se deriva de la suma de movimientos y no se modifica directamente. Las sesiones de 30, 60 y 90 minutos cuestan 5, 10 y 15 créditos. Al reservar, el importe se debita y queda asociado a una retención. Cuando el estudiante valida la realización, la retención se liquida una vez al mentor. Si corresponde un reembolso, se crea otro movimiento y la retención pasa a reembolsada.

La idempotencia se implementa con claves de solicitud, referencias únicas, estados y bloqueos transaccionales. Esto evita que dos solicitudes concurrentes generen doble reserva, doble devolución o doble liquidación. Las reglas de propiedad impiden consultar o modificar sesiones ajenas.

## Cancelaciones e incidencias

Las reservas guardan la versión contractual aplicable. Las reservas históricas bajo términos 1.1.0 conservan el reembolso completo antes del inicio. Para una reserva bajo 1.2.0, una cancelación estudiantil con doce horas o más devuelve la retención; una cancelación con menos de doce horas la liquida al mentor. Si cancela el mentor antes del inicio, el estudiante recibe el reembolso completo. El flujo ordinario no cancela sesiones iniciadas, completadas o liquidadas.

Una incidencia puede ser reportada por cualquiera de los participantes en estados permitidos. Mientras está abierta o en revisión se protegen los créditos retenidos y se bloquean transiciones incompatibles. Un administrador puede resolver mediante devolución, liberación al mentor o cierre sin ajuste. La decisión, el motivo, el actor y las fechas quedan auditados.

## Recomendación de mentores

El recomendador es determinístico y no depende de un modelo generativo. La puntuación conserva cuatro pesos: coincidencia de habilidades, 45%; nivel aprobado, 20%; disponibilidad efectiva, 25%; y calidad basada en sesiones completadas y valoraciones, 10%. La disponibilidad descuenta sesiones ocupadas, y la calidad solo existe cuando hay reseñas válidas. Si falta información, el componente aporta cero y el resultado se declara parcial; los pesos no se redistribuyen y no se inventan valores.

## Asistente con inteligencia artificial

El chatbot admite Gemini y OpenAI como proveedores alternativos por medio de adaptadores HTTP. Su endpoint requiere estudiante autenticado, CSRF y un historial corto. El proveedor recibe la pregunta y un contexto público mínimo del catálogo y mentores aprobados; no recibe contraseñas, correos, cookies, certificados, créditos ni reservas privadas.

La configuración limita longitud, frecuencia, tiempo de espera y tokens de salida. El prompt impide atribuir al asistente operaciones que no puede ejecutar. Las respuestas pueden ser inexactas, por lo que el componente se presenta como orientación general y no como autoridad académica o administrativa. El recomendador de mentores permanece independiente.

## Términos y consentimiento

El backend conserva aceptaciones por usuario, tipo de documento y versión. Los términos 1.1.0 y la privacidad 1.0.0 continúan vigentes en el estado auditado. La versión 1.2.0 está preparada técnicamente, pero permanece inactiva hasta completar datos responsables, fecha y aprobación. Las reservas guardan la versión aplicable, por lo que un cambio no modifica condiciones históricas.

Los documentos vigentes pueden consultarse públicamente. Un usuario autenticado puede consultar su estado y registrar una aceptación explícita mediante CSRF. El sistema no presume consentimiento por navegación ni registra aceptación automática.

## Migraciones y recuperación

El esquema se construye mediante migraciones incrementales 001–013. Cada archivo posee un checksum SHA-256 y el historial se registra en `schema_migrations`. El migrador valida orden, identidad, destino, permisos y estado previo antes de aplicar DDL. Una segunda ejecución no repite migraciones ya registradas, lo que proporciona idempotencia técnica.

Los entornos principal, aislado y demo utilizan cuentas y esquemas separados. Los respaldos locales incluyen estructura, datos y archivos privados con un manifiesto de hashes. Este mecanismo no sustituye una estrategia remota o de alta disponibilidad, pero demuestra recuperación local controlada.

## Validación y pruebas

La suite incluye pruebas unitarias de validadores y servicios, pruebas HTTP de cookies, CSRF y roles, pruebas de repositorios con dobles, contratos de migración y pruebas de integración MySQL habilitables de forma explícita. Durante la auditoría documental se ejecutaron 290 pruebas: 271 aprobaron, ninguna falló y 19 integraciones reales se omitieron porque no se habilitaron credenciales de escritura.

La estructura de demo se verificó mediante consultas de solo lectura a `information_schema`: MySQL 8.4.13, 38 tablas y 13 migraciones. No se realizaron envíos SMTP ni llamadas generativas. Los antecedentes del proyecto contienen validaciones controladas de proveedores, pero la integración completa con React todavía debe probarse en el entorno de integración.

## Limitaciones y trabajo pendiente

- Integrar y validar visualmente todos los contratos desde React.
- Completar y aprobar responsable, contacto y fecha de términos 1.2.0 antes de activarlos.
- Confirmar configuración de dominio y entregabilidad de Brevo en el proveedor real.
- Confirmar modelo, cuota y disponibilidad de Gemini en el entorno definitivo.
- Considerar un rate limiter distribuido para IA si se despliegan varias instancias.
- Definir TLS de MySQL y gestión central de secretos para un despliegue público.
- Realizar pruebas de extremo a extremo con usuario, mentor y administrador sin confundirlas con pruebas simuladas.

En consecuencia, el backend presenta una implementación funcional y auditable, con especial énfasis en integridad contable, autorización y trazabilidad. El cierre definitivo de la plataforma depende de la integración React, la aprobación legal y la validación operativa del ambiente de despliegue.
