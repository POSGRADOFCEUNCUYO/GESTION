// =====================================================================
// Unir archivos (PDF o imagen) dentro de un PDF armado con pdf-lib.
// Lo usan la orden de pago y los trámites de trabajo final.
// =====================================================================
import { cargarScript, pdfjs } from './lector.js?v=202612112222';

export const URL_PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
export async function pdfLib() { await cargarScript(URL_PDFLIB); return window.PDFLib; }

const A4 = [595.28, 841.89];

// true si el lienzo no tiene nada dibujado (todo blanco)
function enBlanco(ctx, lienzo) {
  const { data } = ctx.getImageData(0, 0, lienzo.width, lienzo.height);
  for (let k = 0; k < data.length; k += 16) if (data[k] < 235 || data[k + 1] < 235 || data[k + 2] < 235) return false;
  return true;
}

// Dibuja cada página del PDF tal como se ve en pantalla (sirve para PDF protegidos).
async function pdfComoImagen(pdf, bytes, nombre) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  for (let i = 1; i <= doc.numPages; i++) {
    const pagina = await doc.getPage(i);
    const tam = pagina.getViewport({ scale: 1 });          // tamaño real en puntos
    const vista = pagina.getViewport({ scale: 2.5 });      // ~180 ppp
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.ceil(vista.width); lienzo.height = Math.ceil(vista.height);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await pagina.render({ canvasContext: ctx, viewport: vista }).promise;
    if (enBlanco(ctx, lienzo)) {
      throw new Error(`La página ${i} de “${nombre}” salió en blanco. No se generó el archivo para que no quede incompleto: probá subir ese documento como imagen (captura de pantalla).`);
    }
    const jpg = await (await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer();
    const img = await pdf.embedJpg(jpg);
    const hoja = pdf.addPage([tam.width, tam.height]);
    hoja.drawImage(img, { x: 0, y: 0, width: tam.width, height: tam.height });
  }
  await doc.destroy();
}

// ¿El PDF está protegido? (busca la marca /Encrypt en el archivo)
function protegido(bytes) {
  const u = new Uint8Array(bytes);
  const marca = [47, 69, 110, 99, 114, 121, 112, 116];   // "/Encrypt"
  outer: for (let i = 0; i <= u.length - marca.length; i++) {
    for (let j = 0; j < marca.length; j++) if (u[i + j] !== marca[j]) continue outer;
    return true;
  }
  return false;
}

/**
 * Agrega un archivo (File/Blob) al final de `pdf`.
 * - PDF común: se copian las páginas (texto nítido, archivo liviano).
 * - PDF protegido o que no se puede copiar: cada página se dibuja como imagen.
 * - Imagen: se pone en una hoja A4.
 * opciones.comoImagen = true fuerza el dibujo de PDF como imagen.
 */
export async function agregarArchivo(pdf, archivo, opciones = {}) {
  const nombre = archivo.name ?? 'archivo';
  const bytes = await archivo.arrayBuffer();
  const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(nombre);
  if (esPdf) {
    if (!opciones.comoImagen && !protegido(bytes)) {
      try {
        const origen = await window.PDFLib.PDFDocument.load(bytes.slice(0));
        const paginas = await pdf.copyPages(origen, origen.getPageIndices());
        paginas.forEach((p) => pdf.addPage(p));
        return;
      } catch { /* sigue abajo: se dibuja como imagen */ }
    }
    await pdfComoImagen(pdf, bytes, nombre);
    return;
  }
  // Imagen: se convierte a PNG con un lienzo y se pone en una hoja A4
  const bmp = await createImageBitmap(archivo);
  const lienzo = document.createElement('canvas');
  lienzo.width = bmp.width; lienzo.height = bmp.height;
  lienzo.getContext('2d').drawImage(bmp, 0, 0);
  const png = await (await new Promise((ok) => lienzo.toBlob(ok, 'image/png'))).arrayBuffer();
  const img = await pdf.embedPng(png);
  const pag = pdf.addPage(A4);
  const escala = Math.min((A4[0] - 40) / img.width, (A4[1] - 40) / img.height);
  const w = img.width * escala, h = img.height * escala;
  pag.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h });
}
