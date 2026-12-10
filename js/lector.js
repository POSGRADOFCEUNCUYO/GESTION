// =====================================================================
// Lector de archivos para trámites: extrae texto de PDF (con texto o
// escaneados) e imágenes (OCR) y busca datos (factura, CBU, CUIT…).
// Todo corre en el navegador: los archivos NO se suben a ningún servidor.
// Las bibliotecas se cargan solo cuando hacen falta.
// =====================================================================

const CDN = {
  pdfjs: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  pdfjsWorker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  tesseract: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js',
  tesseractWorker: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/worker.min.js',
  tesseractCore: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0',
  tesseractIdioma: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/spa@1.0.0/4.0.0_best_int',
};

const cargados = {};
export function cargarScript(url) {
  cargados[url] ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = url;
    s.onload = ok;
    s.onerror = () => mal(new Error('No se pudo cargar una biblioteca necesaria. Revisá tu conexión a internet.'));
    document.head.appendChild(s);
  });
  return cargados[url];
}

export async function pdfjs() {
  await cargarScript(CDN.pdfjs);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;
  return window.pdfjsLib;
}

let workerOcr = null;
async function ocr(imagen, alProgresar) {
  await cargarScript(CDN.tesseract);
  workerOcr ??= await window.Tesseract.createWorker('spa', 1, {
    workerPath: CDN.tesseractWorker, corePath: CDN.tesseractCore, langPath: CDN.tesseractIdioma,
    logger: (m) => { if (m.status === 'recognizing text') alProgresar?.(`Leyendo la imagen… ${Math.round(m.progress * 100)}%`); },
  });
  const { data } = await workerOcr.recognize(imagen);
  return data.text;
}

// Arma renglones a partir de los fragmentos de texto de una página PDF
function renglonesPdf(items) {
  const filas = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const y = Math.round(it.transform[5]);
    let fila = filas.find((f) => Math.abs(f.y - y) <= 3);
    if (!fila) { fila = { y, partes: [] }; filas.push(fila); }
    const tam = Math.abs(it.transform[0]) || Math.abs(it.transform[3]) || it.height || 10;
    fila.partes.push({ x: it.transform[4], ancho: it.width || 0, tam, s: it.str });
  }
  // Los pedazos de una misma palabra van pegados; entre palabras (hueco visible) va un espacio
  return filas.sort((a, b) => b.y - a.y).map((f) => {
    const partes = f.partes.sort((a, b) => a.x - b.x);
    let texto = '';
    partes.forEach((p, i) => {
      if (i > 0) {
        const ant = partes[i - 1];
        const hueco = p.x - (ant.x + ant.ancho);
        const pegado = ant.ancho > 0 && hueco < Math.min(ant.tam, p.tam) * 0.12;
        if (!pegado && !/\s$/.test(texto) && !/^\s/.test(p.s)) texto += ' ';
      }
      texto += p.s;
    });
    return texto.replace(/\s+/g, ' ').trim();
  });
}

/**
 * Devuelve el texto de un archivo (PDF o imagen).
 * { texto, metodo: 'pdf' | 'ocr', paginas }
 */
export async function leerTexto(archivo, alProgresar = () => {}) {
  const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name);
  if (esPdf) {
    alProgresar('Leyendo el PDF…');
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise;
    const paginas = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pag = await doc.getPage(n);
      const contenido = await pag.getTextContent();
      paginas.push(renglonesPdf(contenido.items).join('\n'));
    }
    const texto = paginas.join('\n\n');
    if (texto.replace(/\s/g, '').length >= 40) return { texto, metodo: 'pdf', paginas: doc.numPages };

    // PDF escaneado (sin texto): se dibuja cada página y se lee con OCR
    const partes = [];
    for (let n = 1; n <= Math.min(doc.numPages, 3); n++) {
      alProgresar(`El PDF es un escaneo: leyendo la página ${n}…`);
      const pag = await doc.getPage(n);
      const vista = pag.getViewport({ scale: 2 });
      const lienzo = document.createElement('canvas');
      lienzo.width = vista.width; lienzo.height = vista.height;
      await pag.render({ canvasContext: lienzo.getContext('2d'), viewport: vista }).promise;
      partes.push(await ocr(lienzo, alProgresar));
    }
    return { texto: partes.join('\n\n'), metodo: 'ocr', paginas: doc.numPages };
  }
  if (/^image\//.test(archivo.type) || /\.(jpe?g|png|webp|bmp|gif)$/i.test(archivo.name)) {
    alProgresar('Leyendo la imagen…');
    return { texto: await ocr(archivo, alProgresar), metodo: 'ocr', paginas: 1 };
  }
  if (/\.docx$/i.test(archivo.name) || archivo.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    alProgresar('Leyendo el Word…');
    return { texto: await textoDocx(archivo), metodo: 'word', paginas: 1 };
  }
  if (/\.doc$/i.test(archivo.name) || archivo.type === 'application/msword') {
    throw new Error('Es un archivo de Word antiguo (.doc) y no se puede leer. Abrilo en Word y guardalo como PDF o como .docx.');
  }
  throw new Error('Formato no reconocido. Usá un PDF, una imagen (JPG o PNG) o un Word (.docx).');
}

// Texto de un Word (.docx): un renglón por párrafo; las celdas de una tabla, separadas
async function textoDocx(archivo) {
  await cargarScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');
  const zip = await window.JSZip.loadAsync(await archivo.arrayBuffer());
  const doc = zip.file('word/document.xml');
  if (!doc) throw new Error('El Word no tiene texto legible.');
  const xml = await doc.async('string');
  return xml
    .replace(/<w:tab\/>/g, ' ').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// =====================================================================
// Validaciones (dígitos verificadores)
// =====================================================================
// DNI argentino (frente y/o dorso, leído con OCR). Devuelve { nombre: 'APELLIDO, Nombres', dni }
export function datosDni(texto) {
  const r = {};
  const cap = (x) => x.toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).trim();
  const limpio = (x) => String(x ?? '').replace(/[^\p{L}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim();
  // Dorso: zona de lectura mecánica "IDARG12345678<…" y "APELLIDO<<NOMBRE<NOMBRE"
  const sinEsp = texto.toUpperCase().replace(/\s/g, '');
  const m1 = sinEsp.match(/IDARG(\d{7,8})/);
  if (m1) r.dni = m1[1];
  const m3 = texto.toUpperCase().match(/([A-ZÑ]{2,}(?:<[A-ZÑ]{2,})*)<<([A-ZÑ]{2,}(?:<{1,2}[A-ZÑ]{2,})*)/);
  if (m3) r.nombre = `${m3[1].replace(/</g, ' ')}, ${cap(m3[2].replace(/<+/g, ' '))}`;
  // Frente: "Apellido / Surname", "Nombre / Name", "Documento / Document"
  const tras = (re) => { const m = texto.match(re); return m ? limpio(m[1]) : ''; };
  const ap = tras(/Apellido\s*\/?\s*Surname[^\n]*\n\s*([^\n]+)/i);
  const no = tras(/Nombre\s*\/?\s*Name[^\n]*\n\s*([^\n]+)/i);
  if (ap && no && !r.nombre) r.nombre = `${ap.toUpperCase()}, ${cap(no)}`;
  const nro = texto.match(/Documento\s*\/?\s*Document[^\d]{0,40}(\d{1,2}[.\s]?\d{3}[.\s]?\d{3})/i)?.[1];
  if (nro && !r.dni) r.dni = soloDigitos(nro);
  if (!r.dni) { const m = texto.match(/\b\d{2}\.\d{3}\.\d{3}\b/); if (m) r.dni = soloDigitos(m[0]); }
  return r;
}

export function soloDigitos(s) { return String(s ?? '').replace(/\D/g, ''); }

export function cuitValido(cuit) {
  const d = soloDigitos(cuit);
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((acc, p, i) => acc + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(d[10]);
}

export function formatoCuit(cuit) {
  const d = soloDigitos(cuit);
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : String(cuit ?? '').trim();
}

export function cbuValido(cbu) {
  const d = soloDigitos(cbu);
  if (d.length !== 22) return false;
  const b1 = [7, 1, 3, 9, 7, 1, 3].reduce((a, p, i) => a + p * Number(d[i]), 0);
  const b2 = [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3].reduce((a, p, i) => a + p * Number(d[8 + i]), 0);
  return (10 - (b1 % 10)) % 10 === Number(d[7]) && (10 - (b2 % 10)) % 10 === Number(d[21]);
}

// =====================================================================
// Búsqueda de datos
// =====================================================================
const limpiar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Datos de una factura electrónica (formato ARCA/AFIP). Lo que no encuentra queda vacío. */
export function datosFactura(texto) {
  const t = texto.replace(/\r/g, '');
  const r = {};
  // El emisor está en la parte de arriba (antes de los datos del receptor)
  const corte = t.search(/Apellido y Nombre\s*\/\s*Raz[oó]n Social/i);
  const arriba = corte > 0 ? t.slice(0, corte) : t;

  const rs = arriba.match(/Raz[oó]n Social:\s*([^\n]+?)(?:\s+Fecha de Emisi[oó]n.*)?$/im);
  if (rs) r.nombre = limpiar(rs[1]);
  const cuit = arriba.match(/CUIT:?\s*(\d[\d\s.-]{9,16}\d)/i);
  if (cuit && soloDigitos(cuit[1]).length === 11) r.cuit = formatoCuit(cuit[1]);
  const pv = t.match(/Punto de Venta:?\s*(\d{1,5})/i);
  const nro = t.match(/Comp\.?\s*Nro:?\s*(\d{1,8})/i);
  if (pv) r.puntoVenta = pv[1].padStart(5, '0');
  if (nro) r.numero = nro[1].padStart(8, '0');
  const tipo = t.match(/\b(FACTURA|RECIBO|NOTA DE CR[EÉ]DITO|NOTA DE D[EÉ]BITO)\b/i);
  if (tipo) r.tipo = tipo[1].toUpperCase();
  const total = t.match(/Importe Total:?\s*\$?\s*([\d.,]+)/i);
  if (total) r.importe = aNumero(total[1]);
  const fe = t.match(/Fecha de Emisi[oó]n:?\s*(\d{2}\/\d{2}\/\d{4})/i);
  if (fe) r.fechaEmision = fe[1];
  // Renglones del detalle (debajo de "Producto / Servicio", hasta los totales)
  const lineas = t.split('\n');
  const iEnc = lineas.findIndex((l) => /Producto\s*\/\s*Servicio/i.test(l));
  if (iEnc >= 0) {
    const items = [];
    for (const l of lineas.slice(iEnc + 1)) {
      if (/Subtotal:|Importe (Otros Tributos|Total|Neto)|CAE|Pág\./i.test(l)) break;
      // descripción antes de la cantidad (se descarta un código inicial numérico)
      const m = l.replace(/^\d{1,6}\s+/, '').match(/^(.*?)\s+\d+[.,]\d{2}\b/);
      if (m && m[1].trim() && /[A-Za-zÁÉÍÓÚáéíóúñÑ]/.test(m[1])) items.push(limpiar(m[1]));
    }
    if (items.length) r.detalleFactura = items.join('; ');
  }
  return Object.assign(datosFacturaOtroFormato(t), r);
}

// Facturas que no siguen el modelo de AFIP (por ejemplo, las que emiten sistemas como SAP):
// "C.U.I.T.: 30-…", "NRO: B-0071-00006384", "FECHA: dd/mm/aaaa", "TOTAL A PAGAR … $ 2.550.075,00",
// detalle debajo de "Cant. Descripción". Solo completa lo que el modelo de AFIP no encontró.
function datosFacturaOtroFormato(t) {
  const r = {};
  const lineas = t.split('\n');
  // El emisor está arriba; el cliente empieza en el renglón que dice "Cliente", "Señor/es" o "Sr./es"
  const iCli = lineas.findIndex((l) => /\bCliente\b|Se[ñn]or(?:es)?\s*:|\bSr(?:es)?\.?\s*\(?es\)?\s*:/i.test(l));
  const arriba = (iCli > 0 ? lineas.slice(0, iCli) : lineas).join('\n');
  const etiquetaCuit = /C\.?\s?U\.?\s?I\.?\s?T\.?\s*(?:N[°º]\s*)?:?\s*(\d{2}[\s.-]?\d{8}[\s.-]?\d)(?!\d)/gi;
  const cuit = [...arriba.matchAll(etiquetaCuit)].map((m) => soloDigitos(m[1])).find(cuitValido);
  if (cuit) r.cuit = formatoCuit(cuit);
  const orden = t.match(/a (?:la )?orden de\s+([^\n]+)/i)?.[1]?.split(/,|\s+C\.?\s?U\.?\s?I\.?\s?[TL]\b/i)[0];
  const antesDomicilio = lineas[lineas.findIndex((l) => /^\s*Domicilio Comercial/i.test(l)) - 1];
  const nombre = orden ?? antesDomicilio;
  if (nombre && /\p{L}{3}/u.test(nombre) && !/:/.test(nombre)) r.nombre = limpiar(nombre).replace(/[\s,;]+$/, '');
  const nro = t.match(/\bN(?:RO|ro|[°º])\.?\s*:?\s*(?:[ABCEM]\s*-?\s*)?(\d{4,5})\s*-\s*(\d{8})\b/);
  if (nro) { r.puntoVenta = nro[1]; r.numero = nro[2]; }
  const fecha = t.match(/\bFECHA(?: DE EMISI[OÓ]N)?\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i);
  if (fecha) r.fechaEmision = fecha[1];
  const total = t.match(/TOTAL A PAGAR[\s\S]{0,400}?\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i) ?? t.match(/\bTOTAL\s*:?\s*\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
  if (total) r.importe = aNumero(total[1]);
  const iEnc = lineas.findIndex((l) => /\bCant(?:idad|\.)?\s+Descripci[oó]n/i.test(l) || /\bDescripci[oó]n\b.*\bCant/i.test(l));
  if (iEnc >= 0) {
    const items = [];
    for (const l of lineas.slice(iEnc + 1)) {
      if (/Total (Exento|Gravado|Neto)|TOTAL A PAGAR|Sub\s*total|CAE/i.test(l)) break;
      // "30 DESAYUNO CHANDON 17.355,37 …": cantidad + descripción hasta el primer importe
      const m = l.match(/^\s*(\d+(?:[.,]\d+)?)\s+(.*?)\s+\d{1,3}(?:\.\d{3})*,\d{2}\b/);
      if (m && /\p{L}{2}/u.test(m[2])) items.push(limpiar(`${m[1]} ${m[2]}`));
    }
    if (items.length) r.detalleFactura = items.join('; ');
  }
  return r;
}

/** Datos bancarios y de identificación en cualquier texto (constancia, captura, etc.). */
export function datosBancarios(texto) {
  const t = texto.replace(/\r/g, '');
  const r = {};
  // CBU: 22 dígitos (pueden venir separados por espacios o guiones)
  const candidatos = [...t.matchAll(/(?:\d[\s-]?){22}/g)].map((m) => soloDigitos(m[0])).filter((d) => d.length === 22);
  const cbu = candidatos.find(cbuValido) ?? candidatos[0];
  if (cbu) { r.cbu = cbu; r.cbuValido = cbuValido(cbu); }
  const alias = t.match(/alias(?:\s+CBU)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9.\-]{4,19})/i);
  if (alias) r.alias = alias[1];
  const cuits = [...t.matchAll(/(?<!\d)(\d{2})\s*[-.]?\s*(\d{8})\s*[-.]?\s*(\d)(?!\d)/g)].map((m) => m[1] + m[2] + m[3]).filter(cuitValido);
  if (cuits.length) r.cuil = formatoCuit(cuits[0]);
  const cuenta = t.match(/(?:N[°º]?\s*de\s*)?cuenta\s*[:\-]?\s*((?:CA|CC|Caja|Cta)[^\n]{3,40})/i);
  if (cuenta) r.cuenta = limpiar(cuenta[1]);
  const titular = t.match(/titular(?:es)?\s*[:\-]\s*([^\n]{3,60})/i);
  if (titular) r.titular = limpiar(titular[1]);
  const banco = t.match(/\b(Banco [A-ZÁÉÍÓÚa-záéíóúñÑ. ]{3,40})/);
  if (banco) r.banco = limpiar(banco[1]);
  return r;
}

export function aNumero(s) {
  let v = String(s ?? '').trim();
  if (!v) return null;
  // "425.000,50" o "425000,00" -> 425000.5 ; "425,000.50" -> 425000.5
  v = v.replace(/^\$\s*/, '');
  if (/,\d{1,2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, ''); // "2.550.075" (puntos de miles, sin decimales)
  else v = v.replace(/,/g, '');
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** "PEREZ JUAN CARLOS" -> "Perez Juan Carlos" */
export function tipoTitulo(s) {
  return limpiar(s).toLowerCase().replace(/(^|[\s\-'])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase())
    // siglas societarias: "S.a." → "S.A.", "S.r.l." → "S.R.L."
    .replace(/(^|\s)((?:[a-zA-Z]\.){2,})(?=\s|$)/g, (m, a, b) => a + b.toUpperCase());
}
