import { sb, exigirSesion, prepararEncabezado, esc } from './comun.js?v=202611302254';
import { leerTexto, soloDigitos } from './lector.js?v=202611302254';
import {
  ROLES_JURADO, DOCUMENTOS, armarNotaDocx, armarActaPdf, armarExpediente, faltantesTramite, nombreArchivoSugerido, fechaCorta,
} from './tf_docs.js?v=202611302254';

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
const archivos = Object.fromEntries(DOCUMENTOS.filter((d) => !d.generado).map((d) => [d.clave, []]));
const rutasABorrar = [];

const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }

// ---------- Jurado (5 renglones) ----------
$('t-jurado').innerHTML = ROLES_JURADO.map((rol, i) => `<tr>
  <td><select id="j-rol-${i}">${['Titular', 'Titular externo', 'Suplente', 'Suplente externo'].map((r) => `<option ${r === rol ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
  <td><input type="text" id="j-tit-${i}" maxlength="15" placeholder="Mgter."></td>
  <td><input type="text" id="j-nom-${i}" maxlength="120" placeholder="Apellido, Nombre"></td>
  <td><input type="text" id="j-dni-${i}" maxlength="15" placeholder="DNI"></td></tr>`).join('');

const CAMPOS = ['t-programa', 't-nombre', 't-dni', 't-tratamiento', 't-cohorte', 't-titulo', 't-dir-cargo', 't-director', 't-codir-cargo',
  't-codirector', 't-fecha-acta', 't-hora-inicio', 't-hora-fin', 't-comite', 't-resolucion', 't-fecha-nota', 't-coord-cargo', 't-coordinador',
  't-res-cd', 't-fecha-res', 't-fecha-defensa', 't-obs', 't-archivo',
  ...ROLES_JURADO.flatMap((_, i) => [`j-rol-${i}`, `j-tit-${i}`, `j-nom-${i}`, `j-dni-${i}`])];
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
    programa_id: p?.id ?? null, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '',
    estudiante_id: estudianteId, estudiante_nombre: v('t-nombre'), estudiante_dni: soloDigitos($('t-dni').value) || null,
    tratamiento: $('t-tratamiento').value, cohorte: v('t-cohorte'), titulo_tf: v('t-titulo'),
    director_cargo: $('t-dir-cargo').value, director: v('t-director'), codirector_cargo: $('t-codir-cargo').value, codirector: v('t-codirector'),
    fecha_acta: v('t-fecha-acta'), hora_inicio: v('t-hora-inicio'), hora_fin: v('t-hora-fin'), comite_academico: v('t-comite'),
    resolucion_comite: v('t-resolucion'), fecha_nota: v('t-fecha-nota'), coordinador_cargo: v('t-coord-cargo') ?? 'Coordinador',
    coordinador: v('t-coordinador'),
    jurado: ROLES_JURADO.map((_, i) => ({
      rol: $(`j-rol-${i}`).value, titulo: $(`j-tit-${i}`).value.trim(), nombre: $(`j-nom-${i}`).value.trim(), dni: soloDigitos($(`j-dni-${i}`).value),
    })),
    resolucion_cd: v('t-res-cd'), fecha_resolucion_cd: v('t-fecha-res'), fecha_defensa: v('t-fecha-defensa'), observaciones: v('t-obs'),
    nombre_archivo: v('t-archivo') ?? nombreArchivoSugerido($('t-nombre').value),
  };
}
const cantidades = () => Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.length]));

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
    .eq('tipo', 'maestria').order('nombre');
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
$('t-programa').addEventListener('change', () => completarDesdeCarrera(true));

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
      const r = data[Number(b.dataset.i)];
      estudianteId = r.estudiante_id;
      $('t-nombre').value = r.apellido_nombre ?? ''; $('t-dni').value = r.documento ?? ''; $('t-cohorte').value = (r.cohorte_nombre ?? '').replace('-', '/');
      const p = programas.find((x) => x.codigo === r.programa_codigo);
      if (p && !$('t-programa').value) { $('t-programa').value = p.id; completarDesdeCarrera(true); }
      const { data: tf } = await sb.from('trabajos_finales').select('titulo, director, codirector').eq('estudiante_id', r.estudiante_id).maybeSingle();
      if (tf) { proponer('t-titulo', tf.titulo); proponer('t-director', tf.director); proponer('t-codirector', tf.codirector); }
      $('t-resultados').innerHTML = ''; $('t-buscar').value = '';
      cambiosSinGuardar = true; mostrarFaltan();
    };
  }, 250);
});

// ---------- Lectura de certificado (Guaraní) y formulario 4 ----------
// "GUZMÁN, MARÍA LAURA" → "GUZMÁN, María Laura"
function nombreFormal(s) {
  const [ap, ...resto] = String(s).split(',');
  const nom = resto.join(',').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return nom ? `${ap.trim().toUpperCase()}, ${nom}` : ap.trim();
}
function buscarCarrera(texto) {
  const t = normal(texto);
  const p = programas.filter((x) => t.includes(normal(x.nombre)) || new RegExp(`\\b${normal(x.codigo)}\\b`).test(t));
  return p.length === 1 ? p[0] : null;
}
function leerCertificado(texto) {
  const nombre = texto.match(/Apellido y Nombre:\s*([^\n]+)/i)?.[1]?.trim();
  const dni = texto.match(/Documento:\s*(?:DNI)?\s*([\d.]{7,11})/i)?.[1];
  return { nombre: nombre ? nombreFormal(nombre) : null, dni: dni ? soloDigitos(dni) : null, carrera: buscarCarrera(texto) };
}
function leerFormulario4(texto) {
  const lineas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const idx = (re, desde = 0) => lineas.findIndex((l, i) => i >= desde && re.test(normal(l)));
  const valorTras = (i, etiqueta) => {
    if (i < 0) return null;
    for (let k = i; k < Math.min(i + 4, lineas.length); k++) {
      const m = lineas[k].match(new RegExp(`${etiqueta}\\s*:?\\s*(.+)$`, 'i'));
      if (m && m[1].trim().length > 2) return m[1].trim().replace(/\.$/, '');
    }
    return null;
  };
  const iDir = idx(/^\*?DIRECTOR DE (TRABAJO FINAL|TFM)/);
  const director = iDir >= 0 ? valorTras(iDir + 1, 'Apellido y Nombres') : null;
  const iCo = idx(/^CODIRECTOR/);
  let codirector = iCo >= 0 ? valorTras(iCo + 1, 'Apellido y Nombres') : null;
  if (codirector && !/\p{L}{3}/u.test(codirector)) codirector = null;    // "-" = no tiene
  const iTit = idx(/TITULO TENTATIVO/);
  const iFin = idx(/^SOLICITO/, iTit + 1);
  let titulo = iTit >= 0 && iFin > iTit ? lineas.slice(iTit + 1, iFin).join(' ').replace(/\s+/g, ' ').trim() : null;
  if (titulo && titulo === titulo.toUpperCase()) titulo = titulo.charAt(0) + titulo.slice(1).toLowerCase();
  const iAl = idx(/DATOS DEL MAESTRANDO/);
  const nombre = iAl >= 0 ? valorTras(iAl + 1, 'Apellido y Nombres') : null;
  const dni = texto.match(/Documento[^\d\n]*\n?[^\d\n]*([\d.]{7,11})/i)?.[1];
  return { director, codirector, titulo, nombre: nombre ? nombreFormal(nombre) : null, dni: dni ? soloDigitos(dni) : null, carrera: buscarCarrera(texto) };
}

async function leerYProponer(clave, archivo, estado) {
  if (!['certificado', 'formulario'].includes(clave)) return;
  try {
    const { texto } = await leerTexto(archivo, (m) => { estado.textContent = m; });
    const d = clave === 'certificado' ? leerCertificado(texto) : leerFormulario4(texto);
    const usados = [];
    if (d.carrera && !$('t-programa').value) { $('t-programa').value = d.carrera.id; completarDesdeCarrera(true); usados.push(`carrera ${d.carrera.codigo}`); }
    if (proponer('t-nombre', d.nombre)) usados.push('estudiante');
    if (proponer('t-dni', d.dni)) usados.push('DNI');
    if (proponer('t-titulo', d.titulo)) usados.push('título');
    if (proponer('t-director', d.director)) usados.push('director/a (agregale el título: Mgter., Dr.…)');
    if (proponer('t-codirector', d.codirector)) usados.push('co-director/a');
    estado.textContent = usados.length ? `Leído: se completó ${usados.join(', ')}. Revisalo.` : 'Leído: no había datos vacíos para completar.';
  } catch (e) {
    estado.textContent = `No se pudo leer (${e.message}). El archivo igual se adjunta.`;
  }
}

// ---------- Documentos del expediente ----------
function dibujarDocumentos() {
  $('t-documentos').innerHTML = DOCUMENTOS.map((d, n) => {
    if (d.generado) return `<div class="doc-exp"><div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)}</div><div class="ayuda">${esc(d.ayuda)}</div></div>`;
    const lista = archivos[d.clave];
    return `<div class="doc-exp">
      <div class="doc-exp-tit">${n + 1}. ${esc(d.titulo)} ${lista.length ? `<span class="leido">${lista.length} archivo(s)</span>` : '<span class="alerta-campo" style="display:inline">falta</span>'}</div>
      ${lista.map((a, i) => `<div class="archivo-fila"><span class="nombre-archivo">${esc(a.nombre)}</span>${a.ruta ? '<span class="tenue"> · guardado</span>' : '<span class="tenue"> · sin guardar</span>'}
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
  const d = DOCUMENTOS.find((x) => x.clave === clave);
  const nuevos = lista.map((f) => ({ nombre: f.name, tipo: f.type, file: f }));
  if (!d.varios) { for (const a of archivos[clave]) if (a.ruta) rutasABorrar.push(a.ruta); archivos[clave] = nuevos.slice(0, 1); }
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
  if (q) {
    const [clave, i] = q.dataset.quitar.split(':');
    const [a] = archivos[clave].splice(Number(i), 1);
    if (a.ruta) rutasABorrar.push(a.ruta);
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
  for (const [k, l] of Object.entries(archivos)) { r[k] = []; for (const a of l) r[k].push(await contenido(a)); }
  return r;
}

// ---------- Guardar ----------
function nombreSeguro(nombre) {
  return String(nombre).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
}

async function guardar(estado) {
  const d = datos();
  const fila = { ...d, estado };
  delete fila.carrera; delete fila.codigo;
  if (estado === 'generado') fila.generado_en = new Date().toISOString();
  if (!tramiteId) {
    const { data, error } = await sb.from('tramites_jurado').insert(fila).select('*').single();
    if (error) throw error;
    tramite = data; tramiteId = data.id;
    history.replaceState(null, '', `tramite_jurado.html?id=${tramiteId}`);
  }
  // Subir archivos nuevos
  for (const [clave, lista] of Object.entries(archivos)) {
    for (const a of lista) {
      if (a.ruta) continue;
      const ruta = `tramite-${tramiteId}/${clave}/${Date.now()}-${nombreSeguro(a.nombre || 'archivo')}`;
      const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
      if (error) throw new Error(`No se pudo guardar “${a.nombre}”: ${error.message}`);
      a.ruta = ruta;
    }
  }
  fila.archivos = Object.fromEntries(Object.entries(archivos).map(([k, l]) => [k, l.map(({ nombre, tipo, ruta }) => ({ nombre, tipo, ruta }))]));
  const { data, error } = await sb.from('tramites_jurado').update(fila).eq('id', tramiteId).select('*').single();
  if (error) throw error;
  tramite = data;
  if (rutasABorrar.length) { await sb.storage.from(CARPETA).remove(rutasABorrar.splice(0)); }
  cambiosSinGuardar = false;
  mostrarEstado();
  dibujarDocumentos();
  return tramite;
}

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
  await guardar(tramite?.estado === 'generado' ? 'generado' : 'borrador');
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
    await guardar('generado');
    const nombre = descargar(blob, datos().nombre_archivo, 'pdf');
    avisar(`Expediente generado y registrado: ${nombre}`, 'ok');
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
    't-codir-cargo': data.codirector_cargo ?? 'Codirector', 't-codirector': data.codirector, 't-fecha-acta': data.fecha_acta,
    't-hora-inicio': data.hora_inicio, 't-hora-fin': data.hora_fin, 't-comite': data.comite_academico, 't-resolucion': data.resolucion_comite,
    't-fecha-nota': data.fecha_nota, 't-coord-cargo': data.coordinador_cargo, 't-coordinador': data.coordinador, 't-res-cd': data.resolucion_cd,
    't-fecha-res': data.fecha_resolucion_cd, 't-fecha-defensa': data.fecha_defensa, 't-obs': data.observaciones, 't-archivo': data.nombre_archivo,
  };
  for (const [idCampo, v] of Object.entries(valores)) $(idCampo).value = v ?? '';
  (data.jurado ?? []).slice(0, ROLES_JURADO.length).forEach((j, i) => {
    $(`j-rol-${i}`).value = j.rol ?? ROLES_JURADO[i]; $(`j-tit-${i}`).value = j.titulo ?? ''; $(`j-nom-${i}`).value = j.nombre ?? ''; $(`j-dni-${i}`).value = j.dni ?? '';
  });
  for (const k of Object.keys(archivos)) archivos[k] = (data.archivos?.[k] ?? []).map((a) => ({ ...a }));
  cambiosSinGuardar = false;
}

try { await cargarProgramas(); } catch (e) { avisar(e.message); }
if (tramiteId) await abrir(tramiteId);
else { $('t-fecha-nota').value = hoyISO(); }
if (!$('t-archivo').value.trim()) leidos.add('t-archivo');
['t-nombre'].forEach((id) => $(id).addEventListener('input', () => {
  if (!$('t-archivo').value.trim() || leidos.has('t-archivo')) { $('t-archivo').value = nombreArchivoSugerido($('t-nombre').value); leidos.add('t-archivo'); }
}));
dibujarDocumentos();
mostrarEstado();
