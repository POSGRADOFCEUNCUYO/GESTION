// =====================================================================
// Preinscripciones: postulaciones en línea (revisión) y enlaces.
// =====================================================================
import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612181429';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612181429';
import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612181429';
import { pasarATramite } from './readmision_en_linea.js?v=202612181429';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'preinscripciones';
const DOCS = [['dni', 'DNI o pasaporte'], ['partida', 'Partida de nacimiento'], ['titulo', 'Diploma del título de grado'], ['analitico', 'Analítico de egreso de grado']];
const DOCS_READM = [['nota_estudiante', 'Nota firmada solicitando la readmisión'], ['arancel', 'Comprobante de pago del arancel'], ['dni', 'DNI o pasaporte'], ['diploma', 'Diploma del título de grado']];
const esReadm = (p) => p.tipo === 'readmision';
const docsDe = (p) => (esReadm(p) ? DOCS_READM : DOCS);
const TODOS_DOCS = [...new Map([...DOCS, ...DOCS_READM].map((d) => [d[0], d])).values()];
let postulaciones = [];
let enlaces = [];
let programas = new Map();
let ultimasFilas = [];

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const soloAlfanum = (s) => String(s ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const urlPublica = (q) => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}preinscripcion.html?${q}`;
const nombreDe = (p) => [p.apellido, p.nombre].filter(Boolean).join(', ') || '(sin nombre todavía)';
const carreraDe = (p) => programas.get(p.programa_id);
const completa = (p) => (p.faltantes ?? []).length === 0;
const estadoDe = (p) => (p.revision !== 'pendiente' ? p.revision : completa(p) ? 'completa' : 'incompleta');
const ESTADO = {
  completa: ['Completa', 'chip-ok'], incompleta: ['Incompleta', 'chip-falta'],
  aceptada: ['Aceptada', 'est-activo'], rechazada: ['Rechazada', 'est-baja'],
};
const chip = (p) => { const [t, c] = ESTADO[estadoDe(p)]; return `<span class="chip ${c}">${esc(t)}</span>`; };
const archivosDe = (p) => docsDe(p).flatMap(([k]) => (p.archivos?.[k] ?? []).map((a) => ({ ...a, tipoDoc: k })));

// ---------- Carga ----------
async function cargar() {
  const [{ data: progs, error: e1 }, { data: posts, error: e2 }, { data: enls, error: e3 }] = await Promise.all([
    sb.from('programas').select('id, codigo, nombre, tipo, url_correo').order('nombre'),
    sb.from('preinscripciones').select('*').order('creado_en', { ascending: false }),
    sb.from('preinscripcion_enlaces').select('*').order('creado_en', { ascending: false }),
  ]);
  if (e1 || e2 || e3) return mostrarError($('lista'), e1 || e2 || e3);
  programas = new Map(progs.map((p) => [p.id, p]));
  postulaciones = posts; enlaces = enls;
  if ($('f-carrera').options.length === 1) {
    $('f-carrera').insertAdjacentHTML('beforeend', progs.map((p) => `<option value="${p.id}">${esc(p.codigo)}</option>`).join(''));
    $('enl-carrera').insertAdjacentHTML('beforeend', progs.filter((p) => ['maestria', 'especializacion', 'doctorado'].includes(p.tipo))
      .map((p) => `<option value="${p.id}">Solo ${esc(p.nombre)}</option>`).join(''));
  }
  contadores(); dibujar(); dibujarEnlaces(); dibujarConfigCorreo();
}

function contadores() {
  const pend = postulaciones.filter((p) => p.revision === 'pendiente');
  const c = [['Postulaciones', postulaciones.length], ['Completas', pend.filter(completa).length, 'ok'],
    ['Incompletas', pend.filter((p) => !completa(p)).length, 'falta'],
    ['Pidieron entrevista', postulaciones.filter((p) => p.entrevista_solicitada_en).length],
    ['Aceptadas', postulaciones.filter((p) => p.revision === 'aceptada').length], ['Rechazadas', postulaciones.filter((p) => p.revision === 'rechazada').length]];
  const porCarrera = [...programas.values()].map((pr) => [pr.codigo, pend.filter((p) => p.programa_id === pr.id)])
    .filter(([, l]) => l.length).map(([cod, l]) => [`${cod} (completas / total)`, `${l.filter(completa).length} / ${l.length}`]);
  $('contadores').innerHTML = [...c, ...porCarrera].map(([e, v, cl]) =>
    `<div class="contador ${cl ? `contador-${cl}` : ''}"><div class="etq">${esc(e)}</div><div class="val">${typeof v === 'number' ? numero(v) : esc(v)}</div></div>`).join('');
}

// ---------- Lista de postulaciones ----------
function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const car = $('f-carrera').value; const est = $('f-estado').value; const tip = $('f-tipo').value;
  const filas = postulaciones
    .filter((p) => !car || String(p.programa_id) === car)
    .filter((p) => !est || estadoDe(p) === est)
    .filter((p) => !tip || (p.tipo ?? 'postulacion') === tip)
    .filter((p) => !q || sinTildes(`${p.apellido} ${p.nombre} ${p.nro_documento} ${p.email}`).includes(q));
  ultimasFilas = filas;
  if (!postulaciones.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay postulaciones. Creá un enlace abajo y envialo a los interesados.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ninguna postulación coincide con el filtro.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Postulante</th><th>Carrera</th><th>Contacto</th><th>Documentación</th><th>Fechas</th><th></th></tr></thead>
    <tbody>${filas.map((p) => {
      const falta = p.faltantes ?? [];
      return `<tr>
        <td>${chip(p)}${p.revision === 'pendiente' && falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td><strong>${esc(nombreDe(p))}</strong>${p.nro_documento ? `<div class="doc">${esc(p.tipo_documento ?? 'Doc.')} ${esc(p.nro_documento)}</div>` : ''}</td>
        <td>${esc(carreraDe(p)?.codigo ?? '—')}${esReadm(p) ? `<div><span class="chip chip-readm">Readmisión</span>${p.tramite_readmision_id ? ' <span class="doc">· pasada a trámite</span>' : ''}</div>${p.cohorte_cursada ? `<div class="doc">Cursó cohorte ${esc(p.cohorte_cursada)}</div>` : ''}` : ''}</td>
        <td class="doc">${esc(p.email ?? '')}${p.telefono ? `<br>${esc(p.telefono)}` : ''}</td>
        <td class="doc">${docsDe(p).map(([k, n]) => `<div class="${(p.archivos?.[k] ?? []).length ? 'n-ok' : 'tenue'}" style="font-size:var(--fs-xs)">${(p.archivos?.[k] ?? []).length ? '✓' : '○'} ${esc(n)}</div>`).join('')}</td>
        <td class="doc" style="white-space:nowrap">Inició ${fecha(p.creado_en)}${p.completada_en ? `<br>Completa ${fecha(p.completada_en)}` : ''}${p.revisada_en ? `<br>Revisada ${fecha(p.revisada_en)}` : ''}${p.entrevista_solicitada_en ? `<br><strong class="txt-acento">Pidió entrevista ${fecha(p.entrevista_solicitada_en)}</strong>` : ''}${p.consulta_arancel_en ? `<br><strong class="txt-acento">Consultó valor de cuota ${fecha(p.consulta_arancel_en)}</strong>` : ''}</td>
        <td style="white-space:nowrap">
          <button type="button" class="btn-link" data-ver="${p.id}">Ver</button>
          ${p.revision === 'pendiente' && !esReadm(p) ? `<button type="button" class="btn-link" data-aceptar="${p.id}" style="margin-left:10px">Aceptar</button>` : ''}
        </td></tr>`;
    }).join('')}</tbody></table>`;
}
['buscar', 'f-carrera', 'f-estado', 'f-tipo'].forEach((id) => $(id).addEventListener('input', dibujar));

// ---------- Detalle ----------
function verDetalle(p) {
  const d = (k, v) => `<div><div class="etq-det">${esc(k)}</div><div>${esc(v ?? '—') || '—'}</div></div>`;
  $('detalle').innerHTML = `
    <div class="barra" style="margin:0 0 var(--space-2)"><div><h2>${esc(nombreDe(p))}</h2><div class="sub-dlg">${esc(carreraDe(p)?.nombre ?? '')}</div></div>
      <div>${chip(p)}</div></div>
    ${p.revision === 'pendiente' && (p.faltantes ?? []).length ? `<div class="aviso aviso-alerta">Falta: ${esc(p.faltantes.join(', '))}</div>` : ''}
    ${p.revision_obs ? `<div class="aviso">Observación: ${esc(p.revision_obs)}</div>` : ''}
    <div class="grilla-det">
      ${esReadm(p) ? d('Tipo de solicitud', `Readmisión · cursó la cohorte ${p.cohorte_cursada || '—'}`) : ''}
      ${d('Tipo y número de documento', [p.tipo_documento, p.nro_documento].filter(Boolean).join(' '))}
      ${esReadm(p) ? '' : d('Fecha de nacimiento', p.fecha_nacimiento ? fecha(p.fecha_nacimiento) : null) + d('Nacionalidad', p.nacionalidad)}
      ${d('Correo electrónico', p.email)}${d('Teléfono', p.telefono)}
      ${esReadm(p) ? '' : d('Domicilio', p.domicilio) + d('Título de grado', p.titulo_grado) + d('Universidad de egreso', p.universidad_egreso) + d('Año de egreso', p.anio_egreso)}
      ${d('Consentimiento Ley 25.326', p.consentimiento ? `Sí (${fechaHora(p.consentimiento_en)})` : 'No')}
      ${d('Inició', fechaHora(p.creado_en))}${d('Completa desde', p.completada_en ? fechaHora(p.completada_en) : 'Todavía no')}
      ${esReadm(p) && p.completada_en ? d('Aviso de solicitud completa', p.completa_notificada_en ? `Enviado a la carrera y al estudiante el ${fechaHora(p.completa_notificada_en)}` : 'Pendiente (sale cuando esté activo el correo automático)') : ''}
      ${p.consulta_arancel_en ? d('Consulta del valor de la cuota vigente', `${fechaHora(p.consulta_arancel_en)}${p.consulta_arancel_notificada_en ? ' · aviso enviado a la carrera' : ' · aviso por correo pendiente'}`) : ''}
      ${d('Entrevista de admisión', p.entrevista_solicitada_en ? `Solicitada el ${fechaHora(p.entrevista_solicitada_en)}${p.entrevista_notificada_en ? ` · aviso enviado al director/a el ${fechaHora(p.entrevista_notificada_en)}` : ' · aviso por correo pendiente'}` : 'No la solicitó')}
    </div>
    ${esReadm(p) && p.texto_nota ? `<h3 style="margin-top:var(--space-3);font-size:var(--fs-base)">Texto de la nota que armó</h3><pre class="nota-pre">${esc(p.texto_nota)}</pre>` : ''}
    <h3 style="margin-top:var(--space-3);font-size:var(--fs-base)">Documentación</h3>
    ${docsDe(p).map(([k, n]) => {
      const l = p.archivos?.[k] ?? [];
      return `<div class="doc-det"><strong class="${l.length ? 'n-ok' : ''}">${l.length ? '✓' : '○'} ${esc(n)}</strong>
        ${l.length ? l.map((a) => `<div><button type="button" class="btn-link" data-abrir="${esc(a.ruta)}" data-nombre="${esc(a.nombre)}">${esc(a.nombre)}</button>
          <span class="ayuda">${a.tam ? `${Math.max(1, Math.round(a.tam / 1024))} KB · ` : ''}${fechaHora(a.subido_en)}</span></div>`).join('') : '<div class="tenue">No subió este documento.</div>'}</div>`;
    }).join('')}
    <h3 style="margin-top:var(--space-3);font-size:var(--fs-base)">Código de acceso del postulante</h3>
    <div class="ayuda">Con su número de documento y este código vuelve a su solicitud (“Continuar mi postulación o readmisión”). Si lo perdió, dáselo vos.</div>
    <div class="fila-btn" style="margin-top:6px;align-items:center"><span class="pub-codigo-num" style="font-size:1.4rem" id="det-codigo">${esc(p.codigo_acceso ?? '')}</span>
      <input type="hidden" id="det-codigo-txt" value="${esc(p.codigo_acceso ?? '')}">
      <button type="button" class="btn btn-secundario" data-copiar="det-codigo-txt">Copiar</button></div>
    <div class="acciones" style="flex-wrap:wrap">
      <button type="button" class="btn-link peligro" data-eliminar="${p.id}" style="margin-right:auto">Eliminar postulación y archivos</button>
      ${p.revision === 'rechazada' ? `<button type="button" class="btn btn-secundario" data-reabrir="${p.id}">Volver a pendiente</button>` : ''}
      ${p.revision === 'pendiente' ? `<button type="button" class="btn btn-secundario" data-rechazar="${p.id}">Rechazar</button>
        ${esReadm(p) ? `<button type="button" class="btn btn-primario" data-aceptar-readm="${p.id}">Aceptar y readmitir…</button>` : `<button type="button" class="btn btn-primario" data-aceptar="${p.id}">Aceptar e inscribir…</button>`}` : ''}
      ${esReadm(p) && p.tramite_readmision_id ? `<a class="btn btn-secundario" href="tramite_readmision.html?id=${p.tramite_readmision_id}">Abrir trámite de readmisión</a>` : ''}
      ${esReadm(p) && !p.tramite_readmision_id && p.revision === 'pendiente' ? `<button type="button" class="btn btn-secundario" data-pasar="${p.id}">Continuar trámite</button>` : ''}
      ${p.revision === 'pendiente' && esReadm(p) ? `<div class="ayuda" style="width:100%">${p.tramite_readmision_id ? 'Ya se pasó a Trámites → Readmisión. Lo que el estudiante suba de ahora en más no se copia solo al trámite.' : '“Continuar trámite” arma el borrador en Trámites → Readmisión con estos datos y documentos (nota del coordinador, acta, avales y certificado de Guaraní se completan ahí).'} Cuando corresponda, “Aceptar y readmitir…” lo readmite en la cohorte que elijas.</div>` : ''}
      ${p.revision === 'aceptada' && p.estudiante_id ? `<a class="btn btn-secundario" href="estudiante.html?id=${p.estudiante_id}">Ver ficha del estudiante</a>` : ''}
      <button type="button" class="btn btn-secundario" data-cerrar>Cerrar</button>
    </div>`;
  if (!$('dlg-detalle').open) $('dlg-detalle').showModal();
}

async function abrirArchivo(ruta, nombre) {
  const { data, error } = await sb.storage.from(CARPETA).download(ruta);
  if (error) return avisar(`No se pudo abrir “${nombre}”: ${error.message}`);
  const url = URL.createObjectURL(data);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Borra todos los archivos de la carpeta del postulante (también los que quitó)
async function borrarArchivos(token) {
  const rutas = [];
  for (const [k] of TODOS_DOCS) {
    const { data, error } = await sb.storage.from(CARPETA).list(`${token}/${k}`, { limit: 100 });
    if (error) throw error;
    rutas.push(...(data ?? []).filter((o) => o.name && o.id).map((o) => `${token}/${k}/${o.name}`));
  }
  if (rutas.length) {
    const { error } = await sb.storage.from(CARPETA).remove(rutas);
    if (error) throw error;
  }
  return rutas.length;
}

async function revisar(p, cambios) {
  const { error } = await sb.from('preinscripciones').update({ ...cambios, revisada_en: cambios.revision === 'pendiente' ? null : new Date().toISOString() }).eq('id', p.id);
  if (error) throw error;
  await cargar();
  const nuevo = postulaciones.find((x) => x.id === p.id);
  if (nuevo && $('dlg-detalle').open) verDetalle(nuevo);
}

document.body.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-ver],[data-aceptar],[data-aceptar-readm],[data-rechazar],[data-reabrir],[data-eliminar],[data-abrir],[data-copiar],[data-cerrar],[data-enl-editar],[data-enl-activo],[data-enl-copiar],[data-enl-eliminar],[data-pasar]');
  if (!b) return;
  const buscar = (k) => postulaciones.find((x) => x.id === Number(b.dataset[k]));
  try {
    if (b.dataset.cerrar !== undefined) { b.closest('dialog')?.close(); return; }
    if (b.dataset.ver) return verDetalle(buscar('ver'));
    if (b.dataset.abrir) return abrirArchivo(b.dataset.abrir, b.dataset.nombre);
    if (b.dataset.copiar) { const i = $(b.dataset.copiar); await navigator.clipboard.writeText(i.value).catch(() => i.select()); b.textContent = 'Copiado'; return; }
    if (b.dataset.aceptar) return abrirAceptar(buscar('aceptar'));
    if (b.dataset.pasar) {
      const p = buscar('pasar');
      if (p.faltantes?.length && !confirm(`A esta solicitud todavía le falta: ${p.faltantes.join(', ')}.\n\n¿Armar el trámite igual? Lo que suba después el estudiante no se va a copiar solo.`)) return;
      b.disabled = true; b.textContent = 'Armando el trámite…';
      const id = await pasarATramite(p.id);
      location.href = `tramite_readmision.html?id=${id}`;
      return;
    }
    if (b.dataset.aceptarReadm) return abrirReadmision(buscar('aceptarReadm'));
    if (b.dataset.rechazar) {
      const p = buscar('rechazar');
      const obs = prompt(`Rechazar la postulación de ${nombreDe(p)}.\nMotivo (opcional, queda registrado):`);
      if (obs === null) return;
      return await revisar(p, { revision: 'rechazada', revision_obs: obs.trim() || null });
    }
    if (b.dataset.reabrir) return await revisar(buscar('reabrir'), { revision: 'pendiente', revision_obs: null });
    if (b.dataset.eliminar) {
      const p = buscar('eliminar');
      if (!confirm(`¿Eliminar la postulación de ${nombreDe(p)} y todos sus archivos?\nNo se puede deshacer.`)) return;
      b.disabled = true;
      const n = await borrarArchivos(p.token);
      const { error } = await sb.from('preinscripciones').delete().eq('id', p.id);
      if (error) throw error;
      $('dlg-detalle').close();
      avisar(`Postulación eliminada (${n === 1 ? '1 archivo borrado' : `${n} archivos borrados`}).`, 'ok');
      return await cargar();
    }
    if (b.dataset.enlCopiar) { const e = enlaces.find((x) => x.id === Number(b.dataset.enlCopiar)); await navigator.clipboard.writeText(urlPublica(`e=${e.token}`)); b.textContent = 'Copiado'; return; }
    if (b.dataset.enlActivo) {
      const e = enlaces.find((x) => x.id === Number(b.dataset.enlActivo));
      const { error } = await sb.from('preinscripcion_enlaces').update({ activo: !e.activo }).eq('id', e.id);
      if (error) throw error;
      return await cargar();
    }
    if (b.dataset.enlEliminar) {
      const e = enlaces.find((x) => x.id === Number(b.dataset.enlEliminar));
      if (!confirm(`¿Eliminar el enlace "${e.titulo ?? ''}"? Ya no se va a poder usar ni recuperar.`)) return;
      b.disabled = true;
      const { error } = await sb.from('preinscripcion_enlaces').delete().eq('id', e.id);
      if (error) throw error;
      avisar('Enlace eliminado.', 'ok');
      return await cargar();
    }
    if (b.dataset.enlEditar) return abrirEnlace(enlaces.find((x) => x.id === Number(b.dataset.enlEditar)));
  } catch (e) { avisar(e.message ?? String(e)); b.disabled = false; }
});

// ---------- Aceptar e inscribir ----------
let aceptando = null;
let cohortes = [];
async function abrirAceptar(p) {
  aceptando = p;
  $('ac-error').innerHTML = '';
  $('ac-quien').textContent = `${nombreDe(p)} · ${carreraDe(p)?.nombre ?? ''}`;
  if (!completa(p) && !confirm(`La postulación está incompleta (falta: ${p.faltantes.join(', ')}).\n¿Aceptarla igual?`)) return;
  const { data, error } = await sb.from('cohortes').select('id, nombre, fecha_inicio, plan_id').eq('programa_id', p.programa_id).order('fecha_inicio', { ascending: false, nullsFirst: false });
  if (error) return avisar(error.message);
  cohortes = data;
  if (!cohortes.length) return avisar(`${carreraDe(p)?.codigo ?? 'La carrera'} no tiene cohortes creadas. Creá la cohorte primero (en la carrera) y volvé a aceptar.`);
  $('ac-cohorte').innerHTML = cohortes.map((c) => `<option value="${c.id}">${esc(c.nombre)}${c.fecha_inicio ? ` (inicio ${fecha(c.fecha_inicio)})` : ''}</option>`).join('');
  ponerFecha();
  $('dlg-detalle').close();
  $('dlg-aceptar').showModal();
}
function ponerFecha() {
  const c = cohortes.find((x) => x.id === Number($('ac-cohorte').value));
  $('ac-fecha').value = c?.fecha_inicio ?? new Date().toISOString().slice(0, 10);
}
$('ac-cohorte').addEventListener('change', ponerFecha);

$('form-aceptar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const p = aceptando; const btn = $('ac-guardar');
  const cohorteId = Number($('ac-cohorte').value); const fechaIns = $('ac-fecha').value;
  if (!cohorteId || !fechaIns) { $('ac-error').innerHTML = '<div class="aviso aviso-error">Elegí la cohorte y la fecha de inscripción.</div>'; return; }
  btn.disabled = true;
  try {
    // 1) Estudiante: si ya existe con ese documento se usa (y se completan sus datos vacíos); si no, se crea.
    const datos = {
      apellido: p.apellido, nombre: p.nombre, tipo_documento: p.tipo_documento, nro_documento: p.nro_documento,
      fecha_nacimiento: p.fecha_nacimiento, nacionalidad: p.nacionalidad, email: p.email, telefono: p.telefono,
      domicilio: p.domicilio, titulo_grado: p.titulo_grado, universidad_egreso: p.universidad_egreso, anio_egreso: p.anio_egreso,
    };
    let estudianteId = null;
    if (p.nro_documento) {
      const { data: cand, error } = await sb.from('estudiantes').select('*').not('nro_documento', 'is', null);
      if (error) throw error;
      const ex = cand.find((c) => soloAlfanum(c.nro_documento) === soloAlfanum(p.nro_documento));
      if (ex) {
        if (!confirm(`Ya existe un estudiante con ese documento: ${ex.apellido}, ${ex.nombre ?? ''}.\nSe inscribe a esa persona y se completan solo los datos que tenga vacíos. ¿Continuar?`)) { btn.disabled = false; return; }
        estudianteId = ex.id;
        const vacios = Object.fromEntries(Object.entries(datos).filter(([k, v]) => v != null && v !== '' && (ex[k] == null || ex[k] === '')));
        if (Object.keys(vacios).length) {
          const { error: eu } = await sb.from('estudiantes').update(vacios).eq('id', ex.id);
          if (eu) throw eu;
        }
      } else {
        // Puede estar inscripto en una carrera que este usuario no gestiona: se reutiliza (sin ver sus datos)
        const { data: idOtro } = await sb.rpc('estudiante_id_por_documento', { p_documento: p.nro_documento });
        if (idOtro) {
          if (!confirm('Ya hay un estudiante con ese documento en el sistema (inscripto en otra carrera).\nSe inscribe a esa misma persona en esta carrera. ¿Continuar?')) { btn.disabled = false; return; }
          estudianteId = idOtro;
        }
      }
    }
    if (!estudianteId) {
      const { data, error } = await sb.from('estudiantes').insert(datos).select('id').single();
      if (error) throw error;
      estudianteId = data.id;
    }
    // 2) Inscripción en la cohorte
    const { data: ins, error: e2 } = await sb.from('inscripciones').insert({
      estudiante_id: estudianteId, cohorte_id: cohorteId, fecha_inscripcion: fechaIns, alcance: $('ac-alcance').value,
    }).select('id').single();
    if (e2) {
      if (e2.code === '23505') throw new Error('Esta persona ya tiene una inscripción vigente en esta carrera. Si abandonó o fue dada de baja, usá “Readmisión” en la cohorte.');
      throw e2;
    }
    // 3) Documentación entregada (la que subió)
    const hoy = new Date().toISOString().slice(0, 10);
    const docs = DOCS.filter(([k]) => (p.archivos?.[k] ?? []).length).map(([k]) => ({ estudiante_id: estudianteId, tipo_codigo: k, entregado: true, fecha_entrega: hoy, observaciones: 'Presentada en la preinscripción en línea' }));
    if (docs.length) {
      const { error: e3 } = await sb.from('documentacion').upsert(docs, { onConflict: 'estudiante_id,tipo_codigo' });
      if (e3) throw e3;
    }
    // 4) Postulación aceptada
    await revisar(p, { revision: 'aceptada', estudiante_id: estudianteId, inscripcion_id: ins.id });
    $('dlg-aceptar').close();
    avisar(`${nombreDe(p)} quedó inscripto/a en ${cohortes.find((c) => c.id === cohorteId)?.nombre ?? 'la cohorte'}.`, 'ok');
  } catch (e) {
    $('ac-error').innerHTML = `<div class="aviso aviso-error">${esc(e.message ?? String(e))}</div>`;
  } finally { btn.disabled = false; }
});

// ---------- Enlaces ----------
function dibujarEnlaces() {
  if (!enlaces.length) { $('enlaces').innerHTML = '<div class="vacio">No hay enlaces. Creá uno con “Nuevo enlace”.</div>'; return; }
  const hoy = new Date().toISOString().slice(0, 10);
  $('enlaces').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Convocatoria</th><th>Carrera</th><th>Hasta</th><th>Postulaciones</th><th>Enlace</th><th></th></tr></thead>
    <tbody>${enlaces.map((e) => {
      const vencido = e.vence && e.vence < hoy;
      const abierto = e.activo && !vencido;
      const n = postulaciones.filter((p) => p.enlace_id === e.id).length;
      return `<tr>
        <td>${abierto ? '<span class="chip est-activo">Abierto</span>' : `<span class="chip est-baja">${vencido && e.activo ? 'Vencido' : 'Cerrado'}</span>`}</td>
        <td>${esc(e.titulo ?? '—')}</td>
        <td>${e.programa_id ? esc(programas.get(e.programa_id)?.codigo ?? '') : '<span class="tenue">El interesado elige</span>'}</td>
        <td>${e.vence ? fecha(e.vence) : '<span class="tenue">Sin fecha</span>'}</td>
        <td>${numero(n)}</td>
        <td class="doc" style="max-width:280px;word-break:break-all">${esc(urlPublica(`e=${e.token}`))}</td>
        <td style="white-space:nowrap">
          <button type="button" class="btn-link" data-enl-copiar="${e.id}">Copiar enlace</button>
          <button type="button" class="btn-link" data-enl-editar="${e.id}" style="margin-left:10px">Editar</button>
          <button type="button" class="btn-link ${e.activo ? 'peligro' : ''}" data-enl-activo="${e.id}" style="margin-left:10px">${e.activo ? 'Cerrar' : 'Abrir'}</button>
          ${!e.activo && n === 0 ? `<button type="button" class="btn-link peligro" data-enl-eliminar="${e.id}" style="margin-left:10px">Eliminar</button>` : ''}
        </td></tr>`;
    }).join('')}</tbody></table>`;
}

let enlaceEditando = null;
function abrirEnlace(e = null) {
  enlaceEditando = e;
  $('enl-titulo-dlg').textContent = e ? 'Editar enlace' : 'Nuevo enlace de preinscripción';
  $('enl-titulo').value = e?.titulo ?? ''; $('enl-carrera').value = e?.programa_id ?? ''; $('enl-vence').value = e?.vence ?? '';
  $('enl-error').innerHTML = '';
  $('dlg-enlace').showModal();
}
$('btn-nuevo-enlace').addEventListener('click', () => abrirEnlace());
$('form-enlace').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fila = { titulo: $('enl-titulo').value.trim() || null, programa_id: Number($('enl-carrera').value) || null, vence: $('enl-vence').value || null };
  if (!fila.titulo) { $('enl-error').innerHTML = '<div class="aviso aviso-error">Poné un nombre a la convocatoria (por ejemplo “Convocatoria 2027”).</div>'; return; }
  const q = enlaceEditando ? sb.from('preinscripcion_enlaces').update(fila).eq('id', enlaceEditando.id) : sb.from('preinscripcion_enlaces').insert(fila);
  const { error } = await q;
  if (error) { $('enl-error').innerHTML = `<div class="aviso aviso-error">${esc(error.message)}</div>`; return; }
  $('dlg-enlace').close();
  await cargar();
});

// ---------- Excel ----------
$('btn-excel').addEventListener('click', async () => {
  if (!ultimasFilas.length) return avisar('No hay postulaciones para descargar con el filtro actual.');
  try {
    await descargarExcel({ hoja: 'Preinscripciones', archivo: 'Preinscripciones', filas: ultimasFilas, columnas: [
      ['Estado', (p) => ESTADO[estadoDe(p)][0], 12], ['Carrera', (p) => carreraDe(p)?.codigo, 14],
      ['Apellido', (p) => p.apellido, 20], ['Nombre', (p) => p.nombre, 22], ['Tipo doc.', (p) => p.tipo_documento, 10], ['N.º documento', (p) => p.nro_documento, 14],
      ['Fecha de nacimiento', (p) => fechaExcel(p.fecha_nacimiento), 12], ['Nacionalidad', (p) => p.nacionalidad, 14], ['Correo', (p) => p.email, 28], ['Teléfono', (p) => p.telefono, 16],
      ['Domicilio', (p) => p.domicilio, 30], ['Título de grado', (p) => p.titulo_grado, 30], ['Universidad', (p) => p.universidad_egreso, 30], ['Año de egreso', (p) => p.anio_egreso, 8],
      ['Tipo', (p) => (esReadm(p) ? 'Readmisión' : 'Postulación'), 12], ['Cohorte cursada', (p) => p.cohorte_cursada, 11],
      ...TODOS_DOCS.map(([k, n]) => [n, (p) => (docsDe(p).some(([x]) => x === k) ? ((p.archivos?.[k] ?? []).length ? 'Sí' : 'No') : ''), 12]),
      ['Falta', (p) => (p.revision === 'pendiente' ? (p.faltantes ?? []).join(', ') : ''), 40],
      ['Entrevista solicitada', (p) => fechaExcel(p.entrevista_solicitada_en), 12],
      ['Inició', (p) => fechaExcel(p.creado_en), 11], ['Completa desde', (p) => fechaExcel(p.completada_en), 11], ['Revisada', (p) => fechaExcel(p.revisada_en), 11],
      ['Observación', (p) => p.revision_obs, 30],
    ] });
  } catch (e) { avisar(e.message ?? String(e)); }
});

// ---------- Configuración del correo automático ----------
$('cfg-url').value = SUPABASE_URL; $('cfg-key').value = SUPABASE_KEY;
function dibujarConfigCorreo() {
  const carreras = [...programas.values()].filter((p) => ['maestria', 'especializacion', 'doctorado'].includes(p.tipo));
  const activas = carreras.filter((p) => p.url_correo).length;
  $('estado-correo').textContent = `· activado en ${activas} de ${carreras.length} carreras`;
  $('cfg-urls').innerHTML = carreras.map((p) => `<label for="url-${p.id}">${esc(p.nombre)} <span class="ayuda">(CARRERA = ${esc(p.codigo)})</span></label>
    <div class="fila-btn"><input type="url" id="url-${p.id}" value="${esc(p.url_correo ?? '')}" placeholder="https://script.google.com/macros/s/…/exec" style="font-family:ui-monospace,Consolas,monospace;font-size:13px">
      <button type="button" class="btn btn-secundario" data-guardar-url="${p.id}">Guardar</button></div>
    <div class="ayuda" data-aviso-url="${p.id}">${p.url_correo ? '✓ Activado' : 'Sin Script todavía: los avisos quedan pendientes.'}</div>`).join('');
}
$('cfg-urls').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-guardar-url]'); if (!b) return;
  const id = Number(b.dataset.guardarUrl);
  const v = $(`url-${id}`).value.trim();
  const aviso = document.querySelector(`[data-aviso-url="${id}"]`);
  if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v)) {
    aviso.innerHTML = '<span class="alerta-campo" style="display:inline">La dirección tiene que empezar con https://script.google.com/macros/s/ y terminar en /exec.</span>'; return;
  }
  b.disabled = true;
  const { error } = await sb.from('programas').update({ url_correo: v || null }).eq('id', id);
  b.disabled = false;
  if (error) { aviso.innerHTML = `<span class="alerta-campo" style="display:inline">${esc(error.message)}</span>`; return; }
  programas.get(id).url_correo = v || null;
  dibujarConfigCorreo();
  document.querySelector(`[data-aviso-url="${id}"]`).textContent = v ? '✓ Guardado: desde ahora los correos de esta carrera salen solos.' : 'Se quitó la dirección: los avisos quedan pendientes.';
});
$('caja-correo').addEventListener('toggle', async () => {
  if (!$('caja-correo').open || $('cfg-secreto').value) return;
  const { data, error } = await sb.from('preinsc_config').select('valor').eq('clave', 'secreto_correo').maybeSingle();
  $('cfg-secreto').value = error ? `No se pudo leer: ${error.message}` : (data?.valor ?? '');
});

await cargar();

// ---------- Aceptar readmisión: readmite al estudiante en la cohorte elegida ----------
let readm = null;   // { p, insc, cohortes, planes }
const ESTADO_TXT = { abandono: 'Abandonó', baja: 'Baja', activo: 'Activo', readmitido: 'Readmitido', egresado: 'Egresado' };
async function abrirReadmision(p) {
  const aviso = (t) => { if ($('dlg-detalle').open) $('dlg-detalle').close(); avisar(t); };
  if (!p.nro_documento) return aviso('La solicitud no tiene número de documento: readmitilo desde la cohorte donde estaba.');
  const { data: estId, error: e0 } = await sb.rpc('estudiante_id_por_documento', { p_documento: p.nro_documento });
  if (e0) throw e0;
  if (!estId) return aviso(`No encontré en el sistema un estudiante con el documento ${p.nro_documento}. Revisá el número o readmitilo desde la cohorte donde estaba.`);
  const [r1, r2, r3] = await Promise.all([
    sb.from('v_resumen_inscripcion').select('inscripcion_id, estudiante_id, apellido_nombre, cohorte_nombre, estado, es_vigente, plan_id, plan_nombre')
      .eq('estudiante_id', estId).eq('programa_id', p.programa_id).eq('es_vigente', true),
    sb.from('cohortes').select('id, nombre, plan_id, fecha_inicio, abierta_a_readmision').eq('programa_id', p.programa_id),
    sb.from('planes_estudio').select('id, nombre, vigente_hasta').eq('programa_id', p.programa_id).order('nombre'),
  ]);
  if (r1.error || r2.error || r3.error) throw r1.error ?? r2.error ?? r3.error;
  const insc = (r1.data ?? [])[0];
  if (!insc) return aviso(`${nombreDe(p)} no tiene una inscripción en ${carreraDe(p)?.codigo ?? 'esta carrera'}. Si es un ingreso nuevo, corresponde una postulación.`);
  if (!['abandono', 'baja'].includes(insc.estado)) {
    return aviso(`${insc.apellido_nombre} figura como “${ESTADO_TXT[insc.estado] ?? insc.estado}” en ${insc.cohorte_nombre}: solo se readmite a quien abandonó o fue dado de baja.`);
  }
  const cohortes = (r2.data ?? []).sort((a, b) => (b.abierta_a_readmision - a.abierta_a_readmision) || String(b.fecha_inicio ?? '').localeCompare(String(a.fecha_inicio ?? '')));
  if (!cohortes.length) return aviso('La carrera no tiene cohortes creadas. Creá la cohorte primero y volvé a aceptar.');
  readm = { p, insc, cohortes, planes: r3.data ?? [] };
  $('form-readm').reset();
  $('rd-error').innerHTML = '';
  $('rd-quien').textContent = `${insc.apellido_nombre} · ${ESTADO_TXT[insc.estado]} en ${insc.cohorte_nombre} (${insc.plan_nombre ?? 'sin plan'})`;
  $('rd-fecha').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  $('rd-cohorte').innerHTML = cohortes.map((c) => `<option value="${c.id}">${esc(c.nombre)}${c.abierta_a_readmision ? ' — abierta a readmisión' : ''}</option>`).join('');
  $('rd-cohorte-ayuda').innerHTML = cohortes.some((c) => c.abierta_a_readmision)
    ? 'Se muestran primero las cohortes abiertas a readmisión.'
    : '<span class="urgente">No hay ninguna cohorte marcada como abierta a readmisión; igual podés elegir una.</span>';
  $('rd-plan').innerHTML = readm.planes.map((x) => `<option value="${x.id}">${esc(x.nombre)}</option>`).join('');
  sugerirPlanReadm();
  if ($('dlg-detalle').open) $('dlg-detalle').close();
  $('dlg-readm').showModal();
}
function sugerirPlanReadm() {
  const c = readm?.cohortes.find((x) => x.id === Number($('rd-cohorte').value));
  if (c?.plan_id) $('rd-plan').value = c.plan_id;
  ayudaPlanReadm();
}
function ayudaPlanReadm() {
  const pl = readm?.planes.find((x) => x.id === Number($('rd-plan').value));
  const f = $('rd-fecha').value;
  let txt = 'Por defecto, el plan de la cohorte elegida.';
  if (pl && readm && pl.id !== readm.insc.plan_id) txt += ' Como cambia el plan, se aplican las equivalencias y conserva sus notas.';
  if (pl?.vigente_hasta && f > pl.vigente_hasta) txt = `<span class="urgente">El ${esc(pl.nombre)} terminó el ${fecha(pl.vigente_hasta)}: la readmisión debe hacerse por el plan sucesor.</span>`;
  $('rd-plan-ayuda').innerHTML = txt;
}
$('rd-cohorte').addEventListener('change', sugerirPlanReadm);
$('rd-plan').addEventListener('change', ayudaPlanReadm);
$('rd-fecha').addEventListener('change', ayudaPlanReadm);
$('form-readm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (!$('rd-fecha').value) { $('rd-error').innerHTML = '<div class="aviso aviso-error">La fecha de readmisión es obligatoria.</div>'; return; }
  const btn = $('rd-guardar'); btn.disabled = true;
  const { p, insc, cohortes } = readm;
  const { data: nuevaId, error } = await sb.rpc('readmitir', {
    p_inscripcion_id: insc.inscripcion_id, p_cohorte_id: Number($('rd-cohorte').value),
    p_fecha: $('rd-fecha').value, p_resolucion: $('rd-res').value.trim() || null, p_plan_id: Number($('rd-plan').value) || null,
  });
  btn.disabled = false;
  if (error) { $('rd-error').innerHTML = `<div class="aviso aviso-error">${esc(error.message)}</div>`; return; }
  try { await revisar(p, { revision: 'aceptada', estudiante_id: insc.estudiante_id, inscripcion_id: nuevaId ?? null }); }
  catch (e) { $('rd-error').innerHTML = `<div class="aviso aviso-error">Se readmitió, pero no se pudo marcar la solicitud como aceptada: ${esc(e.message ?? e)}</div>`; return; }
  $('dlg-readm').close();
  const destino = cohortes.find((c) => c.id === Number($('rd-cohorte').value));
  avisar(`${insc.apellido_nombre} fue readmitido/a en ${destino?.nombre ?? 'la cohorte elegida'} y la solicitud quedó aceptada.`, 'ok');
});
