// =====================================================================
// Armado del PDF de la orden de pago: nota de pago (formato del modelo)
// + páginas de la factura. Se usa desde la orden y desde el listado.
// =====================================================================
import { cargarScript, formatoCuit, soloDigitos, pdfjs } from './lector.js?v=202611301402';

const URL_PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function formatoImporte(n) {
  // Igual que la nota modelo: "$425000" (sin separador de miles); con centavos: "425000,50"
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
}
export function fechaLarga(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return `Mendoza ${d} de ${MESES[m - 1]} ${a}`;
}
// Helvetica estándar no tiene todos los caracteres: reemplaza los que no puede dibujar
function seguro(fuente, texto) {
  return [...String(texto ?? '')].map((c) => { try { fuente.encodeText(c); return c; } catch { return c === '\t' ? ' ' : '?'; } }).join('');
}
function partirTexto(fuente, texto, tam, ancho) {
  const salida = [];
  for (const parrafo of String(texto ?? '').split('\n').map((p) => seguro(fuente, p))) {
    let linea = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) { linea = prueba; continue; }
      if (linea) salida.push(linea);
      // palabra más ancha que la columna (ej.: un CBU): se corta
      let resto = palabra;
      while (fuente.widthOfTextAtSize(resto, tam) > ancho) {
        let i = resto.length;
        while (i > 1 && fuente.widthOfTextAtSize(resto.slice(0, i), tam) > ancho) i--;
        salida.push(resto.slice(0, i)); resto = resto.slice(i);
      }
      linea = resto;
    }
    salida.push(linea);
  }
  return salida;
}

async function armarNota(pdf, d) {
  const { StandardFonts, rgb } = window.PDFLib;
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pag = pdf.addPage([595.28, 841.89]);   // A4
  const alto = pag.getHeight();
  const negro = rgb(0, 0, 0);
  const T = (texto, x, yTop, { f = normal, tam = 12, alinear = 'izq', ancho = 0 } = {}) => {
    const t = seguro(f, texto);
    const w = f.widthOfTextAtSize(t, tam);
    const xx = alinear === 'der' ? x - w : alinear === 'centro' ? x + (ancho - w) / 2 : x;
    pag.drawText(t, { x: xx, y: alto - yTop - tam, size: tam, font: f, color: negro });
  };

  // Encabezado (igual que la nota modelo)
  T(fechaLarga(d.fecha), 559, 58, { alinear: 'der' });
  const dest = [['Sr.', normal], ['Presidente', normal], ['Asociación Cooperadora', normal], ['Facultad de Ciencias Económicas', normal],
    ['Universidad Nacional de Cuyo', normal], ['Dr. Germán Dueñas', negrita], ['CC. Cont. Myriam Castro', negrita]];
  dest.forEach(([t, f], i) => T(t, 36, 82 + i * 23, { f }));
  T('REF.: HONORARIO', 386, 242, { f: negrita });

  // Párrafo
  const parrafo = `Me es grato dirigirme a Ud. A fin de solicitarle arbitre los medios para realizar el pago a la orden de ${d.nombre || '________'}, CUIT ${d.cuit || '________'} por los conceptos que se detallan a continuación:`;
  let y = 288;
  for (const l of partirTexto(normal, parrafo, 12, 435)) { T(l, 72, y); y += 15; }

  // Tabla
  const xs = [66, 199, 284, 391, 499];
  const top = y + 8;
  const filas = [top, top + 37, top + 149, top + 199, top + 213];
  const linea = (x1, y1, x2, y2) => pag.drawLine({ start: { x: x1, y: alto - y1 }, end: { x: x2, y: alto - y2 }, thickness: 0.7, color: negro });
  filas.forEach((fy) => linea(xs[0], fy, xs[4], fy));
  // verticales: completas salvo en la fila CBU (columna 1 sola + resto unido)
  [0, 4].forEach((i) => linea(xs[i], filas[0], xs[i], filas[4]));
  [1].forEach((i) => linea(xs[i], filas[0], xs[i], filas[4]));
  [2, 3].forEach((i) => { linea(xs[i], filas[0], xs[i], filas[2]); linea(xs[i], filas[3], xs[i], filas[4]); });

  const enc = [['Posgrado/servicio', 'izq'], ['DETALLE', 'der'], ['COMPROBANTE', 'centro'], ['IMPORTE', 'centro']];
  enc.forEach(([t, a], i) => {
    const x = a === 'der' ? xs[i + 1] - 6 : xs[i] + 6;
    T(t, x, filas[0] + 14, { f: negrita, tam: 11, alinear: a, ancho: xs[i + 1] - xs[i] - 12 });
  });
  // Fila principal
  const cel = (i) => ({ x: xs[i] + 6, w: xs[i + 1] - xs[i] - 12 });
  const lp = partirTexto(negrita, d.posgrado, 11, cel(0).w);
  lp.forEach((l, k) => T(l, cel(0).x, filas[1] + 48 - (lp.length - 1) * 6 + k * 12, { f: negrita, tam: 11, alinear: 'centro', ancho: cel(0).w }));
  partirTexto(normal, d.detalle, 11, cel(1).w).slice(0, 8).forEach((l, k) => T(l, cel(1).x, filas[1] + 14 + k * 13, { tam: 11 }));
  T(d.tipo, xs[2] + 3, filas[1] + 4, { tam: 11 });
  T(d.numero, cel(2).x, filas[1] + 28, { tam: 11, alinear: 'centro', ancho: cel(2).w });
  T(d.importe, cel(3).x, filas[1] + 28, { tam: 11, alinear: 'centro', ancho: cel(3).w });
  // Fila CBU y total
  T('CBU/BANCO:', cel(0).x, filas[2] + 12, { f: negrita, tam: 11 });
  partirTexto(normal, d.cbu, 11, cel(0).w).slice(0, 2).forEach((l, k) => T(l, cel(0).x, filas[2] + 25 + k * 12.5, { tam: 11 }));
  T('TOTAL', cel(0).x, filas[3] + 2, { f: negrita, tam: 11 });
  T(d.importe, cel(3).x, filas[3] + 2, { f: negrita, tam: 11, alinear: 'centro', ancho: cel(3).w });

  // Observaciones
  y = filas[4] + 22;
  T('.Observaciones:', 36, y, { f: negrita });
  y += 16;
  for (const l of partirTexto(normal, d.obs, 12, 520).slice(0, 18)) { T(l, 36, y); y += 14.5; }
}

// true si el lienzo no tiene nada dibujado (todo blanco)
function enBlanco(ctx, lienzo) {
  const { data } = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
  for (let k = 0; k < data.length; k += 16) if (data[k] < 235 || data[k + 1] < 235 || data[k + 2] < 235) return false;
  return true;
}

async function agregarPdfComoImagen(pdf, bytes) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  for (let i = 1; i <= doc.numPages; i++) {
    const pagina = await doc.getPage(i);
    const tam = pagina.getViewport({ scale: 1 });          // tamaño real en puntos
    const vista = pagina.getViewport({ scale: 3 });        // ~216 ppp
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.ceil(vista.width); lienzo.height = Math.ceil(vista.height);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
    if (enBlanco(ctx, lienzo)) {
      throw new Error(`La página ${i} de la factura salió en blanco. No se generó la orden para que no quede incompleta: probá subir la factura como imagen (captura de pantalla).`);
    }
    const jpg = await (await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.92))).arrayBuffer();
    const img = await pdf.embedJpg(jpg);
    const hoja = pdf.addPage([tam.width, tam.height]);
    hoja.drawImage(img, { x: 0, y: 0, width: tam.width, height: tam.height });
  }
  await doc.destroy();
}

async function agregarFactura(pdf, archivo) {
  const bytes = await archivo.arrayBuffer();
  const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name);
  if (esPdf) {
    // Se dibuja cada página tal como se ve en pantalla. Así funciona con
    // cualquier factura, incluso las protegidas (por ejemplo las de ARCA).
    await agregarPdfComoImagen(pdf, bytes);
    return;
  }
  // Imagen: se convierte a PNG con un lienzo y se pone en una hoja A4
  const bmp = await createImageBitmap(archivo);
  const lienzo = document.createElement('canvas');
  lienzo.width = bmp.width; lienzo.height = bmp.height;
  lienzo.getContext('2d').drawImage(bmp, 0, 0);
  const png = await (await new Promise((ok) => lienzo.toBlob(ok, 'image/png'))).arrayBuffer();
  const img = await pdf.embedPng(png);
  const pag = pdf.addPage([595.28, 841.89]);
  const escala = Math.min((595.28 - 40) / img.width, (841.89 - 40) / img.height);
  const w = img.width * escala, h = img.height * escala;
  pag.drawImage(img, { x: (595.28 - w) / 2, y: (841.89 - h) / 2, width: w, height: h });
}


/**
 * datos: { fecha (aaaa-mm-dd), nombre, cuit, posgrado, detalle, tipo, numero, importe (número o null), cbu, obs, titulo }
 * archivoFactura: File/Blob de la factura (PDF o imagen) o null
 */
export async function armarOrdenPdf(datos, archivoFactura) {
  await cargarScript(URL_PDFLIB);
  const pdf = await window.PDFLib.PDFDocument.create();
  pdf.setTitle(datos.titulo || 'Orden de pago');
  const d = {
    ...datos,
    cuit: formatoCuit(datos.cuit),
    tipo: datos.tipo || 'FACTURA',
    importe: datos.importe != null && datos.importe !== '' ? `$${formatoImporte(Number(datos.importe))}` : '',
  };
  await armarNota(pdf, d);
  if (archivoFactura) await agregarFactura(pdf, archivoFactura);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

/** Lista de datos que faltan para completar la orden */
export function faltantesOrden(o, tieneFactura) {
  return [['factura', tieneFactura], ['beneficiario', o.nombre], ['CUIT', o.cuit], ['posgrado / servicio', o.posgrado], ['detalle', o.detalle],
    ['número de comprobante', o.numero], ['importe', o.importe != null && o.importe !== ''], ['CBU', o.cbu]].filter(([, v]) => !v).map(([k]) => k);
}

/** "Sicoli Federico" + "00002-00000310" -> "OP SICOLI FAC310" */
export function nombreArchivoSugerido(nombre, numero) {
  const apellido = (String(nombre ?? '').trim().split(/\s+/)[0] ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const nro = soloDigitos(String(numero ?? '').split('-').pop() ?? '');
  return apellido ? `OP ${apellido}${nro ? ` FAC${Number(nro)}` : ''}` : '';
}

export function descargarBlob(blob, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${String(nombre || 'Orden de pago').replace(/[\\/:*?"<>|]/g, '')}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return a.download;
}
