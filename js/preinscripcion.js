// =====================================================================
// Preinscripción pública (sin usuario ni clave).
//   ?e=CÓDIGO  → enlace único (el de la web): "Empezar" crea la postulación;
//                "Continuar" vuelve a ella con documento + código de acceso.
//   ?p=CÓDIGO  → enlace personal (lo puede mandar la Secretaría): vuelve directo.
// Todo pasa por las funciones preinsc_* de la base: el público no lee tablas.
// =====================================================================
import { sb, esc } from './comun.js?v=202612171210';
import { CORREO_PREINSC_URL } from './config.js?v=202612171210';
import { docxDesdeCuerpo, par, run, fechaLarga } from './tf_docs.js?v=202612171210';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const codigoEnlace = params.get('e');
const CLAVE_SESION = 'preinsc_token';
let token = params.get('p') || leerSesion();
function leerSesion() { try { return sessionStorage.getItem(CLAVE_SESION); } catch { return null; } }
function guardarSesion(t) { try { if (t) sessionStorage.setItem(CLAVE_SESION, t); else sessionStorage.removeItem(CLAVE_SESION); } catch { /* sin almacenamiento */ } }
let datos = null;            // lo que devuelve la base
let cambios = false;

const CAMPOS = ['apellido', 'nombre', 'tipo_documento', 'nro_documento', 'fecha_nacimiento', 'nacionalidad', 'email',
  'telefono', 'domicilio', 'titulo_grado', 'universidad_egreso', 'anio_egreso'];
const DOCS_POSTULACION = [
  ['dni', 'DNI o pasaporte', 'Frente y dorso del DNI. Si sos extranjero/a, la hoja de datos del pasaporte.'],
  ['partida', 'Partida de nacimiento', ''],
  ['titulo', 'Diploma del título de grado', 'Frente y dorso.'],
  ['analitico', 'Analítico de egreso de grado', ''],
];
const DOCS_READMISION = [
  ['nota_estudiante', 'Nota firmada solicitando la readmisión', 'La nota de arriba, impresa y firmada (o firmada digitalmente).'],
  ['arancel', 'Comprobante de pago del arancel', ''],
  ['dni', 'DNI o pasaporte', 'Frente y dorso del DNI. Si sos extranjero/a, la hoja de datos del pasaporte.'],
  ['diploma', 'Diploma del título de grado', 'Frente y dorso.'],
  ['certificado', 'Certificado de Guaraní', 'Certificado o historia académica de Guaraní.'],
];
// Tipo de solicitud: "postulacion" (inscripción nueva) o "readmision"
let modo = 'postulacion';
const tipoActual = () => datos?.tipo ?? modo;
const esReadm = () => tipoActual() === 'readmision';
const docsDe = () => (esReadm() ? DOCS_READMISION : DOCS_POSTULACION);
let carrerasInfo = [];
const TIPOS = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX = 10 * 1024 * 1024;

const mensajeError = (e) => (e?.message ?? String(e)).replace(/^.*?ERROR:\s*/, '');
const tamano = (b) => (b == null ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

function fallar(texto) {
  $('cargando').hidden = true; $('contenido').hidden = true; $('inicio').hidden = true;
  $('error').hidden = false;
  $('error').innerHTML = `<div class="aviso aviso-error">${esc(texto)}</div>`;
}

let eligeCarrera = false;
function mostrarCabecera(info) {
  eligeCarrera = Boolean(info.elige_carrera);
  if (eligeCarrera) {
    $('caja-carrera').hidden = false;
    $('tit-datos').textContent = '2. Datos personales'; $('tit-docs').textContent = '3. Documentación';
    if (info.carreras?.length) carrerasInfo = info.carreras;
    $('d-programa_id').innerHTML = '<option value="">Elegí la carrera…</option>'
      + carrerasInfo.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
    if (info.programa_id) $('d-programa_id').value = String(info.programa_id);
  }
  convocatoria = info.convocatoria ?? '';
  $('pub-carrera').textContent = info.carrera ?? 'Preinscripción a carreras de posgrado';
  $('pub-convocatoria').textContent = [esReadm() ? 'Solicitud de readmisión' : 'Preinscripción', info.convocatoria].filter(Boolean).join(' · ');
  document.title = `Preinscripción · ${info.carrera_codigo ?? 'Posgrado'} · FCE UNCUYO`;
}

// ---------- Estado: verde si cumplió todo, amarillo si falta algo ----------
// Readmisión completa: avisa por correo a la carrera y al estudiante (la base asegura que sea una sola vez)
let avisoCompletaEnviado = false;
function avisarSiCompleta() {
  if (avisoCompletaEnviado || !token || !datos || datos.tipo !== 'readmision' || (datos.faltantes ?? []).length) return;
  avisoCompletaEnviado = true;
  if (CORREO_PREINSC_URL) fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion: 'completa', token }) }).catch(() => {});
}

function mostrarEstado() {
  avisarSiCompleta();
  const falta = datos?.faltantes ?? CAMPOS.map(() => '');
  const caja = $('estado-postulacion');
  if (!token) { caja.innerHTML = ''; return; }
  const DOCS = docsDe();
  const datosFalta = falta.filter((f) => !DOCS.some(([, n]) => n === f) && f !== 'Aceptar el uso de los datos personales');
  const lista = [
    [esReadm() ? 'Datos personales y cohorte' : 'Datos personales y de formación', datosFalta.length === 0, datosFalta.join(', ')],
    ['Aceptar el uso de los datos personales (Ley 25.326)', !falta.includes('Aceptar el uso de los datos personales'), ''],
    ...DOCS.map(([, n]) => [n, !falta.includes(n), '']),
  ];
  const nombreSol = esReadm() ? 'Solicitud de readmisión' : 'Postulación';
  const tuSol = esReadm() ? 'Tu solicitud de readmisión' : 'Tu postulación';
  const completa = falta.length === 0;
  const revisada = datos.revision !== 'pendiente';
  caja.innerHTML = `<div class="pub-estado ${completa ? 'completa' : 'incompleta'}">
    <div class="pub-estado-tit">${revisada
      ? (datos.revision === 'aceptada' ? `✓ ${tuSol} fue aceptada` : `${tuSol} fue revisada`)
      : completa ? `✓ ${nombreSol} completa: cumpliste con todos los requisitos`
        : (() => { const n = lista.filter(([, ok]) => !ok).length; return `${nombreSol} incompleta: ${n === 1 ? 'falta 1 requisito' : `faltan ${n} requisitos`}`; })()}</div>
    ${revisada ? '<div class="ayuda">Ya no se puede modificar. Ante cualquier duda, escribí a la Secretaría de Posgrado.</div>'
      : completa ? (esReadm()
        ? '<div class="ayuda">Le avisamos a la carrera. Va a revisar tu solicitud y se va a comunicar con vos para informarte si está todo bien o si hay que modificar algo.</div>'
        : '<div class="ayuda">La Secretaría de Posgrado va a revisar tu documentación y se va a comunicar con vos.</div>') : ''}
    <ul class="pub-requisitos">${lista.map(([n, ok, det]) => `<li class="${ok ? 'ok' : 'falta'}"><span class="marca-req">${ok ? '✓' : '○'}</span> ${esc(n)}${!ok && det ? `<span class="ayuda"> — falta: ${esc(det)}</span>` : ''}</li>`).join('')}</ul>
  </div>`;
}

// ---------- Datos ----------
function cargarFormulario() {
  for (const c of CAMPOS) $(`d-${c}`).value = datos?.[c] ?? '';
  $('d-cohorte_cursada').value = datos?.cohorte_cursada ?? '';
  if (datos?.texto_nota) { $('d-texto_nota').value = datos.texto_nota; notaEditada = true; }
  $('d-consentimiento').checked = Boolean(datos?.consentimiento);
  aplicarModo();
  const cerrada = datos && !datos.abierta;
  document.querySelectorAll('#form-datos input, #form-datos select, #form-datos button').forEach((x) => { x.disabled = cerrada; });
  validarEmail();
}
function leerFormulario() {
  const d = Object.fromEntries(CAMPOS.map((c) => [c, $(`d-${c}`).value.trim()]));
  d.consentimiento = $('d-consentimiento').checked;
  if (eligeCarrera) d.programa_id = $('d-programa_id').value;
  if (esReadm()) {
    d.cohorte_cursada = $('d-cohorte_cursada').value.trim();
    d.texto_nota = $('d-texto_nota').value;
  }
  if (!token) d.tipo = modo;
  return d;
}

// ---------- Postulación o readmisión: qué campos y textos se muestran ----------
function aplicarModo() {
  const r = esReadm();
  document.querySelectorAll('.solo-postulacion').forEach((x) => { x.hidden = r; });
  document.querySelectorAll('.solo-readmision').forEach((x) => { x.hidden = !r; });
  document.querySelector('label[for="d-programa_id"]').textContent = r ? 'Carrera en la que pedís la readmisión' : 'Carrera a la que te postulás';
  if (r && !notaEditada) armarNota();
  avisoEntrevistaRequerida();
  if (datos || modo) $('pub-convocatoria').textContent = [r ? 'Solicitud de readmisión' : 'Preinscripción', datos?.convocatoria ?? convocatoria].filter(Boolean).join(' · ');
}
let convocatoria = '';

// ---------- Nota de readmisión (texto editable → Word) ----------
let notaEditada = false;
const MOTIVOS = '[escribí acá los motivos por los que solicitás la readmisión]';
function carreraElegida() {
  const id = Number($('d-programa_id').value || datos?.programa_id);
  return carrerasInfo.find((c) => c.id === id)
    ?? (datos ? { nombre: datos.carrera, coordinador: datos.coordinador, coordinador_cargo: datos.coordinador_cargo } : null);
}
function armarNota() {
  const c = carreraElegida();
  const cargo = (c?.coordinador_cargo || 'Director/a').trim();
  const fem = /a$/i.test(cargo);
  const nombre = [$('d-nombre').value.trim(), $('d-apellido').value.trim()].filter(Boolean).join(' ') || '[tu nombre y apellido]';
  const doc = $('d-nro_documento').value.trim() || '[tu número de documento]';
  const cohorte = $('d-cohorte_cursada').value.trim() || '[cohorte]';
  const carrera = c?.nombre || '[carrera]';
  const hoy = new Date(); const iso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  $('d-texto_nota').value = [
    `Mendoza, ${fechaLarga(iso)}`,
    '',
    `${fem ? 'Sra.' : 'Sr.'} ${cargo} de la ${carrera}`,
    c?.coordinador || '[nombre del director/a o coordinador/a]',
    'Secretaría de Posgrado, Investigación e Internacionalización',
    'Facultad de Ciencias Económicas',
    'Universidad Nacional de Cuyo',
    'S / D',
    '',
    'De mi mayor consideración:',
    '',
    `Me dirijo a usted a fin de solicitar mi readmisión a la ${carrera}, en la que cursé como estudiante de la cohorte ${cohorte}.`,
    '',
    `Los motivos por los que solicito la readmisión son: ${MOTIVOS}`,
    '',
    'Sin otro particular, saludo a usted atentamente.',
    '',
    '',
    '______________________________',
    'Firma',
    `Aclaración: ${nombre}`,
    `${$('d-tipo_documento').value || 'DNI'}: ${doc}`,
  ].join('\n');
}
$('d-texto_nota').addEventListener('input', () => { notaEditada = true; });
['d-programa_id', 'd-apellido', 'd-nombre', 'd-nro_documento', 'd-tipo_documento', 'd-cohorte_cursada'].forEach((id) =>
  $(id).addEventListener('input', () => { if (esReadm() && !notaEditada) armarNota(); }));
$('btn-nota-rearmar').addEventListener('click', () => {
  if (notaEditada && !confirm('Se reemplaza el texto de la nota por uno nuevo con tus datos (se pierde lo que escribiste). ¿Continuar?')) return;
  notaEditada = false; armarNota(); cambios = true;
});
$('btn-nota-word').addEventListener('click', async () => {
  const texto = $('d-texto_nota').value;
  if (texto.includes(MOTIVOS) && !confirm('Todavía no escribiste los motivos de la readmisión. ¿Descargar la nota igual?')) return;
  const b = $('btn-nota-word'); b.disabled = true; $('aviso-nota').textContent = 'Armando el Word…';
  try {
    const lineas = texto.split('\n');
    const cuerpo = lineas.map((l, i) => {
      if (!l.trim()) return par(run(''), { despues: 0 });
      if (i === 0 && /^Mendoza/i.test(l)) return par(run(l), { alinear: 'right', despues: 0 });
      return par(run(l), { alinear: l.length > 90 ? 'both' : 'left', despues: 0 });
    }).join('');
    const blob = await docxDesdeCuerpo(cuerpo, { fuente: 'Times New Roman', logo: false });
    const a = document.createElement('a');
    const ape = ($('d-apellido').value.trim() || 'readmision').replace(/[\\/:*?"<>|]+/g, ' ');
    a.href = URL.createObjectURL(blob); a.download = `Nota solicitud de readmision - ${ape}.docx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('aviso-nota').textContent = 'Listo: firmala y subila en “Nota firmada solicitando la readmisión”.';
  } catch (e) {
    $('aviso-nota').textContent = `No se pudo armar el Word: ${mensajeError(e)}`;
  } finally { b.disabled = false; }
});

function validarEmail() {
  const v = $('d-email').value.trim();
  $('v-email').innerHTML = !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? '' : '<div class="alerta-campo">Revisá el correo: no parece válido.</div>';
}
$('d-email').addEventListener('input', validarEmail);
$('d-programa_id').addEventListener('change', () => {
  const o = $('d-programa_id').selectedOptions[0];
  $('pub-carrera').textContent = o?.value ? o.textContent : (esReadm() ? 'Solicitud de readmisión' : 'Preinscripción a carreras de posgrado');
  avisoEntrevistaRequerida();
});

// ---------- Carreras que requieren entrevista de admisión (MRS, MAGNAGRO) ----------
const requiereEntrevista = () => Boolean(carreraElegida()?.entrevista_requerida);
function quienEntrevista(c) {
  const cargo = (c?.coordinador_cargo || '').trim();
  if (!cargo) return 'la dirección de la carrera';
  return `${/a$/i.test(cargo) ? 'la' : 'el'} ${cargo.toLowerCase()} de la carrera`;
}
function avisoEntrevistaRequerida() {
  const caja = $('aviso-entrevista-requerida');
  const c = carreraElegida();
  if (esReadm() || !c?.entrevista_requerida) { caja.hidden = true; return; }
  caja.hidden = false;
  caja.innerHTML = `<strong>Para ingresar a esta carrera es necesaria una entrevista de admisión.</strong>
    Es una charla con ${esc(quienEntrevista(c))} para que conozcas cómo es la cursada, resuelvas todas tus dudas
    y puedas decidir con tranquilidad si es la propuesta que buscás.
    <span class="pub-aviso-paso">Podés pedirla apenas guardes tu postulación, en el recuadro “Entrevista de admisión”. Si ya la tuviste, no hace falta que la vuelvas a pedir.</span>`;
}
$('form-datos').addEventListener('input', () => { cambios = true; $('aviso-guardar').textContent = 'Hay cambios sin guardar.'; });
window.addEventListener('beforeunload', (ev) => { if (cambios) { ev.preventDefault(); ev.returnValue = ''; } });

$('form-datos').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if ($('d-web').value) return;                       // envío automático
  const b = $('btn-guardar'); b.disabled = true; $('aviso-guardar').textContent = 'Guardando…';
  try {
    const d = leerFormulario();
    if (!token) {
      if (eligeCarrera && !d.programa_id) throw new Error(esReadm() ? 'Elegí la carrera en la que pedís la readmisión.' : 'Elegí la carrera a la que te postulás.');
      if (!d.apellido || !d.nro_documento || !d.email) throw new Error('Para empezar, completá al menos apellido, número de documento y correo electrónico.');
      const { data, error } = await sb.rpc('preinsc_crear', { p_enlace: codigoEnlace, p_datos: d });
      if (error) throw error;
      token = data.token; guardarSesion(token);
      cambios = false;
      await recargar();
      mostrarCodigo();
      enviarCorreo(true);
      $('aviso-guardar').textContent = 'Borrador guardado. Ya podés subir la documentación.';
      $('caja-codigo').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      const { data, error } = await sb.rpc('preinsc_guardar', { p_token: token, p_datos: d });
      if (error) throw error;
      datos = data; cambios = false;
      cargarFormulario(); mostrarEstado(); mostrarEntrevista();
      $('aviso-guardar').textContent = (datos.faltantes ?? []).length ? 'Borrador guardado. Podés seguir cuando quieras.' : 'Guardado. Tu solicitud está completa.';
    }
  } catch (e) {
    $('aviso-guardar').innerHTML = `<span class="alerta-campo" style="display:inline">${esc(mensajeError(e))}</span>`;
  } finally { b.disabled = Boolean(datos && !datos.abierta); }
});

// ---------- Código de acceso ----------
function mostrarCodigo() {
  $('caja-codigo').hidden = !token || !datos?.codigo_acceso;
  $('mi-codigo').textContent = datos?.codigo_acceso ?? '';
}
$('btn-copiar').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(datos.codigo_acceso); $('aviso-enlace').textContent = 'Código copiado.'; }
  catch { $('aviso-enlace').textContent = 'Anotalo: ' + datos.codigo_acceso; }
});
$('btn-correo').addEventListener('click', () => enviarCorreo(false));
// Volver a la pantalla inicial (las opciones). Si ya guardó, sale de su solicitud: vuelve a entrar con su código.
function volverAOpciones() {
  if (cambios && !confirm('Hay cambios sin guardar. ¿Volver igual? (lo que no guardaste se pierde)')) return false;
  cambios = false; guardarSesion(null);
  location.href = codigoEnlace ? `${location.pathname}?e=${codigoEnlace}` : location.pathname;
  return true;
}
$('btn-salir-post').addEventListener('click', volverAOpciones);
$('btn-volver').addEventListener('click', volverAOpciones);
// Botón "Atrás" del navegador: vuelve a las opciones en lugar de salir de la página
window.addEventListener('popstate', () => {
  if (!volverAOpciones()) history.pushState({ vista: 'formulario' }, '');
});
function abrirFormulario() {
  $('inicio').hidden = true; $('contenido').hidden = false;
  window.scrollTo({ top: 0 });
  if (codigoEnlace) history.pushState({ vista: 'formulario' }, '');
}

// El correo lo envía un Google Apps Script con la cuenta de la Secretaría de Posgrado.
// Solo se manda al correo ya guardado en la postulación (lo controla la base).
async function enviarCorreo(automatico) {
  if (!CORREO_PREINSC_URL) {
    if (!automatico) $('aviso-enlace').textContent = 'El envío por correo todavía no está activado: anotá tu código y guardalo.';
    return;
  }
  if (!datos?.email) { if (!automatico) $('aviso-enlace').textContent = 'Cargá tu correo y guardá para poder enviarte el código.'; return; }
  try {
    await fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion: 'codigo', token }) });
    $('aviso-enlace').textContent = `Te enviamos el código a ${datos.email}. Si no llega en unos minutos, revisá la carpeta de correo no deseado.`;
  } catch {
    if (!automatico) $('aviso-enlace').textContent = 'No se pudo enviar el correo. Anotá tu código y guardalo.';
  }
}

// ---------- Entrevista de admisión ----------
function mostrarEntrevista() {
  $('caja-entrevista').hidden = !token || !datos || esReadm();
  if (!datos) return;
  const sol = datos.entrevista_solicitada_en;
  const cuando = sol ? new Date(sol).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' h' : '';
  $('entrevista-cuerpo').innerHTML = sol
    ? `<div class="pub-entrevista-ok">✓ Solicitaste la entrevista de admisión el ${esc(cuando)}</div>
       <p class="ayuda">El director/a o coordinador/a de la carrera se va a comunicar con vos al correo o teléfono que cargaste.</p>`
    : `${requiereEntrevista()
        ? `<p class="ayuda"><strong>Para ${esc(datos.carrera ?? 'esta carrera')} la entrevista de admisión es necesaria.</strong> Es una charla para que conozcas la carrera, resuelvas tus dudas y decidas con tranquilidad. Si todavía no la tuviste, pedila acá: le llega un aviso a ${esc(quienEntrevista(carreraElegida()))} con tus datos de contacto. Si ya la tuviste, no hace falta que la vuelvas a pedir.</p>`
        : `<p class="ayuda">Si querés, pedí una entrevista con el director/a o coordinador/a de ${esc(datos.carrera ?? 'la carrera')}. Le llega un aviso con tus datos de contacto.</p>`}
       ${datos.abierta ? `<div class="acciones" style="justify-content:flex-start"><button type="button" class="btn btn-primario" id="btn-entrevista">Solicitar entrevista de admisión</button></div>` : ''}`;
  $('entrevista-cuerpo').insertAdjacentHTML('beforeend', '<div id="aviso-entrevista"></div>');
}
$('caja-entrevista').addEventListener('click', async (ev) => {
  const b = ev.target.closest('#btn-entrevista'); if (!b) return;
  if (cambios && !confirm('Tenés cambios sin guardar en tus datos. ¿Solicitar la entrevista igual? (se usan los datos ya guardados)')) return;
  b.disabled = true;
  try {
    const { data, error } = await sb.rpc('preinsc_solicitar_entrevista', { p_token: token });
    if (error) throw error;
    datos = data;
    if (CORREO_PREINSC_URL) { try { await fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion: 'entrevista', token }) }); } catch { /* queda registrada igual */ } }
    mostrarEntrevista();
  } catch (e) {
    b.disabled = false;
    $('aviso-entrevista').innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-2)">${esc(mensajeError(e))}</div>`;
  }
});

// ---------- Documentación ----------
function dibujarDocs() {
  const bloqueado = !token;
  const cerrada = datos && !datos.abierta;
  $('docs-bloqueo').hidden = !bloqueado;
  $('docs').innerHTML = docsDe().map(([tipo, nombre, ayuda]) => {
    const lista = datos?.archivos?.[tipo] ?? [];
    return `<div class="pub-doc ${lista.length ? 'ok' : ''}" data-tipo="${tipo}">
      <div class="pub-doc-tit"><span class="marca-req">${lista.length ? '✓' : '○'}</span> ${esc(nombre)}</div>
      ${ayuda ? `<div class="ayuda">${esc(ayuda)}</div>` : ''}
      ${tipo === 'arancel' ? bloqueArancel() : ''}
      <ul class="pub-archivos">${lista.map((a) => `<li><span>${esc(a.nombre)}</span> <span class="ayuda">${esc(tamano(a.tam))}</span>
        ${cerrada ? '' : `<button type="button" class="btn-link peligro" data-quitar="${esc(a.id)}">Quitar</button>`}</li>`).join('')}</ul>
      ${bloqueado || cerrada ? '' : `<label class="zona-archivo pub-zona">
        <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" multiple data-subir="${tipo}">
        <strong>${lista.length ? 'Agregar otro archivo' : 'Subir archivo'}</strong><span class="ayuda">Tocá acá o arrastrá el archivo</span></label>`}
      <div class="ayuda" data-aviso="${tipo}"></div>
    </div>`;
  }).join('');
}

async function subir(tipo, archivos) {
  const aviso = document.querySelector(`[data-aviso="${tipo}"]`);
  for (const f of archivos) {
    if (!TIPOS.includes(f.type)) { aviso.innerHTML = `<span class="alerta-campo">“${esc(f.name)}” no es PDF ni imagen JPG/PNG.</span>`; continue; }
    if (f.size > MAX) { aviso.innerHTML = `<span class="alerta-campo">“${esc(f.name)}” pesa más de 10 MB.</span>`; continue; }
    aviso.textContent = `Subiendo ${f.name}…`;
    const seguro = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);
    const ruta = `${token}/${tipo}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${seguro}`;
    const { error: e1 } = await sb.storage.from('preinscripciones').upload(ruta, f, { contentType: f.type, upsert: false });
    if (e1) { aviso.innerHTML = `<span class="alerta-campo">No se pudo subir “${esc(f.name)}”: ${esc(mensajeError(e1))}</span>`; continue; }
    const { data, error: e2 } = await sb.rpc('preinsc_archivo', { p_token: token, p_tipo: tipo, p_accion: 'agregar', p_archivo: { ruta, nombre: f.name, tipo: f.type } });
    if (e2) { aviso.innerHTML = `<span class="alerta-campo">${esc(mensajeError(e2))}</span>`; continue; }
    datos = data;
  }
  dibujarDocs(); mostrarEstado();
}

$('docs').addEventListener('change', (ev) => {
  const inp = ev.target.closest('[data-subir]'); if (!inp) return;
  const f = [...inp.files]; inp.value = '';
  if (f.length) subir(inp.dataset.subir, f);
});
['dragenter', 'dragover'].forEach((t) => $('docs').addEventListener(t, (ev) => {
  const z = ev.target.closest('.pub-zona'); if (!z) return; ev.preventDefault(); z.classList.add('arrastrando');
}));
['dragleave', 'drop'].forEach((t) => $('docs').addEventListener(t, (ev) => {
  const z = ev.target.closest('.pub-zona'); if (!z) return; ev.preventDefault(); z.classList.remove('arrastrando');
  if (t === 'drop' && ev.dataTransfer.files.length) subir(z.querySelector('[data-subir]').dataset.subir, [...ev.dataTransfer.files]);
}));
// ---------- Arancel de readmisión: consulta del valor de la cuota vigente ----------
function bloqueArancel() {
  const c = datos?.consulta_arancel_en;
  const cuando = c ? new Date(c).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' h' : '';
  return `<div class="pub-arancel">
    <div>El arancel de readmisión es el <strong>valor, sin descuento, de una cuota vigente</strong> de la carrera.</div>
    ${c ? `<div class="pub-entrevista-ok" style="margin-top:6px">✓ Consultaste el valor el ${esc(cuando)}. La carrera te va a responder a ${esc(datos.email ?? 'tu correo')}.</div>`
      : token && datos?.abierta ? '<button type="button" class="btn btn-secundario" id="btn-consultar-arancel" style="margin-top:8px">Consultar a la carrera el valor de la cuota vigente</button>'
        : '<div class="ayuda" style="margin-top:6px">Para consultar el valor, primero guardá tu borrador.</div>'}
    <div data-aviso-arancel></div>
  </div>`;
}
$('docs').addEventListener('click', async (ev) => {
  const b = ev.target.closest('#btn-consultar-arancel'); if (!b) return;
  if (cambios && !confirm('Tenés cambios sin guardar en tus datos. ¿Consultar igual? (se usan los datos ya guardados)')) return;
  b.disabled = true;
  try {
    const { data, error } = await sb.rpc('preinsc_consultar_arancel', { p_token: token });
    if (error) throw error;
    datos = data;
    if (CORREO_PREINSC_URL) { try { await fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion: 'arancel', token }) }); } catch { /* queda registrada igual */ } }
    dibujarDocs();
  } catch (e) {
    b.disabled = false;
    document.querySelector('[data-aviso-arancel]').innerHTML = `<div class="aviso aviso-error" style="margin-top:6px">${esc(mensajeError(e))}</div>`;
  }
});
$('docs').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-quitar]'); if (!b) return;
  const tipo = b.closest('[data-tipo]').dataset.tipo;
  if (!confirm('¿Quitar este archivo de tu postulación?')) return;
  b.disabled = true;
  const { data, error } = await sb.rpc('preinsc_archivo', { p_token: token, p_tipo: tipo, p_accion: 'quitar', p_archivo: { id: b.dataset.quitar } });
  if (error) { document.querySelector(`[data-aviso="${tipo}"]`).innerHTML = `<span class="alerta-campo">${esc(mensajeError(error))}</span>`; b.disabled = false; return; }
  datos = data; dibujarDocs(); mostrarEstado();
});

// ---------- Empezar / Continuar (enlace único) ----------
$('op-empezar').addEventListener('click', () => {
  modo = 'postulacion'; aplicarModo(); dibujarDocs();
  $('pub-carrera').textContent = 'Preinscripción a carreras de posgrado';
  abrirFormulario();
});
function elegirOpcion(id) {
  ['op-continuar', 'op-entrevista'].forEach((x) => $(x).classList.toggle('activa', x === id));
  $('form-continuar').hidden = id !== 'op-continuar';
  $('form-entrevista').hidden = id !== 'op-entrevista';
}
$('op-continuar').addEventListener('click', () => { elegirOpcion('op-continuar'); $('c-doc').focus(); });
$('op-readmision').addEventListener('click', () => {
  modo = 'readmision'; aplicarModo(); dibujarDocs();
  $('caja-entrevista').hidden = true;
  $('pub-carrera').textContent = 'Solicitud de readmisión';
  abrirFormulario();
});
$('op-entrevista').addEventListener('click', () => { elegirOpcion('op-entrevista'); $('e-programa_id').focus(); });

// Solicitud de entrevista desde el inicio: crea la postulación (queda incompleta) y pide la entrevista
$('form-entrevista').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const aviso = $('aviso-entrevista-inicio'); aviso.innerHTML = '';
  const d = Object.fromEntries(['programa_id', 'apellido', 'nombre', 'tipo_documento', 'nro_documento', 'email', 'telefono'].map((c) => [c, $(`e-${c}`).value.trim()]));
  const falta = [['programa_id', 'la carrera'], ['apellido', 'el apellido'], ['nombre', 'el nombre'], ['nro_documento', 'el número de documento'], ['email', 'el correo'], ['telefono', 'el teléfono']]
    .filter(([k]) => !d[k]).map(([, n]) => n);
  if (falta.length) { const lista = falta.length > 1 ? `${falta.slice(0, -1).join(', ')} y ${falta.at(-1)}` : falta[0]; aviso.innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-2)">Completá ${esc(lista)}.</div>`; return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { aviso.innerHTML = '<div class="aviso aviso-error" style="margin-top:var(--space-2)">Revisá el correo: no parece válido.</div>'; return; }
  if (!$('e-consentimiento').checked) { aviso.innerHTML = '<div class="aviso aviso-error" style="margin-top:var(--space-2)">Para continuar, aceptá el uso de tus datos personales.</div>'; return; }
  const b = $('btn-pedir-entrevista'); b.disabled = true;
  try {
    const { data, error } = await sb.rpc('preinsc_crear', { p_enlace: codigoEnlace, p_datos: { ...d, consentimiento: true } });
    if (error) throw error;
    token = data.token; guardarSesion(token);
    const r = await sb.rpc('preinsc_solicitar_entrevista', { p_token: token });
    if (r.error) throw r.error;
    datos = r.data;
    if (CORREO_PREINSC_URL) {
      for (const accion of ['entrevista', 'codigo']) {
        try { await fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion, token }) }); } catch { /* queda registrada igual */ }
      }
    }
    $('form-entrevista').hidden = true; $('form-continuar').hidden = true;
    document.querySelector('.pub-opciones').hidden = true;
    $('entrevista-ok-texto').textContent = `Le avisamos al director/a o coordinador/a de ${datos.carrera ?? 'la carrera'}. Se va a comunicar con vos a ${datos.email}${datos.telefono ? ` o al ${datos.telefono}` : ''}.`;
    $('entrevista-ok-codigo').textContent = datos.codigo_acceso ?? '';
    $('caja-entrevista-ok').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    aviso.innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-2)">${esc(mensajeError(e))}</div>`;
  } finally { b.disabled = false; }
});
$('btn-ir-postulacion').addEventListener('click', async () => {
  await recargar(); mostrarCodigo();
  abrirFormulario();
});
$('form-continuar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const b = $('btn-entrar'); b.disabled = true; $('aviso-continuar').innerHTML = '';
  try {
    const { data, error } = await sb.rpc('preinsc_entrar', { p_documento: $('c-doc').value, p_codigo: $('c-codigo').value.trim() });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    token = data.token; guardarSesion(token);
    await recargar(); mostrarCodigo();
    abrirFormulario();
  } catch (e) {
    $('aviso-continuar').innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-2)">${esc(mensajeError(e))}</div>`;
  } finally { b.disabled = false; }
});
$('btn-olvide').addEventListener('click', async () => {
  const doc = $('c-doc').value.trim();
  const aviso = $('aviso-continuar');
  if (!CORREO_PREINSC_URL) {
    aviso.innerHTML = '<div class="aviso aviso-alerta" style="margin-top:var(--space-2)">Pedí tu código a la Secretaría de Posgrado, indicando tu nombre y número de documento.</div>';
    return;
  }
  if (!doc) { aviso.innerHTML = '<div class="aviso aviso-alerta" style="margin-top:var(--space-2)">Escribí tu número de documento y volvé a tocar “Olvidé mi código”.</div>'; return; }
  try { await fetch(CORREO_PREINSC_URL, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ accion: 'recordar', documento: doc }) }); } catch { /* el aviso es el mismo */ }
  aviso.innerHTML = '<div class="aviso aviso-ok" style="margin-top:var(--space-2)">Si ese documento tiene una postulación, te enviamos el código al correo que registraste. Revisá también la carpeta de correo no deseado.</div>';
});

// ---------- Inicio ----------
async function recargar() {
  const { data, error } = await sb.rpc('preinsc_ver', { p_token: token });
  if (error) throw error;
  if (!data) { guardarSesion(null); throw new Error('No se encontró la postulación. Entrá de nuevo con tu documento y tu código de acceso.'); }
  datos = data;
  mostrarCabecera(data); cargarFormulario(); mostrarEstado(); dibujarDocs(); mostrarEntrevista();
}

try {
  if (token) {
    await recargar();
    mostrarCodigo();
    $('cargando').hidden = true; $('contenido').hidden = false;
  } else if (codigoEnlace) {
    const { data, error } = await sb.rpc('preinsc_enlace', { p_token: codigoEnlace });
    if (error) throw error;
    if (!data) throw new Error('El enlace de inscripción no es válido. Revisá que esté completo.');
    mostrarCabecera(data);
    $('e-programa_id').innerHTML = '<option value="">Elegí la carrera…</option>'
      + (data.carreras ?? []).map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('');
    if (!data.elige_carrera) $('op-entrevista').hidden = true;   // enlace de una sola carrera: se pide desde la postulación
    if (!data.abierta) throw new Error(data.carrera ? `La preinscripción a ${data.carrera} está cerrada.` : 'La preinscripción está cerrada.');
    cargarFormulario(); mostrarEstado(); dibujarDocs();
    $('cargando').hidden = true; $('inicio').hidden = false;
  } else {
    throw new Error('Para preinscribirte entrá por el enlace publicado en la web de la Facultad.');
  }
} catch (e) {
  fallar(mensajeError(e));
}
