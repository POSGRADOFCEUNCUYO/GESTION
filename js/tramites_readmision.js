import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612171435';
import { dniConPuntos } from './tf_docs.js?v=202612171435';
import { faltantesReadmision, registroDe } from './tf_readmision_docs.js?v=202612171435';

import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612171435';
import { solicitudesSinTramite, pasarATramite } from './readmision_en_linea.js?v=202612171435';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';
let tramites = [];
let ultimasFilas = [];
let programas = new Map();

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; }

const conCarrera = (t) => {
  const p = programas.get(t.programa_id);
  return { ...t, carrera: p?.nombre ?? '', codigo: p?.codigo ?? '', tipo: p?.tipo ?? null };
};
const cantidades = (t) => Object.fromEntries(Object.entries(t.archivos ?? {}).map(([k, l]) => [k, l.length]));

async function cargar() {
  const [{ data: progs }, { data, error }] = await Promise.all([
    sb.from('programas').select('id, codigo, nombre, tipo'),
    sb.from('tramites_readmision').select('*').order('actualizado_en', { ascending: false }),
  ]);
  if (error) return mostrarError($('lista'), error);
  programas = new Map((progs ?? []).map((p) => [p.id, p]));
  tramites = data.map(conCarrera);
  const borr = data.filter((o) => o.estado === 'borrador').length;
  $('contadores').innerHTML = [['Total', data.length], ['Borradores', borr], ['Generados', data.length - borr]]
    .map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
  await cargarEnLinea();
}

// ---------- Solicitudes recibidas en línea ----------
let enLinea = [];
async function cargarEnLinea() {
  try { enLinea = await solicitudesSinTramite(); } catch (e) { enLinea = []; avisar(e.message ?? String(e)); }
  $('caja-en-linea').hidden = !enLinea.length;
  if (!enLinea.length) return;
  $('lista-en-linea').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Estudiante</th><th>Carrera</th><th>Recibida</th><th></th></tr></thead>
    <tbody>${enLinea.map((p) => {
      const falta = p.faltantes ?? [];
      const n = Object.values(p.archivos ?? {}).reduce((a, l) => a + l.length, 0);
      return `<tr>
        <td>${falta.length ? `<span class="chip est-abandono">Incompleta</span><div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : '<span class="chip est-activo">Completa</span>'}</td>
        <td><strong>${esc([String(p.apellido ?? '').toUpperCase(), p.nombre].filter(Boolean).join(', ') || '—')}</strong>
          ${p.nro_documento ? `<div class="doc">${esc(p.tipo_documento ?? '')} ${esc(p.nro_documento)}</div>` : ''}
          ${p.cohorte_cursada ? `<div class="doc">Cohorte ${esc(p.cohorte_cursada)}</div>` : ''}</td>
        <td>${esc(programas.get(p.programa_id)?.codigo ?? '—')}</td>
        <td style="white-space:nowrap">${fecha(p.creado_en.slice(0, 10))}<div class="doc">${n === 1 ? '1 archivo' : `${n} archivos`}</div></td>
        <td style="white-space:nowrap"><button type="button" class="btn-link" data-pasar="${p.id}">Continuar trámite</button></td></tr>`;
    }).join('')}</tbody></table>`;
}
$('lista-en-linea').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-pasar]');
  if (!b) return;
  const p = enLinea.find((x) => x.id === Number(b.dataset.pasar));
  if (p.faltantes?.length && !confirm(`A esta solicitud todavía le falta: ${p.faltantes.join(', ')}.\n\n¿Armar el trámite igual? Lo que suba después el estudiante no se va a copiar solo.`)) return;
  b.disabled = true; b.textContent = 'Armando el trámite…';
  try {
    const id = await pasarATramite(p.id);
    location.href = `tramite_readmision.html?id=${id}`;
  } catch (e) { avisar(e.message ?? String(e)); b.disabled = false; b.textContent = 'Continuar trámite'; }
});

function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const est = $('filtro').value;
  const filas = tramites
    .filter((t) => !est || t.estado === est)
    .filter((t) => !q || sinTildes(`${t.estudiante_nombre} ${t.estudiante_dni} ${t.carrera} ${t.codigo} `).includes(q));
  ultimasFilas = filas;
  if (!tramites.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay trámites de readmisión. Creá el primero con “Nuevo trámite”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ningún trámite coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Estudiante</th><th>Carrera</th><th>Registro</th><th>Fechas</th><th>Resolución de Decanato</th><th></th></tr></thead>
    <tbody>${filas.map((t) => {
      const falta = t.estado === 'borrador' ? faltantesReadmision(t, cantidades(t)) : [];
      return `<tr>
        <td>${t.estado === 'generado' ? `<span class="chip est-activo">Generado</span><div class="doc">${t.generado_en ? fecha(t.generado_en.slice(0, 10)) : ''}${t.expediente_ruta ? ' · expediente guardado' : ''}</div>` : '<span class="chip est-abandono">Borrador</span>'}
          ${falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td><strong>${esc(t.estudiante_nombre ?? '—')}</strong>${t.estudiante_dni ? `<div class="doc">DNI ${esc(dniConPuntos(t.estudiante_dni))}</div>` : ''}${t.cohorte ? `<div class="doc">Cohorte ${esc(t.cohorte)}</div>` : ''}</td>
        <td>${esc(t.codigo || '—')}</td>
        <td>${esc(registroDe(t) || '—')}</td>
        <td style="white-space:nowrap">${t.fecha_nota ? `Nota ${fecha(t.fecha_nota)}` : ''}${t.fecha_acta ? `<div class="doc">Acta ${fecha(t.fecha_acta)}</div>` : ''}</td>
        <td>${t.resolucion ? `Res. ${esc(t.resolucion)}${t.fecha_resolucion ? ` (${fecha(t.fecha_resolucion)})` : ''}` : '<span class="tenue">—</span>'}
          ${t.fecha_defensa ? `<div class="doc">Defensa ${fecha(t.fecha_defensa)}</div>` : ''}</td>
        <td style="white-space:nowrap">
          <a class="btn-link" href="tramite_readmision.html?id=${t.id}">${t.estado === 'borrador' ? 'Continuar' : 'Abrir'}</a>
          ${t.expediente_ruta ? `<button type="button" class="btn-link" data-exp="${t.id}" style="margin-left:10px">Descargar expediente</button>` : ''}
          <button type="button" class="btn-link peligro" data-borrar="${t.id}" style="margin-left:10px">Eliminar</button>
        </td></tr>`;
    }).join('')}</tbody></table>`;
}

$('buscar').addEventListener('input', dibujar);
$('filtro').addEventListener('input', dibujar);

// Archivos propios del trámite (los que vienen del banco de CV no se tocan)
const rutas = (t) => [...Object.values(t.archivos ?? {}).flat().filter((a) => !a.banco).map((a) => a.ruta), t.expediente_ruta].filter(Boolean);

$('lista').addEventListener('click', async (ev) => {
  const bBorrar = ev.target.closest('[data-borrar]');
  const bExp = ev.target.closest('[data-exp]');
  if (bExp) {
    const t = tramites.find((x) => x.id === Number(bExp.dataset.exp));
    bExp.disabled = true;
    const { data: blob, error } = await sb.storage.from(CARPETA).download(t.expediente_ruta);
    bExp.disabled = false;
    if (error) return avisar(`No se pudo descargar el expediente: ${error.message}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${String(t.expediente_nombre || 'Expediente').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return;
  }
  if (bBorrar) {
    const t = tramites.find((x) => x.id === Number(bBorrar.dataset.borrar));
    const quien = t.estudiante_nombre || `N.º ${t.id}`;
    if (!confirm(`¿Eliminar el trámite de readmisión (${t.estado}) de ${quien}?\nTambién se borran el expediente y los archivos guardados. No se puede deshacer.`)) return;
    const r = rutas(t);
    if (r.length) {
      const { error } = await sb.storage.from(CARPETA).remove(r);
      if (error) return avisar(`No se pudieron borrar los archivos guardados: ${error.message}`);
    }
    const { error } = await sb.from('tramites_readmision').delete().eq('id', t.id);
    if (error) return avisar(error.message);
    avisar('Trámite eliminado.', 'ok');
    await cargar();
  }
});


// ---------- Descargar Excel (los trámites que se ven con el buscador y el filtro) ----------
const estadoTxt = (e) => (e === 'borrador' ? 'Borrador' : 'Generado');
const horario = (t) => [t.hora_inicio, t.hora_fin].filter(Boolean).join(' a ');
const otrosActa = (t) => (t.acta_orden ?? []).filter((k) => k !== 0).map((k) => tramites.find((x) => x.id === k)?.estudiante_nombre ?? `N.º ${k}`).join('; ');

$('btn-excel').addEventListener('click', async () => {
  if (!ultimasFilas.length) return avisar('No hay trámites para descargar con el filtro actual.');
  try {
    await descargarExcel({ hoja: 'Readmisión', archivo: 'Readmisiones', filas: ultimasFilas, columnas: [
  ['N.º', (t) => t.id, 6], ['Estado', (t) => estadoTxt(t.estado), 10], ['Carrera', (t) => t.codigo, 14], ['Estudiante', (t) => t.estudiante_nombre, 28],
  ['DNI', (t) => dniConPuntos(t.estudiante_dni), 12], ['Cohorte', (t) => t.cohorte, 11], ['N° de registro', (t) => registroDe(t), 12],
  ['Fecha de la nota', (t) => fechaExcel(t.fecha_nota), 14], ['Fecha del acta', (t) => fechaExcel(t.fecha_acta), 14], ['Horario del acta', horario, 14],
  ['Otros estudiantes en el acta', otrosActa, 35], ['Resolución de Decanato', (t) => t.resolucion, 16], ['Fecha de la resolución', (t) => fechaExcel(t.fecha_resolucion), 14],
  ['Observaciones', (t) => t.observaciones, 40], ['Generado el', (t) => fechaExcel(t.generado_en), 12],
  ['Expediente guardado', (t) => (t.expediente_ruta ? 'Sí' : 'No'), 12],
  ['Falta', (t) => (t.estado === 'borrador' ? faltantesReadmision(t, cantidades(t)).join(', ') : ''), 40],
] });
  } catch (e) { avisar(e.message ?? String(e)); }
});

await cargar();
