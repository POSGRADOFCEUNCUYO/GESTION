import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612010301';
import { dniConPuntos } from './tf_docs.js?v=202612010301';
import { faltantesProyecto } from './tf_proyecto_docs.js?v=202612010301';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';
let tramites = [];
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
    sb.from('tramites_proyecto').select('*').order('actualizado_en', { ascending: false }),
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
    .filter((t) => !q || sinTildes(`${t.estudiante_nombre} ${t.estudiante_dni} ${t.carrera} ${t.codigo} ${t.titulo_tf} ${t.director} ${t.codirector}`).includes(q));
  if (!tramites.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay trámites de aprobación de proyecto. Creá el primero con “Nuevo trámite”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ningún trámite coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Estudiante</th><th>Carrera</th><th>Tema</th><th>Director/a</th><th>Fechas</th><th>Resolución</th><th></th></tr></thead>
    <tbody>${filas.map((t) => {
      const falta = t.estado === 'borrador' ? faltantesProyecto(t, cantidades(t)) : [];
      return `<tr>
        <td>${t.estado === 'generado' ? `<span class="chip est-activo">Generado</span><div class="doc">${t.generado_en ? fecha(t.generado_en.slice(0, 10)) : ''}${t.expediente_ruta ? ' · expediente guardado' : ''}</div>` : '<span class="chip est-abandono">Borrador</span>'}
          ${falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td><strong>${esc(t.estudiante_nombre ?? '—')}</strong>${t.estudiante_dni ? `<div class="doc">DNI ${esc(dniConPuntos(t.estudiante_dni))}</div>` : ''}${t.cohorte ? `<div class="doc">Cohorte ${esc(t.cohorte)}</div>` : ''}</td>
        <td>${esc(t.codigo || '—')}</td>
        <td style="min-width:220px">${esc(t.titulo_tf ?? '—')}</td>
        <td>${esc(t.director ?? '—')}${t.codirector ? `<div class="doc">Co: ${esc(t.codirector)}</div>` : ''}</td>
        <td style="white-space:nowrap">${t.fecha_nota ? `Nota ${fecha(t.fecha_nota)}` : ''}${t.fecha_acta ? `<div class="doc">Acta ${fecha(t.fecha_acta)}</div>` : ''}</td>
        <td>${t.resolucion_cd ? `Res. ${esc(t.resolucion_cd)}${t.fecha_resolucion_cd ? ` (${fecha(t.fecha_resolucion_cd)})` : ''}` : '<span class="tenue">—</span>'}
          ${t.fecha_defensa ? `<div class="doc">Defensa ${fecha(t.fecha_defensa)}</div>` : ''}</td>
        <td style="white-space:nowrap">
          <a class="btn-link" href="tramite_proyecto.html?id=${t.id}">${t.estado === 'borrador' ? 'Continuar' : 'Abrir'}</a>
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
    if (!confirm(`¿Eliminar el trámite de aprobación de proyecto (${t.estado}) de ${quien}?\nTambién se borran el expediente y los archivos guardados. No se puede deshacer.`)) return;
    const r = rutas(t);
    if (r.length) {
      const { error } = await sb.storage.from(CARPETA).remove(r);
      if (error) return avisar(`No se pudieron borrar los archivos guardados: ${error.message}`);
    }
    const { error } = await sb.from('tramites_proyecto').delete().eq('id', t.id);
    if (error) return avisar(error.message);
    avisar('Trámite eliminado.', 'ok');
    await cargar();
  }
});

await cargar();
