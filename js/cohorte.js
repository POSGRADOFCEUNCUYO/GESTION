import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, chipEstado, ESTADOS, mostrarError, traerTodo } from './comun.js?v=202612181424';
import { descargarModelo, leerArchivo, cruzarConBase, importar, tablaPrevia, xlsx } from './importar.js?v=202612181424';

await exigirSesion();
prepararEncabezado();

const cohorteId = Number(new URLSearchParams(location.search).get('id'));
// Vista del plan oficial (solo lectura) cuando las notas se cargan en otro plan (p. ej. MRS: módulos del Plan 2015)
const VISTA_OFICIAL = new URLSearchParams(location.search).get('vista') === 'oficial';
let planCarga = null;   // plan donde se cargan las notas de esta cohorte (o null)
if (!cohorteId) location.replace('dashboard.html');

const $ = (id) => document.getElementById(id);
const grilla = $('grilla');
const mensajes = $('mensajes');
const hoyISO = () => new Date().toISOString().slice(0, 10);

function avisar(texto, tipo = 'ok') {
  mensajes.innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
  if (tipo === 'ok') setTimeout(() => { mensajes.innerHTML = ''; }, 6000);
}
function errorEn(cont, error) {
  cont.innerHTML = `<div class="aviso aviso-error">${esc(error?.message ?? error)}</div>`;
}

// Cerrar diálogos con los botones "Cancelar"/"Cerrar"
document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

// ---------- Estado de la pantalla ----------
let cohorte, obligaciones = [], micros = new Map(), inscripciones = [], celdas = new Map(), planesPrograma = [];
let conTF = false, tfPorEstudiante = new Map(), tramos = [];

// Trabajos finales del programa (uno por estudiante) con sus instancias
async function cargarTF(programaId, escalaId) {
  const [{ data: tfs, error: e1 }, { data: tr, error: e2 }] = await Promise.all([
    sb.from('trabajos_finales').select('*').eq('programa_id', programaId),
    escalaId ? sb.from('escala_tramos').select('*').eq('escala_id', escalaId).order('nota_min') : Promise.resolve({ data: [] }),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  tramos = tr;
  let inst = [];
  if (tfs.length) {
    const r = await traerTodo((d, h) => sb.from('tf_instancias').select('*').in('trabajo_final_id', tfs.map((t) => t.id)).order('numero').range(d, h));
    if (r.error) throw r.error;
    inst = r.data;
  }
  tfPorEstudiante = new Map(tfs.map((t) => [t.estudiante_id, { ...t, instancias: inst.filter((x) => x.trabajo_final_id === t.id) }]));
}
const tramoDe = (nota) => tramos.find((t) => nota >= t.nota_min && nota <= t.nota_max);
const conceptoDe = (nota) => tramoDe(nota)?.concepto ?? (nota >= 6 ? 'Aprobado' : 'No Aprobado');
const apruebaTF = (nota) => tramoDe(nota)?.aprueba ?? nota >= 6;
const AVANCE_TF = { sin_iniciar: 'Sin iniciar', en_elaboracion: 'En elaboración', presentado: 'Presentado', en_evaluacion: 'En evaluación', finalizado: 'Finalizado' };

function celdaTF(i, editable) {
  const tf = tfPorEstudiante.get(i.estudiante_id);
  const notas = (tf?.instancias ?? []).filter((x) => x.nota != null);
  const aprob = notas.find((x) => apruebaTF(x.nota));
  const ultima = notas[notas.length - 1];
  let clase = 'c-pendiente', html;
  if (aprob) {
    clase = 'c-aprobado';
    html = `<div class="c-nota">${aprob.nota}</div><div class="c-via">${esc(conceptoDe(aprob.nota))}</div>${aprob.fecha_defensa ? `<div class="c-fecha">${fecha(aprob.fecha_defensa)}</div>` : ''}`;
  } else if (ultima) {
    clase = 'c-desaprobado';
    html = `<div class="c-nota">${ultima.nota}</div><div class="c-via">No Aprobado</div>${notas.length > 1 ? `<span class="tag-recup">${notas.length} instancias</span>` : ''}`;
  } else if (tf) {
    html = `<div class="c-res">${esc(AVANCE_TF[tf.estado_avance] ?? tf.estado_avance)}</div>${tf.titulo ? `<div class="c-reg" title="${esc(tf.titulo)}">${esc(tf.titulo.slice(0, 30))}${tf.titulo.length > 30 ? '…' : ''}</div>` : ''}`;
  } else {
    html = '<div class="c-res">Sin cargar</div>';
  }
  return `<td class="celda celda-tf ${clase} ${editable ? 'editable' : ''}" ${editable ? `data-tf="${i.inscripcion_id}"` : ''}>${html}${editable ? '<div class="c-editar">editar</div>' : ''}</td>`;
}
const expandidos = new Set();

const ETQ_VIA = { cursado: 'Cursado', micromaestria: 'Reconocido', cambio_plan: 'Equivalencia', mixta: 'Varias vías' };

// ---------- Carga de datos ----------
async function cargarTodo() {
  const { data: c, error: e1 } = await sb.from('v_resumen_cohortes').select('*').eq('cohorte_id', cohorteId).single();
  if (e1) { mostrarError(grilla, e1); return; }
  cohorte = c;

  const { data: pc } = await sb.from('planes_estudio').select('plan_carga_id').eq('id', c.plan_id).single();
  planCarga = pc?.plan_carga_id ?? null;
  const enCarga = planCarga && !VISTA_OFICIAL;
  const planCols = enCarga ? planCarga : c.plan_id;

  const [r2, r3, r4, r5, r6, r7] = await Promise.all([
    sb.from('obligaciones_curriculares').select('id, padre_id, codigo, nombre, tipo, orden, es_calificable, grupo_optativo, micromaestria_id, aviso_pendiente').eq('plan_id', planCols).order('orden').order('codigo'),
    sb.from('micromaestrias').select('id, numero, nombre').eq('programa_id', c.programa_id),
    sb.from('v_resumen_inscripcion').select('*').eq('cohorte_id', cohorteId),
    traerTodo((d, h) => sb.from(enCarga ? 'v_estado_obligaciones_carga' : 'v_estado_obligaciones').select('inscripcion_id, obligacion_id, estado, via, fecha, calificacion_texto, tipo_intento, nro_recuperatorio, cantidad_intentos, detalle_reconocimiento, fecha_regularidad, hijos_total, hijos_aprobados, calificacion_equivalencia, origen_equivalencia').eq('cohorte_id', cohorteId).order('inscripcion_id').order('obligacion_id').range(d, h)),
    sb.from('planes_estudio').select('id, nombre, vigente_hasta, plan_sucesor_id, tiene_trabajo_final').eq('programa_id', c.programa_id),
    sb.from('programas').select('tipo, nombre, codigo, escala_tf_id').eq('id', c.programa_id).single(),
  ]);
  const err = [r2, r3, r4, r5, r6, r7].find((r) => r.error)?.error;
  if (err) { mostrarError(grilla, err); return; }

  obligaciones = r2.data;
  micros = new Map(r3.data.map((m) => [m.id, m]));
  inscripciones = r4.data;
  celdas = new Map(r5.data.map((x) => [`${x.inscripcion_id}:${x.obligacion_id}`, x]));
  planesPrograma = r6.data;
  const prog = r7.data;
  const esCurso = prog.tipo === 'curso';
  conTF = planesPrograma.find((p) => p.id === c.plan_id)?.tiene_trabajo_final ?? false;
  await cargarTF(c.programa_id, prog.escala_tf_id);

  document.title = `${c.nombre} · ${prog.codigo}`;
  $('titulo').textContent = prog.nombre;
  $('subtitulo').innerHTML = `<span class="chip-cohorte">${esc(c.nombre)}</span> ${esc(c.plan_nombre)} · ${fecha(c.fecha_inicio)} → ${fecha(c.fecha_fin)}`;
  const nombreCarga = planesPrograma.find((x) => x.id === planCarga)?.nombre ?? 'plan de carga';
  $('vista-plan').hidden = !planCarga;
  $('btn-importar').hidden = !!(planCarga && VISTA_OFICIAL);
  $('btn-modelo').parentElement.hidden = !!(planCarga && VISTA_OFICIAL);
  $('vista-plan').innerHTML = !planCarga ? '' : enCarga
    ? `<span title="Las notas se cargan por módulo y se traducen solas al ${esc(c.plan_nombre)} con las equivalencias.">Por módulo (${esc(nombreCarga)})</span>
       <a href="cohorte.html?id=${cohorteId}&vista=oficial">Ver en ${esc(c.plan_nombre)} →</a>`
    : `<span title="Vista según las equivalencias: solo lectura. Las notas se cargan por módulo.">Vista ${esc(c.plan_nombre)} (solo lectura)</span>
       <a href="cohorte.html?id=${cohorteId}">← Volver a la carga por módulos</a>`;
  $('volver').href = `programa.html?id=${encodeURIComponent(c.programa_id)}`;
  $('contadores').innerHTML = [
    ['Total', c.total], ['Activos', c.activos], ['Readmitidos', c.readmitidos], ['Abandonó', c.abandonos],
    ['Bajas', c.bajas], ['Egresados', c.egresados], ['Cumplen req.', c.cumplen_requisitos], ['Históricos', c.historicos],
  ].map(([etq, val]) => `<div class="contador"><div class="etq">${esc(etq)}</div><div class="val">${numero(val)}</div></div>`).join('');
  $('ver-historicos').parentElement.title = `Estudiantes que estuvieron en esta ${esCurso ? 'edición' : 'cohorte'} y fueron readmitidos en otra`;

  dibujar();
}

// ---------- Columnas ----------
function columnas() {
  const raiz = obligaciones.filter((o) => !o.padre_id);
  const cols = [];
  for (const o of raiz) {
    const hijos = obligaciones.filter((h) => h.padre_id === o.id);
    if (hijos.length && expandidos.has(o.id)) {
      hijos.forEach((h, i) => cols.push({ ...h, esHijo: true, primero: i === 0, padre: o }));
    } else {
      cols.push({ ...o, tieneHijos: hijos.length > 0 });
    }
  }
  return cols;
}

// Código corto para el encabezado: "SEM-INF-AMB" → "S. Amb", "SEM-TESIS" → "S. Tesis" (el globo muestra el completo)
function codigoCorto(codigo) {
  // "SEM-INF-AMB" → "S. Amb" · "TALLER-MET" → "T. Met" · "TALLER-BS" → "T. BS" (el globo muestra el código completo)
  const m = String(codigo ?? '').match(/^(SEM|TALLER)-(?:.*-)?([A-Za-zÁÉÍÓÚÑáéíóúñ]+)$/i);
  if (!m) return codigo;
  const p = m[2];
  const parte = p.length <= 2 ? p.toUpperCase() : `${p.charAt(0).toUpperCase()}${p.slice(1).toLowerCase()}`;
  return `${m[1].toUpperCase() === 'SEM' ? 'S.' : 'T.'} ${parte}`;
}
function encabezadoCol(o) {
  const micro = micros.get(o.micromaestria_id);
  const microTxt = micro ? `Micro ${micro.numero}` : (o.grupo_optativo ? 'Optativo' : '');
  if (o.tieneHijos) {
    return `<th class="col-mod" data-expandir="${o.id}" data-globo="${esc(o.codigo)} · ${esc(o.nombre)} — tocá para ver sus asignaturas">
      <div class="th-cod">${esc(codigoCorto(o.codigo))} <span class="flecha">▸</span></div>
      <div class="th-sub">${esc(microTxt)}</div></th>`;
  }
  if (o.esHijo) {
    return `<th class="col-asig ${o.primero ? 'inicio-grupo' : ''}" data-globo="${esc(o.codigo)} · ${esc(o.nombre)}${o.primero ? ` — tocá para contraer ${esc(o.padre.codigo)}` : ''}" ${o.primero ? `data-expandir="${o.padre.id}"` : ''}>
      <div class="th-cod">${o.primero ? '<span class="flecha">▾</span> ' : ''}${esc(o.codigo)}</div>
      <div class="th-nom">${esc(o.nombre)}</div>
      <div class="th-sub">${esc(microTxt)}</div></th>`;
  }
  return `<th class="col-asig" data-globo="${esc(o.codigo)} · ${esc(o.nombre.replace(' (optativo)', ''))}${microTxt ? ` (${esc(microTxt.toLowerCase())})` : ''}"><div class="th-cod">${esc(codigoCorto(o.codigo))}</div>
    <div class="th-nom">${esc(o.nombre.replace(' (optativo)', ''))}</div><div class="th-sub">${esc(microTxt)}</div></th>`;
}

function claseCelda(x) {
  if (!x) return 'c-otroplan';
  switch (x.estado) {
    case 'aprobado': return x.via === 'micromaestria' ? 'c-micro' : x.via === 'cambio_plan' ? 'c-equiv' : 'c-aprobado';
    case 'parcial': return 'c-parcial';
    case 'desaprobado': case 'ausente': return 'c-desaprobado';
    case 'no_aplica': return 'c-noaplica';
    default: return 'c-pendiente';
  }
}

// Detalle de la casilla al pasar el mouse (la casilla muestra solo la nota)
function tituloCelda(o, x, editable) {
  if (!x) return `${o.codigo} · ${o.nombre}`;
  const partes = [`${o.codigo} · ${o.nombre}`];
  if (x.estado === 'aprobado') partes.push(x.via && x.via !== 'cursado' ? (ETQ_VIA[x.via] ?? 'Aprobado') : 'Aprobado');
  else partes.push(ESTADOS_NOTA[x.estado] ?? (x.estado === 'pendiente' ? 'Pendiente' : x.estado));
  if (x.calificacion_texto) partes.push(`Nota: ${x.calificacion_texto}`);
  if (x.via === 'cambio_plan' && x.origen_equivalencia) partes.push(`de ${x.origen_equivalencia}`);
  if (x.tipo_intento === 'recuperatorio') partes.push(`Recuperatorio ${x.nro_recuperatorio ?? ''}`.trim());
  if (x.fecha) partes.push(fecha(x.fecha));
  if (x.fecha_regularidad) partes.push(`Regularidad ${fecha(x.fecha_regularidad)}`);
  if (editable) partes.push('(tocá para editar)');
  return partes.join(' · ');
}
function contenidoCelda(o, x, editable) {
  if (!x) return '<span class="tenue">Otro plan</span>';
  if (x.estado === 'no_aplica') return `<span class="tenue">No aplica</span>${editable ? '<div class="c-editar">editar</div>' : ''}`;

  if (o.tieneHijos) {
    // Notas de cada asignatura del módulo: siempre visibles
    const notas = obligaciones.filter((h) => h.padre_id === o.id).map((h) => {
      const c = celdas.get(`${x.inscripcion_id}:${h.id}`);
      if (!c || c.estado === 'no_aplica') return '';
      const n = notaNumerica(c.calificacion_texto) ?? (c.via === 'cambio_plan' ? notaNumerica(c.calificacion_equivalencia) : null);
      let v, cls;
      if (n != null) { v = String(n); cls = n >= 6 ? 'n-ok' : 'n-mal'; }
      else if (c.estado === 'aprobado') { v = c.via === 'micromaestria' ? 'Rec.' : 'Ap.'; cls = 'n-ok'; }
      else if (c.estado === 'desaprobado' || c.estado === 'ausente') { v = c.estado === 'ausente' ? 'Aus.' : 'Desap.'; cls = 'n-mal'; }
      else { v = '—'; cls = 'n-pend'; }
      return `<span class="nota-chip ${cls}" title="${esc(h.codigo)} · ${esc(h.nombre)}">${esc(v)}</span>`;
    }).filter(Boolean).join('');
    // Módulo sin ninguna nota: un solo "—" (como las demás casillas pendientes)
    if (!notas.includes('n-ok') && !notas.includes('n-mal')) return `<div class="c-res">—</div>${editable ? '<div class="c-editar">editar</div>' : ''}`;
    const txt = x.estado === 'aprobado' ? 'Aprobado' : `${numero(x.hijos_aprobados)} de ${numero(x.hijos_total)} aprobadas`;
    return `<div class="notas-modulo">${notas}</div>
      <div class="c-via">${esc(txt)}${x.estado === 'aprobado' && x.via && x.via !== 'cursado' ? ` · ${esc(ETQ_VIA[x.via] ?? '')}` : ''}</div>`;
  }

  let res;
  const nota = notaNumerica(x.calificacion_texto);
  if (x.estado === 'aprobado' && x.via !== 'cursado') res = x.via === 'micromaestria' ? 'Reconocido' : 'Equivalencia';
  else if (x.estado === 'pendiente') res = '—';   // el detalle (Pendiente) aparece al pasar el mouse
  else res = ESTADOS_NOTA[x.estado] ?? x.estado;
  const notaEq = x.via === 'cambio_plan' ? notaNumerica(x.calificacion_equivalencia) : null;
  if (notaEq != null) {
    return `<div class="c-nota" title="${esc(x.detalle_reconocimiento ?? '')}">${notaEq}</div>
      <div class="c-via">Equivalencia</div>
      <div class="c-reg">de ${esc(x.origen_equivalencia ?? '')}</div>
      ${x.fecha_regularidad ? `<div class="c-reg">Reg. ${fecha(x.fecha_regularidad)}</div>` : ''}
      ${editable ? '<div class="c-editar">editar</div>' : ''}`;
  }
  const conNumero = nota != null && (x.via === 'cursado' || x.estado !== 'aprobado');

  const recup = x.tipo_intento === 'recuperatorio' && (x.via === 'cursado' || x.estado !== 'aprobado')
    ? `<span class="tag-recup">Recup. ${numero(x.nro_recuperatorio)}</span>` : '';
  const detalle = x.estado === 'aprobado' && x.via !== 'cursado' && x.detalle_reconocimiento
    ? ` title="${esc(x.detalle_reconocimiento)}"` : '';
  const cabeza = conNumero
    ? `<div class="c-nota">${nota}</div><div class="c-via">${esc(res)} ${recup}</div>`
    : `<div class="c-res"${detalle}>${esc(res)} ${recup}</div>`;
  return `${cabeza}
    ${x.fecha ? `<div class="c-fecha">${fecha(x.fecha)}</div>` : ''}
    ${x.fecha_regularidad ? `<div class="c-reg">Reg. ${fecha(x.fecha_regularidad)}</div>` : ''}
    ${editable ? '<div class="c-editar">editar</div>' : ''}`;
}
const ESTADOS_NOTA = { aprobado: 'Aprobado', desaprobado: 'No aprobado', ausente: 'Ausente' };
// "8 (ocho)" -> 8 ; "Aprobado" -> null (misma regla que la base)
function notaNumerica(t) {
  const m = String(t ?? '').trim().match(/^(\d{1,2})(\s*\(.*\))?$/);
  const n = m ? Number(m[1]) : null;
  return n != null && n <= 10 ? n : null;
}

// ---------- Dibujo ----------
function filasFiltradas() {
  const q = $('buscar').value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const est = $('filtro-estado').value;
  const verHist = $('ver-historicos').checked;
  return inscripciones
    .filter((i) => verHist || i.es_vigente)
    .filter((i) => !est || (est === 'cumple' ? i.cumple_requisitos : i.estado === est && i.es_vigente))
    .filter((i) => {
      if (!q) return true;
      const t = `${i.apellido_nombre} ${i.nro_documento ?? ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      return t.includes(q) || (i.nro_documento ?? '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '§');
    })
    .sort((a, b) => a.apellido_nombre.localeCompare(b.apellido_nombre, 'es', { sensitivity: 'base' }) || (b.es_vigente - a.es_vigente));
}

function dibujar() {
  const cols = columnas();
  const filas = filasFiltradas();

  if (inscripciones.length === 0) {
    grilla.innerHTML = '<div class="vacio">Todavía no hay estudiantes inscriptos. Usá el botón “+ Inscribir estudiante”.</div>';
    return;
  }

  $('ley-modulos').hidden = !cols.some((o) => o.tieneHijos || o.esHijo);
  const cuerpo = filas.map((i) => {
    const hist = !i.es_vigente;
    const editable = !hist && !(planCarga && VISTA_OFICIAL);
    const botones = [];
    if (i.es_vigente && ['abandono', 'baja'].includes(i.estado)) botones.push(`<button class="mini-btn readmision" data-readmitir="${i.inscripcion_id}">Readmisión</button>`);
    if (i.cumple_requisitos) botones.push(`<button class="mini-btn egreso" data-egreso="${i.inscripcion_id}">Confirmar egreso</button>`);
    if (i.es_vigente) botones.push(`<button class="mini-btn" data-estado="${i.inscripcion_id}">Cambiar estado</button>`);

    const otroPlanFila = i.plan_id !== cohorte.plan_id;
    const celdasFila = otroPlanFila
      ? `<td class="otro-plan-fila" colspan="${cols.length}">Sigue el ${esc(planesPrograma.find((p) => p.id === i.plan_id)?.nombre ?? 'otro plan')}, distinto del plan de esta cohorte. Sus calificaciones se ven en <a href="estudiante.html?id=${encodeURIComponent(i.estudiante_id)}">su perfil</a>.</td>`
      : cols.map((o) => {
      const x = celdas.get(`${i.inscripcion_id}:${o.id}`);
      const puedeEditar = editable && o.es_calificable && x;
      return `<td class="celda ${claseCelda(x)} ${o.esHijo && o.primero ? 'inicio-grupo' : ''} ${puedeEditar ? 'editable' : ''}"
        title="${esc(tituloCelda(o, x, puedeEditar))}"
        ${puedeEditar ? `data-nota="${i.inscripcion_id}:${o.id}"` : ''}>${contenidoCelda(o, x, puedeEditar)}</td>`;
    }).join('');

    return `<tr class="${hist ? 'fila-historica' : ''} ${!hist && i.estado === 'abandono' ? 'fila-abandono' : ''}">
      <td class="col-fija col-nombre">
        <a href="estudiante.html?id=${encodeURIComponent(i.estudiante_id)}" class="nombre">${esc(i.apellido_nombre)}</a>
        <div class="doc">${esc(i.tipo_documento ?? '')} ${esc(i.nro_documento ?? '')}</div>
        ${hist && i.readmitido_en ? `<div class="nota-hist">Readmitido en ${esc(i.readmitido_en)} →</div>` : ''}
        ${i.titulo_extranjero ? '<div class="nota-ext">Título extranjero</div>' : ''}
      </td>
      <td class="col-fija col-estado" title="${esc([i.fecha_inscripcion ? `Inscripción ${fecha(i.fecha_inscripcion)}` : '', i.fecha_vencimiento ? `Vence ${fecha(i.fecha_vencimiento)}` : ''].filter(Boolean).join(' · '))}">
        <div class="estado-linea">${chipEstado(i.estado)}
        ${i.es_vigente && i.estado !== 'egresado' && i.alcance === 'carrera' ? `<span class="vence ${i.dias_para_vencer < 90 ? 'urgente' : ''}">vence ${fecha(i.fecha_vencimiento)}</span>` : ''}
        ${i.alcance === 'micromaestrias' ? '<span class="vence">solo micromaestrías</span>' : ''}
        ${i.estado === 'egresado' && i.fecha_egreso ? `<span class="vence">egresó ${fecha(i.fecha_egreso)}</span>` : ''}</div>
        ${i.cumple_requisitos ? '<div class="cumple">✓ Cumple requisitos para egresar</div>' : ''}
        <div class="botonera">${botones.join('')}</div>
      </td>
      <td class="col-plan">
        ${otroPlanFila ? `<div class="plan-nom">${esc(planesPrograma.find((p) => p.id === i.plan_id)?.nombre ?? '')}</div>` : ''}
        <div class="faltan">${i.faltantes > 0 ? `Faltan ${numero(i.faltantes)}` : 'Cursado completo'}${i.tiene_trabajo_final ? ` · TF ${i.tf_aprobado ? 'aprobado' : 'pend.'}` : ''}</div>
      </td>
      ${celdasFila}
      ${conTF ? celdaTF(i, !hist) : ''}
    </tr>`;
  }).join('');

  grilla.innerHTML = `
    <table class="grilla compacta">
      <thead><tr>
        <th class="col-fija col-nombre">Apellido y nombre</th>
        <th class="col-fija col-estado">Estado</th>
        <th class="col-plan">Avance</th>
        ${cols.map(encabezadoCol).join('')}
        ${conTF ? '<th class="col-tf"><div class="th-cod">Trabajo final</div><div class="th-nom">Nota y concepto</div></th>' : ''}
      </tr></thead>
      <tbody>${cuerpo || `<tr><td class="vacio" colspan="${cols.length + 3 + (conTF ? 1 : 0)}">Ningún estudiante coincide con el filtro.</td></tr>`}</tbody>
    </table>`;
}

['buscar', 'filtro-estado', 'ver-historicos'].forEach((id) => $(id).addEventListener('input', dibujar));

// ---------- Clics en la grilla ----------
grilla.addEventListener('click', (ev) => {
  const exp = ev.target.closest('[data-expandir]');
  if (exp) {
    const id = Number(exp.dataset.expandir);
    expandidos.has(id) ? expandidos.delete(id) : expandidos.add(id);
    dibujar();
    return;
  }
  const nota = ev.target.closest('[data-nota]');
  if (nota) { const [ins, obl] = nota.dataset.nota.split(':').map(Number); abrirNota(ins, obl); return; }
  const est = ev.target.closest('[data-estado]');
  if (est) { abrirEstado(Number(est.dataset.estado)); return; }
  const rea = ev.target.closest('[data-readmitir]');
  if (rea) { abrirReadmision(Number(rea.dataset.readmitir)); return; }
  const egr = ev.target.closest('[data-egreso]');
  if (egr) { abrirEgreso(Number(egr.dataset.egreso)); return; }
  const tfc = ev.target.closest('[data-tf]');
  if (tfc) abrirTF(Number(tfc.dataset.tf));
});

const insc = (id) => inscripciones.find((i) => i.inscripcion_id === id);

// =====================================================================
// Inscribir estudiante
// =====================================================================
$('btn-inscribir').addEventListener('click', () => {
  $('form-inscribir').reset();
  $('ins-error').innerHTML = '';
  $('i-fecha').value = hoyISO();
  $('dlg-inscribir').showModal();
  $('i-apellido').focus();
});

const soloAlfanum = (s) => (s ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();

$('form-inscribir').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('ins-error');
  const apellido = $('i-apellido').value.trim();
  const fechaIns = $('i-fecha').value;
  if (!apellido) return errorEn(err, 'El apellido es obligatorio.');
  if (!fechaIns) return errorEn(err, 'La fecha de inscripción es obligatoria.');

  const tipoDoc = $('i-tipodoc').value;
  const nroDoc = $('i-nrodoc').value.trim() || null;
  const btn = $('i-guardar');
  btn.disabled = true;

  try {
    // ¿Ya existe ese documento? Entonces se inscribe al estudiante existente.
    let estudianteId = null;
    if (nroDoc) {
      const { data: candidatos, error } = await sb.from('estudiantes')
        .select('id, apellido, nombre, tipo_documento, nro_documento')
        .eq('tipo_documento', tipoDoc).not('nro_documento', 'is', null);
      if (error) throw error;
      const existente = candidatos.find((c) => soloAlfanum(c.nro_documento) === soloAlfanum(nroDoc));
      if (existente) {
        const ok = confirm(`Ya existe un estudiante con ese documento: ${existente.apellido}, ${existente.nombre ?? ''}.\n¿Inscribir a esa persona en esta cohorte?`);
        if (!ok) { btn.disabled = false; return; }
        estudianteId = existente.id;
      } else {
        // Puede estar inscripto en una carrera que este usuario no gestiona: se reutiliza (sin ver sus datos)
        const { data: idOtro } = await sb.rpc('estudiante_id_por_documento', { p_documento: nroDoc });
        if (idOtro) {
          const ok = confirm('Ya hay un estudiante con ese documento en el sistema (inscripto en otra carrera).\n¿Inscribir a esa misma persona en esta cohorte?');
          if (!ok) { btn.disabled = false; return; }
          estudianteId = idOtro;
        }
      }
    }

    if (!estudianteId) {
      const { data, error } = await sb.from('estudiantes').insert({
        apellido, nombre: $('i-nombre').value.trim() || null,
        tipo_documento: nroDoc ? tipoDoc : null, nro_documento: nroDoc,
        email: $('i-email').value.trim() || null,
      }).select('id').single();
      if (error) throw error;
      estudianteId = data.id;
    }

    const { error: e2 } = await sb.from('inscripciones').insert({
      estudiante_id: estudianteId, cohorte_id: cohorteId,
      fecha_inscripcion: fechaIns, alcance: $('i-alcance').value,
    });
    if (e2) {
      if (e2.code === '23505') throw new Error('Esta persona ya tiene una inscripción vigente en este programa. Si abandonó o fue dada de baja, usá el botón “Readmisión”.');
      throw e2;
    }

    $('dlg-inscribir').close();
    avisar(`${apellido} quedó inscripto/a.`);
    await cargarTodo();
  } catch (e) {
    errorEn(err, e);
  } finally {
    btn.disabled = false;
  }
});

// =====================================================================
// Calificaciones (intentos)
// =====================================================================
let notaActual = null;

async function abrirNota(inscripcionId, obligacionId) {
  const i = insc(inscripcionId);
  const o = obligaciones.find((x) => x.id === obligacionId);
  const x = celdas.get(`${inscripcionId}:${obligacionId}`);
  notaActual = { i, o, x };

  $('n-titulo').textContent = `${o.codigo} · ${o.nombre}`;
  $('n-sub').textContent = i.apellido_nombre;
  $('n-error').innerHTML = '';
  $('n-aviso').innerHTML = '';
  $('form-nota').reset();
  $('n-otra-box').hidden = true;
  $('n-cal-ayuda').textContent = '';
  $('n-reg').value = x?.fecha_regularidad ?? '';

  $('n-estado').innerHTML = o.aviso_pendiente ? `<div class="aviso aviso-alerta">⚠ ${esc(o.aviso_pendiente)}</div>` : '';
  $('n-optativa').innerHTML = '';
  if (o.grupo_optativo) mostrarOptativa(i, o);
  if (x?.estado === 'aprobado' && x.via !== 'cursado') {
    $('n-estado').innerHTML += `<div class="aviso aviso-info">${esc(x.detalle_reconocimiento ?? 'Aprobada por reconocimiento')} · ${fecha(x.fecha)}${x.calificacion_equivalencia ? `<br>Nota de origen: <strong>${esc(x.calificacion_equivalencia)}</strong> en ${esc(x.origen_equivalencia ?? '')}` : ''}</div>`;
  }

  const { data: intentos, error } = await sb.from('intentos_examen')
    .select('id, tipo, nro_recuperatorio, fecha_examen, calificacion_texto, resultado')
    .eq('estudiante_id', i.estudiante_id).eq('obligacion_id', o.id)
    .order('fecha_examen', { nullsFirst: true }).order('id');
  if (error) { errorEn($('n-historial'), error); }
  else {
    notaActual.intentos = intentos;
    $('n-historial').innerHTML = intentos.length === 0
      ? '<div class="ayuda">Sin intentos cargados.</div>'
      : `<table class="tabla-mini"><thead><tr><th>Intento</th><th>Fecha</th><th>Calificación</th><th></th></tr></thead><tbody>
          ${intentos.map((t) => `<tr>
            <td>${t.tipo === 'regular' ? 'Regular' : `Recup. ${numero(t.nro_recuperatorio)}`}</td>
            <td>${fecha(t.fecha_examen)}</td>
            <td>${esc(t.calificacion_texto ?? '')}${t.resultado ? '' : ' <span class="tenue">(sin nota)</span>'}</td>
            <td><button type="button" class="btn-link peligro" data-borrar-intento="${t.id}">Eliminar</button></td>
          </tr>`).join('')}</tbody></table>`;
    // Sugerir el tipo del próximo intento
    $('n-tipo').value = intentos.some((t) => t.tipo === 'regular') ? 'recuperatorio' : 'regular';
  }
  actualizarAvisoNota();
  $('dlg-nota').showModal();
}

function actualizarAvisoNota() {
  const x = notaActual?.x;
  $('n-aviso').innerHTML = x?.estado === 'aprobado'
    ? '<div class="aviso aviso-alerta">Esta asignatura ya está aprobada. Si guardás un intento nuevo, quedará solo en el historial: un aprobado no se pierde.</div>'
    : '';
}

$('n-cal').addEventListener('change', () => {
  const v = $('n-cal').value;
  $('n-otra-box').hidden = v !== '__otra';
  const n = notaNumerica(v);
  $('n-cal-ayuda').textContent = n != null ? (n >= 6 ? '✓ Cuenta como Aprobado' : '✗ Cuenta como No aprobado')
    : v === '__otra' ? 'Se guarda en el historial pero no cuenta como nota.' : '';
});

$('form-nota').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { i, o, intentos = [] } = notaActual;
  const tipo = $('n-tipo').value;
  const cal = $('n-cal').value === '__otra' ? $('n-otra').value.trim() : $('n-cal').value;
  if (!cal) return errorEn($('n-error'), 'Elegí una calificación.');
  if (!$('n-fecha').value) return errorEn($('n-error'), 'Cargá la fecha de examen.');

  const nro = tipo === 'recuperatorio'
    ? Math.max(0, ...intentos.filter((t) => t.tipo === 'recuperatorio').map((t) => t.nro_recuperatorio)) + 1
    : null;

  const { error } = await sb.from('intentos_examen').insert({
    estudiante_id: i.estudiante_id, obligacion_id: o.id, inscripcion_id: i.inscripcion_id,
    tipo, nro_recuperatorio: nro, fecha_examen: $('n-fecha').value, calificacion_texto: cal,
  });
  if (error) return errorEn($('n-error'), error);
  $('dlg-nota').close();
  avisar(`Calificación guardada: ${o.codigo} · ${i.apellido_nombre}.`);
  await cargarTodo();
});

$('n-historial').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-borrar-intento]');
  if (!b || !confirm('¿Eliminar este intento? Queda registrado en la auditoría.')) return;
  const { error } = await sb.from('intentos_examen').delete().eq('id', b.dataset.borrarIntento);
  if (error) return errorEn($('n-error'), error);
  $('dlg-nota').close();
  avisar('Intento eliminado.');
  await cargarTodo();
});

$('n-reg-guardar').addEventListener('click', async () => {
  const { i, o } = notaActual;
  const valor = $('n-reg').value;
  const q = valor
    ? sb.from('regularidades').upsert({ estudiante_id: i.estudiante_id, obligacion_id: o.id, fecha_regularidad: valor })
    : sb.from('regularidades').delete().eq('estudiante_id', i.estudiante_id).eq('obligacion_id', o.id);
  const { error } = await q;
  if (error) return errorEn($('n-error'), error);
  $('dlg-nota').close();
  avisar(valor ? 'Fecha de regularidad guardada.' : 'Fecha de regularidad borrada.');
  await cargarTodo();
});

// =====================================================================
// Cambiar estado
// =====================================================================
let estadoActual = null;
function abrirEstado(inscripcionId) {
  estadoActual = insc(inscripcionId);
  $('form-estado').reset();
  $('e-error').innerHTML = '';
  $('e-sub').textContent = `${estadoActual.apellido_nombre} · estado actual: ${ESTADOS[estadoActual.estado]?.nombre ?? estadoActual.estado}`;
  $('e-estado').value = estadoActual.estado;
  $('dlg-estado').showModal();
}
$('form-estado').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nuevo = $('e-estado').value;
  if (nuevo === estadoActual.estado) { $('dlg-estado').close(); return; }
  if (nuevo === 'egresado' && !confirm('Para egresar se recomienda usar “Confirmar egreso”, que verifica los requisitos. ¿Cambiar igual a Egresado?')) return;
  const { error } = await sb.rpc('cambiar_estado', {
    p_inscripcion_id: estadoActual.inscripcion_id, p_estado: nuevo,
    p_motivo: $('e-motivo').value.trim() || null, p_resolucion: $('e-res').value.trim() || null,
  });
  if (error) return errorEn($('e-error'), error);
  $('dlg-estado').close();
  avisar(`Estado actualizado: ${estadoActual.apellido_nombre} → ${ESTADOS[nuevo].nombre}.`);
  await cargarTodo();
});

// =====================================================================
// Readmisión
// =====================================================================
let readmActual = null, cohortesPrograma = [];

async function abrirReadmision(inscripcionId) {
  readmActual = insc(inscripcionId);
  $('form-readmision').reset();
  $('r-error').innerHTML = '';
  $('r-sub').textContent = `${readmActual.apellido_nombre} · ${ESTADOS[readmActual.estado].nombre} en ${readmActual.cohorte_nombre} (${readmActual.plan_nombre})`;
  $('r-fecha').value = hoyISO();

  const { data, error } = await sb.from('cohortes')
    .select('id, nombre, plan_id, fecha_inicio, abierta_a_readmision')
    .eq('programa_id', cohorte.programa_id);
  if (error) return errorEn($('r-error'), error);
  cohortesPrograma = data.sort((a, b) =>
    (b.abierta_a_readmision - a.abierta_a_readmision) || String(b.fecha_inicio ?? '').localeCompare(String(a.fecha_inicio ?? '')));

  $('r-cohorte').innerHTML = cohortesPrograma.map((c) =>
    `<option value="${c.id}">${esc(c.nombre)}${c.abierta_a_readmision ? ' — abierta a readmisión' : ''}</option>`).join('');
  $('r-cohorte-ayuda').innerHTML = cohortesPrograma.some((c) => c.abierta_a_readmision)
    ? 'Se muestran primero las cohortes abiertas a readmisión.'
    : '<span class="urgente">No hay ninguna cohorte marcada como abierta a readmisión. Primero creala (o marcala) en la pantalla del programa; igual podés elegir otra.</span>';

  $('r-plan').innerHTML = planesPrograma.map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
  sugerirPlan();
  $('dlg-readmision').showModal();
}

function sugerirPlan() {
  const c = cohortesPrograma.find((x) => x.id === Number($('r-cohorte').value));
  if (c) $('r-plan').value = c.plan_id;
  ayudaPlanReadm();
}
function ayudaPlanReadm() {
  const p = planesPrograma.find((x) => x.id === Number($('r-plan').value));
  const f = $('r-fecha').value;
  let txt = 'Por defecto, el plan de la cohorte elegida.';
  if (p && readmActual && p.id !== readmActual.plan_id) txt += ' Como cambia el plan, se aplicarán las equivalencias (Res. 0793/2026) y conserva sus notas.';
  if (p?.vigente_hasta && f > p.vigente_hasta) txt = `<span class="urgente">El ${esc(p.nombre)} terminó el ${fecha(p.vigente_hasta)}: la readmisión debe hacerse por el plan sucesor.</span>`;
  $('r-plan-ayuda').innerHTML = txt;
}
$('r-cohorte').addEventListener('change', sugerirPlan);
$('r-plan').addEventListener('change', ayudaPlanReadm);
$('r-fecha').addEventListener('change', ayudaPlanReadm);

$('form-readmision').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!$('r-fecha').value) return errorEn($('r-error'), 'La fecha de readmisión es obligatoria.');
  const btn = $('r-guardar');
  btn.disabled = true;
  const { data: nuevaId, error } = await sb.rpc('readmitir', {
    p_inscripcion_id: readmActual.inscripcion_id, p_cohorte_id: Number($('r-cohorte').value),
    p_fecha: $('r-fecha').value, p_resolucion: $('r-res').value.trim() || null, p_plan_id: Number($('r-plan').value),
  });
  btn.disabled = false;
  if (error) return errorEn($('r-error'), error);
  $('dlg-readmision').close();
  const destino = cohortesPrograma.find((c) => c.id === Number($('r-cohorte').value));
  avisar(`${readmActual.apellido_nombre} fue readmitido/a en ${destino?.nombre ?? 'la cohorte elegida'}. Su plazo de 36 meses corre desde ${fecha($('r-fecha').value)}.`);
  await cargarTodo();
  if (destino && destino.id !== cohorteId && nuevaId) {
    mensajes.innerHTML += `<div class="aviso aviso-info"><a href="cohorte.html?id=${destino.id}">Ir a ${esc(destino.nombre)} →</a></div>`;
  }
});

// =====================================================================
// Confirmar egreso
// =====================================================================
let egresoActual = null;
function abrirEgreso(inscripcionId) {
  egresoActual = insc(inscripcionId);
  $('form-egreso').reset();
  $('g-error').innerHTML = '';
  $('g-sub').textContent = egresoActual.apellido_nombre;
  $('g-info').innerHTML = `Cumple todos los requisitos${egresoActual.tiene_trabajo_final ? ' (incluido el trabajo final)' : ''}.<br>
    Fecha de egreso: <strong>${fecha(egresoActual.fecha_egreso_calculada)}</strong>
    ${egresoActual.tiene_trabajo_final ? '(fecha de la defensa aprobada)' : '(última fecha de examen)'}.`;
  $('dlg-egreso').showModal();
}
$('form-egreso').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { error } = await sb.rpc('confirmar_egreso', {
    p_inscripcion_id: egresoActual.inscripcion_id, p_resolucion: $('g-res').value.trim() || null,
  });
  if (error) return errorEn($('g-error'), error);
  $('dlg-egreso').close();
  avisar(`Egreso confirmado: ${egresoActual.apellido_nombre}.`);
  await cargarTodo();
});

// =====================================================================
// Excel: modelos e importación
// =====================================================================
$('btn-modelo').addEventListener('click', (ev) => { ev.stopPropagation(); $('menu-modelo').hidden = !$('menu-modelo').hidden; });
document.addEventListener('click', () => { $('menu-modelo').hidden = true; });
$('menu-modelo').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-modelo]');
  if (!b) return;
  $('menu-modelo').hidden = true;
  try { await descargarModelo({ conNotas: b.dataset.modelo === '1', cohorte, obligaciones }); }
  catch (e) { avisar(e.message, 'error'); }
});

let registrosImp = [];
$('btn-importar').addEventListener('click', () => {
  $('form-importar').reset();
  $('imp-error').innerHTML = '';
  $('imp-previa').innerHTML = '';
  $('imp-guardar').disabled = true;
  $('imp-guardar').textContent = 'Importar';
  registrosImp = [];
  $('dlg-importar').showModal();
});

$('imp-archivo').addEventListener('change', async () => {
  const archivo = $('imp-archivo').files[0];
  $('imp-error').innerHTML = '';
  $('imp-previa').innerHTML = '<div class="cargando">Leyendo el archivo…</div>';
  $('imp-guardar').disabled = true;
  if (!archivo) { $('imp-previa').innerHTML = ''; return; }
  try {
    registrosImp = await leerArchivo(archivo, { obligaciones });
    await cruzarConBase(registrosImp, { programaId: cohorte.programa_id });
    const { html, validos } = tablaPrevia(registrosImp);
    $('imp-previa').innerHTML = html;
    $('imp-guardar').disabled = validos === 0;
    $('imp-guardar').textContent = `Importar ${numero(validos)} estudiante(s)`;
  } catch (e) {
    $('imp-previa').innerHTML = '';
    errorEn($('imp-error'), e);
  }
});

$('form-importar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('imp-guardar');
  btn.disabled = true;
  const res = await importar(registrosImp, { cohorteId }, (n, total) => { btn.textContent = `Importando ${n} de ${total}…`; });
  $('imp-previa').innerHTML = `<div class="aviso aviso-${res.fallos.length ? 'alerta' : 'ok'}">
      Se importaron <strong>${numero(res.ok)}</strong> estudiante(s) y <strong>${numero(res.notas)}</strong> calificación(es).
      ${res.fallos.length ? `<br>No se pudieron importar ${numero(res.fallos.length)}:<br>${res.fallos.map((f) => `Fila ${f.fila} (${esc(f.apellido)}): ${esc(f.error)}`).join('<br>')}` : ''}
    </div>`;
  btn.textContent = 'Listo';
  await cargarTodo();
});

// =====================================================================
// Trabajo final
// =====================================================================
let tfActual = null;

function abrirTF(inscripcionId) {
  const i = insc(inscripcionId);
  const tf = tfPorEstudiante.get(i.estudiante_id);
  tfActual = { i, tf };
  $('form-tf').reset();
  $('tf-error').innerHTML = '';
  $('tf-sub').textContent = i.apellido_nombre;
  $('tf-titulo').value = tf?.titulo ?? '';
  $('tf-director').value = tf?.director ?? '';
  $('tf-codirector').value = tf?.codirector ?? '';
  $('tf-avance').value = tf?.estado_avance ?? 'sin_iniciar';
  $('tf-obs').value = tf?.observaciones ?? '';
  const inst = tf?.instancias ?? [];
  $('tf-instancias').innerHTML = inst.length === 0
    ? '<div class="ayuda">Todavía no hay presentaciones ni defensas cargadas.</div>'
    : `<table class="tabla-mini"><thead><tr><th>N.º</th><th>Presentación</th><th>Defensa</th><th>Tribunal</th><th>Nota</th><th></th></tr></thead><tbody>
        ${inst.map((x) => `<tr>
          <td>${x.numero}</td><td>${fecha(x.fecha_presentacion)}</td><td>${fecha(x.fecha_defensa)}</td>
          <td>${esc(x.tribunal ?? '')}</td>
          <td>${x.nota == null ? '—' : `<strong>${x.nota}</strong> · ${esc(conceptoDe(x.nota))}`}</td>
          <td><button type="button" class="btn-link peligro" data-borrar-inst="${x.id}">Eliminar</button></td></tr>`).join('')}
      </tbody></table>`;
  $('tf-num').textContent = String((inst.at(-1)?.numero ?? 0) + 1);
  $('tf-concepto').textContent = '';
  $('dlg-tf').showModal();
}

$('tf-nota').addEventListener('input', () => {
  const v = $('tf-nota').value;
  $('tf-concepto').textContent = v === '' ? '' : `${conceptoDe(Number(v))}${apruebaTF(Number(v)) ? ' (aprobado)' : ''}`;
});

async function guardarDatosTF() {
  const { i, tf } = tfActual;
  const datos = {
    titulo: $('tf-titulo').value.trim() || null, director: $('tf-director').value.trim() || null,
    codirector: $('tf-codirector').value.trim() || null, estado_avance: $('tf-avance').value,
    observaciones: $('tf-obs').value.trim() || null,
  };
  if (tf) {
    const { error } = await sb.from('trabajos_finales').update(datos).eq('id', tf.id);
    if (error) throw error;
    return tf.id;
  }
  const { data, error } = await sb.from('trabajos_finales')
    .insert({ ...datos, estudiante_id: i.estudiante_id, programa_id: cohorte.programa_id }).select('id').single();
  if (error) throw error;
  return data.id;
}

$('form-tf').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const tfId = await guardarDatosTF();
    const nota = $('tf-nota').value;
    const hayInstancia = $('tf-fpres').value || $('tf-fdef').value || $('tf-tribunal').value.trim() || nota !== '';
    if (hayInstancia) {
      if (nota !== '' && !(Number(nota) >= 0 && Number(nota) <= 10 && Number.isInteger(Number(nota)))) throw new Error('La nota debe ser un número entero de 0 a 10.');
      if (nota !== '' && !$('tf-fdef').value) throw new Error('Para cargar la nota, completá la fecha de defensa (es la fecha de egreso).');
      const { error } = await sb.from('tf_instancias').insert({
        trabajo_final_id: tfId, numero: Number($('tf-num').textContent),
        fecha_presentacion: $('tf-fpres').value || null, fecha_defensa: $('tf-fdef').value || null,
        tribunal: $('tf-tribunal').value.trim() || null, nota: nota === '' ? null : Number(nota),
      });
      if (error) throw error;
    }
    $('dlg-tf').close();
    avisar(`Trabajo final guardado: ${tfActual.i.apellido_nombre}.`);
    await cargarTodo();
  } catch (e) {
    errorEn($('tf-error'), e);
  }
});

$('tf-instancias').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-borrar-inst]');
  if (!b || !confirm('¿Eliminar esta instancia? Queda registrado en la auditoría.')) return;
  const { error } = await sb.from('tf_instancias').delete().eq('id', b.dataset.borrarInst);
  if (error) return errorEn($('tf-error'), error);
  $('dlg-tf').close();
  avisar('Instancia eliminada.');
  await cargarTodo();
});

// =====================================================================
// Optativas: cuál eligió el estudiante
// =====================================================================
async function mostrarOptativa(i, o) {
  const opciones = obligaciones.filter((x) => x.grupo_optativo === o.grupo_optativo);
  const { data, error } = await sb.from('elecciones_optativas').select('obligacion_id')
    .eq('estudiante_id', i.estudiante_id).eq('plan_id', i.plan_id).eq('grupo_optativo', o.grupo_optativo).maybeSingle();
  if (error) return errorEn($('n-optativa'), error);
  const elegida = opciones.find((x) => x.id === data?.obligacion_id);
  const esta = elegida?.id === o.id;
  $('n-optativa').innerHTML = `<div class="aviso aviso-info">
      <strong>Optativa:</strong> se cursa una sola de estas opciones: ${opciones.map((x) => esc(x.nombre.replace(' (optativo)', ''))).join(' / ')}.<br>
      ${elegida ? `Opción elegida: <strong>${esc(elegida.nombre.replace(' (optativo)', ''))}</strong>.`
        : 'No hay una opción marcada: el sistema toma la que tenga aprobada y muestra la otra como “No aplica”.'}
      <div class="fila-btn" style="margin-top:8px">
        ${esta ? '' : '<button type="button" class="btn btn-secundario" data-elegir="1">Marcar esta como la elegida</button>'}
        ${elegida ? '<button type="button" class="btn-link peligro" data-elegir="0">Quitar la elección</button>' : ''}
      </div></div>`;
  $('n-optativa').onclick = async (ev) => {
    const b = ev.target.closest('[data-elegir]');
    if (!b) return;
    const q = b.dataset.elegir === '1'
      ? sb.from('elecciones_optativas').upsert({ estudiante_id: i.estudiante_id, plan_id: i.plan_id, grupo_optativo: o.grupo_optativo, obligacion_id: o.id })
      : sb.from('elecciones_optativas').delete().eq('estudiante_id', i.estudiante_id).eq('plan_id', i.plan_id).eq('grupo_optativo', o.grupo_optativo);
    const { error: e } = await q;
    if (e) return errorEn($('n-error'), e);
    $('dlg-nota').close();
    avisar(b.dataset.elegir === '1' ? `Optativa elegida: ${o.nombre.replace(' (optativo)', '')}.` : 'Se quitó la elección de optativa.');
    await cargarTodo();
  };
}

// =====================================================================
// Exportar la grilla a Excel (respeta búsqueda y filtros)
// =====================================================================
$('btn-exportar').addEventListener('click', async () => {
  const btn = $('btn-exportar');
  btn.disabled = true;
  try {
    const X = await xlsx();
    const hojas = obligaciones.filter((o) => o.es_calificable).sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo)); // asignaturas / obligaciones con nota, en orden del plan
    const madre = (o) => obligaciones.find((m) => m.id === o.padre_id);
    const titulo = (o) => `${o.codigo} · ${o.nombre.replace(' (optativo)', '')}`;
    const filas = filasFiltradas();
    const ENC = ['Apellido y nombre', 'Documento', 'Correo electrónico', 'Estado', 'Vigente', 'Plan', 'Fecha de inscripción', 'Vence',
      'Obligaciones faltantes'];

    const valorNota = (x) => {
      if (!x) return '';
      if (x.estado === 'no_aplica') return 'No aplica';
      if (x.via === 'cambio_plan') { const n = notaNumerica(x.calificacion_equivalencia); return n ?? (x.calificacion_equivalencia ?? 'Equivalencia'); }
      if (x.via === 'micromaestria') return 'Reconocido';
      const n = notaNumerica(x.calificacion_texto);
      if (n != null) return n;
      return x.calificacion_texto ?? '';
    };
    const valorVia = (x) => {
      if (!x) return '';
      if (x.estado === 'no_aplica') return 'No aplica (optativa no elegida)';
      if (x.estado === 'pendiente') return x.calificacion_texto ? `Sin nota (${x.calificacion_texto})` : 'Pendiente';
      if (x.via === 'cambio_plan') return `Equivalencia de ${x.origen_equivalencia ?? '—'}${x.calificacion_equivalencia ? ` · nota ${x.calificacion_equivalencia}` : ''}`;
      if (x.via === 'micromaestria') return x.detalle_reconocimiento ?? 'Reconocido por micromaestría';
      const base = x.estado === 'aprobado' ? 'Cursado' : (x.estado === 'ausente' ? 'Ausente' : 'No aprobado');
      return `${base}${x.tipo_intento === 'recuperatorio' ? ` (Recup. ${x.nro_recuperatorio})` : ''}${x.fecha ? ` · ${fecha(x.fecha)}` : ''}`;
    };
    const tfValor = (i) => {
      const tf = tfPorEstudiante.get(i.estudiante_id);
      const notas = (tf?.instancias ?? []).filter((x) => x.nota != null);
      const ap = notas.find((x) => apruebaTF(x.nota)) ?? notas.at(-1);
      return ap ? [ap.nota, conceptoDe(ap.nota), ap.fecha_defensa ? fecha(ap.fecha_defensa) : ''] : ['', tf ? (AVANCE_TF[tf.estado_avance] ?? '') : '', ''];
    };

    const base = (i) => [i.apellido_nombre, i.nro_documento ? `${i.tipo_documento ?? ''} ${i.nro_documento}`.trim() : '', i.email ?? '',
      ESTADOS[i.estado]?.nombre ?? i.estado, i.es_vigente ? 'Sí' : `No${i.readmitido_en ? ` (readmitido en ${i.readmitido_en})` : ''}`,
      planesPrograma.find((p) => p.id === i.plan_id)?.nombre ?? '', fecha(i.fecha_inscripcion),
      i.alcance === 'carrera' ? fecha(i.fecha_vencimiento) : 'Solo micromaestrías', i.faltantes];

    const encNotas = [...ENC, ...hojas.map((o) => (madre(o) ? `${titulo(o)} [${madre(o).codigo}]` : titulo(o))),
      ...(conTF ? ['Trabajo final · Nota', 'Trabajo final · Concepto', 'Trabajo final · Fecha de defensa'] : [])];
    const otroPlan = (i) => i.plan_id !== cohorte.plan_id;
    const notas = [encNotas, ...filas.map((i) => [...base(i),
      ...hojas.map((o) => (otroPlan(i) ? 'Otro plan' : valorNota(celdas.get(`${i.inscripcion_id}:${o.id}`)))),
      ...(conTF ? tfValor(i) : [])])];
    const vias = [[...ENC, ...hojas.map(titulo)], ...filas.map((i) => [...base(i),
      ...hojas.map((o) => (otroPlan(i) ? 'Otro plan' : valorVia(celdas.get(`${i.inscripcion_id}:${o.id}`))))])];

    const hNotas = X.utils.aoa_to_sheet(notas);
    hNotas['!cols'] = encNotas.map((e, k) => ({ wch: k === 0 ? 34 : k < ENC.length ? 16 : 12 }));
    const hVias = X.utils.aoa_to_sheet(vias);
    hVias['!cols'] = vias[0].map((e, k) => ({ wch: k === 0 ? 34 : k < ENC.length ? 16 : 30 }));
    const datos = X.utils.aoa_to_sheet([
      ['Programa', $('titulo').textContent], ['Cohorte', cohorte.nombre], ['Plan de la cohorte', cohorte.plan_nombre],
      ['Exportado el', fecha(new Date().toISOString())], ['Estudiantes exportados', filas.length],
      ['Filtros aplicados', [$('buscar').value && `búsqueda "${$('buscar').value}"`, $('filtro-estado').value && `estado ${$('filtro-estado').selectedOptions[0].text}`,
        !$('ver-historicos').checked && 'sin históricos'].filter(Boolean).join(', ') || 'ninguno'],
      [], ['Escala de notas de módulos', '0 a 5 = No aprobado · 6 a 10 = Aprobado'],
      ['Celda vacía', 'Sin nota'], ['Hoja "Cómo se aprobó"', 'Indica si cada nota es de cursado, equivalencia (con su módulo de origen) o reconocimiento'],
      [], ['Datos personales protegidos (Ley 25.326). No compartir por medios inseguros.'],
    ]);
    datos['!cols'] = [{ wch: 28 }, { wch: 90 }];

    const libro = X.utils.book_new();
    X.utils.book_append_sheet(libro, hNotas, 'Notas');
    X.utils.book_append_sheet(libro, hVias, 'Cómo se aprobó');
    X.utils.book_append_sheet(libro, datos, 'Datos');
    const hoy = new Date().toISOString().slice(0, 10).split('-').reverse().join('-');
    X.writeFile(libro, `Notas_${cohorte.nombre.replace(/\W+/g, '_')}_${hoy}.xlsx`);
  } catch (e) {
    avisar(e.message ?? String(e), 'error');
  } finally {
    btn.disabled = false;
  }
});

await cargarTodo();
// Atajo desde el perfil: cohorte.html?id=X&readmitir=<inscripción>
const pedirReadm = Number(new URLSearchParams(location.search).get('readmitir'));
if (pedirReadm && insc(pedirReadm)) abrirReadmision(pedirReadm);
