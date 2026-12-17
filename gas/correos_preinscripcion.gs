/**
 * =====================================================================
 * Correos de la preinscripción en línea · Posgrado FCE UNCUYO
 * Google Apps Script publicado como "Aplicación web".
 *
 * Hay UN Script por carrera, creado en la cuenta de correo de esa carrera:
 * envía solo los correos de su carrera (propiedad CARRERA).
 *
 * Correos que envía:
 *   - accion=codigo      → al estudiante: su código de acceso.
 *   - accion=recordar    → al estudiante: "Olvidé mi código" (solo al correo que registró).
 *   - accion=entrevista  → a la carrera: solicitud de entrevista de admisión.
 *   - accion=arancel     → a la carrera: consulta del valor de la cuota vigente.
 *   - accion=completa    → a la carrera y al estudiante: solicitud de readmisión completa.
 *
 * Los datos y los destinatarios los decide la BASE DE DATOS (no quien llama).
 *
 * Configuración (Configuración del proyecto → Propiedades de la secuencia de comandos):
 *   CARRERA         el código de la carrera, exactamente: MRS, MAGNAGRO o Esp. en Costos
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
    else if (p.accion === 'completa' && p.token) avisarReadmisionCompleta_(p.token);
  } catch (err) {
    console.error(err);
  }
  // Siempre la misma respuesta: no revela si un documento existe o no.
  return ContentService.createTextOutput('ok');
}

function doGet() {
  return ContentService.createTextOutput('Correos de la preinscripción (' + prop_('CARRERA') + '): funcionando.');
}

// ---------- Correos ----------

var FIRMA_ = '<p>Secretaría de Posgrado, Investigación e Internacionalización<br>Facultad de Ciencias Económicas · UNCUYO</p>';

function enviarCodigo_(token) {
  var d = rpc_('preinsc_para_correo', { p_token: token, p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') });
  if (d && d.email) enviarCodigoA_(d);
}

function recordarCodigo_(documento) {
  var lista = rpc_('preinsc_recordar', { p_documento: documento, p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') }) || [];
  lista.forEach(function (d) { enviarCodigoA_(d); });
}

function enviarCodigoA_(d) {
  var url = prop_('URL_FORMULARIO');
  var nombre = [d.nombre, d.apellido].filter(Boolean).join(' ');
  var que = d.readmision ? 'solicitud de readmisión' : 'postulación';
  var html =
    '<p>Hola' + (nombre ? ' ' + esc_(nombre) : '') + ':</p>' +
    '<p>Este es tu código de acceso a tu ' + que + (d.carrera ? ' a la <strong>' + esc_(d.carrera) + '</strong>' : '') + ':</p>' +
    '<p style="font-size:28px;font-weight:bold;letter-spacing:6px;color:#7A1F2B">' + esc_(d.codigo_acceso) + '</p>' +
    '<p>Para volver y completarla:</p>' +
    '<ol><li>Entrá a <a href="' + esc_(url) + '">' + esc_(url) + '</a></li>' +
    '<li>Tocá <strong>“Continuar mi postulación o readmisión”</strong>.</li>' +
    '<li>Escribí tu número de documento (' + esc_(d.documento || '') + ') y este código.</li></ol>' +
    '<p>No compartas este código: con él se accede a tus datos y documentación.</p>' + FIRMA_;
  MailApp.sendEmail({
    to: d.email, subject: 'Tu código de acceso · ' + (d.carrera || 'Posgrado FCE UNCUYO'),
    htmlBody: html, body: htmlATexto_(html), name: remitente_(d),
  });
}

function avisarEntrevista_(token) {
  var d = rpc_('preinsc_entrevista_para_correo', { p_token: token, p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') });
  if (!d || !d.destinatarios || !d.destinatarios.length) return;
  var nombre = [d.apellido, d.nombre].filter(Boolean).join(', ');
  var falta = d.faltantes || [];
  var html =
    '<p>Se recibió una <strong>solicitud de entrevista de admisión</strong> a la <strong>' + esc_(d.carrera) + '</strong>' +
    ' (' + esc_(d.solicitada_en) + ').</p>' +
    tabla_([['Postulante', nombre], ['Documento', d.documento], ['Correo', d.email], ['Teléfono', d.telefono],
            ['Título de grado', d.titulo_grado], ['Universidad', d.universidad_egreso], ['Año de egreso', d.anio_egreso]]) +
    '<p>' + (falta.length ? 'Documentación o datos que todavía le faltan: ' + esc_(falta.join(', ')) + '.' : 'Su postulación está completa.') + '</p>' +
    '<p><strong>Respondé este correo</strong> para escribirle directamente al postulante.</p>' + FIRMA_;
  MailApp.sendEmail({
    to: d.destinatarios.join(','), subject: 'Solicitud de entrevista de admisión · ' + (d.carrera_codigo || d.carrera) + ' · ' + nombre,
    htmlBody: html, body: htmlATexto_(html), name: remitente_(d), replyTo: d.email || undefined,
  });
}

function consultarArancel_(token) {
  var d = rpc_('preinsc_arancel_para_correo', { p_token: token, p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') });
  if (!d || !d.destinatarios || !d.destinatarios.length) return;
  var nombre = [d.apellido, d.nombre].filter(Boolean).join(', ');
  var html =
    '<p>' + esc_(nombre) + ' consulta el <strong>valor de la cuota vigente</strong> de la <strong>' + esc_(d.carrera) + '</strong>' +
    (d.readmision ? ' para pagar el <strong>arancel de readmisión</strong> (valor sin descuento de una cuota vigente)' : '') +
    ' (' + esc_(d.consultada_en) + ').</p>' +
    tabla_([['Estudiante', nombre], ['Documento', d.documento], ['Cohorte en la que cursó', d.cohorte_cursada],
            ['Correo', d.email], ['Teléfono', d.telefono]]) +
    '<p><strong>Respondé este correo</strong> para contestarle directamente al estudiante con el valor actual de la cuota y la forma de pago.</p>' + FIRMA_;
  MailApp.sendEmail({
    to: d.destinatarios.join(','), subject: 'Consulta del valor de la cuota vigente · ' + (d.carrera_codigo || d.carrera) + ' · ' + nombre,
    htmlBody: html, body: htmlATexto_(html), name: remitente_(d), replyTo: d.email || undefined,
  });
}

var NOMBRES_DOCS_ = {
  nota_estudiante: 'Nota firmada solicitando la readmisión', arancel: 'Comprobante de pago del arancel',
  dni: 'DNI o pasaporte', diploma: 'Diploma del título de grado', certificado: 'Certificado de Guaraní',
};

function avisarReadmisionCompleta_(token) {
  var d = rpc_('preinsc_completa_para_correo', { p_token: token, p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') });
  if (!d) return;
  var nombre = [d.apellido, d.nombre].filter(Boolean).join(', ');
  var nombreNatural = [d.nombre, d.apellido].filter(Boolean).join(' ');
  var docs = (d.archivos || []).map(function (t) {
    var k = String(t).split(':')[0];
    return '<li>' + esc_(NOMBRES_DOCS_[k] || k) + esc_(String(t).slice(k.length)) + '</li>';
  }).join('');

  // 1) A la carrera
  if (d.destinatarios && d.destinatarios.length) {
    var html =
      '<p><strong>' + esc_(nombre) + '</strong> completó su <strong>solicitud de readmisión</strong> a la <strong>' + esc_(d.carrera) + '</strong>' +
      ' (' + esc_(d.completada_en) + ').</p>' +
      tabla_([['Estudiante', nombre], ['Documento', d.documento], ['Cohorte en la que cursó', d.cohorte_cursada],
              ['Correo', d.email], ['Teléfono', d.telefono]]) +
      '<p>Documentación presentada:</p><ul>' + docs + '</ul>' +
      (d.texto_nota ? '<p>Texto de la nota:</p><div style="white-space:pre-wrap;border-left:3px solid #ccc;padding-left:10px;font-family:Times New Roman,serif">' + esc_(d.texto_nota) + '</div>' : '') +
      '<p>La documentación está disponible en el sistema de la Secretaría de Posgrado (Preinscripciones). ' +
      'Por favor, comuníquense con el estudiante para informarle si está todo bien o si hay que modificar algo: ' +
      '<strong>respondiendo este correo le escriben directamente</strong>.</p>' + FIRMA_;
    MailApp.sendEmail({
      to: d.destinatarios.join(','), subject: 'Solicitud de readmisión completa · ' + (d.carrera_codigo || d.carrera) + ' · ' + nombre,
      htmlBody: html, body: htmlATexto_(html), name: remitente_(d), replyTo: d.email || undefined,
    });
  }

  // 2) Al estudiante
  if (d.email) {
    var html2 =
      '<p>Hola ' + esc_(nombreNatural) + ':</p>' +
      '<p>Tu <strong>solicitud de readmisión</strong> a la <strong>' + esc_(d.carrera) + '</strong> está <strong>completa</strong>: ' +
      'recibimos tus datos y toda la documentación.</p>' +
      '<p>La carrera va a revisar tu solicitud y se va a comunicar con vos para informarte si está todo bien o si hay que modificar algo.</p>' + FIRMA_;
    MailApp.sendEmail({
      to: d.email, subject: 'Tu solicitud de readmisión está completa · ' + (d.carrera || 'Posgrado FCE UNCUYO'),
      htmlBody: html2, body: htmlATexto_(html2), name: remitente_(d),
    });
  }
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

function remitente_(d) {
  return PropertiesService.getScriptProperties().getProperty('REMITENTE')
    || ((d && d.carrera_codigo ? d.carrera_codigo + ' · ' : '') + 'Posgrado FCE UNCUYO');
}

function tabla_(filas) {
  return '<table style="border-collapse:collapse">' + filas.map(function (f) {
    return '<tr><td style="padding:3px 12px 3px 0;color:#555">' + esc_(f[0]) + '</td><td style="padding:3px 0">' + esc_(f[1] || '—') + '</td></tr>';
  }).join('') + '</table>';
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function htmlATexto_(h) {
  return h.replace(/<\/(p|li|tr|ol|ul)>/g, '\n').replace(/<br>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

/** Ejecutar UNA vez desde el editor: da los permisos y comprueba la configuración. */
function probar() {
  ['CARRERA', 'SUPABASE_URL', 'SUPABASE_KEY', 'SECRETO', 'URL_FORMULARIO'].forEach(prop_);
  var r = rpc_('preinsc_probar_script', { p_secreto: prop_('SECRETO'), p_carrera: prop_('CARRERA') });
  if (!r || !r.secreto_ok) throw new Error('La clave SECRETO no coincide con la del sistema. Copiala de nuevo.');
  if (!r.carrera) throw new Error('La CARRERA "' + prop_('CARRERA') + '" no existe. Escribila igual que en el sistema: MRS, MAGNAGRO o Esp. en Costos.');
  console.log('Todo bien. Carrera: ' + r.carrera);
  console.log('Correos que puede enviar hoy esta cuenta: ' + MailApp.getRemainingDailyQuota());
}
