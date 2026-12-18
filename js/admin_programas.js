// =====================================================================
// Administración de programas/cursos, planes de estudio y sus
// módulos / asignaturas (obligaciones curriculares).
// Los formularios se crean desde acá para usarlos en varias pantallas.
// =====================================================================
import { sb, esc, numero, fecha, TIPOS_PROGRAMA, ES_ADMIN } from './comun.js?v=202612181427';

const $ = (id) => document.getElementById(id);
const errorEn = (cont, e) => { cont.innerHTML = `<div class="aviso aviso-error">${esc(e?.message ?? e)}</div>`; };
const val = (id) => { const v = $(id).value.trim(); return v === '' ? null : v; };
const num = (id) => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };

function crearDialogo(id, html) {
  let d = $(id);
  if (!d) {
    d = document.createElement('dialog');
    d.id = id;
    d.className = 'dlg-ancho';
    document.body.appendChild(d);
  }
  d.innerHTML = html;
  d.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', () => d.close()));
  return d;
}

// ---------------------------------------------------------------------
// Programa / curso
// ---------------------------------------------------------------------
export async function abrirFormPrograma(prog = null, alGuardar = () => {}) {
  const { data: escalas } = await sb.from('escalas_calificacion').select('id, nombre').order('nombre');
  const d = crearDialogo('dlg-programa', `
    <form method="dialog" novalidate>
      <h2>${prog ? 'Editar programa o curso' : 'Nuevo programa o curso'}</h2>
      <div id="p-error"></div>
      <div class="fila-2">
        <div><label for="p-codigo">Nombre corto * <span class="ayuda">(ej. MRS, MAGNAGRO, Esp. en Costos)</span></label><input type="text" id="p-codigo" maxlength="20"></div>
        <div><label for="p-tipo">Tipo *</label>
          <select id="p-tipo">${Object.entries(TIPOS_PROGRAMA).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div>
      </div>
      <label for="p-nombre">Nombre completo *</label>
      <input type="text" id="p-nombre" maxlength="200">
      <div class="fila-3">
        <div><label for="p-plazo">Plazo para egresar (meses) *</label><input type="number" id="p-plazo" min="1" max="240"></div>
        <div><label for="p-recup">Máx. de recuperatorios</label><input type="number" id="p-recup" min="0" max="20" placeholder="Sin límite"></div>
        <div><label for="p-escala">Escala del trabajo final</label>
          <select id="p-escala"><option value="">— Ninguna —</option>${(escalas ?? []).map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('')}</select></div>
      </div>
      <label class="check"><input type="checkbox" id="p-activo"> Activo (se muestra en el dashboard)</label>
      <fieldset class="grupo-campos">
        <legend>Para los trámites y constancias</legend>
        <label for="p-comite">Miembros del Comité Académico <span class="ayuda">(uno por renglón, con título: Mgter. …)</span></label>
        <textarea id="p-comite" rows="3" maxlength="600"></textarea>
        <div class="fila-2">
          <div><label for="p-coord-cargo">Cargo de quien firma</label><input type="text" id="p-coord-cargo" maxlength="40" placeholder="Coordinador"></div>
          <div><label for="p-coord">Coordinador/a <span class="ayuda">(con título)</span></label><input type="text" id="p-coord" maxlength="150" placeholder="Mgter. …"></div>
        </div>
        <label for="p-acreditacion">Acreditación CONEAU vigente <span class="ayuda">(sale en las constancias, ej.: RESFC-2025-479-APN-CONEAU#MCH)</span></label>
        <input type="text" id="p-acreditacion" maxlength="120">
        <label for="p-res-comite">El Comité fue creado por <span class="ayuda">(tal como va en el acta, ej.: la resolución 0140 del año 2018 del Consejo Directivo · RC23.0166 D)</span></label>
        <input type="text" id="p-res-comite" maxlength="200">
      </fieldset>
      <label for="p-obs">Observaciones</label>
      <textarea id="p-obs" rows="2" maxlength="1000"></textarea>
      <div class="ayuda">Si el tipo es “Curso”, se divide en <strong>ediciones</strong>; si no, en <strong>cohortes</strong>. Después de crearlo, cargá su plan de estudios con sus módulos.</div>
      <div class="acciones">
        <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`);
  $('p-codigo').value = prog?.codigo ?? '';
  // El nombre corto lo usan los correos automáticos: un gestor de carrera no lo cambia
  const esAdmin = await ES_ADMIN;
  $('p-codigo').disabled = !!prog && !esAdmin;
  $('p-codigo').title = $('p-codigo').disabled ? 'Solo la administración cambia el nombre corto.' : '';
  $('p-tipo').value = prog?.tipo ?? 'maestria';
  $('p-nombre').value = prog?.nombre ?? '';
  $('p-plazo').value = prog?.plazo_meses ?? 36;
  $('p-recup').value = prog?.max_recuperatorios ?? '';
  $('p-escala').value = prog?.escala_tf_id ?? (escalas?.[0]?.id ?? '');
  $('p-activo').checked = prog?.activo ?? true;
  $('p-obs').value = prog?.observaciones ?? '';
  $('p-comite').value = prog?.comite_academico ?? '';
  $('p-coord-cargo').value = prog?.coordinador_cargo ?? 'Coordinador';
  $('p-coord').value = prog?.coordinador ?? '';
  $('p-res-comite').value = prog?.resolucion_comite ?? '';
  $('p-acreditacion').value = prog?.acreditacion ?? '';

  d.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const datos = {
      codigo: val('p-codigo'), tipo: $('p-tipo').value, nombre: val('p-nombre'),
      plazo_meses: num('p-plazo'), max_recuperatorios: num('p-recup'), escala_tf_id: num('p-escala'),
      activo: $('p-activo').checked, observaciones: val('p-obs'),
      comite_academico: val('p-comite'), coordinador_cargo: val('p-coord-cargo'), coordinador: val('p-coord'), resolucion_comite: val('p-res-comite'), acreditacion: val('p-acreditacion'),
    };
    if (!datos.codigo || !datos.nombre) return errorEn($('p-error'), 'Completá el código y el nombre.');
    if (!(datos.plazo_meses > 0)) return errorEn($('p-error'), 'El plazo debe ser un número de meses mayor que 0.');
    const q = prog
      ? sb.from('programas').update(datos).eq('id', prog.id).select('id').single()
      : sb.from('programas').insert(datos).select('id').single();
    const { data, error } = await q;
    if (error) return errorEn($('p-error'), error.code === '23505' ? 'Ya existe un programa con ese código.' : error);
    d.close();
    alGuardar(data.id);
  });
  d.showModal();
}

// Elimina un programa SIN cohortes: primero sus módulos, planes y micromaestrías.
export async function eliminarPrograma(programaId) {
  const { data: planes, error } = await sb.from('planes_estudio').select('id').eq('programa_id', programaId);
  if (error) throw error;
  for (const p of planes) await eliminarObligacionesDePlan(p.id);
  if (planes.length) {
    const r1 = await sb.from('planes_estudio').update({ plan_sucesor_id: null }).eq('programa_id', programaId);
    if (r1.error) throw r1.error;
    const r2 = await sb.from('planes_estudio').delete().eq('programa_id', programaId);
    if (r2.error) throw traducirBorrado(r2.error);
  }
  const r3 = await sb.from('micromaestrias').delete().eq('programa_id', programaId);
  if (r3.error) throw traducirBorrado(r3.error);
  const r4 = await sb.from('programas').delete().eq('id', programaId);
  if (r4.error) throw traducirBorrado(r4.error);
}

function traducirBorrado(e) {
  return e?.code === '23503'
    ? new Error('No se puede borrar porque tiene datos asociados (cohortes, notas, reconocimientos o equivalencias).')
    : e;
}

async function eliminarObligacionesDePlan(planId) {
  const { data: obl, error } = await sb.from('obligaciones_curriculares').select('id, padre_id').eq('plan_id', planId);
  if (error) throw error;
  const hijas = obl.filter((o) => o.padre_id).map((o) => o.id);
  const madres = obl.filter((o) => !o.padre_id).map((o) => o.id);
  for (const ids of [hijas, madres]) {
    if (!ids.length) continue;
    const r = await sb.from('obligaciones_curriculares').delete().in('id', ids);
    if (r.error) throw traducirBorrado(r.error);
  }
}

// ---------------------------------------------------------------------
// Planes de estudio
// ---------------------------------------------------------------------
export function abrirFormPlan(programaId, plan = null, alGuardar = () => {}) {
  const d = crearDialogo('dlg-plan', `
    <form method="dialog" novalidate>
      <h2>${plan ? 'Editar plan de estudios' : 'Nuevo plan de estudios'}</h2>
      <div id="pl-error"></div>
      <div class="fila-2">
        <div><label for="pl-nombre">Nombre * <span class="ayuda">(ej. Plan 2025)</span></label><input type="text" id="pl-nombre" maxlength="80"></div>
        <div><label class="check" style="margin-top:34px"><input type="checkbox" id="pl-tf"> Incluye trabajo final</label></div>
      </div>
      <div class="fila-3">
        <div><label for="pl-horas">Horas totales</label><input type="number" id="pl-horas" min="0"></div>
        <div><label for="pl-cred">Créditos</label><input type="number" id="pl-cred" min="0"></div>
        <div><label for="pl-dur">Duración (meses)</label><input type="number" id="pl-dur" min="0"></div>
      </div>
      <div class="fila-3">
        <div><label for="pl-mtf">Meses para el trabajo final</label><input type="number" id="pl-mtf" min="0"></div>
        <div><label for="pl-desde">Vigente desde</label><input type="date" id="pl-desde"></div>
        <div><label for="pl-hasta">Vigente hasta <span class="ayuda">(último día para egresar)</span></label><input type="date" id="pl-hasta"></div>
      </div>
      <label for="pl-obs">Observaciones</label>
      <textarea id="pl-obs" rows="2" maxlength="2000"></textarea>
      <div class="acciones">
        <button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button>
        <button type="submit" class="btn btn-primario">Guardar</button>
      </div>
    </form>`);
  $('pl-nombre').value = plan?.nombre ?? '';
  $('pl-tf').checked = plan?.tiene_trabajo_final ?? false;
  $('pl-horas').value = plan?.horas_totales ?? '';
  $('pl-cred').value = plan?.creditos ?? '';
  $('pl-dur').value = plan?.duracion_meses ?? '';
  $('pl-mtf').value = plan?.meses_trabajo_final ?? '';
  $('pl-desde').value = plan?.vigente_desde ?? '';
  $('pl-hasta').value = plan?.vigente_hasta ?? '';
  $('pl-obs').value = plan?.observaciones ?? '';

  d.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const datos = {
      nombre: val('pl-nombre'), tiene_trabajo_final: $('pl-tf').checked, horas_totales: num('pl-horas'),
      creditos: num('pl-cred'), duracion_meses: num('pl-dur'), meses_trabajo_final: num('pl-mtf'),
      vigente_desde: val('pl-desde'), vigente_hasta: val('pl-hasta'), observaciones: val('pl-obs'),
    };
    if (!datos.nombre) return errorEn($('pl-error'), 'El nombre del plan es obligatorio.');
    const { data: guardado, error } = plan
      ? await sb.from('planes_estudio').update(datos).eq('id', plan.id).select('*').single()
      : await sb.from('planes_estudio').insert({ ...datos, programa_id: programaId }).select('*').single();
    if (error) return errorEn($('pl-error'), error.code === '23505' ? 'Ya existe un plan con ese nombre en este programa.' : error);
    d.close();
    alGuardar(guardado, !plan);
  });
  d.showModal();
}

export async function eliminarPlan(planId) {
  const { count, error } = await sb.from('cohortes').select('id', { count: 'exact', head: true }).eq('plan_id', planId);
  if (error) throw error;
  if (count > 0) throw new Error('No se puede borrar: hay cohortes o ediciones que usan este plan.');
  await eliminarObligacionesDePlan(planId);
  const r = await sb.from('planes_estudio').delete().eq('id', planId);
  if (r.error) throw traducirBorrado(r.error);
}

// ---------------------------------------------------------------------
// Módulos y asignaturas de un plan
// ---------------------------------------------------------------------
const TIPOS_OBL = { modulo: 'Módulo', asignatura: 'Asignatura', seminario: 'Seminario', taller: 'Taller', otro: 'Otro' };

export async function abrirEditorObligaciones(plan, programaId, alCambiar = () => {}) {
  const d = crearDialogo('dlg-obl', `
    <div class="dlg-cuerpo">
      <h2>Módulos y asignaturas · ${esc(plan.nombre)}</h2>
      <div class="ayuda">Cada fila que <strong>lleva nota</strong> es una columna en la grilla de la cohorte. Un módulo con asignaturas adentro no lleva nota propia: se aprueba cuando están aprobadas todas sus asignaturas.</div>
      <div id="o-msj"></div>
      <div class="tabla-previa" id="o-lista"></div>
      <form method="dialog" novalidate id="o-form">
        <h3 class="h3-dlg" id="o-titulo">Agregar módulo o asignatura</h3>
        <div id="o-error"></div>
        <div class="fila-3">
          <div><label for="o-codigo">Código * <span class="ayuda">(ej. M1 o M1.1)</span></label><input type="text" id="o-codigo" maxlength="30"></div>
          <div><label for="o-tipo">Tipo</label><select id="o-tipo">${Object.entries(TIPOS_OBL).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
          <div><label for="o-padre">Pertenece al módulo</label><select id="o-padre"></select></div>
        </div>
        <label for="o-nombre">Nombre *</label>
        <input type="text" id="o-nombre" maxlength="250">
        <div class="fila-3">
          <div><label for="o-horas">Horas</label><input type="number" id="o-horas" min="0"></div>
          <div><label for="o-cred">Créditos</label><input type="number" id="o-cred" min="0"></div>
          <div><label for="o-micro">Micromaestría</label><select id="o-micro"></select></div>
        </div>
        <div class="fila-2">
          <div><label for="o-grupo">Grupo optativo <span class="ayuda">(mismo texto en las opciones: se cursa una)</span></label><input type="text" id="o-grupo" maxlength="60" placeholder="Ej.: TALLER_OPTATIVO"></div>
          <div><label class="check" style="margin-top:34px"><input type="checkbox" id="o-nota" checked> Lleva nota (es una columna de la grilla)</label></div>
        </div>
        <div class="acciones">
          <button type="button" class="btn btn-secundario" id="o-cancelar-ed" hidden>Cancelar edición</button>
          <button type="button" class="btn btn-secundario" data-cerrar>Cerrar</button>
          <button type="submit" class="btn btn-primario" id="o-guardar">Agregar</button>
        </div>
      </form>
    </div>`);
  d.classList.add('dlg-ancho');

  const { data: micros } = await sb.from('micromaestrias').select('id, numero, nombre').eq('programa_id', programaId).order('numero');
  $('o-micro').innerHTML = '<option value="">— Ninguna —</option>' + (micros ?? []).map((m) => `<option value="${m.id}">Micro ${m.numero} · ${esc(m.nombre)}</option>`).join('');

  let obls = [], editando = null;

  async function cargar() {
    const { data, error } = await sb.from('obligaciones_curriculares').select('*').eq('plan_id', plan.id).order('orden').order('codigo');
    if (error) return errorEn($('o-msj'), error);
    obls = data;
    const raiz = obls.filter((o) => !o.padre_id);
    const filas = raiz.flatMap((o) => [o, ...obls.filter((h) => h.padre_id === o.id)]);
    $('o-lista').innerHTML = filas.length ? `<table class="tabla-mini"><thead><tr><th>Código</th><th>Nombre</th><th>Tipo</th><th>Horas</th><th>¿Nota?</th><th>Optativa</th><th>Micro</th><th></th></tr></thead><tbody>
      ${filas.map((o) => `<tr>
        <td>${o.padre_id ? '&nbsp;&nbsp;↳ ' : ''}<strong>${esc(o.codigo)}</strong></td>
        <td>${esc(o.nombre)}${o.aviso_pendiente ? ' <span title="' + esc(o.aviso_pendiente) + '">⚠</span>' : ''}</td>
        <td>${esc(TIPOS_OBL[o.tipo] ?? o.tipo)}</td><td>${o.horas ?? ''}</td>
        <td>${o.es_calificable ? 'Sí' : 'No'}</td><td>${esc(o.grupo_optativo ?? '')}</td>
        <td>${esc((micros ?? []).find((m) => m.id === o.micromaestria_id) ? `Micro ${(micros ?? []).find((m) => m.id === o.micromaestria_id).numero}` : '')}</td>
        <td style="white-space:nowrap"><button type="button" class="btn-link" data-ed="${o.id}">Editar</button>
            <button type="button" class="btn-link peligro" data-del="${o.id}">Eliminar</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="vacio">Este plan todavía no tiene módulos ni asignaturas.</div>';
    $('o-padre').innerHTML = '<option value="">— Ninguno (es un módulo u obligación principal) —</option>'
      + raiz.filter((o) => o.id !== editando?.id).map((o) => `<option value="${o.id}">${esc(o.codigo)} · ${esc(o.nombre)}</option>`).join('');
  }

  function limpiar() {
    editando = null;
    $('o-form').reset();
    $('o-nota').checked = true;
    $('o-titulo').textContent = 'Agregar módulo o asignatura';
    $('o-guardar').textContent = 'Agregar';
    $('o-cancelar-ed').hidden = true;
    $('o-error').innerHTML = '';
  }

  $('o-cancelar-ed').addEventListener('click', () => { limpiar(); cargar(); });
  // Si pertenece a un módulo, por defecto es una asignatura
  $('o-padre').addEventListener('change', () => {
    if ($('o-padre').value && $('o-tipo').value === 'modulo') $('o-tipo').value = 'asignatura';
  });

  $('o-lista').addEventListener('click', async (ev) => {
    const ed = ev.target.closest('[data-ed]');
    const del = ev.target.closest('[data-del]');
    if (ed) {
      editando = obls.find((o) => o.id === Number(ed.dataset.ed));
      await cargar();
      $('o-codigo').value = editando.codigo; $('o-tipo').value = editando.tipo; $('o-padre').value = editando.padre_id ?? '';
      $('o-nombre').value = editando.nombre; $('o-horas').value = editando.horas ?? ''; $('o-cred').value = editando.creditos ?? '';
      $('o-micro').value = editando.micromaestria_id ?? ''; $('o-grupo').value = editando.grupo_optativo ?? '';
      $('o-nota').checked = editando.es_calificable;
      $('o-titulo').textContent = `Editar ${editando.codigo}`;
      $('o-guardar').textContent = 'Guardar cambios';
      $('o-cancelar-ed').hidden = false;
      $('o-codigo').focus();
    }
    if (del) {
      const o = obls.find((x) => x.id === Number(del.dataset.del));
      if (obls.some((h) => h.padre_id === o.id)) return errorEn($('o-msj'), 'Primero eliminá las asignaturas que están dentro de este módulo.');
      if (!confirm(`¿Eliminar ${o.codigo} · ${o.nombre}?`)) return;
      const { error } = await sb.from('obligaciones_curriculares').delete().eq('id', o.id);
      if (error) return errorEn($('o-msj'), traducirBorrado(error));
      $('o-msj').innerHTML = '';
      await cargar(); alCambiar();
    }
  });

  $('o-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const padreId = num('o-padre');
    const datos = {
      codigo: val('o-codigo'), nombre: val('o-nombre'), tipo: $('o-tipo').value, padre_id: padreId,
      horas: num('o-horas'), creditos: num('o-cred'), micromaestria_id: num('o-micro'),
      grupo_optativo: val('o-grupo'), es_calificable: $('o-nota').checked,
    };
    if (!datos.codigo || !datos.nombre) return errorEn($('o-error'), 'Completá el código y el nombre.');

    // Si se agrega una asignatura dentro de un módulo que llevaba nota, el módulo deja de llevarla.
    const padre = obls.find((o) => o.id === padreId);
    if (padre?.es_calificable) {
      const { count } = await sb.from('intentos_examen').select('id', { count: 'exact', head: true }).eq('obligacion_id', padre.id);
      if (count > 0) return errorEn($('o-error'), `${padre.codigo} ya tiene notas cargadas como módulo: no se le pueden agregar asignaturas adentro.`);
      const r = await sb.from('obligaciones_curriculares').update({ es_calificable: false }).eq('id', padre.id);
      if (r.error) return errorEn($('o-error'), r.error);
    }

    let error;
    if (editando) {
      ({ error } = await sb.from('obligaciones_curriculares').update(datos).eq('id', editando.id));
    } else {
      const hermanos = obls.filter((o) => (o.padre_id ?? null) === padreId);
      const ordenBase = padre ? padre.orden : 0;
      datos.orden = hermanos.length ? Math.max(...hermanos.map((o) => o.orden)) + (padre ? 1 : 10) : ordenBase + (padre ? 1 : 10);
      ({ error } = await sb.from('obligaciones_curriculares').insert({ ...datos, plan_id: plan.id }));
    }
    if (error) return errorEn($('o-error'), error.code === '23505' ? 'Ya existe ese código en este plan.' : error);
    limpiar();
    await cargar();
    alCambiar();
    $('o-codigo').focus();
  });

  limpiar();
  await cargar();
  d.showModal();
}

export { TIPOS_OBL, numero, fecha };
