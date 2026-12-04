import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612041904';
import { armarOrdenPdf, formatoImporte, faltantesOrden, nombreArchivoSugerido, descargarBlob } from './op_pdf.js?v=202612041904';

import { descargarExcel, fechaExcel } from './excel_tramites.js?v=202612041904';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'ordenes-pago';
let ordenes = [];
let ultimasFilas = [];

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; }

const datosDe = (o) => ({
  fecha: o.fecha_nota, nombre: o.beneficiario, cuit: o.cuit, posgrado: o.posgrado, detalle: o.detalle,
  tipo: o.comprobante_tipo, numero: o.comprobante_numero, importe: o.importe != null ? Number(o.importe) : null,
  cbu: o.cbu, obs: o.observaciones, titulo: o.nombre_archivo,
});

async function cargar() {
  const { data, error } = await sb.from('ordenes_pago').select('*').order('actualizado_en', { ascending: false });
  if (error) return mostrarError($('lista'), error);
  ordenes = data;
  const borr = data.filter((o) => o.estado === 'borrador').length;
  $('contadores').innerHTML = [['Total', data.length], ['Borradores', borr], ['Generadas', data.length - borr]]
    .map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
}

function dibujar() {
  const q = sinTildes($('buscar').value.trim());
  const est = $('filtro').value;
  const filas = ordenes
    .filter((o) => !est || o.estado === est)
    .filter((o) => !q || sinTildes(`${o.beneficiario} ${o.posgrado} ${o.comprobante_numero} ${o.cuit} ${o.nombre_archivo}`).includes(q));
  ultimasFilas = filas;
  if (!ordenes.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay órdenes de pago. Creá la primera con “Nueva orden de pago”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ninguna orden coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Fecha nota</th><th>Beneficiario</th><th>Posgrado / servicio</th><th>Comprobante</th><th style="text-align:right">Importe</th><th>Última modificación</th><th></th></tr></thead>
    <tbody>${filas.map((o) => {
      const falta = o.estado === 'borrador' ? faltantesOrden(datosDe(o), Boolean(o.factura_ruta)) : [];
      return `<tr>
        <td>${o.estado === 'generada' ? '<span class="chip est-activo">Generada</span>' : '<span class="chip est-abandono">Borrador</span>'}
          ${falta.length ? `<div class="alerta-campo">Falta: ${esc(falta.join(', '))}</div>` : ''}</td>
        <td>${fecha(o.fecha_nota)}</td>
        <td><strong>${esc(o.beneficiario ?? '—')}</strong>${o.cuit ? `<div class="doc">CUIT ${esc(o.cuit)}</div>` : ''}</td>
        <td>${esc(o.posgrado ?? '—')}</td>
        <td>${esc(o.comprobante_tipo ?? '')} ${esc(o.comprobante_numero ?? '')}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums">${o.importe != null ? `$${formatoImporte(Number(o.importe))}` : '—'}</td>
        <td class="tenue">${esc(fechaHora(o.actualizado_en))}</td>
        <td style="white-space:nowrap">
          <a class="btn-link" href="orden_pago.html?id=${o.id}">${o.estado === 'borrador' ? 'Continuar' : 'Abrir'}</a>
          ${o.estado === 'generada' ? `<button type="button" class="btn-link" data-pdf="${o.id}" style="margin-left:10px">Descargar PDF</button>` : ''}
          <button type="button" class="btn-link peligro" data-borrar="${o.id}" style="margin-left:10px">Eliminar</button>
        </td></tr>`;
    }).join('')}</tbody></table>`;
}

$('buscar').addEventListener('input', dibujar);
$('filtro').addEventListener('input', dibujar);

$('lista').addEventListener('click', async (ev) => {
  const bPdf = ev.target.closest('[data-pdf]');
  const bBorrar = ev.target.closest('[data-borrar]');
  if (bPdf) {
    const o = ordenes.find((x) => x.id === Number(bPdf.dataset.pdf));
    bPdf.disabled = true;
    try {
      let factura = null;
      if (o.factura_ruta) {
        const { data: blob, error } = await sb.storage.from(CARPETA).download(o.factura_ruta);
        if (error) throw new Error(`No se pudo recuperar la factura: ${error.message}`);
        factura = new File([blob], o.factura_nombre || 'factura', { type: o.factura_tipo || blob.type });
      }
      const pdf = await armarOrdenPdf(datosDe(o), factura);
      descargarBlob(pdf, o.nombre_archivo || nombreArchivoSugerido(o.beneficiario, o.comprobante_numero));
    } catch (e) { avisar(e.message ?? String(e)); } finally { bPdf.disabled = false; }
  }
  if (bBorrar) {
    const o = ordenes.find((x) => x.id === Number(bBorrar.dataset.borrar));
    const quien = [o.beneficiario, o.comprobante_numero].filter(Boolean).join(' · ') || `N.º ${o.id}`;
    if (!confirm(`¿Eliminar la orden de pago (${o.estado}) de ${quien}?\nTambién se borra la factura guardada. No se puede deshacer.`)) return;
    if (o.factura_ruta) {
      const { error } = await sb.storage.from(CARPETA).remove([o.factura_ruta]);
      if (error) return avisar(`No se pudo borrar la factura guardada: ${error.message}`);
    }
    const { error } = await sb.from('ordenes_pago').delete().eq('id', o.id);
    if (error) return avisar(error.message);
    avisar('Orden de pago eliminada.', 'ok');
    await cargar();
  }
});


$('btn-excel').addEventListener('click', async () => {
  if (!ultimasFilas.length) return avisar('No hay trámites para descargar con el filtro actual.');
  try {
    await descargarExcel({ hoja: 'Órdenes de pago', archivo: 'Ordenes_de_pago', filas: ultimasFilas, columnas: [
  ['N.º', (o) => o.id, 6], ['Estado', (o) => (o.estado === 'borrador' ? 'Borrador' : 'Generada'), 10], ['Fecha de la nota', (o) => fechaExcel(o.fecha_nota), 14],
  ['Beneficiario', (o) => o.beneficiario, 30], ['CUIT', (o) => o.cuit, 15], ['Posgrado / servicio', (o) => o.posgrado, 18], ['Detalle', (o) => o.detalle, 45],
  ['Comprobante', (o) => o.comprobante_tipo, 12], ['Número', (o) => o.comprobante_numero, 16], ['Importe', (o) => (o.importe != null ? Number(o.importe) : ''), 12],
  ['CBU', (o) => o.cbu, 25], ['Observaciones', (o) => o.observaciones, 45], ['Nombre del archivo', (o) => o.nombre_archivo, 24],
  ['Generada el', (o) => fechaExcel(o.generada_en), 12], ['Última modificación', (o) => fechaExcel(o.actualizado_en), 14],
  ['Falta', (o) => (o.estado === 'borrador' ? faltantesOrden(datosDe(o), Boolean(o.factura_ruta)).join(', ') : ''), 40],
] });
  } catch (e) { avisar(e.message ?? String(e)); }
});

await cargar();
