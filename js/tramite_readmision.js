import { sb, exigirSesion, prepararEncabezado, esc } from './comun.js?v=202612111854';
import { leerTexto, soloDigitos, datosDni } from './lector.js?v=202612111854';
import { fechaCorta } from './tf_docs.js?v=202612111854';
import {
  DOCUMENTOS_READMISION, armarNotaReadmisionDocx, armarActaReadmisionPdf, armarExpedienteReadmision, faltantesReadmision, nombreArchivoReadmision, registroDe, textoEditableActaReadmision,
} from './tf_readmision_docs.js?v=202612111854';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';                 // espacio privado de archivos (solo administradores)
const TABLA = 'tramites_readmision';

let tramiteId = Number(new URLSearchParams(location.search).get('id')) || null;
let tramite = null;
let programas = [];
let estudianteId = null;
let urlVista = null;
let cambiosSinGuardar = false;
const leidos = new Set();
const archivos = Object.fromEntries(DOCUMENTOS_READMISION.filter((d) => !d.generado).map((d) => [d.clave, []]));
const rutasABorrar = [];
let actaOrden = [0];                        // 0 = este trámite; otros = id de otros trámites
let otrosTramites = [];                     // trámites de la misma carrera (para sumar al acta)

const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }

const CAMPOS = ['t-acta-titulo', 't-acta-texto', 't-programa', 't-nombre', 't-dni', 't-tratamiento', 't-cohorte', 't-registro', 't-fecha-acta', 't-hora-inicio', 't-hora-fin', 't-comite', 't-fecha-nota', 't-coord-cargo',
  't-coordinador', 't-res-cd', 't-fecha-res', 't-obs', 't-archivo'];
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
    programa_id: p?.id ?? null, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '', tipo: p?.tipo ?? null,
    estudiante_id: estudianteId, estudiante_nombre: v('t-nombre'), estudiante_dni: soloDigitos($('t-dni').value) || null,
    tratamiento: $('t-tratamiento').value, cohorte: v('t-cohorte'), nro_registro: v('t-registro'),
    fecha_acta: v('t-fecha-acta'), hora_inicio: v('t-hora-inicio'), hora_fin: v('t-hora-fin'), comite_academico: v('t-comite'),
    fecha_nota: v('t-fecha-nota'), coordinador_cargo: v('t-coord-cargo') ?? 'Coordinador', coordinador: v('t-coordinador'),
    acta_orden: actaOrden, resolucion: v('t-res-cd'), fecha_resolucion: v('t-fecha-res'), observaciones: v('t-obs'),
    nombre_archivo: v('t-archivo') ?? nombreArchivoReadmision($('t-nombre').value),
    acta_texto: $('t-acta-texto').value.trim() ? $('t-acta-texto').value : null,
    acta_titulo: $('t-acta-titulo').value.trim() || null,
  };
}
const cantidades = () => Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.length]));

function mostrarFaltan() {
  const falta = faltantesReadmision(datos(), cantidades());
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
    .in('tipo', ['maestria', 'especializacion']).order('nombre');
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
const TITULOS_NO_USADO = '(?:Mgter\\.|Mg\\.|Magíster|Dr\\.|Dra\\.|Lic\\.|Esp\\.|Ing\\.|Cr\\.|Cra\\.|Cdor\\.|Cdora\\.|Prof\\.)';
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
  // Nota o acta (uno o varios estudiantes): se toma el del DNI cargado, o el primero
  const reAl = /Estudiante\s*:\s*(.+?)\s+(?:DNI\s*:?\s*([\d.]{7,11})\s*)?Cohorte\s*:\s*(\d{4}\s*[–-]\s*\d{4})(?:\s*Registro\s*:\s*([\d.]+))?(?:\s*DNI\s*:?\s*([\d.]{7,11}))?/gi;
  const bloques = [...plano.matchAll(reAl)];
  const dniActual = soloDigitos($('t-dni').value);
  const apActual = normal(String($('t-nombre').value).split(',')[0]).trim();
  let b = bloques.find((m) => soloDigitos(m[2] ?? m[5]) === dniActual)
    ?? bloques.find((m) => apActual.length > 2 && normal(m[1]).includes(apActual));
  if (!b && bloques.length === 1) b = bloques[0];
  // Acta con varios estudiantes y todavía no se sabe cuál: no se adivina
  if (!b && bloques.length > 1) d.aviso = `El acta tiene ${bloques.length} estudiantes (${bloques.map((m) => m[1].trim()).join('; ')}). Cargá primero el DNI del estudiante de este trámite y volvé a arrastrar el acta.`;
  if (b) {
    d.nombre = apellidoPrimero(b[1].trim());
    d.dni = soloDigitos(b[2] ?? b[5]) || undefined;
    d.cohorte = b[3].replace(/\s/g, '').replace('–', '-');
    if (b[4] && soloDigitos(b[4]) !== d.dni) d.nro_registro = b[4];
  }
  // Nota del estudiante: "…readmisión al Posgrado …, cohorte 2022-2023"
  const coh = plano.match(/cohorte\s*(\d{4}\s*[–-]\s*\d{4})/i)?.[1];
  if (coh) d.cohorte ??= coh.replace(/\s/g, '').replace('–', '-');
  // Nota del estudiante: el nombre está en la firma, después del saludo final
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const iSaludo = lineas.findIndex((l) => /atentamente|cordialmente|Sin otro particular/i.test(l));
  const firma = iSaludo >= 0 ? lineas.slice(iSaludo + 1).find((l) => /^[\p{L}' ]{6,60}$/u.test(l) && l.split(' ').length >= 2 && l.split(' ').length <= 6) : null;
  if (firma && /readmisi[oó]n/i.test(texto)) d.firma = apellidoPrimero(firma);
  // Certificado / historia académica de Guaraní, DNI
  const nom = texto.match(/Apellido y Nombre:?\s*([^\n]+)/i)?.[1]?.replace(/\s+TIPO Y N.*$/i, '').trim();
  if (nom && /\p{L}{3}/u.test(nom)) d.nombre ??= nombreFormal(nom);
  const doc = texto.match(/(?:Documento|IDENTIFICACI[OÓ]N):?\s*(?:DNI)?\s*:?\s*([\d.]{7,11})/i)?.[1];
  if (doc) d.dni ??= soloDigitos(doc);
  // DNI (frente o dorso)
  if (/Surname|IDARG|REP[UÚ]BLICA ARGENTINA|Registro Nacional de las Personas|<</i.test(texto)) {
    const dni = datosDni(texto);
    d.nombre ??= dni.nombre; d.dni ??= dni.dni;
  }
  d.carrera = buscarCarrera(texto);
  return d;
}

function aplicar(d) {
  const usados = [];
  if (d.carrera && !$('t-programa').value) { $('t-programa').value = d.carrera.id; completarDesdeCarrera(true); cargarOtrosTramites().then(dibujarActa); usados.push(['Carrera', d.carrera.codigo]); }
  const pares = [['t-nombre', 'Estudiante', d.nombre ?? d.firma], ['t-dni', 'DNI', d.dni], ['t-cohorte', 'Cohorte', d.cohorte], ['t-registro', 'N° de registro', d.nro_registro]];
  for (const [id, etq, v] of pares) if (proponer(id, v)) usados.push([etq, v]);
  if (usados.length) { cambiosSinGuardar = true; mostrarFaltan(); dibujarActa(); }
  if (d.aviso) usados.push(['Atención', d.aviso]);
  return usados;
}

async function leerYProponer(clave, archivo, estado) {
  if (!['nota_estudiante', 'certificado'].includes(clave)) return;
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
  const { data } = await sb.from(TABLA).select('id, estado, estudiante_nombre, estudiante_dni, nro_registro, tratamiento, cohorte, fecha_acta, hora_inicio, hora_fin')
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

// ---------- Documentos del expediente ----------
function dibujarDocumentos() {
  const finalizado = tramite?.estado === 'generado' && !Object.values(archivos).some((l) => l.length);
  $('t-documentos').innerHTML = (finalizado ? `<div class="aviso aviso-ok">Trámite finalizado (${esc(fechaHora(tramite.generado_en))}). ${tramite.expediente_ruta ? `El expediente quedó guardado: <button type="button" class="btn-link" data-bajar-exp>Descargar expediente (${esc(tramite.expediente_nombre ?? 'PDF')})</button>. ` : ''}Los documentos sueltos se borraron; si necesitás volver a generarlo, subilos de nuevo.</div>` : '')
    + DOCUMENTOS_READMISION.map((d, n) => {
      if (d.generado) return `<div class="doc-exp"><div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)}</div><div class="ayuda">${esc(d.ayuda)}</div></div>`;
      const lista = archivos[d.clave];
      const falta = !lista.length;
      return `<div class="doc-exp">
        <div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)} ${lista.length ? `<span class="leido">${lista.length} archivo(s)</span>` : falta ? '<span class="alerta-campo" style="display:inline">falta</span>' : '<span class="tenue">(no corresponde)</span>'}</div>
        ${lista.map((a, i) => `<div class="archivo-fila"><span class="nombre-archivo">${esc(a.nombre)}</span>${a.banco ? '<span class="leido">del banco de CV</span>' : a.ruta ? '<span class="tenue"> · guardado</span>' : '<span class="tenue"> · sin guardar</span>'}
          ${d.varios && i > 0 ? `<button type="button" class="btn-link" data-subir="${d.clave}:${i}" title="Subir en el orden">↑</button>` : ''}
          <button type="button" class="btn-link peligro" data-quitar="${d.clave}:${i}">Quitar</button></div>`).join('')}
        ${!lista.length || d.varios ? `<label class="zona-archivo zona-chica" data-zona="${d.clave}">
          <input type="file" accept=".pdf,image/*" ${d.varios ? 'multiple' : ''} data-input="${d.clave}">
          <strong>${lista.length ? 'Agregar otro' : 'Arrastrá el archivo acá o hacé clic'}</strong><span class="ayuda">${esc(d.ayuda)}</span></label>` : ''}
        <div class="ayuda" data-estado="${d.clave}"></div>
      </div>`;
    }).join('');
  mostrarFaltan();
}

async function recibir(clave, lista) {
  const word = lista.filter((f) => /\.(docx?|odt|rtf)$/i.test(f.name));
  if (word.length) {
    avisar(`“${word.map((f) => f.name).join('”, “')}” es un archivo de Word: para el expediente tiene que ser PDF o imagen. Abrilo en Word y guardalo como PDF. (Para tomar datos sí podés arrastrar un Word .docx en el paso 1.)`);
    lista = lista.filter((f) => !word.includes(f));
    if (!lista.length) return;
  }
  const d = DOCUMENTOS_READMISION.find((x) => x.clave === clave);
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

async function guardar(estado, { finalizar = false } = {}) {
  const d = datos();
  const fila = { ...d, estado };
  delete fila.carrera; delete fila.codigo; delete fila.tipo;
  if (finalizar) fila.generado_en = new Date().toISOString();
  if (!tramiteId) {
    const { data, error } = await sb.from(TABLA).insert({ ...fila, archivos: {} }).select('*').single();
    if (error) throw error;
    tramite = data; tramiteId = data.id;
    history.replaceState(null, '', `tramite_readmision.html?id=${tramiteId}`);
  }
  let aviso = '';
  if (estado === 'generado') {
    // Al finalizar se borran todos los documentos guardados
    for (const lista of Object.values(archivos)) for (const a of lista) if (a.ruta) rutasABorrar.push(a.ruta);
    for (const k of Object.keys(archivos)) archivos[k] = [];
    fila.archivos = {};
  } else {
    for (const [clave, lista] of Object.entries(archivos)) {
      for (const a of lista) {
        if (a.ruta) continue;
        const ruta = `readmision-${tramiteId}/${clave}/${Date.now()}-${nombreSeguro(a.nombre || 'archivo')}`;
        const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
        if (error) throw new Error(`No se pudo guardar “${a.nombre}”: ${error.message}`);
        a.ruta = ruta;
      }
    }
    fila.archivos = Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.map(({ nombre, tipo, ruta, banco }) => ({ nombre, tipo, ruta, banco: banco ?? null }))]));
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
  const ruta = `expedientes/tramites_readmision-${tramiteId}/${Date.now()}-${nombreSeguro(nombre || 'expediente')}`;
  const { error } = await sb.storage.from(CARPETA).upload(ruta, blob, { contentType: 'application/pdf' });
  if (error) throw new Error(`El expediente se descargó, pero no se pudo guardar en el sistema: ${error.message}. Volvé a generarlo.`);
  const anterior = tramite?.expediente_ruta;
  const { data, error: e2 } = await sb.from('tramites_readmision').update({ expediente_ruta: ruta, expediente_nombre: nombre }).eq('id', tramiteId).select('*').single();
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
  const falta = faltantesReadmision(datos(), cantidades());
  avisar(tramite.estado === 'generado' ? `Cambios guardados.${aviso}`
    : falta.length ? `Borrador guardado. Falta: ${falta.join(', ')}. Podés terminarlo más tarde desde el listado.${aviso}` : `Borrador guardado. Ya está completo: podés generar el expediente.${aviso}`, aviso ? 'alerta' : 'ok');
}));
$('btn-nota').addEventListener('click', () => conBoton($('btn-nota'), async () => {
  descargar(await armarNotaReadmisionDocx(datos()), `Nota readmisión ${apellido()}`, 'docx');
}));
$('btn-acta').addEventListener('click', () => conBoton($('btn-acta'), async () => {
  const d = datos();
  descargar(await armarActaReadmisionPdf(d, estudiantesActa()), `Acta comité académico ${fechaCorta(d.fecha_acta).replaceAll('/', '-')} readmisión`, 'pdf');
}));

async function mostrarVista() {
  const blob = await armarExpedienteReadmision(datos(), estudiantesActa(), await archivosParaUnir(),
    (paso) => { $('vista-vacia').hidden = false; $('vista').hidden = true; $('vista-vacia').textContent = `Armando: ${paso}…`; });
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista; $('vista').hidden = false; $('vista-vacia').hidden = true;
  return blob;
}
$('btn-previa').addEventListener('click', () => conBoton($('btn-previa'), mostrarVista));

$('form-tr').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const falta = faltantesReadmision(datos(), cantidades());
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
    't-programa': data.programa_id, 't-nombre': data.estudiante_nombre, 't-dni': data.estudiante_dni, 't-tratamiento': data.tratamiento ?? 'la estudiante',
    't-cohorte': data.cohorte, 't-registro': data.nro_registro, 't-fecha-acta': data.fecha_acta, 't-hora-inicio': data.hora_inicio, 't-hora-fin': data.hora_fin,
    't-comite': data.comite_academico, 't-fecha-nota': data.fecha_nota, 't-coord-cargo': data.coordinador_cargo, 't-coordinador': data.coordinador,
    't-res-cd': data.resolucion, 't-fecha-res': data.fecha_resolucion, 't-obs': data.observaciones, 't-archivo': data.nombre_archivo,
  };
  for (const [idCampo, v] of Object.entries(valores)) $(idCampo).value = v ?? '';
  $('t-acta-texto').value = data.acta_texto ?? '';
  $('t-acta-titulo').value = data.acta_titulo ?? '';
  actaOrden = Array.isArray(data.acta_orden) && data.acta_orden.length ? data.acta_orden : [0];
  for (const k of Object.keys(archivos)) archivos[k] = (data.archivos?.[k] ?? []).map((a) => ({ ...a }));
  cambiosSinGuardar = false;
}

try { await cargarProgramas(); } catch (e) { avisar(e.message); }
if (tramiteId) await abrir(tramiteId);
else $('t-fecha-nota').value = hoyISO();
await cargarOtrosTramites();
if (!$('t-archivo').value.trim()) leidos.add('t-archivo');
$('t-nombre').addEventListener('input', () => {
  if (!$('t-archivo').value.trim() || leidos.has('t-archivo')) { $('t-archivo').value = nombreArchivoReadmision($('t-nombre').value); leidos.add('t-archivo'); }
});
dibujarActa();
dibujarDocumentos();
mostrarRegistro();
mostrarEstado();

// Desde 2020 el N° de registro es el DNI: se muestra como sugerencia
function mostrarRegistro() {
  const auto = registroDe({ ...datos(), nro_registro: null });
  $('t-registro').placeholder = auto ? `${auto} (DNI)` : 'N° de registro';
  $('ayuda-registro').textContent = auto ? '(desde 2020 es el DNI: si lo dejás vacío, se usa el DNI)' : '(desde 2020 es el DNI)';
}
['t-cohorte', 't-dni'].forEach((id) => $(id).addEventListener('input', mostrarRegistro));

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
  if (!$('t-acta-texto').value.trim()) $('t-acta-texto').value = textoEditableActaReadmision(datos(), estudiantesActa());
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
