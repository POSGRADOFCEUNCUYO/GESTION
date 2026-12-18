import { sb, exigirSesion, prepararEncabezado, esc } from './comun.js?v=202612181531';
import { cargarBancoCv, olvidarBancoCv, cvDe } from './banco_cv.js?v=202612181531';
import { crearBancoMerito } from './merito_banco.js?v=202612181531';
import { leerTexto, soloDigitos } from './lector.js?v=202612181531';
import { fechaCorta } from './tf_docs.js?v=202612181531';
import {
  DOCUMENTOS_PROYECTO, armarNotaProyectoDocx, armarActaProyectoPdf, armarExpedienteProyecto, faltantesProyecto, nombreArchivoProyecto, textoEditableActaProyecto,
} from './tf_proyecto_docs.js?v=202612181531';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';                 // espacio privado de archivos (solo administradores)
const TABLA = 'tramites_proyecto';

let tramiteId = Number(new URLSearchParams(location.search).get('id')) || null;
let tramite = null;
let programas = [];
let estudianteId = null;
let urlVista = null;
let cambiosSinGuardar = false;
const leidos = new Set();
const archivos = Object.fromEntries(DOCUMENTOS_PROYECTO.filter((d) => !d.generado).map((d) => [d.clave, []]));
const rutasABorrar = [];
let bancoMerito = null;   // resoluciones de mérito equivalente (se crea más abajo)
let actaOrden = [0];                        // 0 = este trámite; otros = id de otros trámites
let otrosTramites = [];                     // trámites de la misma carrera (para sumar al acta)

const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }

const CAMPOS = ['t-acta-titulo', 't-acta-texto', 't-programa', 't-nombre', 't-dni', 't-tratamiento', 't-cohorte', 't-registro', 't-titulo', 't-dir-cargo', 't-director', 't-director-dni',
  't-codir-cargo', 't-codirector', 't-codirector-dni', 't-fecha-acta', 't-hora-inicio', 't-hora-fin', 't-comite', 't-fecha-nota', 't-coord-cargo',
  't-coordinador', 't-res-cd', 't-fecha-res', 't-obs', 't-archivo', 't-director-merito', 't-codirector-merito'];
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

// ---------- Datos ----------
function datos() {
  const p = programas.find((x) => x.id === Number($('t-programa').value));
  const v = (id) => $(id).value.trim() || null;
  return {
    programa_id: p?.id ?? null, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '',
    estudiante_id: estudianteId, estudiante_nombre: v('t-nombre'), estudiante_dni: soloDigitos($('t-dni').value) || null,
    tratamiento: $('t-tratamiento').value, cohorte: v('t-cohorte'), nro_registro: v('t-registro'), titulo_tf: v('t-titulo'),
    director_cargo: $('t-dir-cargo').value, director: v('t-director'), director_dni: soloDigitos($('t-director-dni').value) || null,
    codirector_cargo: $('t-codir-cargo').value, codirector: v('t-codirector'), codirector_dni: soloDigitos($('t-codirector-dni').value) || null,
    director_merito: $('t-director-merito').checked, codirector_merito: $('t-codirector-merito').checked,
    fecha_acta: v('t-fecha-acta'), hora_inicio: v('t-hora-inicio'), hora_fin: v('t-hora-fin'), comite_academico: v('t-comite'),
    fecha_nota: v('t-fecha-nota'), coordinador_cargo: v('t-coord-cargo') ?? 'Coordinador', coordinador: v('t-coordinador'),
    acta_orden: actaOrden, resolucion_cd: v('t-res-cd'), fecha_resolucion_cd: v('t-fecha-res'), observaciones: v('t-obs'),
    nombre_archivo: v('t-archivo') ?? nombreArchivoProyecto($('t-nombre').value),
    acta_texto: $('t-acta-texto').value.trim() ? $('t-acta-texto').value : null,
    acta_titulo: $('t-acta-titulo').value.trim() || null,
  };
}
const cantidades = () => Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.length]));

function mostrarFaltan() {
  const falta = faltantesProyecto(datos(), cantidades());
  $('t-faltan').innerHTML = falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : '<div class="ok-campo">Completo: podés generar el expediente.</div>';
}
function mostrarEstado() {
  if (!tramite) { $('estado-tramite').innerHTML = '<span class="tenue">Trámite nuevo (todavía no guardado)</span>'; return; }
  $('estado-tramite').innerHTML = tramite.estado === 'generado'
    ? `<span class="chip est-activo">Generado</span> <span class="tenue">el ${esc(fechaHora(tramite.generado_en))}</span>`
    : `<span class="chip est-abandono">Borrador</span> <span class="tenue">guardado el ${esc(fechaHora(tramite.actualizado_en))}</span>`;
  $('btn-guardar').textContent = tramite.estado === 'generado' ? 'Guardar cambios' : 'Guardar borrador';
}

// ---------- Carreras (maestrías) ----------
async function cargarProgramas() {
  const { data, error } = await sb.from('programas').select('id, codigo, nombre, tipo, comite_academico, coordinador, coordinador_cargo')
    .eq('tipo', 'maestria').order('nombre');
  if (error) throw error;
  programas = data;
  $('t-programa').insertAdjacentHTML('beforeend', data.map((p) => `<option value="${p.id}">${esc(p.nombre)} (${esc(p.codigo)})</option>`).join(''));
}
function completarDesdeCarrera(forzar = false) {
  const p = programas.find((x) => x.id === Number($('t-programa').value));
  if (!p) return;
  for (const [id, valor] of [['t-comite', p.comite_academico], ['t-coordinador', p.coordinador], ['t-coord-cargo', p.coordinador_cargo]]) {
    if (forzar) { $(id).value = valor ?? ''; leidos.add(id); } else proponer(id, valor);
  }
}
$('t-programa').addEventListener('change', async () => { completarDesdeCarrera(true); await cargarOtrosTramites(); dibujarActa(); mostrarFaltan(); });

// Elige un estudiante del sistema: completa sus datos (y, si corresponde, las notas)
async function elegirEstudiante(r) {
    estudianteId = r.estudiante_id;
    $('t-nombre').value = r.apellido_nombre ?? ''; $('t-dni').value = r.documento ?? ''; $('t-cohorte').value = r.cohorte_nombre ?? '';
    const p = programas.find((x) => x.codigo === r.programa_codigo);
    if (p && !$('t-programa').value) { $('t-programa').value = p.id; completarDesdeCarrera(true); await cargarOtrosTramites(); }
    const { data: tf } = await sb.from('trabajos_finales').select('titulo, director, codirector').eq('estudiante_id', r.estudiante_id).maybeSingle();
    if (tf) { proponer('t-titulo', tf.titulo); proponer('t-director', tf.director); proponer('t-codirector', tf.codirector); }
    $('t-resultados').innerHTML = ''; $('t-buscar').value = '';
    cambiosSinGuardar = true; mostrarFaltan(); dibujarActa();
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

// ---------- Lectura de datos de los archivos ----------
const TITULOS = '(?:Mgter\\.|Mg\\.|Magíster|Dr\\.|Dra\\.|Lic\\.|Esp\\.|Ing\\.|Cr\\.|Cra\\.|Cdor\\.|Cdora\\.|Prof\\.)';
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
  // Nota o acta (uno o varios estudiantes): se toma el del DNI cargado, o el primero
  const reAl = /Maestrand[oa]:\s*(.+?)\s*[–-]\s*DNI\.?:?\s*([\d.]{7,11})\s*(?:N°\s*de\s*Reg\.?\s*(\d+))?\s*,?\s*(?:Cohorte\s*(\d{4}\s*[–-]\s*\d{4}))?\s*Título:\s*[“"«](.+?)[”"»]\s*(Director|Directora):\s*(.+?)\s*D\.?N\.?I\.?:?\s*([\d.]{7,11})\.?\s*(?:(Co[\s-]?Director|Co[\s-]?Directora):\s*(.+?)\s*D\.?N\.?I\.?:?\s*([\d.]{7,12}))?/gi;
  const bloques = [...plano.matchAll(reAl)];
  const dniActual = soloDigitos($('t-dni').value);
  const b = bloques.find((m) => soloDigitos(m[2]) === dniActual) ?? bloques[0];
  if (b) {
    Object.assign(d, { nombre: apellidoPrimero(b[1]), dni: soloDigitos(b[2]), titulo: b[5].trim(), director_cargo: b[6].replace(/^d/, 'D'), director: b[7].trim(), director_dni: soloDigitos(b[8]) });
    if (b[3]) d.nro_registro = b[3];
    if (b[4]) d.cohorte = b[4].replace(/\s/g, '').replace('–', '-');
    if (b[9]) { d.codirector_cargo = /a$/i.test(b[9]) ? 'Codirectora' : 'Codirector'; d.codirector = b[10].trim(); d.codirector_dni = soloDigitos(b[11]); }
    const coh = plano.match(/cohorte\s*(\d{4}\s*[–-]\s*\d{4})/i)?.[1];
    if (!d.cohorte && coh) d.cohorte = coh.replace(/\s/g, '').replace('–', '-');
  }
  // Formulario 2 (nota de presentación): "La que suscribe X, DNI Nº …, Registro de alumno de posgrado Nº …"
  const f2 = plano.match(/(?:El|La) que suscribe\s+(.+?),?\s*D\.?N\.?I\.?\s*N?[º°o]?\.?\s*:?\s*([\d.]{7,11}).{0,60}?Registro de alumn[oa] de posgrado\s*N?[º°o]?\.?\s*:?\s*([\d.]+)/i);
  if (f2) { d.nombre ??= apellidoPrimero(f2[1].trim()); d.dni ??= soloDigitos(f2[2]); d.nro_registro ??= soloDigitos(f2[3]); }
  // Formulario 2: tema propuesto (renglones entre el título y "DIRECTOR DE …")
  const iTema = idx(/^TEMA DE TRABAJO FINAL/);
  const iTemaFin = idx(/^\*?DIRECTOR DE/, iTema + 1);
  if (iTema >= 0 && iTemaFin > iTema + 1) d.titulo ??= lineas.slice(iTema + 1, iTemaFin).join(' ').replace(/\s+/g, ' ').trim();
  // Certificado de Guaraní / ficha
  const nom = texto.match(/Apellido y Nombre:\s*([^\n]+)/i)?.[1]?.trim();
  if (nom && !d.nombre && /\p{L}{3}/u.test(nom)) d.nombre = nombreFormal(nom);
  const doc = texto.match(/Documento:?\s*(?:\(tipo y N[ºo°]\))?\s*(?:DNI)?\s*:?\s*([\d.]{7,11})/i)?.[1];
  if (doc) d.dni ??= soloDigitos(doc);
  // Formulario 3: autor, director, codirector y título tentativo
  const iAl = idx(/DATOS DEL (MAESTRANDO|AUTOR)/);
  const nomF = iAl >= 0 ? valorTras(iAl + 1, 'Apellido y Nombres') : null;
  if (nomF && !d.nombre) d.nombre = nombreFormal(nomF);
  const iDir = idx(/^\*?DIRECTOR DE (TRABAJO FINAL|TFM)/);
  if (iDir >= 0) d.director ??= valorTras(iDir + 1, 'Apellido y Nombres');
  const iCo = idx(/^CODIRECTOR/);
  const co = iCo >= 0 ? valorTras(iCo + 1, 'Apellido y Nombres') : null;
  if (co && /\p{L}{3}/u.test(co)) d.codirector ??= co;
  const iTit = idx(/TITULO TENTATIVO/);
  const iFin = idx(/^(SOLICITO|PROYECTO DE)/, iTit + 1);
  if (iTit >= 0 && iFin > iTit + 1) d.titulo ??= lineas.slice(iTit + 1, iFin).join(' ').replace(/\s+/g, ' ').trim();
  // Ficha de Trabajo Final
  const tema = plano.match(/Denominaci[oó]n del tema de investigaci[oó]n:\s*(.+?)\s*[ÁA]rea desde la que/i)?.[1]?.trim();
  if (tema) d.titulo ??= tema.replace(/\.$/, '');
  const dirF = texto.match(/Director de TFM propuesto[^:]*:\s*([^\n]+)/i)?.[1]?.trim();
  if (dirF && /\p{L}{3}/u.test(dirF)) d.director ??= dirF;
  if (d.titulo && d.titulo === d.titulo.toUpperCase()) d.titulo = d.titulo.charAt(0) + d.titulo.slice(1).toLowerCase();
  d.carrera = buscarCarrera(texto);
  return d;
}

function aplicar(d) {
  const usados = [];
  if (d.carrera && !$('t-programa').value) { $('t-programa').value = d.carrera.id; completarDesdeCarrera(true); cargarOtrosTramites().then(dibujarActa); usados.push(['Carrera', d.carrera.codigo]); }
  const pares = [['t-nombre', 'Estudiante', d.nombre], ['t-dni', 'DNI', d.dni], ['t-cohorte', 'Cohorte', d.cohorte], ['t-registro', 'N° de Reg.', d.nro_registro],
    ['t-titulo', 'Título', d.titulo], ['t-director', 'Director/a', d.director], ['t-director-dni', 'DNI director/a', d.director_dni],
    ['t-codirector', 'Co-director/a', d.codirector], ['t-codirector-dni', 'DNI co-director/a', d.codirector_dni]];
  for (const [id, etq, v] of pares) if (proponer(id, v)) usados.push([etq, v]);
  if (d.director_cargo && leidos.has('t-director')) $('t-dir-cargo').value = d.director_cargo;
  if (d.codirector_cargo && leidos.has('t-codirector')) $('t-codir-cargo').value = d.codirector_cargo;
  if (usados.length) { cambiosSinGuardar = true; mostrarFaltan(); dibujarActa(); sugerirCvs(); }
  return usados;
}

async function leerYProponer(clave, archivo, estado) {
  if (!['formulario1', 'formulario2', 'formulario3', 'certificado'].includes(clave)) return;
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

// Archivos solo para tomar datos (NO se guardan)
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

// ---------- Estudiantes del acta ----------
async function cargarOtrosTramites() {
  const prog = Number($('t-programa').value);
  if (!prog) { otrosTramites = []; return; }
  const { data } = await sb.from(TABLA).select('id, estado, estudiante_nombre, estudiante_dni, nro_registro, tratamiento, cohorte, titulo_tf, director, director_cargo, director_dni, codirector, codirector_cargo, codirector_dni, fecha_acta, hora_inicio, hora_fin')
    .eq('programa_id', prog).order('actualizado_en', { ascending: false });
  otrosTramites = (data ?? []).filter((x) => x.id !== tramiteId);
}
function estudiantesActa() {
  const yo = datos();
  return actaOrden.map((k) => (k === 0 ? yo : otrosTramites.find((x) => x.id === k))).filter(Boolean);
}
function dibujarActa() {
  const yo = datos();
  $('t-acta-lista').innerHTML = actaOrden.map((k, i) => {
    const e = k === 0 ? yo : otrosTramites.find((x) => x.id === k);
    const nombre = e ? (e.estudiante_nombre || 'Sin nombre') : `Trámite N.º ${k} (no encontrado)`;
    return `<li data-i="${i}"><span class="miembro">${esc(nombre)}${k === 0 ? ' <span class="tenue">(este trámite)</span>' : ''}</span>
      <span class="acciones-miembro">${i > 0 ? '<button type="button" class="btn-link" data-acta="subir">↑</button>' : ''}
      ${k !== 0 ? '<button type="button" class="btn-link peligro" data-acta="quitar">Quitar</button>' : ''}</span></li>`;
  }).join('');
  $('t-acta-otro').innerHTML = '<option value="">— Sumar otro trámite de la misma carrera —</option>'
    + otrosTramites.filter((x) => !actaOrden.includes(x.id)).map((x) => `<option value="${x.id}">${esc(x.estudiante_nombre || `N.º ${x.id}`)}${x.fecha_acta ? ` · acta ${fechaCorta(x.fecha_acta)}` : ''}</option>`).join('');
}
$('t-acta-lista').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-acta]'); if (!b) return;
  const i = Number(b.closest('[data-i]').dataset.i);
  if (b.dataset.acta === 'subir') [actaOrden[i - 1], actaOrden[i]] = [actaOrden[i], actaOrden[i - 1]];
  else actaOrden.splice(i, 1);
  cambiosSinGuardar = true; dibujarActa();
});
$('btn-acta-sumar').addEventListener('click', () => {
  const id = Number($('t-acta-otro').value); if (!id) return;
  actaOrden.push(id);
  const o = otrosTramites.find((x) => x.id === id);
  // Misma reunión: si falta, se toman fecha y horario del otro trámite
  proponer('t-fecha-acta', o?.fecha_acta); proponer('t-hora-inicio', o?.hora_inicio); proponer('t-hora-fin', o?.hora_fin);
  cambiosSinGuardar = true; dibujarActa();
});

// ---------- CV del director/a y co-director/a ----------
let esperaCv = null;
let bancoCv = [];
async function sugerirCvs() {
  bancoCv = await cargarBancoCv();
  dibujarCeldasCv();
}
const personaCv = (clave) => (clave === 'cv_director'
  ? { dni: soloDigitos($('t-director-dni').value), nombre: $('t-director').value }
  : { dni: soloDigitos($('t-codirector-dni').value), nombre: $('t-codirector').value });
function celdaCv(clave, dni) {
  const actual = archivos[clave][0];
  if (actual) {
    return `<span class="cv-ok" title="${esc(actual.nombre)}">✓ ${esc(actual.banco ? 'del banco' : actual.ruta ? 'guardado' : 'subido')}</span>
      <button type="button" class="btn-link peligro" data-cvquitar="${clave}">Quitar</button>`;
  }
  const r = cvDe(bancoCv, personaCv(clave).dni, personaCv(clave).nombre); const b = r?.c;
  return `${b ? `<button type="button" class="btn-link" data-cvbanco="${clave}" title="${esc(`${b.persona ?? ''}${b.dni ? ` · DNI ${b.dni}` : ''} · ${b.archivo_nombre ?? ''}`)}">Usar el guardado (${esc(fechaHora(b.creado_en).slice(0, 10))})${r.porNombre ? (r.otroDni ? ' · por nombre (otro DNI)' : ' · por nombre') : ''}</button><br>` : ''}
    <label class="btn-link cv-subir">Subir CV<input type="file" accept=".pdf,image/*" data-cvsubir="${clave}" hidden></label>`;
}
function dibujarCeldasCv() {
  bancoMerito?.dibujar();
  $('cv-director').innerHTML = celdaCv('cv_director', soloDigitos($('t-director-dni').value));
  $('cv-codirector').innerHTML = celdaCv('cv_codirector', soloDigitos($('t-codirector-dni').value));
}
function quitarArchivo(clave, i = 0) {
  const [a] = archivos[clave].splice(i, 1);
  if (a?.ruta && !a.banco) rutasABorrar.push(a.ruta);
}
document.addEventListener('click', (ev) => {
  const q = ev.target.closest('[data-cvquitar]'); const b = ev.target.closest('[data-cvbanco]');
  if (q) { quitarArchivo(q.dataset.cvquitar); cambiosSinGuardar = true; dibujarDocumentos(); }
  if (b) {
    const clave = b.dataset.cvbanco;
    const c = cvDe(bancoCv, personaCv(clave).dni, personaCv(clave).nombre)?.c;
    if (c) { quitarArchivo(clave); archivos[clave] = [{ nombre: c.archivo_nombre || 'CV', tipo: c.archivo_tipo, ruta: c.archivo_ruta, banco: c.id }]; cambiosSinGuardar = true; dibujarDocumentos(); }
  }
});
document.addEventListener('change', (ev) => {
  const inp = ev.target.closest('[data-cvsubir]'); if (!inp?.files.length) return;
  const f = inp.files[0];
  quitarArchivo(inp.dataset.cvsubir);
  archivos[inp.dataset.cvsubir] = [{ nombre: f.name, tipo: f.type, file: f }];
  cambiosSinGuardar = true; dibujarDocumentos();
});
['t-director-dni', 't-codirector-dni', 't-director', 't-codirector'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(esperaCv); esperaCv = setTimeout(sugerirCvs, 500); }));
['t-nombre', 't-codirector'].forEach((id) => $(id).addEventListener('input', () => { dibujarActa(); }));

// ---------- Documentos del expediente ----------
function dibujarDocumentos() {
  const finalizado = tramite?.estado === 'generado' && !Object.values(archivos).some((l) => l.length);
  $('t-documentos').innerHTML = (finalizado ? `<div class="aviso aviso-ok">Trámite finalizado (${esc(fechaHora(tramite.generado_en))}). ${tramite.expediente_ruta ? `El expediente quedó guardado: <button type="button" class="btn-link" data-bajar-exp>Descargar expediente (${esc(tramite.expediente_nombre ?? 'PDF')})</button>. ` : ''}Los documentos sueltos se borraron; si necesitás volver a generarlo, subilos de nuevo.</div>` : '')
    + DOCUMENTOS_PROYECTO.map((d, n) => {
      if (d.generado) return `<div class="doc-exp"><div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)}</div><div class="ayuda">${esc(d.ayuda)}</div></div>`;
      const lista = archivos[d.clave];
      const conMerito = $('t-director-merito').checked || ($('t-codirector').value.trim() && $('t-codirector-merito').checked);
      const falta = !lista.length && (d.clave === 'merito' ? conMerito : !(d.opcional && !$('t-codirector').value.trim()));
      return `<div class="doc-exp">
        <div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)} ${lista.length ? `<span class="leido">${lista.length} archivo(s)</span>` : falta ? '<span class="alerta-campo" style="display:inline">falta</span>' : '<span class="tenue">(no corresponde)</span>'}</div>
        ${lista.map((a, i) => `<div class="archivo-fila"><span class="nombre-archivo">${esc(a.nombre)}</span>${a.banco ? `<span class="leido">${d.clave === 'merito' ? 'del banco' : 'del banco de CV'}</span>` : a.ruta ? '<span class="tenue"> · guardado</span>' : '<span class="tenue"> · sin guardar</span>'}
          ${d.varios && i > 0 ? `<button type="button" class="btn-link" data-subir="${d.clave}:${i}" title="Subir en el orden">↑</button>` : ''}
          <button type="button" class="btn-link peligro" data-quitar="${d.clave}:${i}">Quitar</button></div>`).join('')}
        ${!lista.length || d.varios ? `<label class="zona-archivo zona-chica" data-zona="${d.clave}">
          <input type="file" accept=".pdf,image/*" ${d.varios ? 'multiple' : ''} data-input="${d.clave}">
          <strong>${lista.length ? 'Agregar otro' : 'Arrastrá el archivo acá o hacé clic'}</strong><span class="ayuda">${esc(d.ayuda)}</span></label>` : ''}
        <div class="ayuda" data-estado="${d.clave}"></div>
      </div>`;
    }).join('');
  mostrarFaltan();
  dibujarCeldasCv();
}

async function recibir(clave, lista) {
  const word = lista.filter((f) => /\.(docx?|odt|rtf)$/i.test(f.name));
  if (word.length) {
    avisar(`“${word.map((f) => f.name).join('”, “')}” es un archivo de Word: para el expediente tiene que ser PDF o imagen. Abrilo en Word y guardalo como PDF. (Para tomar datos sí podés arrastrar un Word .docx en el paso 1.)`);
    lista = lista.filter((f) => !word.includes(f));
    if (!lista.length) return;
  }
  const d = DOCUMENTOS_PROYECTO.find((x) => x.clave === clave);
  const nuevos = lista.map((f) => ({ nombre: f.name, tipo: f.type, file: f }));
  if (!d.varios) { while (archivos[clave].length) quitarArchivo(clave); archivos[clave] = nuevos.slice(0, 1); }
  else archivos[clave].push(...nuevos);
  cambiosSinGuardar = true;
  dibujarDocumentos();
  const estado = document.querySelector(`[data-estado="${clave}"]`);
  for (const a of nuevos) await leerYProponer(clave, a.file, estado);
}
$('t-documentos').addEventListener('change', (ev) => {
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
  if (q) { const [clave, i] = q.dataset.quitar.split(':'); quitarArchivo(clave, Number(i)); }
  else if (s) { const [clave, i] = s.dataset.subir.split(':'); const l = archivos[clave]; const k = Number(i); [l[k - 1], l[k]] = [l[k], l[k - 1]]; }
  else return;
  cambiosSinGuardar = true;
  dibujarDocumentos();
});
$('t-codirector').addEventListener('input', () => dibujarDocumentos());

async function contenido(a) {
  if (a.file) return a.file;
  const { data: blob, error } = await sb.storage.from(CARPETA).download(a.ruta);
  if (error) throw new Error(`No se pudo recuperar “${a.nombre}”: ${error.message}`);
  a.file = new File([blob], a.nombre, { type: a.tipo || blob.type });
  return a.file;
}
async function archivosParaUnir() {
  const r = {};
  for (const [k, l] of Object.entries(archivos)) { r[k] = []; for (const a of l) r[k].push(await contenido(a)); }
  return r;
}

// ---------- Guardar ----------
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

async function guardarCvsEnBanco(d) {
  const personas = { cv_director: { nombre: d.director, dni: d.director_dni }, cv_codirector: { nombre: d.codirector, dni: d.codirector_dni } };
  for (const [clave, persona] of Object.entries(personas)) {
    for (const a of archivos[clave]) {
      if (a.banco) continue;
      if (!a.ruta) {
        const ruta = `cvs/${persona.dni || 'sin-dni'}/${Date.now()}-${nombreSeguro(a.nombre || 'cv')}`;
        const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
        if (error) throw new Error(`No se pudo guardar el CV “${a.nombre}”: ${error.message}`);
        a.ruta = ruta;
      }
      const tit = String(persona.nombre ?? '').match(new RegExp(`^(${TITULOS})\\s*`));
      const { data, error } = await sb.from('cvs_jurado').insert({
        persona: (persona.nombre || a.nombre.replace(/\.[^.]+$/, '')).replace(tit?.[0] ?? '', ''), titulo: tit?.[1] ?? null, dni: persona.dni || null,
        archivo_ruta: a.ruta, archivo_nombre: a.nombre, archivo_tipo: a.tipo || null, tramite_proyecto_id: tramiteId, programa_id: d.programa_id,
      }).select('id').single();
      if (error) throw new Error(`No se pudo guardar el CV “${a.nombre}” en el banco: ${error.message}`);
      a.banco = data.id;
    }
  }
}

async function guardar(estado, { finalizar = false } = {}) {
  const d = datos();
  const fila = { ...d, estado };
  delete fila.carrera; delete fila.codigo; delete fila.tipo;
  if (finalizar) fila.generado_en = new Date().toISOString();
  if (!tramiteId) {
    const { data, error } = await sb.from(TABLA).insert({ ...fila, archivos: {} }).select('*').single();
    if (error) throw error;
    tramite = data; tramiteId = data.id;
    history.replaceState(null, '', `tramite_proyecto.html?id=${tramiteId}`);
  }
  let aviso = '';
  if (estado === 'generado') {
    // Los CV pasan al banco; el resto de lo guardado se borra
    await guardarCvsEnBanco(d);
    olvidarBancoCv();
    await bancoMerito.guardarEnBanco();
    for (const [k, lista] of Object.entries(archivos)) if (!k.startsWith('cv_')) for (const a of lista) if (a.ruta && !a.banco) rutasABorrar.push(a.ruta);
    for (const k of Object.keys(archivos)) archivos[k] = [];
    fila.archivos = {};
  } else {
    for (const [clave, lista] of Object.entries(archivos)) {
      for (const a of lista) {
        if (a.ruta) continue;
        const ruta = `proyecto-${tramiteId}/${clave}/${Date.now()}-${nombreSeguro(a.nombre || 'archivo')}`;
        const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
        if (error) throw new Error(`No se pudo guardar “${a.nombre}”: ${error.message}`);
        a.ruta = ruta;
      }
    }
    fila.archivos = Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.map(({ nombre, tipo, ruta, banco, persona }) => ({ nombre, tipo, ruta, banco: banco ?? null, persona: persona ?? null }))]));
  }
  const { data, error } = await sb.from(TABLA).update(fila).eq('id', tramiteId).select('*').single();
  if (error) throw error;
  tramite = data;
  if (rutasABorrar.length) {
    const { error: e2 } = await sb.storage.from(CARPETA).remove(rutasABorrar.splice(0));
    if (e2) aviso = ` Atención: no se pudieron borrar algunos documentos guardados (${e2.message}).`;
  }
  cambiosSinGuardar = false;
  mostrarEstado();
  dibujarDocumentos();
  return aviso;
}

// Guarda el expediente final (el PDF para SUDOCU) en el sistema; reemplaza al anterior si se vuelve a generar
async function guardarExpediente(blob, nombre) {
  const ruta = `expedientes/tramites_proyecto-${tramiteId}/${Date.now()}-${nombreSeguro(nombre || 'expediente')}`;
  const { error } = await sb.storage.from(CARPETA).upload(ruta, blob, { contentType: 'application/pdf' });
  if (error) throw new Error(`El expediente se descargó, pero no se pudo guardar en el sistema: ${error.message}. Volvé a generarlo.`);
  const anterior = tramite?.expediente_ruta;
  const { data, error: e2 } = await sb.from('tramites_proyecto').update({ expediente_ruta: ruta, expediente_nombre: nombre }).eq('id', tramiteId).select('*').single();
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
const apellido = () => String($('t-nombre').value).split(',')[0].trim();

$('btn-guardar').addEventListener('click', () => conBoton($('btn-guardar'), async () => {
  const aviso = await guardar(tramite?.estado === 'generado' ? 'generado' : 'borrador');
  const falta = faltantesProyecto(datos(), cantidades());
  avisar(tramite.estado === 'generado' ? `Cambios guardados.${aviso}`
    : falta.length ? `Borrador guardado. Falta: ${falta.join(', ')}. Podés terminarlo más tarde desde el listado.${aviso}` : `Borrador guardado. Ya está completo: podés generar el expediente.${aviso}`, aviso ? 'alerta' : 'ok');
}));
$('btn-nota').addEventListener('click', () => conBoton($('btn-nota'), async () => {
  descargar(await armarNotaProyectoDocx(datos()), `Nota proyecto y director ${apellido()}`, 'docx');
}));
$('btn-acta').addEventListener('click', () => conBoton($('btn-acta'), async () => {
  const d = datos();
  descargar(await armarActaProyectoPdf(d, estudiantesActa()), `Acta comité académico ${fechaCorta(d.fecha_acta).replaceAll('/', '-')} proyectos`, 'pdf');
}));

async function mostrarVista() {
  const blob = await armarExpedienteProyecto(datos(), estudiantesActa(), await archivosParaUnir(),
    (paso) => { $('vista-vacia').hidden = false; $('vista').hidden = true; $('vista-vacia').textContent = `Armando: ${paso}…`; });
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista; $('vista').hidden = false; $('vista-vacia').hidden = true;
  return blob;
}
$('btn-previa').addEventListener('click', () => conBoton($('btn-previa'), mostrarVista));

$('form-tp').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const falta = faltantesProyecto(datos(), cantidades());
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
  const { data, error } = await sb.from(TABLA).select('*').eq('id', id).single();
  if (error) { avisar('No se encontró el trámite.'); tramiteId = null; return; }
  tramite = data;
  estudianteId = data.estudiante_id;
  const valores = {
    't-programa': data.programa_id, 't-nombre': data.estudiante_nombre, 't-dni': data.estudiante_dni, 't-tratamiento': data.tratamiento ?? 'la maestranda',
    't-cohorte': data.cohorte, 't-registro': data.nro_registro, 't-titulo': data.titulo_tf, 't-dir-cargo': data.director_cargo ?? 'Director',
    't-director': data.director, 't-director-dni': data.director_dni, 't-codir-cargo': data.codirector_cargo ?? 'Codirector', 't-codirector': data.codirector,
    't-codirector-dni': data.codirector_dni, 't-fecha-acta': data.fecha_acta, 't-hora-inicio': data.hora_inicio, 't-hora-fin': data.hora_fin,
    't-comite': data.comite_academico, 't-fecha-nota': data.fecha_nota, 't-coord-cargo': data.coordinador_cargo, 't-coordinador': data.coordinador,
    't-res-cd': data.resolucion_cd, 't-fecha-res': data.fecha_resolucion_cd, 't-obs': data.observaciones, 't-archivo': data.nombre_archivo,
  };
  for (const [idCampo, v] of Object.entries(valores)) $(idCampo).value = v ?? '';
  $('t-director-merito').checked = !!data.director_merito; $('t-codirector-merito').checked = !!data.codirector_merito;
  $('t-acta-texto').value = data.acta_texto ?? '';
  $('t-acta-titulo').value = data.acta_titulo ?? '';
  actaOrden = Array.isArray(data.acta_orden) && data.acta_orden.length ? data.acta_orden : [0];
  for (const k of Object.keys(archivos)) archivos[k] = (data.archivos?.[k] ?? []).map((a) => ({ ...a }));
  cambiosSinGuardar = false;
}


// ---------- Resoluciones de mérito equivalente (banco, por DNI) ----------
bancoMerito = crearBancoMerito({
  archivos, rutasABorrar,
  personas: () => [
    { quien: 'director', nombre: $('t-director').value.trim(), titulo: '', dni: soloDigitos($('t-director-dni').value), merito: $('t-director-merito').checked, celda: 'dir-merc' },
    { quien: 'codirector', nombre: $('t-codirector').value.trim(), titulo: '', dni: soloDigitos($('t-codirector-dni').value), merito: $('t-codirector-merito').checked, celda: 'codir-merc' },
  ],
  alCambiar: () => { cambiosSinGuardar = true; dibujarDocumentos(); },
  programaId: () => Number($('t-programa').value) || null, tramiteCampo: 'tramite_proyecto_id', tramiteId: () => tramiteId,
});
let esperaMerito = null;
['t-director-merito', 't-codirector-merito', 't-director-dni', 't-codirector-dni'].forEach((id) =>
  $(id).addEventListener('input', () => { clearTimeout(esperaMerito); esperaMerito = setTimeout(() => { dibujarDocumentos(); bancoMerito.sugerir(); }, 500); }));

try { await cargarProgramas(); } catch (e) { avisar(e.message); }
if (tramiteId) await abrir(tramiteId);
else $('t-fecha-nota').value = hoyISO();
await cargarOtrosTramites();
if (!$('t-archivo').value.trim()) leidos.add('t-archivo');
$('t-nombre').addEventListener('input', () => {
  if (!$('t-archivo').value.trim() || leidos.has('t-archivo')) { $('t-archivo').value = nombreArchivoProyecto($('t-nombre').value); leidos.add('t-archivo'); }
});
dibujarActa();
dibujarDocumentos();
sugerirCvs();
bancoMerito.sugerir();
mostrarEstado();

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
  if (!$('t-acta-texto').value.trim()) $('t-acta-texto').value = textoEditableActaProyecto(datos(), estudiantesActa());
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
