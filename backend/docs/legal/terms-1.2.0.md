# Términos de servicio de SkillSwap AI

Versión propuesta 1.2.0. **Borrador no vigente y pendiente de aprobación y revisión jurídica.** Este archivo
no activa la versión, no sustituye los términos 1.1.0 aceptados ni acredita el cumplimiento integral de las
obligaciones aplicables. La fecha de entrada en vigor, el responsable y el canal de contacto deben completarse
antes de ofrecer el servicio al público.

## Naturaleza, identidad y acceso

SkillSwap AI es un proyecto académico independiente para el intercambio de conocimientos entre estudiantes.
No es una plataforma oficial de TECSUP ni representa a dicha institución. El registro estudiantil utiliza el
dominio institucional `tecsup.edu.pe`; verificar el control del correo no constituye una validación oficial de
identidad, matrícula o condición académica por parte de TECSUP.

La persona usuaria debe proporcionar información correcta, aceptar expresamente los textos vigentes y proteger
su contraseña. La aceptación no debe estar preseleccionada. Se prohíben la suplantación, el fraude, el acoso, la
discriminación, el contenido ilícito y cualquier uso incompatible con la finalidad educativa.

Una cuenta suspendida puede perder temporalmente el acceso conforme a una decisión administrativa auditada.
La suspensión no elimina la cuenta, no altera automáticamente créditos y no equivale por sí sola a resolver
reservas o incidencias pendientes.

## Mentorías y aprobación por habilidad

La cuenta se crea como estudiante. Mentor es una capacidad de la misma cuenta, concedida por cada habilidad
después de revisar una solicitud y su evidencia. Una aprobación no habilita otras habilidades ni otorga rol
administrativo. El nivel publicado es el aprobado administrativamente para la habilidad correspondiente.

Las ofertas deben describir el tema, las duraciones admitidas y la disponibilidad real. Las sesiones utilizan
los estados, permisos y mecanismos de la plataforma. No debe marcarse como realizada o validarse una sesión que
no ocurrió, ni manipularse sus registros o movimientos contables.

## Reservas y cancelación

Al reservar, el backend determina la duración, el costo y la retención de créditos. Las tarifas vigentes son:

- 30 minutos: 5 créditos;
- 60 minutos: 10 créditos;
- 90 minutos: 15 créditos.

La política de cancelación se calcula en el servidor usando el instante exacto de inicio de la sesión:

1. Si el estudiante cancela con **12 horas o más** de anticipación, incluida exactamente la frontera de
   12 horas, la retención se reembolsa completamente al estudiante y no se liquida al mentor.
2. Si el estudiante cancela con **menos de 12 horas** de anticipación, la retención no se reembolsa y se
   liquida completamente al mentor.
3. Si el mentor cancela antes del inicio, la retención se reembolsa completamente al estudiante sin importar
   la anticipación y no se genera compensación para el mentor.

Este flujo no permite cancelar sesiones ya iniciadas, completadas o liquidadas. La plataforma registra actor,
momento, clasificación, montos y referencias contables. El cliente no decide el umbral ni los importes.

Estas reglas se aplican a reservas creadas cuando la versión 1.2.0 ya esté vigente y haya sido aceptada por
ambos participantes. Las reservas creadas bajo 1.1.0 conservan la condición contractual registrada al
reservar: una cancelación ordinaria anterior al inicio reembolsa íntegramente la retención. La versión de una
reserva no se reemplaza posteriormente por cambios del documento vigente.

## Ciclo y confirmación de las sesiones

Una reserva confirmada comienza en estado próximo (`UPCOMING`). El mentor participante puede iniciar la sesión
en el momento permitido, tras lo cual pasa a activa (`ACTIVE`). Cuando el mentor declara que la sesión se
realizó, queda pendiente de validación (`AWAITING_VALIDATION`). La sesión solo se completa (`COMPLETED`) cuando
el estudiante participante la valida; en esa transición se liquida una sola vez al mentor la retención
correspondiente. La valoración del estudiante es posterior y opcional, y solo se admite para una sesión
completada.

Las transiciones exigen identidad, participación y estado válidos. Una petición repetida o concurrente no debe
producir una segunda retención, liquidación, devolución ni valoración. Una incidencia abierta puede detener
las operaciones incompatibles hasta su resolución administrativa.

## Incidencias y revisión administrativa

Un participante puede reportar una incidencia de su sesión en los estados admitidos. Mientras esté abierta o
en revisión, la plataforma conserva la retención y bloquea operaciones incompatibles. Una cuenta ADMIN puede,
con motivo obligatorio y auditoría, resolver el caso mediante una de estas decisiones:

- devolver la retención al estudiante;
- liberar la retención al mentor;
- cerrar sin ajuste económico y permitir que la sesión continúe por su flujo operativo aplicable.

Una resolución no puede devolver y liquidar la misma retención. El cierre sin ajuste no constituye sanción,
multa ni movimiento de créditos. SkillSwap AI no aplica penalizaciones automáticas que no estén expresamente
definidas en estos términos y en la lógica vigente.

## Créditos académicos

Los créditos son unidades internas de finalidad académica, sin valor monetario. No se compran, venden, canjean
por dinero ni transfieren libremente. Una cuenta estudiantil nueva recibe 40 créditos una sola vez después de
verificar correctamente su correo.

Como política extraordinaria de transición, una cuenta estudiantil histórica elegible cuya concesión inicial
válida fue de 20 créditos recibe un único movimiento complementario de 20 créditos. El complemento no modifica
ni sustituye el movimiento original, no fija el saldo actual en 40 y no altera créditos utilizados, retenidos,
reembolsados o ganados. Se registra separadamente en el libro contable, con referencia única, y no puede
concederse una segunda vez. Las cuentas administrativas y las cuentas que recibieron originalmente 40 créditos
no son elegibles.

Reservas, retenciones, reembolsos y liquidaciones se registran en el libro contable de la plataforma. Registrar,
iniciar sesión, reenviar códigos o recuperar una contraseña no concede créditos adicionales.

## Asistencia con inteligencia artificial

El asistente ofrece orientación general y puede producir respuestas inexactas. No ejecuta reservas, altera
créditos, cambia perfiles ni sustituye una evaluación docente o asesoría profesional. No deben enviarse
contraseñas, códigos, secretos, datos sensibles o información de terceros sin autorización.

## Cambios, aceptación y contacto

La activación de esta versión constituye un cambio material. Debe comunicarse antes de aplicarse y requerirá la
aceptación expresa que corresponda, conservando la evidencia de versiones anteriores. Rechazar o no completar
la aceptación impedirá crear reservas nuevas sujetas a esta versión, pero no bloquea el acceso necesario para
leer los documentos, registrar una decisión expresa, recuperar la cuenta ni resolver reservas o incidencias
anteriores. No se presume el cierre automático de cuentas ni la aceptación por continuar navegando.

La identificación del responsable, la fecha de entrada en vigor, el canal de contacto y el procedimiento de
atención permanecen **pendientes de completar con datos reales y revisión jurídica**. También debe revisarse el
tratamiento de participantes menores de edad antes de la prestación pública.
