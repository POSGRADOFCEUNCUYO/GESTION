import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612101443';
import { armarExpediente, faltantesTramite, lineasJurado, dniConPuntos } from './tf_docs.js?v=202612101443';

import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612101443';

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
    sb.from('tramites_jurado').select('*').order('actualizado_en', { ascending: false }),
  ]);
  if (error) return mostrarError($('lista'), error);
  programas = new Map((progs ?? []).map((p) => [p.id, p]));
  tramites = data.map(conCarrera);
  const borr = data.filter((o) => o.estado === 'borrador').length;
  $('contadores').innerHTML = [['Total', data.length], ['Borradores', borr], ['Generados', data.length - borr]]
    .map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
}

function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const est = $('filtro').value;
  const filas = tramites
    .filter((t) => !est || t.estado === est)
    .filter((t) => !q || sinTildes(`${t.estudiante_nombre} ${t.estudiante_dni} ${t.carrera} ${t.codigo} ${t.titulo_tf} ${t.director} ${t.codirector} ${(t.jurado ?? []).map((j) => j.nombre).join(' ')}`).includes(q));
  ultimasFilas = filas;
  if (!tramites.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay trámites. Creá el primero con “Nuevo trámite”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ningún trámite coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Estudiante</th><th>Carrera</th><th>Tema</th><th>Director/a</th><th>Fechas</th><th>Jurado</th><th>Resolución / defensa</th><th></th></tr></thead>
    <tbody>${filas.map((t) => {
      const falta = t.estado === 'borrador' ? faltantesTramite(t, cantidades(t)) : [];
      return `<tr>
        <td>${t.estado === 'generado' ? `<span class="chip est-activo">Generado</span><div class="doc">${t.generado_en ? fecha(t.generado_en.slice(0, 10)) : ''}${t.expediente_ruta ? ' · expediente guardado' : ''}</div>` : '<span class="chip est-abandono">Borrador</span>'}
          ${falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td><strong>${esc(t.estudiante_nombre ?? '—')}</strong>${t.estudiante_dni ? `<div class="doc">DNI ${esc(dniConPuntos(t.estudiante_dni))}</div>` : ''}${t.cohorte ? `<div class="doc">Cohorte ${esc(t.cohorte)}</div>` : ''}</td>
        <td>${esc(t.codigo || '—')}</td>
        <td style="min-width:220px">${esc(t.titulo_tf ?? '—')}</td>
        <td>${esc(t.director ?? '—')}${t.codirector ? `<div class="doc">Co: ${esc(t.codirector)}</div>` : ''}</td>
        <td style="white-space:nowrap">${t.fecha_nota ? `Nota ${fecha(t.fecha_nota)}` : ''}${t.fecha_acta ? `<div class="doc">Acta ${fecha(t.fecha_acta)}</div>` : ''}</td>
        <td class="doc" style="min-width:200px">${lineasJurado(t).map(esc).join('<br>') || '—'}</td>
        <td>${t.resolucion_cd ? `Res. ${esc(t.resolucion_cd)}${t.fecha_resolucion_cd ? ` (${fecha(t.fecha_resolucion_cd)})` : ''}` : '<span class="tenue">—</span>'}
          ${t.fecha_defensa ? `<div class="doc">Defensa ${fecha(t.fecha_defensa)}</div>` : ''}</td>
        <td style="white-space:nowrap">
          <a class="btn-link" href="tramite_jurado.html?id=${t.id}">${t.estado === 'borrador' ? 'Continuar' : 'Abrir'}</a>
          ${t.estado === 'borrador' && rutas(t).length ? `<button type="button" class="btn-link" data-pdf="${t.id}" style="margin-left:10px">Descargar expediente (borrador)</button>` : ''}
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
  const bPdf = ev.target.closest('[data-pdf]');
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
  if (bPdf) {
    const t = tramites.find((x) => x.id === Number(bPdf.dataset.pdf));
    bPdf.disabled = true; const texto = bPdf.textContent; bPdf.textContent = 'Armando…';
    try {
      const archivos = {};
      for (const [k, lista] of Object.entries(t.archivos ?? {})) {
        archivos[k] = [];
        for (const a of lista) {
          const { data: blob, error } = await sb.storage.from(CARPETA).download(a.ruta);
          if (error) throw new Error(`No se pudo recuperar “${a.nombre}”: ${error.message}`);
          archivos[k].push(new File([blob], a.nombre, { type: a.tipo || blob.type }));
        }
      }
      const blob = await armarExpediente(t, archivos);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${String(t.nombre_archivo || 'Designación de jurado').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { avisar(e.message ?? String(e)); } finally { bPdf.disabled = false; bPdf.textContent = texto; }
  }
  if (bBorrar) {
    const t = tramites.find((x) => x.id === Number(bBorrar.dataset.borrar));
    const quien = t.estudiante_nombre || `N.º ${t.id}`;
    if (!confirm(`¿Eliminar el trámite de designación de jurado (${t.estado}) de ${quien}?\nTambién se borran el expediente y los archivos guardados. No se puede deshacer.`)) return;
    const r = rutas(t);
    if (r.length) {
      const { error } = await sb.storage.from(CARPETA).remove(r);
      if (error) return avisar(`No se pudieron borrar los archivos guardados: ${error.message}`);
    }
    const { error } = await sb.from('tramites_jurado').delete().eq('id', t.id);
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
    await descargarExcel({ hoja: 'Designación de jurado', archivo: 'Designacion_de_jurado', filas: ultimasFilas, columnas: [
  ['N.º', (t) => t.id, 6], ['Estado', (t) => estadoTxt(t.estado), 10], ['Carrera', (t) => t.codigo, 14], ['Estudiante', (t) => t.estudiante_nombre, 28],
  ['DNI', (t) => dniConPuntos(t.estudiante_dni), 12], ['Cohorte', (t) => t.cohorte, 11], ['Título del trabajo final', (t) => t.titulo_tf, 50],
  ['Director/a', (t) => t.director, 28], ['DNI director/a', (t) => dniConPuntos(t.director_dni), 13], ['Co-director/a', (t) => t.codirector, 26],
  ['DNI co-director/a', (t) => dniConPuntos(t.codirector_dni), 13],
  ['Jurado titular', (t) => (t.jurado ?? []).filter((j) => j.nombre && j.rol.startsWith('Titular')).map((j) => `${[j.titulo, j.nombre].filter(Boolean).join(' ')}${j.dni ? ` (DNI ${dniConPuntos(j.dni)})` : ''}${/externo/i.test(j.rol) ? ' - externo' : ''}`).join('; '), 60],
  ['Jurado suplente', (t) => (t.jurado ?? []).filter((j) => j.nombre && j.rol.startsWith('Suplente')).map((j) => `${[j.titulo, j.nombre].filter(Boolean).join(' ')}${j.dni ? ` (DNI ${dniConPuntos(j.dni)})` : ''}${/externo/i.test(j.rol) ? ' - externo' : ''}`).join('; '), 45],
  ['Fecha de la nota', (t) => fechaExcel(t.fecha_nota), 14], ['Fecha del acta', (t) => fechaExcel(t.fecha_acta), 14], ['Horario del acta', horario, 14],
  ['Resolución Consejo Directivo', (t) => t.resolucion_cd, 16], ['Fecha de la resolución', (t) => fechaExcel(t.fecha_resolucion_cd), 14],
  ['Fecha de defensa', (t) => fechaExcel(t.fecha_defensa), 14], ['Observaciones', (t) => t.observaciones, 40],
  ['Generado el', (t) => fechaExcel(t.generado_en), 12], ['Expediente guardado', (t) => (t.expediente_ruta ? 'Sí' : 'No'), 12],
  ['Falta', (t) => (t.estado === 'borrador' ? faltantesTramite(t, cantidades(t)).join(', ') : ''), 40],
] });
  } catch (e) { avisar(e.message ?? String(e)); }
});

await cargar();
