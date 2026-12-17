import { abrirFormPrograma, eliminarPrograma, abrirFormPlan, eliminarPlan, abrirEditorObligaciones } from './admin_programas.js?v=202612171509';
import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, chipEstado, TIPOS_PROGRAMA, mostrarError } from './comun.js?v=202612171509';

await exigirSesion();
prepararEncabezado();

const programaId = Number(new URLSearchParams(location.search).get('id'));
const lista = document.getElementById('lista');
const mensajes = document.getElementById('mensajes');

if (!programaId) {
  location.replace('dashboard.html');
}

// ---------- Datos del programa y sus planes ----------
const [{ data: prog, error: e1 }, { data: planes, error: e2 }] = await Promise.all([
  sb.from('v_dashboard_programas').select('*').eq('programa_id', programaId).single(),
  sb.from('planes_estudio').select('id, nombre, tiene_trabajo_final, vigente_hasta, aviso_pendiente').eq('programa_id', programaId).order('nombre', { ascending: false }),
]);

if (e1 || e2) {
  mostrarError(lista, e1 ?? e2);
  throw e1 ?? e2;
}

const esCurso = prog.tipo === 'curso';
const UNIDAD = esCurso ? 'edición' : 'cohorte';
const UNIDAD_MAY = esCurso ? 'Edición' : 'Cohorte';

document.title = `${prog.codigo} · Gestión de Posgrado FCE`;
document.getElementById('titulo').textContent = prog.nombre;
document.getElementById('subtitulo').textContent = `${TIPOS_PROGRAMA[prog.tipo] ?? prog.tipo} · ${prog.codigo}`;
document.getElementById('titulo-lista').textContent = esCurso ? 'Ediciones' : 'Cohortes';
document.getElementById('btn-nueva').textContent = `Nueva ${UNIDAD}`;

document.getElementById('contadores').innerHTML = [
  ['Total vigentes', prog.total], ['Activos', prog.activos], ['Readmitidos', prog.readmitidos],
  ['Abandonó', prog.abandonos], ['Bajas', prog.bajas], ['Egresados', prog.egresados],
  ['Cumplen req.', prog.cumplen_requisitos],
].map(([etq, val]) => `<div class="contador"><div class="etq">${esc(etq)}</div><div class="val">${numero(val)}</div></div>`).join('');

if (prog.en_plan_vencido > 0) {
  mensajes.innerHTML = `<div class="aviso aviso-alerta">⚠ <strong>${numero(prog.en_plan_vencido)}</strong> estudiante(s) siguen en un plan vencido.</div>`;
}

const hoy = new Date().toISOString().slice(0, 10);
const planVigente = (p) => !p.vigente_hasta || p.vigente_hasta >= hoy;

// ---------- Listado de cohortes ----------
async function cargarCohortes() {
  const { data, error } = await sb
    .from('v_resumen_cohortes')
    .select('*')
    .eq('programa_id', programaId)
    .order('fecha_inicio', { ascending: false, nullsFirst: false })
    .order('nombre', { ascending: false });

  if (error) return mostrarError(lista, error);

  if (data.length === 0) {
    lista.innerHTML = `<div class="vacio">Todavía no hay ${esCurso ? 'ediciones' : 'cohortes'}. Creá la primera con el botón “Nueva ${UNIDAD}”.</div>`;
    return;
  }

  lista.innerHTML = data.map((c) => {
    const vacia = c.total === 0 && c.historicos === 0;
    return `
      <div class="tarjeta tarjeta-cohorte">
        <a class="tarjeta-enlace" href="cohorte.html?id=${encodeURIComponent(c.cohorte_id)}">
          <div class="tipo">${esc(UNIDAD_MAY)} · ${esc(c.plan_nombre)}
            ${c.abierta_a_readmision ? '<span class="etiqueta">Abierta a readmisión</span>' : ''}</div>
          <h3>${esc(c.nombre)}</h3>
          <div class="meta">${fecha(c.fecha_inicio)} → ${fecha(c.fecha_fin)}</div>
          <div class="meta">${numero(c.total)} estudiante(s) vigente(s)${c.historicos ? ` · ${numero(c.historicos)} histórico(s)` : ''}</div>
          <div class="mini-estados">
            ${chipEstado('activo')} ${numero(c.activos)}
            ${chipEstado('readmitido')} ${numero(c.readmitidos)}
            ${chipEstado('baja')} ${numero(c.bajas)}
            ${chipEstado('abandono')} ${numero(c.abandonos)}
            ${chipEstado('egresado')} ${numero(c.egresados)}
          </div>
          ${c.cumplen_requisitos ? `<div class="meta ok" style="margin-top:8px">✓ ${numero(c.cumplen_requisitos)} cumplen requisitos para egresar</div>` : ''}
        </a>
        <div class="tarjeta-acciones">
          <button type="button" class="btn-link" data-editar="${c.cohorte_id}">Editar</button>
          ${vacia ? `<button type="button" class="btn-link peligro" data-eliminar="${c.cohorte_id}" data-nombre="${esc(c.nombre)}">Eliminar</button>` : ''}
        </div>
      </div>`;
  }).join('');
}

// ---------- Formulario ----------
const dlg = document.getElementById('dlg-cohorte');
const form = document.getElementById('form-cohorte');
const dlgError = document.getElementById('dlg-error');
const selPlan = document.getElementById('f-plan');
const ayudaPlan = document.getElementById('f-plan-ayuda');
let editandoId = null;

selPlan.innerHTML = planes.map((p) => `
  <option value="${p.id}">${esc(p.nombre)}${p.tiene_trabajo_final ? ' (con trabajo final)' : ''}${planVigente(p) ? '' : ' — vencido'}</option>
`).join('');

function actualizarAyudaPlan() {
  const p = planes.find((x) => x.id === Number(selPlan.value));
  if (!p) { ayudaPlan.textContent = ''; return; }
  ayudaPlan.innerHTML = p.vigente_hasta
    ? `Se puede egresar con este plan hasta el <strong>${fecha(p.vigente_hasta)}</strong>.${planVigente(p) ? '' : ' Ya está vencido: usalo solo para cargar cohortes viejas.'}`
    : 'Plan vigente.';
}
selPlan.addEventListener('change', actualizarAyudaPlan);

function abrirFormulario(cohorte = null) {
  editandoId = cohorte?.id ?? null;
  dlgError.innerHTML = '';
  document.getElementById('dlg-titulo').textContent = cohorte ? `Editar ${UNIDAD}` : `Nueva ${UNIDAD}`;
  document.getElementById('f-nombre').value = cohorte?.nombre ?? '';
  selPlan.value = cohorte?.plan_id ?? (planes.find(planVigente)?.id ?? planes[0]?.id);
  selPlan.disabled = Boolean(cohorte); // el plan de una cohorte existente se cambia con "Cambiar plan" (aplica equivalencias)
  document.getElementById('f-inicio').value = cohorte?.fecha_inicio ?? '';
  document.getElementById('f-fin').value = cohorte?.fecha_fin ?? '';
  document.getElementById('f-readmision').checked = cohorte?.abierta_a_readmision ?? !cohorte;
  document.getElementById('f-obs').value = cohorte?.observaciones ?? '';
  actualizarAyudaPlan();
  if (cohorte) ayudaPlan.innerHTML += ' Para cambiar el plan de una cohorte existente se usará el botón “Cambiar plan” dentro de la cohorte, que aplica las equivalencias.';
  dlg.showModal();
  document.getElementById('f-nombre').focus();
}

document.getElementById('btn-nueva').addEventListener('click', () => abrirFormulario());
document.getElementById('btn-cancelar').addEventListener('click', () => dlg.close());

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const nombre = document.getElementById('f-nombre').value.trim();
  const inicio = document.getElementById('f-inicio').value || null;
  const fin = document.getElementById('f-fin').value || null;
  if (!nombre) {
    dlgError.innerHTML = '<div class="aviso aviso-error">El nombre es obligatorio.</div>';
    return;
  }
  if (inicio && fin && fin < inicio) {
    dlgError.innerHTML = '<div class="aviso aviso-error">La fecha de finalización no puede ser anterior a la de inicio.</div>';
    return;
  }

  const datos = {
    nombre,
    fecha_inicio: inicio,
    fecha_fin: fin,
    abierta_a_readmision: document.getElementById('f-readmision').checked,
    observaciones: document.getElementById('f-obs').value.trim() || null,
  };

  const btn = document.getElementById('btn-guardar');
  btn.disabled = true;
  const { error } = editandoId
    ? await sb.from('cohortes').update(datos).eq('id', editandoId)
    : await sb.from('cohortes').insert({ ...datos, programa_id: programaId, plan_id: Number(selPlan.value) });
  btn.disabled = false;

  if (error) {
    const texto = error.code === '23505'
      ? `Ya existe una ${UNIDAD} con ese nombre en este programa.`
      : error.message;
    dlgError.innerHTML = `<div class="aviso aviso-error">${esc(texto)}</div>`;
    return;
  }
  dlg.close();
  mensajes.innerHTML = `<div class="aviso aviso-ok">${esc(UNIDAD_MAY)} “${esc(nombre)}” guardada.</div>`;
  await cargarCohortes();
});

// ---------- Editar / eliminar ----------
lista.addEventListener('click', async (ev) => {
  const editar = ev.target.closest('[data-editar]');
  const eliminar = ev.target.closest('[data-eliminar]');

  if (editar) {
    const { data, error } = await sb.from('cohortes').select('*').eq('id', editar.dataset.editar).single();
    if (error) return mostrarError(mensajes, error);
    abrirFormulario(data);
  }

  if (eliminar) {
    const nombre = eliminar.dataset.nombre;
    if (!confirm(`¿Eliminar la ${UNIDAD} “${nombre}”? Esta acción no se puede deshacer.`)) return;
    const { error } = await sb.from('cohortes').delete().eq('id', eliminar.dataset.eliminar);
    if (error) {
      mensajes.innerHTML = `<div class="aviso aviso-error">No se pudo eliminar: ${esc(error.code === '23503' ? `la ${UNIDAD} tiene estudiantes inscriptos.` : error.message)}</div>`;
      return;
    }
    mensajes.innerHTML = `<div class="aviso aviso-ok">${esc(UNIDAD_MAY)} “${esc(nombre)}” eliminada.</div>`;
    await cargarCohortes();
  }
});

await cargarCohortes();

// =====================================================================
// Programa: editar / eliminar
// =====================================================================
async function datosPrograma() {
  const { data, error } = await sb.from('programas').select('*').eq('id', programaId).single();
  if (error) throw error;
  return data;
}
const progCompleto = await datosPrograma();
document.getElementById('datos-programa').textContent =
  `Plazo: ${progCompleto.plazo_meses} meses · Recuperatorios: ${progCompleto.max_recuperatorios ?? 'sin límite'}${progCompleto.activo ? '' : ' · INACTIVO'}`;
document.getElementById('btn-eliminar-prog').hidden = prog.cantidad_cohortes > 0;
document.getElementById('btn-editar-prog').addEventListener('click', async () => {
  abrirFormPrograma(await datosPrograma(), () => location.reload());
});
document.getElementById('btn-eliminar-prog').addEventListener('click', async () => {
  if (!confirm(`¿Eliminar "${prog.nombre}" con sus planes y módulos? Esta acción no se puede deshacer.`)) return;
  try {
    await eliminarPrograma(programaId);
    location.replace('dashboard.html');
  } catch (e) {
    mensajes.innerHTML = `<div class="aviso aviso-error">${esc(e.message ?? e)}</div>`;
  }
});

// =====================================================================
// Planes de estudio
// =====================================================================
async function cargarPlanes() {
  const cont = document.getElementById('planes');
  const [{ data: pls, error }, { data: obl, error: e2 }, { data: cohs, error: e3 }] = await Promise.all([
    sb.from('planes_estudio').select('*').eq('programa_id', programaId).order('nombre', { ascending: false }),
    sb.from('obligaciones_curriculares').select('id, plan_id, es_calificable'),
    sb.from('cohortes').select('id, plan_id').eq('programa_id', programaId),
  ]);
  if (error || e2 || e3) return mostrarError(cont, error ?? e2 ?? e3);
  if (!pls.length) {
    cont.innerHTML = '<div class="vacio">Todavía no hay planes. Creá uno con “Nuevo plan” y cargale sus módulos y asignaturas: sin plan no se pueden crear cohortes.</div>';
    return;
  }
  cont.innerHTML = pls.map((p) => {
    const nObl = obl.filter((o) => o.plan_id === p.id);
    const nCoh = cohs.filter((c) => c.plan_id === p.id).length;
    return `<div class="tarjeta tarjeta-cohorte">
      <div class="tarjeta-enlace">
        <div class="tipo">Plan de estudios${p.tiene_trabajo_final ? ' · con trabajo final' : ' · sin trabajo final'}</div>
        <h3>${esc(p.nombre)}</h3>
        <div class="meta">${numero(nObl.filter((o) => o.es_calificable).length)} columna(s) con nota · ${numero(nObl.length)} ítem(s) en total</div>
        <div class="meta">${p.horas_totales ? `${numero(p.horas_totales)} hs · ` : ''}${numero(nCoh)} cohorte(s) lo usan${p.vigente_hasta ? ` · vigente hasta ${fecha(p.vigente_hasta)}` : ''}</div>
      </div>
      <div class="tarjeta-acciones solo-admin">
        <button type="button" class="btn-link" data-obl="${p.id}">Módulos y asignaturas</button>
        <button type="button" class="btn-link" data-plan="${p.id}">Editar</button>
        ${nCoh === 0 ? `<button type="button" class="btn-link peligro" data-del-plan="${p.id}">Eliminar</button>` : ''}
      </div>
    </div>`;
  }).join('');
  cont.onclick = async (ev) => {
    const o = ev.target.closest('[data-obl]'), e = ev.target.closest('[data-plan]'), d = ev.target.closest('[data-del-plan]');
    const plan = pls.find((x) => x.id === Number((o ?? e ?? d)?.dataset.obl ?? (o ?? e ?? d)?.dataset.plan ?? (o ?? e ?? d)?.dataset.delPlan));
    if (o) abrirEditorObligaciones(plan, programaId, () => cargarPlanes());
    if (e) abrirFormPlan(programaId, plan, () => location.reload());
    if (d) {
      if (!confirm(`¿Eliminar el ${plan.nombre} con sus módulos y asignaturas?`)) return;
      try { await eliminarPlan(plan.id); location.reload(); }
      catch (err) { mensajes.innerHTML = `<div class="aviso aviso-error">${esc(err.message ?? err)}</div>`; }
    }
  };
}
document.getElementById('btn-nuevo-plan').addEventListener('click', () => abrirFormPlan(programaId, null, async (planNuevo) => {
  // Plan recién creado: se abre directamente la carga de módulos y materias
  await cargarPlanes();
  await abrirEditorObligaciones(planNuevo, programaId, () => cargarPlanes());
  document.getElementById('dlg-obl').addEventListener('close', () => location.reload(), { once: true });
}));
if (!planes.length) {
  document.getElementById('btn-nueva').disabled = true;
  document.getElementById('btn-nueva').title = 'Primero creá un plan de estudios';
}
await cargarPlanes();
