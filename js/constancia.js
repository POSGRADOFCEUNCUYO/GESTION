import { sb, exigirSesion, prepararEncabezado, esc, numero } from './comun.js?v=202612100124';
import { leerTexto, soloDigitos, datosDni } from './lector.js?v=202612100124';
import {
  TIPOS_CONSTANCIA, MARCA_TABLA, textoConstancia, armarConstanciaPdf, armarConstanciaDocx, nombreArchivoConstancia, faltantesConstancia,
} from './constancia_docs.js?v=202612100124';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';
const TABLA = 'constancias';

let constanciaId = Number(new URLSearchParams(location.search).get('id')) || null;
let constancia = null;
let programas = [];
let estudianteId = null;
let materias = [];               // [{nombre, horas, nota, titulo}]
let urlVista = null;
let cambiosSinGuardar = false;
const leidos = new Set();

const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }

const CAMPOS = ['c-tipo', 'c-programa', 'c-nombre', 'c-dni', 'c-tratamiento', 'c-cohorte', 'c-examen-fecha', 'c-examen-detalle', 'c-horas', 'c-fecha', 'c-coord-cargo', 'c-coordinador', 'c-texto', 'c-obs'];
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
  const p = programas.find((x) => x.id === Number($('c-programa').value));
  const v = (id) => $(id).value.trim() || null;
  return {
    tipo: $('c-tipo').value, programa_id: p?.id ?? null, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '', acreditacion: p?.acreditacion ?? '',
    estudiante_id: estudianteId, estudiante_nombre: v('c-nombre'), estudiante_dni: soloDigitos($('c-dni').value) || null,
    tratamiento: v('c-tratamiento'), cohorte: v('c-cohorte'), fecha_emision: v('c-fecha'),
    examen_fecha: v('c-examen-fecha'), examen_detalle: v('c-examen-detalle'), con_horas: $('c-horas').checked,
    materias: materias.filter((m) => m.nombre?.trim()), texto: $('c-texto').value.trim() ? $('c-texto').value : null,
    coordinador: v('c-coordinador'), coordinador_cargo: v('c-coord-cargo') ?? 'Coordinador', observaciones: v('c-obs'),
  };
}
function mostrarFaltan() {
  const falta = faltantesConstancia(datos());
  $('c-faltan').innerHTML = falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : '<div class="ok-campo">Completo: podés emitir la constancia.</div>';
}
function mostrarEstado() {
  if (!constancia) { $('estado-tramite').innerHTML = '<span class="tenue">Constancia nueva (todavía no guardada)</span>'; return; }
  $('estado-tramite').innerHTML = constancia.estado === 'emitida'
    ? `<span class="chip est-activo">Emitida</span> <span class="tenue">el ${esc(fechaHora(constancia.emitida_en))}</span>${constancia.archivo_ruta ? ' · <button type="button" class="btn-link" id="btn-bajar-guardada">Descargar la emitida</button>' : ''}`
    : `<span class="chip est-abandono">Borrador</span> <span class="tenue">guardado el ${esc(fechaHora(constancia.actualizado_en))}</span>`;
  $('btn-bajar-guardada')?.addEventListener('click', () => conBoton($('btn-bajar-guardada'), async () => {
    const { data: blob, error } = await sb.storage.from(CARPETA).download(constancia.archivo_ruta);
    if (error) throw new Error(`No se pudo descargar: ${error.message}`);
    descargar(blob, String(constancia.archivo_nombre || 'Constancia').replace(/\.pdf$/i, ''), 'pdf');
  }));
}

// ---------- Tipo y carrera ----------
function aplicarTipo() {
  const t = $('c-tipo').value;
  $('caja-examen').hidden = t !== 'examen';
  $('caja-calif').hidden = t !== 'calificaciones';
  $('tit-emision').textContent = t === 'regular' ? '3. Emisión y firma' : '4. Emisión y firma';
  mostrarFaltan();
}
$('c-tipo').addEventListener('change', async () => { aplicarTipo(); if ($('c-tipo').value === 'calificaciones' && !materias.length) await cargarNotas(); });

async function cargarProgramas() {
  const { data, error } = await sb.from('programas').select('id, codigo, nombre, tipo, coordinador, coordinador_cargo, acreditacion')
    .in('tipo', ['maestria', 'especializacion', 'doctorado']).order('nombre');
  if (error) throw error;
  programas = data;
  $('c-programa').insertAdjacentHTML('beforeend', data.map((p) => `<option value="${p.id}">${esc(p.nombre)} (${esc(p.codigo)})</option>`).join(''));
}
function completarDesdeCarrera(forzar = false) {
  const p = programas.find((x) => x.id === Number($('c-programa').value));
  $('c-acreditacion').innerHTML = !p ? '' : p.acreditacion
    ? `Acreditación que sale en la constancia: <strong>${esc(p.acreditacion)}</strong> (se cambia en la carrera).`
    : '<span class="alerta-campo" style="display:inline">Esta carrera no tiene cargada la acreditación CONEAU. Cargala en la carrera (Editar) o escribila en el texto de la constancia.</span>';
  if (!p) return;
  for (const [id, valor] of [['c-coordinador', p.coordinador], ['c-coord-cargo', p.coordinador_cargo]]) {
    if (forzar) { $(id).value = valor ?? ''; leidos.add(id); } else proponer(id, valor);
  }
}
$('c-programa').addEventListener('change', async () => { completarDesdeCarrera(true); if ($('c-tipo').value === 'calificaciones') await cargarNotas(); mostrarFaltan(); });

// ---------- Calificaciones: tabla editable ----------
function dibujarMaterias() {
  $('c-materias').innerHTML = materias.map((m, i) => `<tr data-i="${i}" class="${m.titulo ? 'fila-titulo' : ''}">
    <td><input type="text" data-campo="nombre" value="${esc(m.nombre ?? '')}" maxlength="200" ${m.titulo ? 'style="font-weight:600"' : ''}></td>
    <td><input type="text" data-campo="horas" value="${esc(m.horas ?? '')}" maxlength="5"></td>
    <td>${m.titulo ? '<span class="tenue">—</span>' : `<input type="text" data-campo="nota" value="${esc(m.nota ?? '')}" maxlength="30" placeholder="sin nota">`}</td>
    <td style="white-space:nowrap">${i > 0 ? '<button type="button" class="btn-link" data-acc="subir" title="Subir">↑</button>' : ''}
      <button type="button" class="btn-link peligro" data-acc="quitar">Quitar</button></td></tr>`).join('')
    || '<tr><td colspan="4" class="tenue">Sin asignaturas. Elegí el estudiante en el sistema o agregá renglones.</td></tr>';
  mostrarFaltan();
}
$('c-materias').addEventListener('input', (ev) => {
  const inp = ev.target.closest('[data-campo]'); if (!inp) return;
  materias[Number(inp.closest('[data-i]').dataset.i)][inp.dataset.campo] = inp.value;
  cambiosSinGuardar = true; mostrarFaltan();
});
$('c-materias').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-acc]'); if (!b) return;
  const i = Number(b.closest('[data-i]').dataset.i);
  if (b.dataset.acc === 'quitar') materias.splice(i, 1); else [materias[i - 1], materias[i]] = [materias[i], materias[i - 1]];
  cambiosSinGuardar = true; dibujarMaterias();
});
$('btn-renglon').addEventListener('click', () => { materias.push({ nombre: '', horas: '', nota: '' }); dibujarMaterias(); });
$('btn-titulo').addEventListener('click', () => { materias.push({ nombre: 'Módulo ', horas: '', titulo: true }); dibujarMaterias(); });
$('btn-notas').addEventListener('click', async () => {
  if (materias.length && !confirm('¿Reemplazar la tabla por las notas del sistema? Se pierden los cambios hechos a mano en la tabla.')) return;
  await cargarNotas(true);
});

// "8 (ocho)" → 8
const notaNumerica = (t) => { const m = String(t ?? '').trim().match(/^(\d{1,2})(\s*\(.*\))?$/); const n = m ? Number(m[1]) : null; return n != null && n <= 10 ? n : null; };

// Notas del sistema: inscripción vigente del estudiante en la carrera elegida
async function cargarNotas(forzar = false) {
  if (!estudianteId) { if (forzar) avisar('Elegí primero el estudiante con “Buscar estudiante en el sistema”.', 'alerta'); return; }
  const p = programas.find((x) => x.id === Number($('c-programa').value));
  const { data: ins } = await sb.from('v_resumen_inscripcion').select('inscripcion_id, programa_codigo, cohorte_nombre, es_vigente')
    .eq('estudiante_id', estudianteId).eq('es_vigente', true);
  const insc = (ins ?? []).find((x) => !p || x.programa_codigo === p.codigo);
  if (!insc) { avisar('El estudiante no tiene una inscripción vigente en esa carrera: cargá las asignaturas a mano.', 'alerta'); return; }
  const { data: filas, error } = await sb.from('v_estado_obligaciones').select('*').eq('inscripcion_id', insc.inscripcion_id);
  if (error) { avisar(error.message); return; }
  const nota = (x) => {
    const n = notaNumerica(x.calificacion_texto) ?? (x.via === 'cambio_plan' ? notaNumerica(x.calificacion_equivalencia) : null);
    if (n != null) return String(n);
    return x.estado === 'aprobado' && x.calificacion_texto ? x.calificacion_texto : '';
  };
  const orden = (a, b) => a.orden - b.orden || String(a.codigo).localeCompare(String(b.codigo));
  const visibles = filas.filter((x) => x.estado !== 'no_aplica').sort(orden);
  const lista = [];
  for (const m of visibles.filter((x) => !x.padre_id)) {
    const hijos = visibles.filter((h) => h.padre_id === m.obligacion_id);
    if (hijos.length) {
      lista.push({ nombre: m.nombre, horas: m.horas ?? '', titulo: true });
      hijos.forEach((h) => lista.push({ nombre: h.nombre, horas: h.horas ?? '', nota: nota(h) }));
    } else if (m.es_calificable) lista.push({ nombre: m.nombre, horas: m.horas ?? '', nota: nota(m) });
  }
  materias = lista;
  dibujarMaterias();
  const conNota = lista.filter((m) => !m.titulo && m.nota).length;
  $('c-notas-estado').innerHTML = `<div class="aviso aviso-ok" style="margin:8px 0">Se cargaron las notas del sistema (${esc(insc.programa_codigo)} · ${esc(insc.cohorte_nombre)}): ${numero(conNota)} con nota de ${numero(lista.filter((m) => !m.titulo).length)} asignaturas. Revisalas antes de emitir.</div>`;
  cambiosSinGuardar = true;
}

// Elige un estudiante del sistema: completa sus datos (y, si corresponde, las notas)
async function elegirEstudiante(r) {
    estudianteId = r.estudiante_id;
    $('c-nombre').value = r.apellido_nombre ?? ''; $('c-dni').value = r.documento ?? ''; $('c-cohorte').value = (r.cohorte_nombre ?? '').replace('-', '/');
    const p = programas.find((x) => x.codigo === r.programa_codigo);
    if (p) { $('c-programa').value = p.id; completarDesdeCarrera(true); }
    $('c-resultados').innerHTML = ''; $('c-buscar').value = '';
    if ($('c-tipo').value === 'calificaciones') await cargarNotas();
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

// Si se escribe a mano el DNI de un estudiante que está en el sistema, se lo elige solo (y se cargan sus notas)
$('c-dni').addEventListener('change', async () => {
  const r = await vincularPorDni(soloDigitos($('c-dni').value));
  if (r && $('c-tipo').value !== 'calificaciones') avisar(`Se encontró en el sistema: ${r.apellido_nombre} (${r.programa_codigo} · ${r.cohorte_nombre}).`, 'ok');
});

// ---------- Buscar estudiante en el sistema ----------
let espera = null, ultima = '';
$('c-buscar').addEventListener('input', () => {
  clearTimeout(espera);
  espera = setTimeout(async () => {
    const texto = $('c-buscar').value.trim(); ultima = texto;
    if (texto.length < 2) { $('c-resultados').innerHTML = ''; return; }
    const { data, error } = await sb.rpc('buscar_estudiantes', { p_texto: texto, p_limite: 15 });
    if (texto !== ultima) return;
    if (error) { $('c-resultados').innerHTML = `<div class="resultado urgente">${esc(error.message)}</div>`; return; }
    $('c-resultados').innerHTML = data.length ? data.map((r, i) => `<button type="button" class="resultado" data-i="${i}">
      <span class="r-nombre">${esc(r.apellido_nombre)}</span><span class="r-detalle">${esc([r.documento, `${r.programa_codigo} · ${r.cohorte_nombre}`].filter(Boolean).join(' · '))}</span></button>`).join('')
      : '<div class="resultado tenue">No se encontraron estudiantes. Cargá los datos a mano.</div>';
    $('c-resultados').onclick = async (ev) => {
      const b = ev.target.closest('[data-i]'); if (!b) return;
      await elegirEstudiante(data[Number(b.dataset.i)]);
    };
  }, 250);
});

// ---------- Archivos solo para tomar datos (NO se guardan) ----------
function nombreFormal(s) {
  const [ap, ...resto] = String(s).split(',');
  const nom = resto.join(',').trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return nom ? `${ap.trim().toUpperCase()}, ${nom}` : ap.trim();
}
// "Ana María PÉREZ" → "PÉREZ, Ana María" (apellido en mayúsculas al final); "PÉREZ, Ana" queda igual
function apellidoPrimero(s) {
  if (String(s).includes(',')) return nombreFormal(s);
  const p = String(s).trim().split(/\s+/);
  let k = p.length;
  while (k > 0 && p[k - 1] === p[k - 1].toUpperCase() && /\p{L}{2}/u.test(p[k - 1])) k--;
  return k > 0 && k < p.length ? `${p.slice(k).join(' ')}, ${p.slice(0, k).join(' ')}` : String(s).trim();
}
function extraer(texto) {
  const d = {};
  const nom = texto.match(/Apellido y Nombre:?\s*([^\n]+)/i)?.[1]?.replace(/\s+TIPO Y N.*$/i, '').trim();
  if (nom && /\p{L}{3}/u.test(nom)) d.nombre = nombreFormal(nom);
  const doc = texto.match(/(?:Documento|IDENTIFICACI[OÓ]N|D\.?N\.?I\.?\s*N?[°º.]*):?\s*(?:DNI)?\s*:?\s*([\d.]{7,11})/i)?.[1];
  if (doc) d.dni = soloDigitos(doc);
  // Constancia anterior: "Se deja constancia que el Lic. Nombre APELLIDO, D.N.I. …" o "…del desempeño académico de la Profesional …"
  const plano = texto.replace(/\s+/g, ' ');
  const mc = plano.match(/constancia (?:que|del desempe[ñn]o acad[ée]mico de)\s+(el|la)\s+((?:(?:Ing|Lic|Cr|Cra|Cdor|Cdora|Dr|Dra|Mgter|Mg|Prof|Arq|Abog|Sr|Sra|Esp)\.\s*)*|Profesional\s+)?(.+?),?\s+D\.?\s?N\.?\s?I/i);
  if (mc) {
    d.nombre ??= apellidoPrimero(mc[3].trim());
    if (mc[2]?.trim()) d.tratamiento = `${mc[1].toLowerCase()} ${mc[2].trim()}`;
  }
  const coh = texto.replace(/\s+/g, ' ').match(/Cohorte:?\s*(\d{4}\s*[–\-/]\s*\d{4})/i)?.[1];
  if (coh) d.cohorte = coh.replace(/\s/g, '').replace('–', '-');
  if (/Surname|IDARG|REP[UÚ]BLICA ARGENTINA|Registro Nacional de las Personas|<</i.test(texto)) {
    const x = datosDni(texto); d.nombre ??= x.nombre; d.dni ??= x.dni;
  }
  const t = normal(texto);
  const p = programas.filter((x) => t.includes(normal(x.nombre)) || new RegExp(`\\b${normal(x.codigo)}\\b`).test(t));
  if (p.length === 1) d.carrera = p[0];
  return d;
}
{
  const zona = $('zona-datos');
  const alRecibir = async (lista) => {
    const bloques = [];
    for (const archivo of lista) {
      $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">Leyendo ${esc(archivo.name)}…</div>`;
      try {
        const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
        const d = extraer(texto);
        const usados = [];
        if (d.carrera && !$('c-programa').value) { $('c-programa').value = d.carrera.id; completarDesdeCarrera(true); usados.push(['Carrera', d.carrera.codigo]); }
        for (const [id, etq, v] of [['c-nombre', 'Estudiante', d.nombre], ['c-dni', 'DNI', d.dni], ['c-cohorte', 'Cohorte', d.cohorte], ['c-tratamiento', 'Se nombra como', d.tratamiento]]) if (proponer(id, v)) usados.push([etq, v]);
        const enSistema = await vincularPorDni(soloDigitos($('c-dni').value));
        if (enSistema) usados.push(['Encontrado en el sistema', `${enSistema.apellido_nombre} (${enSistema.programa_codigo} · ${enSistema.cohorte_nombre})${$('c-tipo').value === 'calificaciones' ? ' · notas cargadas' : ''}`]);
        const encontro = Boolean(d.nombre || d.dni || d.cohorte || d.carrera);
        bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span> <span class="leido">${metodo === 'ocr' ? 'leído con OCR (revisá con atención)' : 'leído'}</span></div>
          ${usados.length ? `<ul class="ayuda" style="margin:4px 0 0 18px;padding:0">${usados.map(([k, v]) => `<li>${esc(k)}: <strong>${esc(v)}</strong></li>`).join('')}</ul>`
            : encontro ? '<div class="ayuda">Encontró datos, pero esos campos ya estaban completos: no se cambiaron.</div>'
              : '<div class="alerta-campo">No encontró datos del estudiante en este archivo. Completalos a mano o probá con otro documento.</div>'}`);
      } catch (e) {
        bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span></div><div class="alerta-campo">${esc(e.message)}</div>`);
      }
    }
    $('estado-datos').innerHTML = bloques.join('<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">')
      + '<div class="ayuda" style="margin-top:6px">Estos archivos no se guardan: solo se usaron para completar los datos.</div>';
    mostrarFaltan();
  };
  ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('arrastrando'); }));
  ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.remove('arrastrando'); }));
  zona.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) alRecibir([...ev.dataTransfer.files]); });
  $('arch-datos').addEventListener('change', () => { const f = [...$('arch-datos').files]; $('arch-datos').value = ''; if (f.length) alRecibir(f); });
}

// ---------- Texto editable ----------
function mostrarTextoEditado() {
  const editado = Boolean($('c-texto').value.trim());
  $('caja-texto').hidden = !editado && $('caja-texto').dataset.abierta !== '1';
  $('btn-texto-editar').textContent = editado ? 'Texto de la constancia editado' : 'Editar texto de la constancia';
  $('texto-estado').innerHTML = editado
    ? '<span class="alerta-campo" style="display:inline">La constancia usa el texto editado. Si cambiás datos (estudiante, fechas, tipo), revisá el texto o volvé al automático.</span>' : '';
}
$('btn-texto-editar').addEventListener('click', () => {
  if (!$('c-texto').value.trim()) $('c-texto').value = textoConstancia(datos());
  $('caja-texto').dataset.abierta = '1'; $('caja-texto').hidden = false;
  cambiosSinGuardar = true; mostrarTextoEditado(); $('c-texto').focus();
});
$('btn-texto-auto').addEventListener('click', () => {
  if (!confirm('¿Descartar el texto editado y volver al texto automático?')) return;
  $('c-texto').value = ''; $('caja-texto').dataset.abierta = '0'; cambiosSinGuardar = true; mostrarTextoEditado();
});
$('c-texto').addEventListener('input', () => {
  mostrarTextoEditado();
  if ($('c-tipo').value === 'calificaciones' && $('c-texto').value.trim() && !$('c-texto').value.includes(MARCA_TABLA)) {
    $('texto-estado').innerHTML += `<div class="alerta-campo">Falta el renglón ${MARCA_TABLA}: sin él, la tabla de notas no sale.</div>`;
  }
});

// ---------- Guardar, vista previa, Word y emitir ----------
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
function fila(estado) {
  const d = datos();
  const f = { ...d, estado };
  ['carrera', 'codigo', 'acreditacion'].forEach((k) => delete f[k]);
  return f;
}
async function guardar(estado = constancia?.estado ?? 'borrador') {
  const f = fila(estado);
  const q = constanciaId ? sb.from(TABLA).update(f).eq('id', constanciaId) : sb.from(TABLA).insert(f);
  const { data, error } = await q.select('*').single();
  if (error) throw error;
  constancia = data; constanciaId = data.id;
  history.replaceState(null, '', `constancia.html?id=${constanciaId}`);
  cambiosSinGuardar = false;
  mostrarEstado();
}
function descargar(blob, nombre, ext) {
  const limpio = String(nombre || 'Constancia').replace(/[\\/:*?"<>|]+/g, ' ').trim();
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
async function mostrarVista() {
  const blob = await armarConstanciaPdf(datos());
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista; $('vista').hidden = false; $('vista-vacia').hidden = true;
  return blob;
}
$('btn-guardar').addEventListener('click', () => conBoton($('btn-guardar'), async () => {
  await guardar();
  const falta = faltantesConstancia(datos());
  avisar(falta.length ? `Guardada. Falta: ${falta.join(', ')}.` : 'Guardada. Ya está completa: podés emitirla.', 'ok');
}));
$('btn-previa').addEventListener('click', () => conBoton($('btn-previa'), mostrarVista));
$('btn-word').addEventListener('click', () => conBoton($('btn-word'), async () => {
  descargar(await armarConstanciaDocx(datos()), nombreArchivoConstancia(datos()), 'docx');
}));
$('form-co').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const falta = faltantesConstancia(datos());
  if (falta.length && !confirm(`Falta completar: ${falta.join(', ')}.\n¿Emitir la constancia igual?`)) return;
  conBoton($('btn-emitir'), async () => {
    const blob = await mostrarVista();
    const nombre = descargar(blob, nombreArchivoConstancia(datos()), 'pdf');
    await guardar('emitida');
    // Se guarda el PDF emitido (reemplaza al anterior si se vuelve a emitir)
    const ruta = `constancias/${constanciaId}/${Date.now()}-${nombreSeguro(nombre)}`;
    const { error } = await sb.storage.from(CARPETA).upload(ruta, blob, { contentType: 'application/pdf' });
    if (error) throw new Error(`La constancia se descargó, pero no se pudo guardar en el sistema: ${error.message}`);
    const anterior = constancia.archivo_ruta;
    const { data, error: e2 } = await sb.from(TABLA).update({ archivo_ruta: ruta, archivo_nombre: nombre, emitida_en: new Date().toISOString() }).eq('id', constanciaId).select('*').single();
    if (e2) throw e2;
    constancia = data;
    if (anterior && anterior !== ruta) await sb.storage.from(CARPETA).remove([anterior]);
    mostrarEstado();
    avisar(`Constancia emitida y descargada: ${nombre}. Quedó registrada y guardada en el sistema.`, 'ok');
  });
});

// ---------- Abrir una guardada ----------
async function abrir(id) {
  const { data, error } = await sb.from(TABLA).select('*').eq('id', id).single();
  if (error) { avisar('No se encontró la constancia.'); constanciaId = null; return; }
  constancia = data; estudianteId = data.estudiante_id;
  const valores = {
    'c-tipo': data.tipo, 'c-programa': data.programa_id, 'c-nombre': data.estudiante_nombre, 'c-dni': data.estudiante_dni, 'c-tratamiento': data.tratamiento,
    'c-cohorte': data.cohorte, 'c-examen-fecha': data.examen_fecha, 'c-examen-detalle': data.examen_detalle, 'c-fecha': data.fecha_emision,
    'c-coord-cargo': data.coordinador_cargo, 'c-coordinador': data.coordinador, 'c-texto': data.texto, 'c-obs': data.observaciones,
  };
  for (const [k, v] of Object.entries(valores)) $(k).value = v ?? '';
  $('c-horas').checked = Boolean(data.con_horas);
  materias = Array.isArray(data.materias) ? data.materias : [];
  completarDesdeCarrera(false);
  cambiosSinGuardar = false;
}

try { await cargarProgramas(); } catch (e) { avisar(e.message); }
const tipoInicial = new URLSearchParams(location.search).get('tipo');
if (constanciaId) await abrir(constanciaId);
else {
  $('c-fecha').value = hoyISO();
  if (TIPOS_CONSTANCIA[tipoInicial]) $('c-tipo').value = tipoInicial;
  const mrs = programas.find((p) => p.codigo === 'MRS');
  if (mrs) { $('c-programa').value = mrs.id; completarDesdeCarrera(true); }
}
aplicarTipo();
dibujarMaterias();
mostrarTextoEditado();
mostrarEstado();
mostrarFaltan();
