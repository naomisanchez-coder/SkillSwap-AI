const termsEdits = [
  ['un proyecto académico independiente de intercambio de conocimientos entre estudiantes', 'una plataforma independiente de intercambio de conocimientos entre estudiantes'],
  [' Actualmente el registro crea una cuenta pendiente; no envía correos ni inicia sesión todavía.', ' La cuenta queda pendiente hasta verificar el correo.'],
  ['El catálogo seleccionado y los ciclos 1–6 son configuración inicial del prototipo y no certifican la duración ni disponibilidad de carreras por sede.', 'El catálogo y los ciclos del registro no certifican la duración ni disponibilidad de carreras por sede.'],
  ['El catálogo y los ciclos del prototipo no certifican disponibilidad, duración ni condición académica por sede.', 'El catálogo y los ciclos del registro no certifican disponibilidad, duración ni condición académica por sede.'],
  ['Las reservas, cancelaciones y confirmaciones de sesiones deberán realizarse mediante los mecanismos de la plataforma cuando estén implementados.', 'Las reservas, cancelaciones y confirmaciones se gestionan mediante las opciones disponibles en SkillSwap AI.'],
  ['Las condiciones operativas de cancelación y resolución de desacuerdos se comunicarán antes de habilitar dichas funciones; este documento no fija plazos ni penalidades que no hayan sido aprobados.', 'Las condiciones de cancelación y resolución de desacuerdos se comunicarán a través de la plataforma.'],
  ['Está previsto conceder 20 puntos iniciales exactamente una vez después de verificar el correo, mediante una operación atómica; registrarse no concede esos puntos.', 'El abono inicial de 20 créditos se concede una sola vez, tras verificar el correo.'],
  ['## Asistencia con IA y servicios futuros', '## Asistencia con IA'],
  ['El chatbot y otros servicios externos se habilitarán únicamente cuando estén configurados. ', ''],
  [' La mención de funciones futuras no significa que ya estén disponibles.', ''],
  [' La plataforma no ofrece compras de créditos ni desafíos de aprendizaje mientras esas funciones no estén implementadas.', ''],
  [' Los procedimientos y canales operativos deben definirse y comunicarse antes de su uso público; no se promete atención a través de contactos inexistentes.', ''],
  ['El responsable del proyecto y el canal de contacto están **pendientes de completar con datos reales antes de la publicación pública**.', 'Los datos de contacto del responsable del servicio aún no están disponibles.'],
  [' También debe revisarse el tratamiento de participantes menores de edad antes de habilitar el servicio público. No se considera que estas menciones pendientes sustituyan las obligaciones de información exigibles.', ' El tratamiento de datos de menores de edad requiere revisión específica.'],
  [' También debe revisarse el tratamiento de participantes menores de edad. Estas menciones pendientes no sustituyen las obligaciones de información exigibles.', ' El tratamiento de datos de menores de edad requiere revisión específica.'],
] as const;

const privacyEdits = [
  ['SkillSwap AI es un proyecto académico independiente, no una plataforma oficial de TECSUP. La identificación del responsable del tratamiento y su canal de contacto están **pendientes de completar con datos reales antes de la publicación pública**. No se han definido domicilio, correo de privacidad ni proveedores definitivos y no deben sustituirse por datos inventados. Este documento no permite iniciar una prestación pública sin completar la información legal exigible.', 'SkillSwap AI es una plataforma independiente. Los datos de identificación y contacto del responsable del tratamiento aún no están disponibles.'],
  ['controlar integridad y preparar la autenticación', 'proteger la integridad de los datos y autenticar el acceso'],
  [' como parte del diseño implementado', ''],
  ['Cuando las funciones correspondientes estén disponibles podrán tratarse', 'Según las funciones que uses, podremos tratar'],
  [' No se implementan estadísticas administrativas en este incremento.', ''],
  ['La verificación de correo comprobará', 'La verificación de correo comprueba'],
  ['. El registro actual no crea sesión ni realiza envíos de correo.', '. El registro y la solicitud del código de verificación se realizan por separado.'],
  ['El contenido que se introduzca en un futuro chatbot podría ser tratado por un proveedor externo cuando el servicio sea seleccionado y configurado.', 'Si usas el asistente de IA, un proveedor externo puede procesar el contenido que envíes.'],
  ['Antes de habilitarlo deben identificarse los destinatarios, finalidades, condiciones de tratamiento y eventuales transferencias internacionales, y establecer las garantías y consentimientos aplicables.', 'Deben informarse los destinatarios, finalidades, condiciones de tratamiento y posibles transferencias internacionales, con las garantías y consentimientos aplicables.'],
  [' No se declara contratado ningún proveedor ni se garantiza que sus sistemas no conserven información.', ' El proveedor puede conservar información.'],
  ['Los servicios de alojamiento, base de datos, correo y otros apoyos técnicos deberán documentarse cuando se seleccionen. Su uso no autoriza a transmitir datos indiscriminadamente. Deben evaluarse responsabilidades, acceso y condiciones de seguridad antes de operar públicamente.', 'El uso de servicios de alojamiento, base de datos y correo está sujeto a los límites de acceso, seguridad y tratamiento aplicables.'],
  ['El diseño incorpora', 'La plataforma incorpora'],
  [' Los controles de correo, sesiones y otros componentes pendientes deben completarse antes de declararlos operativos.', ''],
  ['Los plazos concretos, las reglas de supresión y el tratamiento de copias de seguridad están pendientes de definición y revisión; no se presume conservación indefinida ni un plazo inexistente. Debe revisarse también el tratamiento de datos de menores de edad antes de ofrecer el servicio público.', 'Los plazos de conservación y las reglas de supresión y copias de seguridad aún no están definidos. El tratamiento de datos de menores de edad requiere revisión específica.'],
  ['El canal para presentarla y la identificación del responsable deben completarse y comunicarse antes de la publicación pública.', 'El canal de atención de solicitudes y los datos del responsable aún no están disponibles.'],
  ['Considerar la Ley N.º 29733 y su Reglamento aprobado mediante D. S. N.º 016-2024-JUS. La revisión jurídica debe determinar las obligaciones concretas del responsable, incluidas las de información, seguridad, atención de derechos, bancos de datos y transferencias que resulten aplicables.', 'Ley N.º 29733 y Reglamento aprobado mediante D. S. N.º 016-2024-JUS.'],
] as const;

export function legalDisplayBlocks(document: 'terms' | 'privacy', markdown: string): string[] {
  const edits = document === 'terms' ? termsEdits : privacyEdits;
  return markdown.trim().split(/\r?\n\s*\r?\n/)
    .filter(block => !block.startsWith('# ') && !/^Versión \d+\.\d+\.\d+\./.test(block))
    .map(block => edits.reduce<string>((text, [before, after]) => text.replace(before, after), block));
}
