/**
 * =====================================================================
 * Correos de la preinscripción en línea · Secretaría de Posgrado FCE UNCUYO
 * Google Apps Script publicado como "Aplicación web".
 *
 * Envía tres tipos de correo:
 *   - accion=codigo      → al postulante: su código de acceso (al guardar por primera vez o si lo pide).
 *   - accion=recordar    → al postulante: "Olvidé mi código" (solo al correo que registró).
 *   - accion=entrevista  → al director/a o coordinador/a: aviso de solicitud de entrevista de ingreso.
 *   - accion=arancel     → a la carrera: consulta del valor de la cuota vigente (arancel de readmisión).
 *
 * Los datos y los destinatarios los decide la BASE DE DATOS (no quien llama):
 * este script solo recibe un código interno o un número de documento.
 *
 * Configuración (Configuración del proyecto → Propiedades de la secuencia de comandos):
 *   SUPABASE_URL    https://qyxkhzqfibsbkunkpufz.supabase.co
 *   SUPABASE_KEY    la clave pública (sb_publishable_…), la misma del sitio
 *   SECRETO         la clave secreta que figura en el sistema (Preinscripciones → Correo automático)
 *   URL_FORMULARIO  el enlace de preinscripción publicado en la web
 *   REMITENTE       (opcional) nombre que aparece como remitente
 * =====================================================================
 */

function doPost(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.accion === 'codigo' && p.token) enviarCodigo_(p.token);
    else if (p.accion === 'recordar' && p.documento) recordarCodigo_(p.documento);
    else if (p.accion === 'entrevista' && p.token) avisarEntrevista_(p.token);
    else if (p.accion === 'arancel' && p.token) consultarArancel_(p.token);
  } catch (err) {
    console.error(err);
  }
  // Siempre la misma respuesta: no revela si un documento existe o no.
  return ContentService.createTextOutput('ok');
}

function doGet() {
  return ContentService.createTextOutput('Servicio de correos de la preinscripción: funcionando.');
}

// ---------- Acciones ----------

function enviarCodigo_(token) {
  var d = rpc_('preinsc_para_correo', { p_token: token });
  if (!d || !d.email) return;
  enviarCodigoA_(d);
}

function recordarCodigo_(documento) {
  var lista = rpc_('preinsc_recordar', { p_documento: documento, p_secreto: prop_('SECRETO') }) || [];
  lista.forEach(function (d) { enviarCodigoA_(d); });
}

function enviarCodigoA_(d) {
  var url = prop_('URL_FORMULARIO');
  var nombre = [d.nombre, d.apellido].filter(Boolean).join(' ') || '';
  var asunto = 'Tu código de acceso · Preinscripción ' + (d.carrera || 'Posgrado FCE UNCUYO');
  var html =
    '<p>Hola' + (nombre ? ' ' + esc_(nombre) : '') + ':</p>' +
    '<p>Este es tu código de acceso a la preinscripción' + (d.carrera ? ' a la <strong>' + esc_(d.carrera) + '</strong>' : '') + ':</p>' +
    '<p style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#7A1F2B">' + esc_(d.codigo_acceso) + '</p>' +
    '<p>Para volver a tu postulación y completarla:</p>' +
    '<ol><li>Entrá a <a href="' + esc_(url) + '">' + esc_(url) + '</a></li>' +
    '<li>Tocá <strong>“Continuar mi postulación”</strong>.</li>' +
    '<li>Escribí tu número de documento (' + esc_(d.documento || '') + ') y este código.</li></ol>' +
    '<p>No compartas este código: con él se accede a tus datos y documentación.</p>' +
    '<p>Secretaría de Posgrado, Investigación e Internacionalización<br>Facultad de Ciencias Económicas · UNCUYO</p>';
  MailApp.sendEmail({
    to: d.email, subject: asunto, htmlBody: html, body: htmlATexto_(html), name: remitente_(),
  });
}

function avisarEntrevista_(token) {
  var d = rpc_('preinsc_entrevista_para_correo', { p_token: token, p_secreto: prop_('SECRETO') });
  if (!d || !d.destinatarios || !d.destinatarios.length) return;
  var nombre = [d.apellido, d.nombre].filter(Boolean).join(', ');
  var falta = (d.faltantes || []);
  var fila = function (k, v) { return '<tr><td style="padding:3px 12px 3px 0;color:#555">' + esc_(k) + '</td><td style="padding:3px 0">' + esc_(v || '—') + '</td></tr>'; };
  var html =
    '<p>Se recibió una <strong>solicitud de entrevista de ingreso</strong> a la <strong>' + esc_(d.carrera) + '</strong>' +
    ' (' + esc_(d.solicitada_en) + ').</p>' +
    '<table style="border-collapse:collapse">' +
    fila('Postulante', nombre) + fila('Documento', d.documento) + fila('Correo', d.email) + fila('Teléfono', d.telefono) +
    fila('Título de grado', d.titulo_grado) + fila('Universidad', d.universidad_egreso) + fila('Año de egreso', d.anio_egreso) +
    '</table>' +
    '<p>' + (falta.length ? 'Documentación o datos que todavía le faltan: ' + esc_(falta.join(', ')) + '.' : 'Su postulación está completa.') + '</p>' +
    '<p>Podés responder este correo para escribirle directamente al postulante.</p>' +
    '<p>Secretaría de Posgrado, Investigación e Internacionalización<br>Facultad de Ciencias Económicas · UNCUYO</p>';
  MailApp.sendEmail({
    to: d.destinatarios.join(','), subject: 'Solicitud de entrevista de ingreso · ' + (d.carrera_codigo || d.carrera) + ' · ' + nombre,
    htmlBody: html, body: htmlATexto_(html), name: remitente_(), replyTo: d.email || undefined,
  });
}

function consultarArancel_(token) {
  var d = rpc_('preinsc_arancel_para_correo', { p_token: token, p_secreto: prop_('SECRETO') });
  if (!d || !d.destinatarios || !d.destinatarios.length) return;
  var nombre = [d.apellido, d.nombre].filter(Boolean).join(', ');
  var fila = function (k, v) { return '<tr><td style="padding:3px 12px 3px 0;color:#555">' + esc_(k) + '</td><td style="padding:3px 0">' + esc_(v || '—') + '</td></tr>'; };
  var html =
    '<p>' + esc_(nombre) + ' consulta el <strong>valor de la cuota vigente</strong> de la <strong>' + esc_(d.carrera) + '</strong>' +
    (d.readmision ? ' para pagar el <strong>arancel de readmisión</strong> (valor sin descuento de una cuota vigente)' : '') +
    ' (' + esc_(d.consultada_en) + ').</p>' +
    '<table style="border-collapse:collapse">' +
    fila('Estudiante', nombre) + fila('Documento', d.documento) + fila('Cohorte en la que cursó', d.cohorte_cursada) +
    fila('Correo', d.email) + fila('Teléfono', d.telefono) +
    '</table>' +
    '<p><strong>Respondé este correo</strong> para contestarle directamente al estudiante con el valor actual de la cuota y la forma de pago.</p>' +
    '<p>Secretaría de Posgrado, Investigación e Internacionalización<br>Facultad de Ciencias Económicas · UNCUYO</p>';
  MailApp.sendEmail({
    to: d.destinatarios.join(','), subject: 'Consulta del valor de la cuota vigente · ' + (d.carrera_codigo || d.carrera) + ' · ' + nombre,
    htmlBody: html, body: htmlATexto_(html), name: remitente_(), replyTo: d.email || undefined,
  });
}

// ---------- Utilidades ----------

function rpc_(funcion, datos) {
  var r = UrlFetchApp.fetch(prop_('SUPABASE_URL') + '/rest/v1/rpc/' + funcion, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(datos),
    headers: { apikey: prop_('SUPABASE_KEY') }, muteHttpExceptions: true,
  });
  if (r.getResponseCode() >= 300) throw new Error(funcion + ': ' + r.getResponseCode() + ' ' + r.getContentText());
  var t = r.getContentText();
  return t ? JSON.parse(t) : null;
}

function prop_(k) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  if (!v) throw new Error('Falta la propiedad ' + k + ' en la configuración del proyecto.');
  return v;
}

function remitente_() {
  return PropertiesService.getScriptProperties().getProperty('REMITENTE') || 'Secretaría de Posgrado FCE UNCUYO';
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function htmlATexto_(h) {
  return h.replace(/<\/(p|li|tr|ol)>/g, '\n').replace(/<br>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

/** Ejecutar UNA vez desde el editor para dar permisos y comprobar la configuración. */
function probar() {
  ['SUPABASE_URL', 'SUPABASE_KEY', 'SECRETO', 'URL_FORMULARIO'].forEach(prop_);
  var r = rpc_('preinsc_enlace', { p_token: 'prueba-de-conexion' });
  console.log('Conexión con la base: OK (respuesta: ' + JSON.stringify(r) + ')');
  console.log('Correos que se pueden enviar hoy con esta cuenta: ' + MailApp.getRemainingDailyQuota());
}
