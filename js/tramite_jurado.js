import { sb, exigirSesion, prepararEncabezado, esc } from './comun.js?v=202612181531';
import { cargarBancoCv, olvidarBancoCv, cvDe } from './banco_cv.js?v=202612181531';
import { crearBancoMerito } from './merito_banco.js?v=202612181531';
import { leerTexto, soloDigitos } from './lector.js?v=202612181531';
import {
  ROLES_JURADO, CLAVES_ARCHIVOS, documentosDe, esEspecializacion, armarNotaDocx, armarActaPdf, armarExpediente, faltantesTramite, nombreArchivoSugerido, fechaCorta, textoEditableActaJurado,
} from './tf_docs.js?v=202612181531';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';                 // espacio privado de archivos (solo administradores)

let tramiteId = Number(new URLSearchParams(location.search).get('id')) || null;
let tramite = null;
let programas = [];
let estudianteId = null;
let urlVista = null;
let cambiosSinGuardar = false;
const leidos = new Set();
// archivos[clave] = [{ nombre, tipo, ruta?, file? }]  (file = contenido ya descargado o recién subido)
const archivos = Object.fromEntries(CLAVES_ARCHIVOS.map((k) => [k, []]));
const rutasABorrar = [];
let bancoMerito = null;   // resoluciones de mérito equivalente (se crea más abajo)

const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }

// ---------- Jurado (5 renglones) ----------
$('t-jurado').innerHTML = ROLES_JURADO.map((rol, i) => `<tr>
  <td><select id="j-rol-${i}">${['Titular', 'Titular externo', 'Suplente', 'Suplente externo'].map((r) => `<option value="${r}" ${r === rol ? 'selected' : ''}>${r.replace('externo', 'ext.')}</option>`).join('')}</select></td>
  <td><input type="text" id="j-tit-${i}" maxlength="15" placeholder="Mgter."></td>
  <td><input type="text" id="j-nom-${i}" maxlength="120" placeholder="Apellido, Nombre"></td>
  <td><input type="text" id="j-dni-${i}" maxlength="15" placeholder="DNI"></td>
  <td style="text-align:center"><input type="checkbox" id="j-mer-${i}" aria-label="Mérito equivalente" title="Mérito equivalente"><div class="celda-merito" id="j-merc-${i}"></div></td>
  <td class="celda-cv" id="j-cv-${i}"></td></tr>`).join('');

const CAMPOS = ['t-acta-titulo', 't-acta-texto', 't-programa', 't-director-dni', 't-codirector-dni', 't-nombre', 't-dni', 't-tratamiento', 't-cohorte', 't-titulo', 't-dir-cargo', 't-director', 't-codir-cargo',
  't-codirector', 't-fecha-acta', 't-hora-inicio', 't-hora-fin', 't-comite', 't-resolucion', 't-fecha-nota', 't-coord-cargo', 't-coordinador',
  't-res-cd', 't-fecha-res', 't-fecha-defensa', 't-obs', 't-archivo',
  ...ROLES_JURADO.flatMap((_, i) => [`j-rol-${i}`, `j-tit-${i}`, `j-nom-${i}`, `j-dni-${i}`, `j-mer-${i}`]), 't-director-merito', 't-codirector-merito'];
CAMPOS.forEach((id) => $(id).addEventListener('input', (ev) => {
  if (ev.isTrusted) leidos.delete(id);
  cambiosSinGuardar = true;
  mostrarFaltan();
}));
window.addEventListener('beforeunload', (ev) => { if (cambiosSinGuardar) { ev.preventDefault(); ev.returnValue = ''; } });

function proponer(id, valor) {
  if (valor == null || valor === '') return false;
  const campo = $(id);
  if (campo.value.trim() && !leidos.has(id)) return false;   // no pisa lo que escribió la persona
  campo.value = valor;
  leidos.add(id);
  campo.dispatchEvent(new Event('input'));
  return true;
}

// ---------- Datos del formulario ----------
function datos() {
  const p = programas.find((x) => x.id === Number($('t-programa').value));
  const v = (id) => $(id).value.trim() || null;
  return {
    programa_id: p?.id ?? null, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '', tipo: p?.tipo ?? null,
    director_dni: soloDigitos($('t-director-dni').value) || null, codirector_dni: soloDigitos($('t-codirector-dni').value) || null,
    estudiante_id: estudianteId, estudiante_nombre: v('t-nombre'), estudiante_dni: soloDigitos($('t-dni').value) || null,
    tratamiento: $('t-tratamiento').value, cohorte: v('t-cohorte'), titulo_tf: v('t-titulo'),
    director_cargo: $('t-dir-cargo').value, director: v('t-director'), codirector_cargo: $('t-codir-cargo').value, codirector: v('t-codirector'),
    fecha_acta: v('t-fecha-acta'), hora_inicio: v('t-hora-inicio'), hora_fin: v('t-hora-fin'), comite_academico: v('t-comite'),
    resolucion_comite: v('t-resolucion'), fecha_nota: v('t-fecha-nota'), coordinador_cargo: v('t-coord-cargo') ?? 'Coordinador',
    coordinador: v('t-coordinador'),
    jurado: ROLES_JURADO.map((_, i) => ({
      rol: $(`j-rol-${i}`).value, titulo: $(`j-tit-${i}`).value.trim(), nombre: $(`j-nom-${i}`).value.trim(), dni: soloDigitos($(`j-dni-${i}`).value),
      merito: $(`j-mer-${i}`).checked,
    })),
    director_merito: $('t-director-merito').checked, codirector_merito: $('t-codirector-merito').checked,
    resolucion_cd: v('t-res-cd'), fecha_resolucion_cd: v('t-fecha-res'), fecha_defensa: v('t-fecha-defensa'), observaciones: v('t-obs'),
    nombre_archivo: v('t-archivo') ?? nombreArchivoSugerido($('t-nombre').value),
    acta_texto: $('t-acta-texto').value.trim() ? $('t-acta-texto').value : null,
    acta_titulo: $('t-acta-titulo').value.trim() || null,
  };
}
const cantidades = () => Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.length]));
const clavesActuales = () => new Set(documentosDe(datos()).filter((d) => !d.generado).map((d) => d.clave));

function mostrarFaltan() {
  const falta = faltantesTramite(datos(), cantidades());
  $('t-faltan').innerHTML = falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : '<div class="ok-campo">Completo: podés generar el expediente.</div>';
}

function mostrarEstado() {
  if (!tramite) { $('estado-tramite').innerHTML = '<span class="tenue">Trámite nuevo (todavía no guardado)</span>'; return; }
  $('estado-tramite').innerHTML = tramite.estado === 'generado'
    ? `<span class="chip est-activo">Generado</span> <span class="tenue">el ${esc(fechaHora(tramite.generado_en))}</span>`
    : `<span class="chip est-abandono">Borrador</span> <span class="tenue">guardado el ${esc(fechaHora(tramite.actualizado_en))}</span>`;
  $('btn-guardar').textContent = tramite.estado === 'generado' ? 'Guardar cambios' : 'Guardar borrador';
}

// ---------- Carreras (solo maestrías) ----------
async function cargarProgramas() {
  const { data, error } = await sb.from('programas').select('id, codigo, nombre, tipo, comite_academico, coordinador, coordinador_cargo, resolucion_comite')
    .order('nombre');
  if (error) throw error;
  programas = data;
  $('t-programa').insertAdjacentHTML('beforeend', data.map((p) => `<option value="${p.id}">${esc(p.nombre)} (${esc(p.codigo)})</option>`).join(''));
}
function completarDesdeCarrera(forzar = false) {
  const p = programas.find((x) => x.id === Number($('t-programa').value));
  if (!p) return;
  for (const [id, valor] of [['t-comite', p.comite_academico], ['t-coordinador', p.coordinador], ['t-coord-cargo', p.coordinador_cargo], ['t-resolucion', p.resolucion_comite]]) {
    if (forzar) { $(id).value = valor ?? ''; leidos.add(id); } else proponer(id, valor);
  }
  const sinDatos = [!p.comite_academico && 'Comité Académico', !p.coordinador && 'coordinador/a'].filter(Boolean);
  if (sinDatos.length) avisar(`La carrera ${p.codigo} no tiene cargado: ${sinDatos.join(' ni ')}. Completalo acá, o cargalo una sola vez en la carrera (Gestión de Posgrado → carrera → Editar).`, 'alerta');
}
$('t-programa').addEventListener('change', () => { completarDesdeCarrera(true); aplicarModelo(); });

// Maestría o Especialización: cambian los documentos, la hora del acta y cómo se nombra al estudiante
function aplicarModelo() {
  const esp = esEspecializacion(datos());
  $('caja-tratamiento').hidden = esp;
  document.querySelectorAll('.caja-hora').forEach((c) => { c.hidden = esp; });
  $('ayuda-nombres').textContent = esp
    ? 'Especialización: escribí el director/a y el jurado como deben figurar en la nota (ej.: Juan Manuel LEIVA BUTTI; jurado: Marcela Flavia ASENSIO con título Mgter.).'
    : '';
  $('ayuda-nota').textContent = esp ? 'Nota de la coordinadora al Secretario de Posgrado.' : 'Nota del coordinador/director al Secretario de Posgrado.';
  dibujarDocumentos();
}

// Elige un estudiante del sistema: completa sus datos (y, si corresponde, las notas)
async function elegirEstudiante(r) {
    estudianteId = r.estudiante_id;
    $('t-nombre').value = r.apellido_nombre ?? ''; $('t-dni').value = r.documento ?? ''; $('t-cohorte').value = (r.cohorte_nombre ?? '').replace('-', '/');
    const p = programas.find((x) => x.codigo === r.programa_codigo);
    if (p && !$('t-programa').value) { $('t-programa').value = p.id; completarDesdeCarrera(true); }
    const { data: tf } = await sb.from('trabajos_finales').select('titulo, director, codirector').eq('estudiante_id', r.estudiante_id).maybeSingle();
    if (tf) { proponer('t-titulo', tf.titulo); proponer('t-director', tf.director); proponer('t-codirector', tf.codirector); }
    $('t-resultados').innerHTML = ''; $('t-buscar').value = '';
    cambiosSinGuardar = true; mostrarFaltan();
}

// Si un archivo trae un DNI que está en el sistema, se elige ese estudiante solo
async function vincularPorDni(dni) {
  if (!dni || estudianteId) return null;
  const { data } = await sb.rpc('buscar_estudiantes', { p_texto: dni, p_limite: 10 });
  const filas = (data ?? []).filter((r) => String(r.documento ?? '').replace(/\D/g, '') === dni);
  const ids = [...new Set(filas.map((r) => r.estudiante_id))];
  if (ids.length !== 1) return null;
  const r = filas.find((x) => x.es_vigente) ?? filas[0];
  await elegirEstudiante(r);
  return r;
}

// ---------- Buscar estudiante en el sistema ----------
let espera = null, ultima = '';
$('t-buscar').addEventListener('input', () => {
  clearTimeout(espera);
  espera = setTimeout(async () => {
    const texto = $('t-buscar').value.trim(); ultima = texto;
    if (texto.length < 2) { $('t-resultados').innerHTML = ''; return; }
    const { data, error } = await sb.rpc('buscar_estudiantes', { p_texto: texto, p_limite: 15 });
    if (texto !== ultima) return;
    if (error) { $('t-resultados').innerHTML = `<div class="resultado urgente">${esc(error.message)}</div>`; return; }
    $('t-resultados').innerHTML = data.length ? data.map((r, i) => `<button type="button" class="resultado" data-i="${i}">
      <span class="r-nombre">${esc(r.apellido_nombre)}</span><span class="r-detalle">${esc([r.documento, `${r.programa_codigo} · ${r.cohorte_nombre}`].filter(Boolean).join(' · '))}</span></button>`).join('')
      : '<div class="resultado tenue">No se encontraron estudiantes. Cargá los datos a mano.</div>';
    $('t-resultados').onclick = async (ev) => {
      const b = ev.target.closest('[data-i]'); if (!b) return;
      await elegirEstudiante(data[Number(b.dataset.i)]);
    };
  }, 250);
});

// ---------- Lectura de certificado (Guaraní) y formulario 4 ----------
// "PÉREZ, ANA MARÍA" → "PÉREZ, Ana María"
function nombreFormal(s) {
  const [ap, ...resto] = String(s).split(',');
  const nom = resto.join(',').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return nom ? `${ap.trim().toUpperCase()}, ${nom}` : ap.trim();
}
// "Ana María PÉREZ" → "PÉREZ, Ana María" (apellido en mayúsculas al final)
function apellidoPrimero(s) {
  const p = String(s).trim().split(/\s+/);
  let k = p.length;
  while (k > 0 && p[k - 1] === p[k - 1].toUpperCase() && /\p{L}{2}/u.test(p[k - 1])) k--;
  return k > 0 && k < p.length ? `${p.slice(k).join(' ')}, ${p.slice(0, k).join(' ')}` : String(s).trim();
}
function buscarCarrera(texto) {
  const t = normal(texto);
  const p = programas.filter((x) => t.includes(normal(x.nombre)) || new RegExp(`\\b${normal(x.codigo)}\\b`).test(t));
  return p.length === 1 ? p[0] : null;
}
const TITULOS = '(?:Mgter\\.|Mg\\.|Magíster|Dr\\.|Dra\\.|Lic\\.|Esp\\.|Ing\\.|Cr\\.|Cra\\.|Cdor\\.|Cdora\\.|Prof\\.)';
// Busca datos del estudiante y del trámite en cualquier texto: certificado de Guaraní,
// formulario 4, ficha de trabajo final, nota de elevación o acta anteriores.
function extraer(texto) {
  const d = {};
  const plano = texto.replace(/\s+/g, ' ');
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const idx = (re, desde = 0) => lineas.findIndex((l, i) => i >= desde && re.test(normal(l)));
  // Valor de una etiqueta: en el mismo renglón ("Apellido y Nombres: X") o en el renglón siguiente
  const valorTras = (i, etiqueta) => {
    if (i < 0) return null;
    for (let k = i; k < Math.min(i + 4, lineas.length); k++) {
      const m = lineas[k].match(new RegExp(`${etiqueta}\\s*:?\\s*(.*)$`, 'i'));
      if (!m) continue;
      const v = (m[1].trim() || lineas[k + 1] || '').trim();
      // Un renglón que es otra etiqueta del formulario no es un valor
      if (v.length <= 2 || /:$/.test(v) || /^(\*|T[íi]tulo|Lugar|Cargo|Conformidad|Instituci|Documento|Carrera|Fecha|Nacionalidad|Domicilio|Firma|-{3,})/i.test(v)) return null;
      return v.replace(/\.$/, '');
    }
    return null;
  };
  // Certificado de Guaraní / ficha
  const nom = texto.match(/Apellido y Nombre:\s*([^\n]+)/i)?.[1]?.trim();
  if (nom && /\p{L}{3}/u.test(nom)) d.nombre = nombreFormal(nom);
  const doc = texto.match(/Documento:?\s*(?:\(tipo y N[ºo°]\))?\s*(?:DNI)?\s*([\d.]{7,11})/i)?.[1];
  if (doc) d.dni = soloDigitos(doc);
  // Formulario 4 (solicitud de defensa) o formulario de inscripción del proyecto
  const iAl = idx(/DATOS DEL (MAESTRANDO|AUTOR)/);
  const nomF = iAl >= 0 ? valorTras(iAl + 1, 'Apellido y Nombres') : null;
  if (nomF && !d.nombre) d.nombre = nombreFormal(nomF);
  const iDir = idx(/^\*?DIRECTOR DE (TRABAJO FINAL|TFM)/);
  if (iDir >= 0) d.director = valorTras(iDir + 1, 'Apellido y Nombres');
  const iCo = idx(/^CODIRECTOR/);
  const co = iCo >= 0 ? valorTras(iCo + 1, 'Apellido y Nombres') : null;
  if (co && /\p{L}{3}/u.test(co)) d.codirector = co;
  const iTit = idx(/TITULO TENTATIVO/);
  const iFin = idx(/^(SOLICITO|PROYECTO DE)/, iTit + 1);
  if (iTit >= 0 && iFin > iTit) d.titulo = lineas.slice(iTit + 1, iFin).join(' ').replace(/\s+/g, ' ').trim();
  // Ficha de trabajo final
  const tema = texto.match(/Denominaci[oó]n del tema de investigaci[oó]n:\s*([^\n]+)/i)?.[1]?.trim();
  if (tema && !d.titulo) d.titulo = tema;
  const dirF = texto.match(/Director de TFM propuesto[^:]*:\s*([^\n]+)/i)?.[1]?.trim();
  if (dirF && !d.director && /\p{L}{3}/u.test(dirF)) d.director = dirF;
  // Nota de elevación o acta del Comité anteriores
  const al = plano.match(/\b(la maestranda|el maestrando)\s+(.+?)\s+D\.?\s?N\.?\s?I\.?\s*([\d.]{7,11}),?\s*(?:Cohorte\s*(\d{4}\s*[-/]\s*\d{4}))?/i);
  if (al) { d.tratamiento = al[1].toLowerCase(); d.nombre ??= al[2].trim(); d.dni ??= soloDigitos(al[3]); if (al[4]) d.cohorte = al[4].replace(/\s/g, ''); }
  const tit = plano.match(/titulad[ao]:?\s*[“"«](.+?)[”"»]/i)?.[1];
  if (tit && !d.titulo) d.titulo = tit.trim();
  const dir = plano.match(new RegExp(`cuyo (Director|Directora) es (?:el|la)\\s+((?:${TITULOS}\\s*)?.+?)(?:\\s+y su (Codirector|Codirectora) es (?:el|la)\\s+((?:${TITULOS}\\s*)?.+?))?\\.(?:\\s|$)`, 'i'));
  if (dir) { d.director_cargo = dir[1]; d.director = dir[2].trim(); if (dir[4]) { d.codirector_cargo = dir[3]; d.codirector = dir[4].trim(); } }
  const re = new RegExp(`(Titular externo|Titular|Suplente externo|Suplente)\\s*:\\s*(${TITULOS})?\\s*(.+?)\\s*D\\.?\\s?N\\.?\\s?I\\.?\\s*([\\d.]{7,11})`, 'gi');
  const jurado = [...plano.matchAll(re)].map((m) => ({ rol: m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase(), titulo: m[2] ?? '', nombre: m[3].trim(), dni: soloDigitos(m[4]) }));
  if (jurado.length) d.jurado = jurado;
  // Formulario de evaluación de TFI y conformidad (Especialización)
  const iEsp = idx(/DATOS DEL (ESPECIALISTA|ESTUDIANTE)/);
  const nomE = iEsp >= 0 ? valorTras(iEsp + 1, 'Apellido y nombres?') : null;
  if (nomE && !d.nombre && /\p{L}{3}/u.test(nomE)) d.nombre = nombreFormal(nomE);
  const iDirE = idx(/DIRECTOR DE TFI|DATOS DEL DIRECTOR/);
  const dirE = iDirE >= 0 ? valorTras(iDirE + 1, 'Apellido y nombres?') : null;
  if (dirE && !d.director && /\p{L}{3}/u.test(dirE)) d.director = dirE;
  const iDef = idx(/TITULO DEFINITIVO/);
  const iDefFin = idx(/^4\.|^SOLICITO/, iDef + 1);
  if (iDef >= 0 && iDefFin > iDef + 1) d.titulo = lineas.slice(iDef + 1, iDefFin).join(' ').replace(/\s+/g, ' ').trim();
  // Nota o acta anteriores de la Especialización
  const est = plano.match(/Estudiante:\s*(.+?)\s+DNI:?\s*([\d.]{7,11})/i);
  if (est) { d.nombre ??= apellidoPrimero(est[1]); d.dni ??= soloDigitos(est[2]); }
  const coh = plano.match(/Cohorte:\s*(\d{4}\s*[-/]\s*\d{4})/i)?.[1];
  if (coh) d.cohorte ??= coh.replace(/\s/g, '');
  const temaN = plano.match(/Tema:\s*[“"«](.+?)[”"»]/i)?.[1];
  if (temaN && !d.titulo) d.titulo = temaN.trim().replace(/\.$/, '');
  const dirN = plano.match(/(Director|Directora):\s*(.+?)\s*[–-]\s*DNI:?\s*([\d.]{7,11})/);
  if (dirN) { d.director_cargo = dirN[1]; d.director = dirN[2].trim(); d.director_dni = soloDigitos(dirN[3]); }
  const bloque = (desde, hasta) => {
    const i = plano.search(desde); if (i < 0) return [];
    const resto = plano.slice(i).replace(desde, '');
    const fin = hasta ? resto.search(hasta) : -1;
    const tramo = fin >= 0 ? resto.slice(0, fin) : resto;
    const reM = new RegExp(`(${TITULOS})?\\s*([^–\\-:]+?)\\s*[–-]\\s*DNI:?\\s*([\\d.]{7,11})(\\s*-\\s*externo)?`, 'gi');
    return [...tramo.matchAll(reM)].map((m) => {
      let titulo = m[1] ?? '', nombre = m[2].trim();
      const t2 = nombre.match(new RegExp(`^(${TITULOS})\\s*(.+)$`));
      if (!titulo && t2) { titulo = t2[1]; nombre = t2[2]; }
      return { titulo, nombre, dni: soloDigitos(m[3]), externo: Boolean(m[4]) };
    });
  };
  const titE = bloque(/Jurado titular:/i, /Jurado suplente:/i);
  const sup = bloque(/Jurado suplente:/i, null).slice(0, 2);
  if (titE.length && !d.jurado) {
    d.jurado = [...titE.map((j) => ({ ...j, rol: j.externo ? 'Titular externo' : 'Titular' })), ...sup.map((j) => ({ ...j, rol: j.externo ? 'Suplente externo' : 'Suplente' }))];
  }
  if (d.titulo && d.titulo === d.titulo.toUpperCase()) d.titulo = d.titulo.charAt(0) + d.titulo.slice(1).toLowerCase();
  d.carrera = buscarCarrera(texto);
  return d;
}

// Completa solo los campos vacíos (o los que completó el sistema). Devuelve qué usó.
function aplicar(d) {
  const usados = [];
  if (d.carrera && !$('t-programa').value) { $('t-programa').value = d.carrera.id; completarDesdeCarrera(true); usados.push(['Carrera', d.carrera.codigo]); }
  const pares = [['t-nombre', 'Estudiante', d.nombre], ['t-dni', 'DNI', d.dni], ['t-cohorte', 'Cohorte', d.cohorte], ['t-titulo', 'Título', d.titulo],
    ['t-director', 'Director/a', d.director], ['t-director-dni', 'DNI director/a', d.director_dni], ['t-codirector', 'Co-director/a', d.codirector]];
  for (const [id, etq, v] of pares) if (proponer(id, v)) usados.push([etq, v]);
  if (d.tratamiento && leidos.has('t-nombre')) $('t-tratamiento').value = d.tratamiento;
  if (d.director_cargo && leidos.has('t-director')) $('t-dir-cargo').value = d.director_cargo;
  if (d.codirector_cargo && leidos.has('t-codirector')) $('t-codir-cargo').value = d.codirector_cargo;
  // Jurado: solo si la tabla está vacía
  const vacio = ROLES_JURADO.every((_, i) => !$(`j-nom-${i}`).value.trim());
  if (d.jurado?.length && vacio) {
    d.jurado.slice(0, ROLES_JURADO.length).forEach((j, i) => {
      $(`j-rol-${i}`).value = j.rol; $(`j-tit-${i}`).value = j.titulo; $(`j-nom-${i}`).value = j.nombre; $(`j-dni-${i}`).value = j.dni;
    });
    usados.push(['Jurado', `${d.jurado.length} miembro(s)`]);
  }
  if (usados.length) { cambiosSinGuardar = true; mostrarFaltan(); }
  return usados;
}

async function leerYProponer(clave, archivo, estado) {
  if (!['certificado', 'formulario', 'conformidad'].includes(clave)) return;
  try {
    const { texto } = await leerTexto(archivo, (m) => { estado.textContent = m; });
    const extraido = extraer(texto);
        const usados = aplicar(extraido);
        const encontro = Object.entries(extraido).some(([k, v]) => k !== 'aviso' && v && (typeof v !== 'object' || Array.isArray(v) ? (Array.isArray(v) ? v.length : true) : true));
    estado.textContent = usados.length ? `Leído: se completó ${usados.map(([k]) => k.toLowerCase()).join(', ')}. Revisalo.` : 'Leído: no había datos vacíos para completar.';
  } catch (e) {
    estado.textContent = `No se pudo leer (${e.message}). El archivo igual se adjunta.`;
  }
}

// ---------- Archivos solo para tomar datos (NO se guardan) ----------
{
  const zona = $('zona-datos');
  const alRecibir = async (lista) => {
    const bloques = [];
    for (const archivo of lista) {
      $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">Leyendo ${esc(archivo.name)}…</div>`;
      try {
        const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
        const extraido = extraer(texto);
        const usados = aplicar(extraido);
        const enSistema = await vincularPorDni(soloDigitos($('t-dni').value));
        if (enSistema) usados.push(['Encontrado en el sistema', `${enSistema.apellido_nombre} (${enSistema.programa_codigo} · ${enSistema.cohorte_nombre})`]);
        const encontro = Object.entries(extraido).some(([k, v]) => k !== 'aviso' && v && (typeof v !== 'object' || Array.isArray(v) ? (Array.isArray(v) ? v.length : true) : true));
        bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span> <span class="leido">${metodo === 'ocr' ? 'leído con OCR (revisá con atención)' : 'leído'}</span></div>
          ${usados.length ? `<ul class="ayuda" style="margin:4px 0 0 18px;padding:0">${usados.map(([k, v]) => `<li>${esc(k)}: <strong>${esc(v)}</strong></li>`).join('')}</ul>`
            : (encontro ? '<div class="ayuda">Encontró datos, pero esos campos ya estaban completos: no se cambiaron.</div>' : '<div class="alerta-campo">No encontró datos del estudiante en este archivo. Completalos a mano o probá con otro documento (ficha, formulario, certificado, nota o acta).</div>')}`);
      } catch (e) {
        bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span></div><div class="alerta-campo">${esc(e.message)}</div>`);
      }
    }
    $('estado-datos').innerHTML = bloques.join('<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">')
      + '<div class="ayuda" style="margin-top:6px">Estos archivos no se guardan: solo se usaron para completar los datos.</div>';
  };
  ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('arrastrando'); }));
  ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.remove('arrastrando'); }));
  zona.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) alRecibir([...ev.dataTransfer.files]); });
  $('arch-datos').addEventListener('change', () => { const f = [...$('arch-datos').files]; $('arch-datos').value = ''; if (f.length) alRecibir(f); });
}

// ---------- Documentos del expediente ----------
function dibujarDocumentos() {
  const finalizado = tramite?.estado === 'generado' && !Object.values(archivos).some((l) => l.length);
  $('t-documentos').innerHTML = (finalizado ? `<div class="aviso aviso-ok">Trámite finalizado (${esc(fechaHora(tramite.generado_en))}). ${tramite.expediente_ruta ? `El expediente quedó guardado: <button type="button" class="btn-link" data-bajar-exp>Descargar expediente (${esc(tramite.expediente_nombre ?? 'PDF')})</button>. ` : ''}Los documentos sueltos se borraron; si necesitás volver a generarlo, subilos de nuevo.</div>` : '')
    + documentosDe(datos()).map((d, n) => {
    if (d.generado) return `<div class="doc-exp"><div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)}</div><div class="ayuda">${esc(d.ayuda)}</div></div>`;
    const lista = archivos[d.clave];
    return `<div class="doc-exp">
      <div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)} ${lista.length ? `<span class="leido">${lista.length} archivo(s)</span>` : (d.opcional && !faltantesTramite(datos(), cantidades()).includes('resolución de mérito equivalente')) ? '<span class="tenue">(solo si corresponde)</span>' : '<span class="alerta-campo" style="display:inline">falta</span>'}</div>
      ${lista.map((a, i) => `<div class="archivo-fila"><span class="nombre-archivo">${esc(a.nombre)}</span>${a.banco ? `<span class="leido">${d.clave === 'merito' ? 'del banco' : 'del banco de CV'}</span>` : a.ruta ? '<span class="tenue"> · guardado</span>' : '<span class="tenue"> · sin guardar</span>'}
        ${d.clave === 'cvs' ? selectorJurado(a, i) : ''}
        ${d.varios && i > 0 ? `<button type="button" class="btn-link" data-subir="${d.clave}:${i}" title="Subir en el orden">↑</button>` : ''}
        <button type="button" class="btn-link peligro" data-quitar="${d.clave}:${i}">Quitar</button></div>`).join('')}
      ${!lista.length || d.varios ? `<label class="zona-archivo zona-chica" data-zona="${d.clave}">
        <input type="file" accept=".pdf,image/*" ${d.varios ? 'multiple' : ''} data-input="${d.clave}">
        <strong>${lista.length ? 'Agregar otro' : 'Arrastrá el archivo acá o hacé clic'}</strong><span class="ayuda">${esc(d.ayuda)}</span></label>` : ''}
      <div class="ayuda" data-estado="${d.clave}"></div>
      ${d.clave === 'cvs' ? '<div class="ayuda">También podés subirlos o usar los guardados al lado de cada jurado (paso 3). Se unen en el orden del jurado y se conservan en el <a href="cvs_jurado.html" target="_blank">banco de CV</a>.</div>' : ''}
    </div>`;
  }).join('');
  mostrarFaltan();
  sugerirCvs();
}

// ---------- CV del jurado: de quién es cada uno y CV ya guardados ----------
function juradoActual() {
  return ROLES_JURADO.map((_, i) => ({ i, rol: $(`j-rol-${i}`).value, titulo: $(`j-tit-${i}`).value.trim(), nombre: $(`j-nom-${i}`).value.trim(), dni: soloDigitos($(`j-dni-${i}`).value) }));
}
function selectorJurado(a, i) {
  const jur = juradoActual().filter((j) => j.nombre || a.jurado === j.i).map((j) => ({ ...j, nombre: j.nombre || `${j.rol} (fila ${j.i + 1})` }));
  return `<select class="sel-chico" data-cvjur="${i}" aria-label="¿De quién es este CV?">
    <option value="">— ¿De quién es? —</option>
    ${jur.map((j) => `<option value="${j.i}" ${a.jurado === j.i ? 'selected' : ''}>${esc(j.nombre)}</option>`).join('')}</select>`;
}
// Asigna el CV al miembro del jurado cuyo apellido aparece en el nombre del archivo, o al primero sin CV
function asignarJurado(a) {
  const jur = juradoActual().filter((j) => j.nombre);
  const usados = new Set(archivos.cvs.filter((x) => x !== a).map((x) => x.jurado));
  const n = normal(a.nombre);
  const porNombre = jur.find((j) => { const ap = normal(j.nombre.split(/[ ,]/)[0]); return ap.length > 2 && n.includes(ap); });
  a.jurado = porNombre?.i ?? jur.find((j) => !usados.has(j.i))?.i ?? null;
}
let esperaCv = null;
// CV guardados en el banco: se buscan por DNI o, si no aparece, por apellido y nombre
let bancoCv = [];
async function sugerirCvs() {
  bancoCv = await cargarBancoCv();
  dibujarCeldasCv();
}
const personaCv = (quien) => (quien === 'director'
  ? { dni: soloDigitos($('t-director-dni').value), nombre: $('t-director').value }
  : { dni: juradoActual()[Number(quien)].dni, nombre: juradoActual()[Number(quien)].nombre });

// Celda "CV" al lado de cada jurado (y del director/a en la Especialización)
function celdaCv(quien, _dni, actual) {
  if (actual) {
    return `<span class="cv-ok" title="${esc(actual.nombre)}">✓ ${esc(actual.banco ? 'del banco' : actual.ruta ? 'guardado' : 'subido')}</span>
      <button type="button" class="btn-link peligro" data-cvquitar="${quien}">Quitar</button>`;
  }
  const { dni, nombre } = personaCv(quien);
  const r = cvDe(bancoCv, dni, nombre); const b = r?.c;
  return `${b ? `<button type="button" class="btn-link" data-cvbanco="${quien}" title="${esc(`${b.persona ?? ''}${b.dni ? ` · DNI ${b.dni}` : ''} · ${b.archivo_nombre ?? ''}`)}">Usar el guardado (${esc(fechaHora(b.creado_en).slice(0, 10))})${r.porNombre ? (r.otroDni ? ' · por nombre (otro DNI)' : ' · por nombre') : ''}</button><br>` : ''}
    <label class="btn-link cv-subir">Subir CV<input type="file" accept=".pdf,image/*" data-cvsubir="${quien}" hidden></label>`;
}
function dibujarCeldasCv() {
  bancoMerito?.dibujar();
  juradoActual().forEach((j) => {
    $(`j-cv-${j.i}`).innerHTML = celdaCv(j.i, j.dni, archivos.cvs.find((a) => a.jurado === j.i));
  });
  const esp = clavesActuales().has('cv_director');
  $('caja-cv-director').hidden = !esp;
  if (esp) $('dir-cv').innerHTML = celdaCv('director', soloDigitos($('t-director-dni').value), archivos.cv_director[0]);
}
function quitarCv(quien) {
  const lista = quien === 'director' ? archivos.cv_director : archivos.cvs;
  const k = quien === 'director' ? 0 : lista.findIndex((a) => a.jurado === Number(quien));
  if (k < 0 || !lista[k]) return;
  const [a] = lista.splice(k, 1);
  if (a.ruta && !a.banco) rutasABorrar.push(a.ruta);
}
function ponerCv(quien, item) {
  quitarCv(quien);
  if (quien === 'director') archivos.cv_director = [item]; else archivos.cvs.push({ ...item, jurado: Number(quien) });
  cambiosSinGuardar = true;
  dibujarDocumentos();
}
document.addEventListener('click', (ev) => {
  const q = ev.target.closest('[data-cvquitar]'); const b = ev.target.closest('[data-cvbanco]');
  if (q) { quitarCv(q.dataset.cvquitar); cambiosSinGuardar = true; dibujarDocumentos(); }
  if (b) {
    const quien = b.dataset.cvbanco;
    const { dni, nombre } = personaCv(quien);
    const c = cvDe(bancoCv, dni, nombre)?.c;
    if (c) ponerCv(quien, { nombre: c.archivo_nombre || 'CV', tipo: c.archivo_tipo, ruta: c.archivo_ruta, banco: c.id });
  }
});
document.addEventListener('change', (ev) => {
  const inp = ev.target.closest('[data-cvsubir]'); if (!inp?.files.length) return;
  const f = inp.files[0];
  ponerCv(inp.dataset.cvsubir, { nombre: f.name, tipo: f.type, file: f });
});
[...ROLES_JURADO.flatMap((_, i) => [`j-nom-${i}`, `j-dni-${i}`]), 't-director-dni', 't-director'].forEach((id) => $(id).addEventListener('input', () => {
  clearTimeout(esperaCv); esperaCv = setTimeout(dibujarDocumentos, 600);
}));

async function recibir(clave, lista) {
  const word = lista.filter((f) => /\.(docx?|odt|rtf)$/i.test(f.name));
  if (word.length) {
    avisar(`“${word.map((f) => f.name).join('”, “')}” es un archivo de Word: para el expediente tiene que ser PDF o imagen. Abrilo en Word y guardalo como PDF. (Para tomar datos sí podés arrastrar un Word .docx en el paso 1.)`);
    lista = lista.filter((f) => !word.includes(f));
    if (!lista.length) return;
  }
  const d = documentosDe(datos()).find((x) => x.clave === clave);
  const nuevos = lista.map((f) => ({ nombre: f.name, tipo: f.type, file: f }));
  if (!d.varios) { for (const a of archivos[clave]) if (a.ruta && !a.banco) rutasABorrar.push(a.ruta); archivos[clave] = nuevos.slice(0, 1); }
  else archivos[clave].push(...nuevos);
  if (clave === 'cvs') nuevos.forEach(asignarJurado);
  cambiosSinGuardar = true;
  dibujarDocumentos();
  const estado = document.querySelector(`[data-estado="${clave}"]`);
  for (const a of nuevos) await leerYProponer(clave, a.file, estado);
}

$('t-documentos').addEventListener('change', (ev) => {
  const sel = ev.target.closest('[data-cvjur]');
  if (sel) { archivos.cvs[Number(sel.dataset.cvjur)].jurado = sel.value === '' ? null : Number(sel.value); cambiosSinGuardar = true; dibujarDocumentos(); return; }
  const inp = ev.target.closest('[data-input]');
  if (inp?.files.length) recibir(inp.dataset.input, [...inp.files]);
});
['dragenter', 'dragover'].forEach((t) => $('t-documentos').addEventListener(t, (ev) => {
  const z = ev.target.closest('[data-zona]'); if (!z) return; ev.preventDefault(); z.classList.add('arrastrando');
}));
['dragleave', 'drop'].forEach((t) => $('t-documentos').addEventListener(t, (ev) => {
  const z = ev.target.closest('[data-zona]'); if (!z) return; ev.preventDefault(); z.classList.remove('arrastrando');
  if (t === 'drop' && ev.dataTransfer.files.length) recibir(z.dataset.zona, [...ev.dataTransfer.files]);
}));
$('t-documentos').addEventListener('click', (ev) => {
  const q = ev.target.closest('[data-quitar]'); const s = ev.target.closest('[data-subir]');
  if (q) {
    const [clave, i] = q.dataset.quitar.split(':');
    const [a] = archivos[clave].splice(Number(i), 1);
    if (a.ruta && !a.banco) rutasABorrar.push(a.ruta);
  } else if (s) {
    const [clave, i] = s.dataset.subir.split(':'); const l = archivos[clave]; const k = Number(i);
    [l[k - 1], l[k]] = [l[k], l[k - 1]];
  } else return;
  cambiosSinGuardar = true;
  dibujarDocumentos();
});

async function contenido(a) {
  if (a.file) return a.file;
  const { data: blob, error } = await sb.storage.from(CARPETA).download(a.ruta);
  if (error) throw new Error(`No se pudo recuperar “${a.nombre}”: ${error.message}`);
  a.file = new File([blob], a.nombre, { type: a.tipo || blob.type });
  return a.file;
}
async function archivosParaUnir() {
  const r = {};
  const orden = (a) => (a.jurado == null ? 99 : a.jurado);
  for (const [k, l] of Object.entries(archivos)) {
    r[k] = [];
    const lista = k === 'cvs' ? [...l].sort((x, y) => orden(x) - orden(y)) : l;
    for (const a of lista) r[k].push(await contenido(a));
  }
  return r;
}

// ---------- Guardar ----------
function nombreSeguro(nombre) {
  return String(nombre).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
}

async function guardarCvsEnBanco(d) {
  const director = { nombre: d.director, titulo: '', dni: d.director_dni };
  for (const a of [...archivos.cvs, ...(clavesActuales().has('cv_director') ? archivos.cv_director.map((x) => ({ ...x, esDirector: true, ref: x })) : [])]) {
    if (a.banco) continue;                      // ya estaba en el banco
    if (!a.ruta) {
      const j = a.esDirector ? director : (d.jurado[a.jurado] ?? {});
      const ruta = `cvs/${j.dni || 'sin-dni'}/${Date.now()}-${nombreSeguro(a.nombre || 'cv')}`;
      const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
      if (error) throw new Error(`No se pudo guardar el CV “${a.nombre}”: ${error.message}`);
      a.ruta = ruta;
    }
    const j = a.esDirector ? director : (d.jurado[a.jurado] ?? {});
    const { data, error } = await sb.from('cvs_jurado').insert({
      persona: j.nombre || a.nombre.replace(/\.[^.]+$/, ''), titulo: j.titulo || null, dni: j.dni || null,
      archivo_ruta: a.ruta, archivo_nombre: a.nombre, archivo_tipo: a.tipo || null, tramite_id: tramiteId, programa_id: d.programa_id,
    }).select('id').single();
    if (error) throw new Error(`No se pudo guardar el CV “${a.nombre}” en el banco: ${error.message}`);
    a.banco = data.id;
    if (a.ref) Object.assign(a.ref, { ruta: a.ruta, banco: data.id });
  }
}

// finalizar = true: el trámite queda "generado" y se BORRAN todos sus documentos guardados
// (el expediente ya se descargó). Mientras es borrador, los documentos se guardan para terminarlo después.
async function guardar(estado, { finalizar = false } = {}) {
  const d = datos();
  const fila = { ...d, estado };
  delete fila.carrera; delete fila.codigo; delete fila.tipo;
  if (finalizar) fila.generado_en = new Date().toISOString();
  if (!tramiteId) {
    const { data, error } = await sb.from('tramites_jurado').insert({ ...fila, archivos: {} }).select('*').single();
    if (error) throw error;
    tramite = data; tramiteId = data.id;
    history.replaceState(null, '', `tramite_jurado.html?id=${tramiteId}`);
  }
  let avisoBorrado = '';
  if (finalizar || estado === 'generado') {
    // Los CV del jurado se conservan en el banco de CV; el resto de lo guardado se borra
    await guardarCvsEnBanco(d);
    olvidarBancoCv();
    await bancoMerito.guardarEnBanco();
    for (const [k, lista] of Object.entries(archivos)) {
      const seConserva = k === 'cvs' || (k === 'cv_director' && clavesActuales().has('cv_director'));
      if (!seConserva) for (const a of lista) if (a.ruta && !a.banco) rutasABorrar.push(a.ruta);
    }
    for (const k of Object.keys(archivos)) archivos[k] = [];
    fila.archivos = {};
  } else {
    for (const [clave, lista] of Object.entries(archivos)) {
      for (const a of lista) {
        if (a.ruta) continue;
        const ruta = `tramite-${tramiteId}/${clave}/${Date.now()}-${nombreSeguro(a.nombre || 'archivo')}`;
        const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
        if (error) throw new Error(`No se pudo guardar “${a.nombre}”: ${error.message}`);
        a.ruta = ruta;
      }
    }
    fila.archivos = Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.map(({ nombre, tipo, ruta, jurado, banco, persona }) => ({ nombre, tipo, ruta, jurado: jurado ?? null, banco: banco ?? null, persona: persona ?? null }))]));
  }
  const { data, error } = await sb.from('tramites_jurado').update(fila).eq('id', tramiteId).select('*').single();
  if (error) throw error;
  tramite = data;
  if (rutasABorrar.length) {
    const { error: e2 } = await sb.storage.from(CARPETA).remove(rutasABorrar.splice(0));
    if (e2) avisoBorrado = ` Atención: no se pudieron borrar algunos documentos guardados (${e2.message}).`;
  }
  cambiosSinGuardar = false;
  mostrarEstado();
  dibujarDocumentos();
  return avisoBorrado;
}

// Guarda el expediente final (el PDF para SUDOCU) en el sistema; reemplaza al anterior si se vuelve a generar
async function guardarExpediente(blob, nombre) {
  const ruta = `expedientes/tramites_jurado-${tramiteId}/${Date.now()}-${nombreSeguro(nombre || 'expediente')}`;
  const { error } = await sb.storage.from(CARPETA).upload(ruta, blob, { contentType: 'application/pdf' });
  if (error) throw new Error(`El expediente se descargó, pero no se pudo guardar en el sistema: ${error.message}. Volvé a generarlo.`);
  const anterior = tramite?.expediente_ruta;
  const { data, error: e2 } = await sb.from('tramites_jurado').update({ expediente_ruta: ruta, expediente_nombre: nombre }).eq('id', tramiteId).select('*').single();
  if (e2) throw e2;
  tramite = data;
  if (anterior && anterior !== ruta) await sb.storage.from(CARPETA).remove([anterior]);
  dibujarDocumentos();
}

async function descargarExpedienteGuardado() {
  const { data: blob, error } = await sb.storage.from(CARPETA).download(tramite.expediente_ruta);
  if (error) throw new Error(`No se pudo descargar el expediente guardado: ${error.message}`);
  descargar(blob, String(tramite.expediente_nombre || 'Expediente').replace(/\.pdf$/i, ''), 'pdf');
}
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-bajar-exp]')) conBoton(ev.target.closest('[data-bajar-exp]'), descargarExpedienteGuardado);
});

function descargar(blob, nombre, ext) {
  const limpio = String(nombre || 'documento').replace(/[\\/:*?"<>|]+/g, ' ').trim();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${limpio}.${ext}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return a.download;
}

async function conBoton(btn, tarea) {
  btn.disabled = true; $('mensajes').innerHTML = '';
  try { await tarea(); } catch (e) { avisar(e.message ?? String(e)); } finally { btn.disabled = false; }
}

$('btn-guardar').addEventListener('click', () => conBoton($('btn-guardar'), async () => {
  const aviso = await guardar(tramite?.estado === 'generado' ? 'generado' : 'borrador');
  if (aviso) avisar(aviso, 'alerta');
  const falta = faltantesTramite(datos(), cantidades());
  avisar(tramite.estado === 'generado' ? 'Cambios guardados.'
    : falta.length ? `Borrador guardado. Falta: ${falta.join(', ')}. Podés terminarlo más tarde desde el listado.` : 'Borrador guardado. Ya está completo: podés generar el expediente.', 'ok');
}));

$('btn-nota').addEventListener('click', () => conBoton($('btn-nota'), async () => {
  const d = datos();
  const blob = await armarNotaDocx(d);
  descargar(blob, `Nota elevación jurado ${String(d.estudiante_nombre ?? '').split(',')[0]}`, 'docx');
}));
$('btn-acta').addEventListener('click', () => conBoton($('btn-acta'), async () => {
  const d = datos();
  const blob = await armarActaPdf(d);
  descargar(blob, `Acta comité académico ${fechaCorta(d.fecha_acta).replaceAll('/', '-')} ${String(d.estudiante_nombre ?? '').split(',')[0]}`, 'pdf');
}));

async function mostrarVista() {
  const blob = await armarExpediente(datos(), await archivosParaUnir(), (paso) => { $('vista-vacia').hidden = false; $('vista').hidden = true; $('vista-vacia').textContent = `Armando: ${paso}…`; });
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista; $('vista').hidden = false; $('vista-vacia').hidden = true;
  return blob;
}
$('btn-previa').addEventListener('click', () => conBoton($('btn-previa'), mostrarVista));

$('form-tj').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const falta = faltantesTramite(datos(), cantidades());
  if (falta.length && !confirm(`Falta completar: ${falta.join(', ')}.\n\nSi te falta algo, usá “Guardar borrador” y terminalo más tarde.\n¿Generar el expediente igual?`)) return;
  conBoton($('btn-generar'), async () => {
    const blob = await mostrarVista();
    const nombre = descargar(blob, datos().nombre_archivo, 'pdf');
    const aviso = await guardar('generado', { finalizar: true });
    await guardarExpediente(blob, nombre);
    avisar(`Expediente generado y descargado: ${nombre}. Trámite finalizado: el expediente quedó guardado en el sistema (lo podés volver a descargar desde el listado) y los documentos sueltos se borraron.${aviso}`, aviso ? 'alerta' : 'ok');
  });
});

// ---------- Abrir un trámite guardado ----------
async function abrir(id) {
  const { data, error } = await sb.from('tramites_jurado').select('*').eq('id', id).single();
  if (error) { avisar('No se encontró el trámite.'); tramiteId = null; return; }
  tramite = data;
  estudianteId = data.estudiante_id;
  const valores = {
    't-programa': data.programa_id, 't-nombre': data.estudiante_nombre, 't-dni': data.estudiante_dni, 't-tratamiento': data.tratamiento ?? 'la maestranda',
    't-cohorte': data.cohorte, 't-titulo': data.titulo_tf, 't-dir-cargo': data.director_cargo ?? 'Director', 't-director': data.director,
    't-codir-cargo': data.codirector_cargo ?? 'Codirector', 't-codirector': data.codirector,
    't-director-dni': data.director_dni, 't-codirector-dni': data.codirector_dni, 't-fecha-acta': data.fecha_acta,
    't-hora-inicio': data.hora_inicio, 't-hora-fin': data.hora_fin, 't-comite': data.comite_academico, 't-resolucion': data.resolucion_comite,
    't-fecha-nota': data.fecha_nota, 't-coord-cargo': data.coordinador_cargo, 't-coordinador': data.coordinador, 't-res-cd': data.resolucion_cd,
    't-fecha-res': data.fecha_resolucion_cd, 't-fecha-defensa': data.fecha_defensa, 't-obs': data.observaciones, 't-archivo': data.nombre_archivo,
  };
  for (const [idCampo, v] of Object.entries(valores)) $(idCampo).value = v ?? '';
  $('t-acta-texto').value = data.acta_texto ?? '';
  $('t-acta-titulo').value = data.acta_titulo ?? '';
  (data.jurado ?? []).slice(0, ROLES_JURADO.length).forEach((j, i) => {
    $(`j-rol-${i}`).value = j.rol ?? ROLES_JURADO[i]; $(`j-tit-${i}`).value = j.titulo ?? ''; $(`j-nom-${i}`).value = j.nombre ?? ''; $(`j-dni-${i}`).value = j.dni ?? '';
    $(`j-mer-${i}`).checked = !!j.merito;
  });
  $('t-director-merito').checked = !!data.director_merito; $('t-codirector-merito').checked = !!data.codirector_merito;
  for (const k of Object.keys(archivos)) archivos[k] = (data.archivos?.[k] ?? []).map((a) => ({ ...a }));
  cambiosSinGuardar = false;
}


// ---------- Resoluciones de mérito equivalente (banco, por DNI) ----------
bancoMerito = crearBancoMerito({
  archivos, rutasABorrar,
  personas: () => [
    ...juradoActual().filter((j) => j.nombre || j.dni).map((j) => ({ quien: String(j.i), nombre: j.nombre, titulo: j.titulo, dni: j.dni, merito: $(`j-mer-${j.i}`).checked, celda: `j-merc-${j.i}` })),
    { quien: 'director', nombre: $('t-director').value.trim(), titulo: '', dni: soloDigitos($('t-director-dni').value), merito: $('t-director-merito').checked, celda: 'dir-merc' },
    { quien: 'codirector', nombre: $('t-codirector').value.trim(), titulo: '', dni: soloDigitos($('t-codirector-dni').value), merito: $('t-codirector-merito').checked, celda: 'codir-merc' },
  ],
  alCambiar: () => { cambiosSinGuardar = true; dibujarDocumentos(); },
  programaId: () => Number($('t-programa').value) || null, tramiteCampo: 'tramite_id', tramiteId: () => tramiteId,
});
let esperaMerito = null;
[...ROLES_JURADO.flatMap((_, i) => [`j-mer-${i}`, `j-dni-${i}`]), 't-director-merito', 't-codirector-merito', 't-director-dni', 't-codirector-dni'].forEach((id) =>
  $(id).addEventListener('input', () => { clearTimeout(esperaMerito); esperaMerito = setTimeout(() => { dibujarDocumentos(); bancoMerito.sugerir(); }, 500); }));

try { await cargarProgramas(); } catch (e) { avisar(e.message); }
if (tramiteId) await abrir(tramiteId);
else { $('t-fecha-nota').value = hoyISO(); }
if (!$('t-archivo').value.trim()) leidos.add('t-archivo');
['t-nombre'].forEach((id) => $(id).addEventListener('input', () => {
  if (!$('t-archivo').value.trim() || leidos.has('t-archivo')) { $('t-archivo').value = nombreArchivoSugerido($('t-nombre').value); leidos.add('t-archivo'); }
}));
aplicarModelo();
mostrarEstado();
bancoMerito.sugerir();

// ---------- Texto del acta editable ----------
function mostrarActaEditada() {
  const editada = Boolean($('t-acta-texto').value.trim());
  $('caja-acta-texto').hidden = !editada && $('caja-acta-texto').dataset.abierta !== '1';
  $('btn-acta-editar').textContent = editada ? 'Texto del acta editado' : 'Editar texto del acta';
  $('acta-estado').innerHTML = editada
    ? '<span class="alerta-campo" style="display:inline">El acta usa el texto editado. Si cambiás datos del trámite (fecha, horario, estudiantes, jurado), revisá el texto o volvé al automático.</span>'
    : '';
}
$('btn-acta-editar').addEventListener('click', () => {
  if (!$('t-acta-texto').value.trim()) $('t-acta-texto').value = textoEditableActaJurado(datos());
  $('caja-acta-texto').dataset.abierta = '1';
  $('caja-acta-texto').hidden = false;
  cambiosSinGuardar = true;
  mostrarActaEditada();
  $('t-acta-texto').focus();
});
$('btn-acta-auto').addEventListener('click', () => {
  if (!confirm('¿Descartar el texto editado y volver al texto automático del acta?')) return;
  $('t-acta-texto').value = '';
  $('caja-acta-texto').dataset.abierta = '0';
  cambiosSinGuardar = true;
  mostrarActaEditada();
});
$('t-acta-texto').addEventListener('input', mostrarActaEditada);
mostrarActaEditada();
