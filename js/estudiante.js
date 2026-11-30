import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, chipEstado, ESTADOS, mostrarError, traerTodo } from './comun.js?v=202611300132';

await exigirSesion();
prepararEncabezado();

const estudianteId = Number(new URLSearchParams(location.search).get('id'));
if (!estudianteId) location.replace('dashboard.html');

const $ = (id) => document.getElementById(id);
document.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

function avisar(texto, tipo = 'ok') {
  $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
  if (tipo === 'ok') setTimeout(() => { $('mensajes').innerHTML = ''; }, 6000);
}
const errorEn = (cont, e) => { cont.innerHTML = `<div class="aviso aviso-error">${esc(e?.message ?? e)}</div>`; };

// "8 (ocho)" -> 8 (misma regla que la base)
function notaNumerica(t) {
  const m = String(t ?? '').trim().match(/^(\d{1,2})(\s*\(.*\))?$/);
  const n = m ? Number(m[1]) : null;
  return n != null && n <= 10 ? n : null;
}
const RESULTADO = { aprobado: 'Aprobado', desaprobado: 'No aprobado', ausente: 'Ausente' };
const AVANCE_TF = { sin_iniciar: 'Sin iniciar', en_elaboracion: 'En elaboración', presentado: 'Presentado', en_evaluacion: 'En evaluación', finalizado: 'Finalizado' };
const ORIGEN = { alta: 'Alta', manual: 'Cambio manual', automatico: 'Automático (plazo vencido)', readmision: 'Readmisión', egreso: 'Egreso confirmado' };

let est, inscripciones = [], vigentes = [], tipos = [], docs = [], micros = [], tramos = [];

// =====================================================================
// Carga
// =====================================================================
async function cargarTodo() {
  const [r1, r2, r3, r4, r5, r6] = await Promise.all([
    sb.from('estudiantes').select('*').eq('id', estudianteId).single(),
    sb.from('v_resumen_inscripcion').select('*').eq('estudiante_id', estudianteId).order('fecha_inscripcion'),
    sb.from('tipos_documentacion').select('*').order('orden'),
    sb.from('documentacion').select('*').eq('estudiante_id', estudianteId),
    sb.from('intentos_examen').select('*').eq('estudiante_id', estudianteId).order('fecha_examen', { nullsFirst: true }).order('id'),
    sb.from('certificados_micro').select('*').eq('estudiante_id', estudianteId),
  ]);
  const err = [r1, r2, r3, r4, r5, r6].find((r) => r.error)?.error;
  if (err) { mostrarError($('calificaciones'), err); return; }
  est = r1.data; inscripciones = r2.data; tipos = r3.data; docs = r4.data;
  const intentos = r5.data, certs = r6.data;
  vigentes = inscripciones.filter((i) => i.es_vigente);

  const programas = [...new Set(inscripciones.map((i) => i.programa_id))];
  const planes = [...new Set(inscripciones.map((i) => i.plan_id))];
  const insIds = inscripciones.map((i) => i.inscripcion_id);

  const [r7, r8, r9, r10, r11, r12] = await Promise.all([
    sb.from('obligaciones_curriculares').select('id, plan_id, padre_id, codigo, nombre, orden, es_calificable, grupo_optativo, micromaestria_id').in('plan_id', planes.length ? planes : [0]),
    sb.from('micromaestrias').select('*').in('programa_id', programas.length ? programas : [0]).order('numero'),
    insIds.length ? sb.from('historial_estados').select('*').in('inscripcion_id', insIds).order('fecha') : Promise.resolve({ data: [] }),
    sb.from('trabajos_finales').select('*').eq('estudiante_id', estudianteId),
    vigentes.length ? traerTodo((d, h) => sb.from('v_estado_obligaciones').select('*').in('inscripcion_id', vigentes.map((v) => v.inscripcion_id)).range(d, h)) : Promise.resolve({ data: [] }),
    sb.from('planes_estudio').select('id, nombre'),
  ]);
  const err2 = [r7, r8, r9, r10, r11, r12].find((r) => r.error)?.error;
  if (err2) { mostrarError($('calificaciones'), err2); return; }
  const obligaciones = r7.data; micros = r8.data;
  const historial = r9.data, tfs = r10.data, estadoObl = r11.data;
  const nombrePlan = new Map(r12.data.map((p) => [p.id, p.nombre]));

  // TF: instancias y escala
  let instancias = [];
  if (tfs.length) {
    const r = await sb.from('tf_instancias').select('*').in('trabajo_final_id', tfs.map((t) => t.id)).order('numero');
    if (r.error) { mostrarError($('tf'), r.error); return; }
    instancias = r.data;
  }
  const escalaId = vigentes[0] ? (await sb.from('programas').select('escala_tf_id').eq('id', vigentes[0].programa_id).single()).data?.escala_tf_id : null;
  tramos = escalaId ? (await sb.from('escala_tramos').select('*').eq('escala_id', escalaId)).data ?? [] : [];

  dibujarEncabezado();
  dibujarCalificaciones(estadoObl, obligaciones, intentos);
  dibujarOtrosPlanes(intentos, obligaciones, nombrePlan);
  dibujarDatos();
  dibujarDocumentacion();
  dibujarTF(tfs, instancias);
  dibujarCertificados(certs);
  dibujarInscripciones();
  dibujarHistorial(historial);
}

// =====================================================================
// Encabezado
// =====================================================================
function dibujarEncabezado() {
  const nombre = `${est.apellido}${est.nombre ? `, ${est.nombre}` : ''}`;
  document.title = `${nombre} · Gestión de Posgrado FCE`;
  $('titulo').textContent = nombre;
  $('subtitulo').textContent = [est.tipo_documento && est.nro_documento ? `${est.tipo_documento} ${est.nro_documento}` : 'Sin documento cargado',
    est.legajo ? `Legajo ${est.legajo}` : null, est.email].filter(Boolean).join(' · ');

  $('perfil-estado').innerHTML = vigentes.map((i) => {
    const botones = [`<button class="mini-btn claro" data-estado="${i.inscripcion_id}">Cambiar estado</button>`];
    if (['abandono', 'baja'].includes(i.estado)) botones.push(`<a class="mini-btn claro" href="cohorte.html?id=${i.cohorte_id}&readmitir=${i.inscripcion_id}">↻ Readmisión</a>`);
    if (i.cumple_requisitos) botones.push(`<button class="mini-btn egreso" data-egreso="${i.inscripcion_id}">Confirmar egreso</button>`);
    return `<div class="perfil-insc">
      ${chipEstado(i.estado)}
      <a href="cohorte.html?id=${i.cohorte_id}" class="perfil-coh">${esc(i.programa_codigo)} · ${esc(i.cohorte_nombre)}</a>
      <span>${esc(i.plan_nombre)}</span>
      <span>Inscripción ${fecha(i.fecha_inscripcion)}</span>
      ${i.alcance === 'micromaestrias' ? '<span>Solo micromaestrías</span>' : ''}
      ${i.estado !== 'egresado' && i.alcance === 'carrera' ? `<span>Vence ${fecha(i.fecha_vencimiento)}</span>` : ''}
      ${i.estado === 'egresado' && i.fecha_egreso ? `<span>Egresó ${fecha(i.fecha_egreso)}</span>` : ''}
      ${i.cumple_requisitos ? '<span class="cumple-claro">✓ Cumple requisitos para egresar</span>' : ''}
      ${i.titulo_extranjero ? '<span class="nota-ext">Título extranjero</span>' : ''}
      <span class="botonera">${botones.join('')}</span>
    </div>`;
  }).join('') || '<div class="perfil-insc">Sin inscripción vigente</div>';
}

// =====================================================================
// Calificaciones del plan vigente (nota siempre visible)
// =====================================================================
function textoIntento(t) {
  const tipo = t.tipo === 'regular' ? 'Regular' : `Recup. ${t.nro_recuperatorio}`;
  return `${tipo}: <strong>${esc(t.calificacion_texto ?? '')}</strong>${t.resultado ? '' : ' <span class="tenue">(sin nota)</span>'}${t.fecha_examen ? ` · ${fecha(t.fecha_examen)}` : ''}`;
}

function dibujarCalificaciones(estadoObl, obligaciones, intentos) {
  const cont = $('calificaciones');
  if (!vigentes.length) { cont.innerHTML = '<div class="vacio">No tiene inscripción vigente.</div>'; $('falta').innerHTML = ''; return; }

  const bloques = [];
  const faltan = [];
  for (const ins of vigentes) {
    const filas = estadoObl.filter((x) => x.inscripcion_id === ins.inscripcion_id).sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo));
    const porId = new Map(filas.map((x) => [x.obligacion_id, x]));
    const micro = (id) => { const m = micros.find((y) => y.id === id); return m ? `Micro ${m.numero}` : ''; };

    const html = filas.filter((x) => !x.padre_id).map((m) => {
      const hijos = filas.filter((h) => h.padre_id === m.obligacion_id);
      const filaDe = (x, sangria) => {
        const nota = notaNumerica(x.calificacion_texto) ?? (x.via === 'cambio_plan' ? notaNumerica(x.calificacion_equivalencia) : null);
        const intentosX = intentos.filter((t) => t.obligacion_id === x.obligacion_id);
        let resultado = x.estado === 'no_aplica' ? 'No aplica' : x.estado === 'pendiente' ? 'Pendiente' : (RESULTADO[x.estado] ?? x.estado);
        let via = '';
        if (x.estado === 'aprobado' && x.via === 'cambio_plan') via = `Equivalencia de ${x.origen_equivalencia ?? '—'}${x.calificacion_equivalencia ? ` (nota ${x.calificacion_equivalencia})` : ''}`;
        else if (x.estado === 'aprobado' && x.via === 'micromaestria') via = x.detalle_reconocimiento ?? 'Reconocido por micromaestría';
        else if (x.estado === 'aprobado') via = 'Cursado';
        const notaTxt = nota != null ? String(nota) : (x.calificacion_texto && x.estado !== 'pendiente' ? esc(x.calificacion_texto) : '—');
        const clase = x.estado === 'aprobado' ? 'n-ok' : ['desaprobado', 'ausente'].includes(x.estado) ? 'n-mal' : 'n-pend';
        if (x.es_calificable && ['pendiente', 'desaprobado', 'ausente'].includes(x.estado)) faltan.push(x);
        return `<tr class="${sangria ? 'fila-hija' : ''}">
          <td>${esc(x.codigo)}</td>
          <td>${esc(x.nombre)}${x.grupo_optativo ? ' <span class="etiqueta">Optativa</span>' : ''}</td>
          <td>${esc(micro(x.micromaestria_id))}</td>
          <td class="col-nota ${clase}">${notaTxt}</td>
          <td>${esc(resultado)}${x.tipo_intento === 'recuperatorio' && x.via === 'cursado' ? ` <span class="tag-recup">Recup. ${x.nro_recuperatorio}</span>` : ''}</td>
          <td>${fecha(x.fecha)}</td>
          <td class="via">${esc(via)}</td>
          <td>${fecha(x.fecha_regularidad)}</td>
          <td class="intentos">${intentosX.map(textoIntento).join('<br>') || '<span class="tenue">—</span>'}</td>
        </tr>`;
      };
      if (!hijos.length) return filaDe(m, false);
      const notasMod = hijos.map((h) => {
        const n = notaNumerica(h.calificacion_texto) ?? (h.via === 'cambio_plan' ? notaNumerica(h.calificacion_equivalencia) : null);
        return n != null ? String(n) : '—';
      }).join(' · ');
      return `<tr class="fila-modulo"><td>${esc(m.codigo)}</td><td colspan="2">${esc(m.nombre)} · ${esc(micro(m.micromaestria_id))}</td>
        <td class="col-nota">${notasMod}</td><td colspan="5">${m.estado === 'aprobado' ? 'Módulo aprobado' : `${numero(m.hijos_aprobados)} de ${numero(m.hijos_total)} aprobadas`}</td></tr>`
        + hijos.map((h) => filaDe(h, true)).join('');
    }).join('');

    bloques.push(`${vigentes.length > 1 ? `<div class="sub-tabla">${esc(ins.programa_nombre)} · ${esc(ins.plan_nombre)}</div>` : ''}
      <table class="tabla-notas">
        <thead><tr><th>Código</th><th>Asignatura / obligación</th><th>Micro</th><th>Nota</th><th>Resultado</th><th>Fecha</th><th>Cómo se aprobó</th><th>Regularidad</th><th>Historial de intentos</th></tr></thead>
        <tbody>${html}</tbody>
      </table>`);
    $('calif-ayuda').innerHTML = `${esc(ins.plan_nombre)} · Aprobadas ${numero(ins.aprobadas)} de ${numero(ins.total_requeridas)}. Para cargar o corregir notas, usá la <a href="cohorte.html?id=${ins.cohorte_id}">grilla de la cohorte</a>.`;
  }
  cont.innerHTML = bloques.join('');

  // Qué le falta (las optativas se cuentan una vez por grupo)
  const grupos = new Map();
  const lista = [];
  for (const x of faltan) {
    if (x.grupo_optativo) {
      if (!grupos.has(x.grupo_optativo)) grupos.set(x.grupo_optativo, []);
      grupos.get(x.grupo_optativo).push(x);
    } else lista.push(`<li><strong>${esc(x.codigo)}</strong> · ${esc(x.nombre)}${x.estado !== 'pendiente' ? ` <span class="urgente">(${esc(RESULTADO[x.estado])}${x.calificacion_texto ? `: ${esc(x.calificacion_texto)}` : ''})</span>` : ''}</li>`);
  }
  for (const [, opciones] of grupos) {
    lista.push(`<li><strong>Optativa</strong> (una de): ${opciones.map((o) => esc(o.nombre.replace(' (optativo)', ''))).join(' / ')}</li>`);
  }
  const tfPend = vigentes.some((i) => i.tiene_trabajo_final && !i.tf_aprobado);
  if (tfPend) lista.push('<li><strong>Trabajo final</strong> (sin aprobar)</li>');
  $('falta').innerHTML = lista.length
    ? `<div class="tarjeta"><ul class="lista-falta">${lista.join('')}</ul></div>`
    : '<div class="aviso aviso-ok">No le falta nada del plan vigente.</div>';
}

function dibujarOtrosPlanes(intentos, obligaciones, nombrePlan) {
  const planesVig = new Set(vigentes.map((v) => v.plan_id));
  const oblPorId = new Map(obligaciones.map((o) => [o.id, o]));
  const otros = intentos.filter((t) => { const o = oblPorId.get(t.obligacion_id); return o && !planesVig.has(o.plan_id); });
  $('sec-otros').hidden = otros.length === 0;
  if (!otros.length) return;
  otros.sort((a, b) => (oblPorId.get(a.obligacion_id).orden - oblPorId.get(b.obligacion_id).orden));
  $('otros-planes').innerHTML = `<table class="tabla-notas"><thead><tr><th>Plan</th><th>Código</th><th>Módulo / obligación</th><th>Nota</th><th>Resultado</th><th>Intento</th><th>Fecha</th></tr></thead><tbody>
    ${otros.map((t) => { const o = oblPorId.get(t.obligacion_id); const n = notaNumerica(t.calificacion_texto); return `<tr>
      <td>${esc(nombrePlan.get(o.plan_id) ?? '')}</td><td>${esc(o.codigo)}</td><td>${esc(o.nombre)}</td>
      <td class="col-nota ${t.resultado === 'aprobado' ? 'n-ok' : t.resultado ? 'n-mal' : 'n-pend'}">${n != null ? n : esc(t.calificacion_texto ?? '')}</td>
      <td>${t.resultado ? esc(RESULTADO[t.resultado]) : '<span class="tenue">Sin nota</span>'}</td>
      <td>${t.tipo === 'regular' ? 'Regular' : `Recup. ${t.nro_recuperatorio}`}</td><td>${fecha(t.fecha_examen)}</td></tr>`; }).join('')}
  </tbody></table>`;
}

// =====================================================================
// Datos personales
// =====================================================================
const CAMPOS = [
  ['Apellido', 'apellido'], ['Nombre', 'nombre'], ['Documento', (e) => e.nro_documento ? `${e.tipo_documento ?? ''} ${e.nro_documento}` : null],
  ['Fecha de nacimiento', (e) => e.fecha_nacimiento ? fecha(e.fecha_nacimiento) : null], ['Nacionalidad', 'nacionalidad'],
  ['Correo electrónico', 'email'], ['Teléfono', 'telefono'], ['Domicilio', 'domicilio'],
  ['Título de grado', 'titulo_grado'], ['Universidad de egreso', 'universidad_egreso'], ['Año de egreso', 'anio_egreso'],
  ['País del título', 'pais_titulo'], ['Legajo', 'legajo'], ['Resolución de admisión', 'resolucion_admision'],
  ['Expediente de admisión', 'expediente_admision'], ['Observaciones', 'observaciones'],
];
function dibujarDatos() {
  $('datos').innerHTML = `<dl class="datos">${CAMPOS.map(([etq, c]) => {
    const v = typeof c === 'function' ? c(est) : est[c];
    return `<dt>${esc(etq)}</dt><dd>${v != null && v !== '' ? esc(v) : '<span class="tenue">—</span>'}</dd>`;
  }).join('')}</dl>`;
}

const MAPA_FORM = { apellido: 'd-apellido', nombre: 'd-nombre', tipo_documento: 'd-tipodoc', nro_documento: 'd-nrodoc', fecha_nacimiento: 'd-nac',
  nacionalidad: 'd-nacionalidad', email: 'd-email', telefono: 'd-tel', domicilio: 'd-domicilio', titulo_grado: 'd-titulo',
  universidad_egreso: 'd-univ', anio_egreso: 'd-anio', pais_titulo: 'd-pais', legajo: 'd-legajo', resolucion_admision: 'd-resadm',
  expediente_admision: 'd-expadm', observaciones: 'd-obs' };

$('btn-editar').addEventListener('click', () => {
  $('d-error').innerHTML = '';
  for (const [campo, id] of Object.entries(MAPA_FORM)) $(id).value = est[campo] ?? '';
  $('dlg-datos').showModal();
});
$('form-datos').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const datos = {};
  for (const [campo, id] of Object.entries(MAPA_FORM)) {
    const v = $(id).value.trim();
    datos[campo] = v === '' ? null : v;
  }
  if (!datos.apellido) return errorEn($('d-error'), 'El apellido es obligatorio.');
  datos.anio_egreso = datos.anio_egreso ? Number(datos.anio_egreso) : null;
  if (datos.nro_documento && !datos.tipo_documento) datos.tipo_documento = 'DNI';
  if (!datos.nro_documento) datos.tipo_documento = null;
  const { error } = await sb.from('estudiantes').update(datos).eq('id', estudianteId);
  if (error) return errorEn($('d-error'), error.code === '23505' ? 'Ese documento o legajo ya está registrado para otra persona.' : error);
  $('dlg-datos').close();
  avisar('Datos guardados.');
  await cargarTodo();
});

// =====================================================================
// Documentación
// =====================================================================
function dibujarDocumentacion() {
  $('documentacion').innerHTML = tipos.map((t) => {
    const d = docs.find((x) => x.tipo_codigo === t.codigo);
    return `<div class="doc-fila">
      <label class="check"><input type="checkbox" data-doc="${t.codigo}" ${d?.entregado ? 'checked' : ''}> ${esc(t.nombre)}</label>
      <input type="date" data-doc-fecha="${t.codigo}" value="${d?.fecha_entrega ?? ''}" aria-label="Fecha de entrega de ${esc(t.nombre)}">
    </div>`;
  }).join('') + '<div class="ayuda">Los cambios se guardan solos.</div>';
}
$('documentacion').addEventListener('change', async (ev) => {
  const codigo = ev.target.dataset.doc ?? ev.target.dataset.docFecha;
  if (!codigo) return;
  const entregado = $('documentacion').querySelector(`[data-doc="${codigo}"]`).checked;
  const fechaEnt = $('documentacion').querySelector(`[data-doc-fecha="${codigo}"]`).value || null;
  const { error } = await sb.from('documentacion').upsert(
    { estudiante_id: estudianteId, tipo_codigo: codigo, entregado, fecha_entrega: fechaEnt },
    { onConflict: 'estudiante_id,tipo_codigo' });
  if (error) return avisar(error.message, 'error');
  const r = await sb.from('documentacion').select('*').eq('estudiante_id', estudianteId);
  docs = r.data ?? docs;
  avisar('Documentación actualizada.');
});

// =====================================================================
// Trabajo final (lectura; se edita desde la grilla de la cohorte)
// =====================================================================
const tramoDe = (n) => tramos.find((t) => n >= t.nota_min && n <= t.nota_max);
const conceptoDe = (n) => tramoDe(n)?.concepto ?? (n >= 6 ? 'Aprobado' : 'No Aprobado');
function dibujarTF(tfs, instancias) {
  const coh = vigentes[0];
  const enlace = coh ? `<a href="cohorte.html?id=${coh.cohorte_id}">grilla de la cohorte</a> (columna Trabajo final)` : 'grilla de la cohorte';
  if (!tfs.length) { $('tf').innerHTML = `<div class="tenue">Sin cargar.</div><div class="ayuda">Se carga desde la ${enlace}.</div>`; return; }
  $('tf').innerHTML = tfs.map((t) => {
    const inst = instancias.filter((x) => x.trabajo_final_id === t.id);
    return `<dl class="datos">
        <dt>Título</dt><dd>${esc(t.titulo ?? '—')}</dd>
        <dt>Director/a</dt><dd>${esc(t.director ?? '—')}</dd>
        <dt>Codirector/a</dt><dd>${esc(t.codirector ?? '—')}</dd>
        <dt>Estado de avance</dt><dd>${esc(AVANCE_TF[t.estado_avance] ?? t.estado_avance)}</dd>
      </dl>
      ${inst.length ? `<table class="tabla-mini"><thead><tr><th>N.º</th><th>Presentación</th><th>Defensa</th><th>Tribunal</th><th>Nota</th></tr></thead><tbody>
        ${inst.map((x) => `<tr><td>${x.numero}</td><td>${fecha(x.fecha_presentacion)}</td><td>${fecha(x.fecha_defensa)}</td><td>${esc(x.tribunal ?? '')}</td>
          <td>${x.nota == null ? '—' : `<strong class="${x.nota >= 6 ? 'n-ok' : 'n-mal'}">${x.nota}</strong> · ${esc(conceptoDe(x.nota))}`}</td></tr>`).join('')}
      </tbody></table>` : '<div class="tenue">Sin presentaciones ni defensas cargadas.</div>'}
      <div class="ayuda">Se edita desde la ${enlace}.</div>`;
  }).join('');
}

// =====================================================================
// Certificados de micromaestría
// =====================================================================
function dibujarCertificados(certs) {
  $('certificados').innerHTML = certs.length ? `<table class="tabla-mini"><thead><tr><th>Micro</th><th>Aprobación</th><th>Asistencia</th><th>Certificado</th><th>Emisión</th><th></th></tr></thead><tbody>
    ${certs.map((c) => { const m = micros.find((x) => x.id === c.micromaestria_id); return `<tr>
      <td>${m ? `Micro ${m.numero}` : ''}</td><td>${fecha(c.fecha_aprobacion)}</td><td>${c.asistencia_pct != null ? `${c.asistencia_pct}%` : '—'}</td>
      <td>${esc(c.nro_certificado ?? '—')}</td><td>${fecha(c.fecha_emision)}</td>
      <td>${c.fecha_aprobacion ? `<button type="button" class="btn-link" data-reconocer="${c.micromaestria_id}">Aplicar reconocimiento (Acta 55)</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table>` : '<div class="tenue">No tiene certificados de micromaestría cargados.</div>';
}
$('btn-cert').addEventListener('click', () => {
  $('form-cert').reset();
  $('c-error').innerHTML = '';
  $('c-micro').innerHTML = micros.map((m) => `<option value="${m.id}">Micro ${m.numero} · ${esc(m.nombre)}</option>`).join('');
  $('dlg-cert').showModal();
});
$('form-cert').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const asist = $('c-asist').value;
  const { error } = await sb.from('certificados_micro').upsert({
    estudiante_id: estudianteId, micromaestria_id: Number($('c-micro').value),
    fecha_aprobacion: $('c-fapr').value || null, asistencia_pct: asist === '' ? null : Number(asist),
    nro_certificado: $('c-nro').value.trim() || null, fecha_emision: $('c-femi').value || null,
  }, { onConflict: 'estudiante_id,micromaestria_id' });
  if (error) return errorEn($('c-error'), error);
  $('dlg-cert').close();
  avisar('Certificado guardado.');
  await cargarTodo();
});
$('certificados').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-reconocer]');
  if (!b) return;
  if (!confirm('Se van a dar por aprobadas (sin nota) las asignaturas que esta micro reconoce según el Acta 55, en el plan vigente del estudiante. ¿Continuar?')) return;
  const res = prompt('N.º de resolución (opcional):') ?? null;
  const { data, error } = await sb.rpc('aplicar_reconocimiento_micro', {
    p_estudiante_id: estudianteId, p_micromaestria_id: Number(b.dataset.reconocer), p_resolucion: res?.trim() || null,
  });
  if (error) return avisar(error.message, 'error');
  avisar(`Se reconocieron ${data} asignatura(s).`);
  await cargarTodo();
});

// =====================================================================
// Cohortes e historial
// =====================================================================
function dibujarInscripciones() {
  $('inscripciones').innerHTML = `<table><thead><tr><th>Programa</th><th>Cohorte / edición</th><th>Plan</th><th>Ingreso</th><th>Fecha</th><th>Vence</th><th>Estado</th><th></th></tr></thead><tbody>
    ${inscripciones.map((i) => `<tr class="${i.es_vigente ? '' : 'fila-historica-perfil'}">
      <td>${esc(i.programa_codigo)}</td>
      <td><a href="cohorte.html?id=${i.cohorte_id}">${esc(i.cohorte_nombre)}</a></td>
      <td>${esc(i.plan_nombre)}</td>
      <td>${i.tipo_ingreso === 'readmision' ? 'Readmisión' : 'Inscripción'}${i.resolucion ? ` · ${esc(i.resolucion)}` : ''}</td>
      <td>${fecha(i.fecha_inscripcion)}</td><td>${fecha(i.fecha_vencimiento)}</td>
      <td>${chipEstado(i.estado)}</td>
      <td>${i.es_vigente ? '<strong>Vigente</strong>' : `Histórica${i.readmitido_en ? ` · readmitido en ${esc(i.readmitido_en)}` : ''}`}</td>
    </tr>`).join('')}</tbody></table>`;
}

function dibujarHistorial(historial) {
  const cohDe = new Map(inscripciones.map((i) => [i.inscripcion_id, i.cohorte_nombre]));
  $('historial').innerHTML = historial.length ? `<table><thead><tr><th>Fecha</th><th>Cohorte</th><th>De</th><th>A</th><th>Origen</th><th>Motivo</th><th>Resolución</th></tr></thead><tbody>
    ${historial.slice().reverse().map((h) => `<tr>
      <td>${fecha(h.fecha)}</td><td>${esc(cohDe.get(h.inscripcion_id) ?? '')}</td>
      <td>${h.estado_anterior ? chipEstado(h.estado_anterior) : '—'}</td><td>${chipEstado(h.estado_nuevo)}</td>
      <td>${esc(ORIGEN[h.origen] ?? h.origen)}</td><td>${esc(h.motivo ?? '')}</td><td>${esc(h.resolucion ?? '')}</td></tr>`).join('')}
    </tbody></table>` : '<div class="vacio">Sin movimientos.</div>';
}

// =====================================================================
// Acciones del encabezado: cambiar estado y confirmar egreso
// =====================================================================
let insActual = null;
$('perfil-estado').addEventListener('click', (ev) => {
  const e = ev.target.closest('[data-estado]');
  const g = ev.target.closest('[data-egreso]');
  if (e) {
    insActual = vigentes.find((i) => i.inscripcion_id === Number(e.dataset.estado));
    $('form-estado').reset(); $('e-error').innerHTML = '';
    $('e-sub').textContent = `Estado actual: ${ESTADOS[insActual.estado]?.nombre ?? insActual.estado} · ${insActual.cohorte_nombre}`;
    $('e-estado').value = insActual.estado;
    $('dlg-estado').showModal();
  }
  if (g) {
    insActual = vigentes.find((i) => i.inscripcion_id === Number(g.dataset.egreso));
    $('form-egreso').reset(); $('g-error').innerHTML = '';
    $('g-info').innerHTML = `Cumple todos los requisitos. Fecha de egreso: <strong>${fecha(insActual.fecha_egreso_calculada)}</strong>
      ${insActual.tiene_trabajo_final ? '(fecha de la defensa aprobada)' : '(última fecha de examen)'}.`;
    $('dlg-egreso').showModal();
  }
});
$('form-estado').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nuevo = $('e-estado').value;
  if (nuevo === insActual.estado) { $('dlg-estado').close(); return; }
  const { error } = await sb.rpc('cambiar_estado', {
    p_inscripcion_id: insActual.inscripcion_id, p_estado: nuevo,
    p_motivo: $('e-motivo').value.trim() || null, p_resolucion: $('e-res').value.trim() || null,
  });
  if (error) return errorEn($('e-error'), error);
  $('dlg-estado').close();
  avisar(`Estado actualizado a ${ESTADOS[nuevo].nombre}.`);
  await cargarTodo();
});
$('form-egreso').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const { error } = await sb.rpc('confirmar_egreso', { p_inscripcion_id: insActual.inscripcion_id, p_resolucion: $('g-res').value.trim() || null });
  if (error) return errorEn($('g-error'), error);
  $('dlg-egreso').close();
  avisar('Egreso confirmado.');
  await cargarTodo();
});

await cargarTodo();
