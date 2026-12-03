import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612031311';
import { dniConPuntos } from './tf_docs.js?v=202612031311';
import { TIPOS_CONSTANCIA, faltantesConstancia } from './constancia_docs.js?v=202612031311';
import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612031311';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';
let constancias = [];
let ultimasFilas = [];
let programas = new Map();

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; }

async function cargar() {
  const [{ data: progs }, { data, error }] = await Promise.all([
    sb.from('programas').select('id, codigo, nombre'),
    sb.from('constancias').select('*').order('actualizado_en', { ascending: false }),
  ]);
  if (error) return mostrarError($('lista'), error);
  programas = new Map((progs ?? []).map((p) => [p.id, p]));
  constancias = data.map((c) => ({ ...c, codigo: programas.get(c.programa_id)?.codigo ?? '' }));
  const emitidas = data.filter((c) => c.estado === 'emitida').length;
  $('contadores').innerHTML = [['Total', data.length], ['Emitidas', emitidas], ['Borradores', data.length - emitidas]]
    .map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
}

function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const est = $('filtro').value; const tipo = $('filtro-tipo').value;
  const filas = constancias.filter((c) => (!est || c.estado === est) && (!tipo || c.tipo === tipo))
    .filter((c) => !q || sinTildes(`${c.estudiante_nombre} ${c.estudiante_dni} ${c.codigo} ${c.examen_detalle}`).includes(q));
  ultimasFilas = filas;
  if (!constancias.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay constancias. Creá la primera con “Nueva constancia”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ninguna constancia coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Tipo</th><th>Estudiante</th><th>Carrera</th><th>Emisión</th><th>Detalle</th><th></th></tr></thead>
    <tbody>${filas.map((c) => {
      const falta = c.estado === 'borrador' ? faltantesConstancia(c) : [];
      return `<tr>
        <td>${c.estado === 'emitida' ? `<span class="chip est-activo">Emitida</span>${c.emitida_en ? `<div class="doc">${fecha(c.emitida_en.slice(0, 10))}</div>` : ''}` : '<span class="chip est-abandono">Borrador</span>'}
          ${falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td>${esc(TIPOS_CONSTANCIA[c.tipo] ?? c.tipo)}</td>
        <td><strong>${esc(c.estudiante_nombre ?? '—')}</strong>${c.estudiante_dni ? `<div class="doc">DNI ${esc(dniConPuntos(c.estudiante_dni))}</div>` : ''}${c.cohorte ? `<div class="doc">Cohorte ${esc(c.cohorte)}</div>` : ''}</td>
        <td>${esc(c.codigo || '—')}</td>
        <td>${fecha(c.fecha_emision)}</td>
        <td class="doc">${c.tipo === 'examen' ? `${esc(c.examen_detalle ?? '')}${c.examen_fecha ? ` · ${fecha(c.examen_fecha)}` : ''}` : c.tipo === 'calificaciones' ? `${(c.materias ?? []).filter((m) => !m.titulo).length} asignatura(s)${c.con_horas ? ' · con horas' : ''}` : ''}${c.texto ? '<div>texto editado</div>' : ''}</td>
        <td style="white-space:nowrap">
          <a class="btn-link" href="constancia.html?id=${c.id}">${c.estado === 'borrador' ? 'Continuar' : 'Abrir'}</a>
          ${c.archivo_ruta ? `<button type="button" class="btn-link" data-pdf="${c.id}" style="margin-left:10px">Descargar PDF</button>` : ''}
          <button type="button" class="btn-link peligro" data-borrar="${c.id}" style="margin-left:10px">Eliminar</button>
        </td></tr>`;
    }).join('')}</tbody></table>`;
}
['buscar', 'filtro', 'filtro-tipo'].forEach((id) => $(id).addEventListener('input', dibujar));

$('lista').addEventListener('click', async (ev) => {
  const bPdf = ev.target.closest('[data-pdf]'); const bBorrar = ev.target.closest('[data-borrar]');
  if (bPdf) {
    const c = constancias.find((x) => x.id === Number(bPdf.dataset.pdf));
    const { data: blob, error } = await sb.storage.from(CARPETA).download(c.archivo_ruta);
    if (error) return avisar(`No se pudo descargar: ${error.message}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = c.archivo_nombre || 'Constancia.pdf';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  if (bBorrar) {
    const c = constancias.find((x) => x.id === Number(bBorrar.dataset.borrar));
    if (!confirm(`¿Eliminar la constancia de ${TIPOS_CONSTANCIA[c.tipo] ?? ''} de ${c.estudiante_nombre || `N.º ${c.id}`}?\nTambién se borra el PDF guardado. No se puede deshacer.`)) return;
    if (c.archivo_ruta) {
      const { error } = await sb.storage.from(CARPETA).remove([c.archivo_ruta]);
      if (error) return avisar(`No se pudo borrar el PDF guardado: ${error.message}`);
    }
    const { error } = await sb.from('constancias').delete().eq('id', c.id);
    if (error) return avisar(error.message);
    avisar('Constancia eliminada.', 'ok');
    await cargar();
  }
});

$('btn-excel').addEventListener('click', async () => {
  if (!ultimasFilas.length) return avisar('No hay constancias para descargar con el filtro actual.');
  try {
    await descargarExcel({
      hoja: 'Constancias', archivo: 'Constancias', filas: ultimasFilas, columnas: [
        ['N.º', (c) => c.id, 6], ['Estado', (c) => (c.estado === 'emitida' ? 'Emitida' : 'Borrador'), 10], ['Tipo', (c) => TIPOS_CONSTANCIA[c.tipo] ?? c.tipo, 18],
        ['Carrera', (c) => c.codigo, 12], ['Estudiante', (c) => c.estudiante_nombre, 28], ['DNI', (c) => dniConPuntos(c.estudiante_dni), 12],
        ['Tratamiento', (c) => c.tratamiento, 14], ['Cohorte', (c) => c.cohorte, 11], ['Fecha de emisión', (c) => fechaExcel(c.fecha_emision), 14],
        ['Examen', (c) => c.examen_detalle, 25], ['Fecha del examen', (c) => fechaExcel(c.examen_fecha), 14],
        ['Asignaturas con nota', (c) => (c.materias ?? []).filter((m) => !m.titulo && m.nota).map((m) => `${m.nombre}: ${m.nota}`).join('; '), 60],
        ['Texto editado', (c) => (c.texto ? 'Sí' : 'No'), 10], ['Firma', (c) => [c.coordinador_cargo, c.coordinador].filter(Boolean).join(' '), 26],
        ['Emitida el', (c) => fechaExcel(c.emitida_en), 12], ['Observaciones', (c) => c.observaciones, 40],
      ],
    });
  } catch (e) { avisar(e.message ?? String(e)); }
});

await cargar();
