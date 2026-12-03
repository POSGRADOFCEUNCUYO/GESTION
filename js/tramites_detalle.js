import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612030340';
import { dniConPuntos } from './tf_docs.js?v=202612030340';
import { formatoImporte } from './op_pdf.js?v=202612030340';
import { TIPOS_CONSTANCIA } from './constancia_docs.js?v=202612030340';
import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612030340';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dia = (ts) => (ts ? String(ts).slice(0, 10) : null);
let todos = [];
let ultimas = [];

const TRAMITES = ['Orden de pago', 'Designación de jurado', 'Aprobación de proyecto', 'Readmisión', 'Constancia'];

async function cargar() {
  const q = (t, cols) => sb.from(t).select(cols).order('actualizado_en', { ascending: false });
  const [prog, op, jur, pro, rea, con] = await Promise.all([
    sb.from('programas').select('id, codigo'),
    q('ordenes_pago', 'id, estado, beneficiario, cuit, posgrado, detalle, comprobante_tipo, comprobante_numero, importe, fecha_nota, generada_en, actualizado_en'),
    q('tramites_jurado', 'id, estado, programa_id, estudiante_nombre, estudiante_dni, titulo_tf, director, fecha_nota, fecha_acta, generado_en, expediente_ruta, actualizado_en'),
    q('tramites_proyecto', 'id, estado, programa_id, estudiante_nombre, estudiante_dni, titulo_tf, director, fecha_nota, fecha_acta, generado_en, expediente_ruta, actualizado_en'),
    q('tramites_readmision', 'id, estado, programa_id, estudiante_nombre, estudiante_dni, cohorte, fecha_nota, fecha_acta, resolucion, generado_en, expediente_ruta, actualizado_en'),
    q('constancias', 'id, estado, tipo, programa_id, estudiante_nombre, estudiante_dni, cohorte, examen_detalle, fecha_emision, emitida_en, archivo_ruta, actualizado_en'),
  ]);
  const error = [prog, op, jur, pro, rea, con].find((r) => r.error)?.error;
  if (error) return mostrarError($('lista'), error);
  const cod = new Map((prog.data ?? []).map((p) => [p.id, p.codigo]));
  const fin = (e) => ['generada', 'generado', 'emitida'].includes(e);
  todos = [
    ...op.data.map((o) => ({ tramite: 'Orden de pago', id: o.id, fin: fin(o.estado), persona: o.beneficiario, doc: o.cuit ? `CUIT ${o.cuit}` : '', carrera: o.posgrado ?? '',
      detalle: [o.detalle, [o.comprobante_tipo, o.comprobante_numero].filter(Boolean).join(' '), o.importe != null ? `$${formatoImporte(Number(o.importe))}` : ''].filter(Boolean).join(' · '),
      fecha: fin(o.estado) ? dia(o.generada_en) ?? o.fecha_nota : dia(o.actualizado_en), enlace: `orden_pago.html?id=${o.id}` })),
    ...jur.data.map((t) => ({ tramite: 'Designación de jurado', id: t.id, fin: fin(t.estado), persona: t.estudiante_nombre, doc: t.estudiante_dni ? `DNI ${dniConPuntos(t.estudiante_dni)}` : '', carrera: cod.get(t.programa_id) ?? '',
      detalle: [t.titulo_tf, t.director && `Dir.: ${t.director}`].filter(Boolean).join(' · '), fecha: fin(t.estado) ? dia(t.generado_en) : dia(t.actualizado_en), enlace: `tramite_jurado.html?id=${t.id}`, expediente: Boolean(t.expediente_ruta) })),
    ...pro.data.map((t) => ({ tramite: 'Aprobación de proyecto', id: t.id, fin: fin(t.estado), persona: t.estudiante_nombre, doc: t.estudiante_dni ? `DNI ${dniConPuntos(t.estudiante_dni)}` : '', carrera: cod.get(t.programa_id) ?? '',
      detalle: [t.titulo_tf, t.director && `Dir.: ${t.director}`].filter(Boolean).join(' · '), fecha: fin(t.estado) ? dia(t.generado_en) : dia(t.actualizado_en), enlace: `tramite_proyecto.html?id=${t.id}`, expediente: Boolean(t.expediente_ruta) })),
    ...rea.data.map((t) => ({ tramite: 'Readmisión', id: t.id, fin: fin(t.estado), persona: t.estudiante_nombre, doc: t.estudiante_dni ? `DNI ${dniConPuntos(t.estudiante_dni)}` : '', carrera: cod.get(t.programa_id) ?? '',
      detalle: [t.cohorte && `Cohorte ${t.cohorte}`, t.resolucion && `Res. ${t.resolucion}`].filter(Boolean).join(' · '), fecha: fin(t.estado) ? dia(t.generado_en) : dia(t.actualizado_en), enlace: `tramite_readmision.html?id=${t.id}`, expediente: Boolean(t.expediente_ruta) })),
    ...con.data.map((c) => ({ tramite: 'Constancia', id: c.id, fin: fin(c.estado), persona: c.estudiante_nombre, doc: c.estudiante_dni ? `DNI ${dniConPuntos(c.estudiante_dni)}` : '', carrera: cod.get(c.programa_id) ?? '',
      detalle: [TIPOS_CONSTANCIA[c.tipo], c.examen_detalle].filter(Boolean).join(' · '), fecha: fin(c.estado) ? dia(c.emitida_en) ?? c.fecha_emision : dia(c.actualizado_en), enlace: `constancia.html?id=${c.id}`, expediente: Boolean(c.archivo_ruta) })),
  ].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')));

  $('f-tipo').innerHTML = '<option value="">Todos los trámites</option>' + TRAMITES.map((t) => `<option>${esc(t)}</option>`).join('');
  const carreras = [...new Set(todos.map((t) => t.carrera).filter(Boolean))].sort();
  $('f-carrera').innerHTML = '<option value="">Todas las carreras</option>' + carreras.map((c) => `<option>${esc(c)}</option>`).join('');
  dibujar();
}

function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const tipo = $('f-tipo').value, est = $('f-estado').value, car = $('f-carrera').value, desde = $('f-desde').value, hasta = $('f-hasta').value;
  const filas = todos.filter((t) => (!tipo || t.tramite === tipo) && (!est || (est === 'fin' ? t.fin : !t.fin)) && (!car || t.carrera === car)
    && (!desde || (t.fecha && t.fecha >= desde)) && (!hasta || (t.fecha && t.fecha <= hasta))
    && (!q || sinTildes(`${t.persona} ${t.doc} ${t.detalle} ${t.carrera}`).includes(q)));
  ultimas = filas;
  // Cantidades por trámite (según los filtros de carrera, fechas y búsqueda; sin el de tipo y estado)
  const base = todos.filter((t) => (!car || t.carrera === car) && (!desde || (t.fecha && t.fecha >= desde)) && (!hasta || (t.fecha && t.fecha <= hasta))
    && (!q || sinTildes(`${t.persona} ${t.doc} ${t.detalle} ${t.carrera}`).includes(q)));
  $('contadores').innerHTML = TRAMITES.map((tr) => {
    const de = base.filter((t) => t.tramite === tr);
    const f = de.filter((t) => t.fin).length;
    return `<div class="contador"><div class="etq">${esc(tr)}</div><div class="val">${numero(f)}</div><div class="etq">${numero(de.length - f)} borrador(es)</div></div>`;
  }).join('');
  if (!todos.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay trámites.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ningún trámite coincide con los filtros.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Fecha</th><th>Trámite</th><th>Estado</th><th>Persona</th><th>Carrera</th><th>Detalle</th><th></th></tr></thead>
    <tbody>${filas.map((t) => `<tr>
      <td style="white-space:nowrap">${fecha(t.fecha)}</td>
      <td>${esc(t.tramite)}</td>
      <td>${t.fin ? '<span class="chip est-activo">Finalizado</span>' : '<span class="chip est-abandono">Borrador</span>'}</td>
      <td><strong>${esc(t.persona ?? '—')}</strong>${t.doc ? `<div class="doc">${esc(t.doc)}</div>` : ''}</td>
      <td>${esc(t.carrera || '—')}</td>
      <td class="doc" style="min-width:220px">${esc(t.detalle || '')}</td>
      <td><a class="btn-link" href="${t.enlace}">Abrir</a></td></tr>`).join('')}</tbody></table>`;
}
['buscar', 'f-tipo', 'f-estado', 'f-carrera', 'f-desde', 'f-hasta'].forEach((id) => $(id).addEventListener('input', dibujar));

$('btn-excel').addEventListener('click', async () => {
  if (!ultimas.length) { $('mensajes').innerHTML = '<div class="aviso aviso-error">No hay trámites para descargar con los filtros actuales.</div>'; return; }
  await descargarExcel({
    hoja: 'Detalle de trámites', archivo: 'Detalle_de_tramites', filas: ultimas, columnas: [
      ['Fecha', (t) => fechaExcel(t.fecha), 12], ['Trámite', (t) => t.tramite, 22], ['N.º', (t) => t.id, 6], ['Estado', (t) => (t.fin ? 'Finalizado' : 'Borrador'), 11],
      ['Persona', (t) => t.persona, 30], ['DNI / CUIT', (t) => t.doc, 18], ['Carrera', (t) => t.carrera, 14], ['Detalle', (t) => t.detalle, 70],
      ['Documento guardado', (t) => (t.tramite === 'Orden de pago' ? '' : t.expediente ? 'Sí' : 'No'), 12],
    ],
  });
});

await cargar();
