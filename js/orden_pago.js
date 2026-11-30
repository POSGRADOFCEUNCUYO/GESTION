import { exigirSesion, prepararEncabezado, esc } from './comun.js?v=202611300245';
import { leerTexto, datosFactura, datosBancarios, cuitValido, cbuValido, formatoCuit, soloDigitos, aNumero, tipoTitulo, cargarScript } from './lector.js?v=202611300245';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const URL_PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

let archivoFactura = null;
let urlVista = null;
const leidos = new Set();   // campos completados automáticamente (se pueden pisar al leer otro archivo)

function avisar(texto, tipo = 'error') {
  $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
$('f-fecha').value = hoyISO();

// Completa un campo con un dato leído, sin pisar lo que la persona escribió
function proponer(id, valor) {
  if (valor == null || valor === '') return false;
  const campo = $(id);
  if (campo.value.trim() && !leidos.has(id)) return false;
  campo.value = valor;
  leidos.add(id);
  campo.dispatchEvent(new Event('input'));
  return true;
}
['f-nombre', 'f-cuit', 'f-posgrado', 'f-detalle', 'f-tipo', 'f-numero', 'f-importe', 'f-cbu', 'f-obs', 'f-archivo'].forEach((id) =>
  $(id).addEventListener('input', (ev) => { if (ev.isTrusted) leidos.delete(id); }));

// ---------- Validaciones visibles ----------
function validar() {
  const cuit = $('f-cuit').value;
  $('v-cuit').innerHTML = !cuit.trim() ? '' : cuitValido(cuit)
    ? '<div class="ok-campo">CUIT válido</div>' : '<div class="alerta-campo">El CUIT no es válido (revisá los números)</div>';
  const cbu = soloDigitos($('f-cbu').value);
  $('v-cbu').innerHTML = !cbu ? '' : cbu.length !== 22
    ? `<div class="alerta-campo">El CBU tiene ${cbu.length} dígitos (debe tener 22)</div>`
    : cbuValido(cbu) ? '<div class="ok-campo">CBU válido</div>' : '<div class="alerta-campo">El CBU no es válido (revisá los números)</div>';
}
$('f-cuit').addEventListener('input', validar);
$('f-cbu').addEventListener('input', validar);

function nombreArchivoSugerido() {
  const apellido = ($('f-nombre').value.trim().split(/\s+/)[0] ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const nro = soloDigitos(($('f-numero').value.split('-').pop() ?? ''));
  return apellido ? `OP ${apellido}${nro ? ` FAC${Number(nro)}` : ''}` : '';
}
['f-nombre', 'f-numero'].forEach((id) => $(id).addEventListener('input', () => {
  if (!$('f-archivo').value.trim() || leidos.has('f-archivo')) { $('f-archivo').value = nombreArchivoSugerido(); leidos.add('f-archivo'); }
}));

// ---------- Zonas para arrastrar archivos ----------
function prepararZona(zonaId, inputId, alRecibir) {
  const zona = $(zonaId);
  ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('arrastrando'); }));
  ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.remove('arrastrando'); }));
  zona.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) alRecibir([...ev.dataTransfer.files]); });
  $(inputId).addEventListener('change', () => { if ($(inputId).files.length) alRecibir([...$(inputId).files]); $(inputId).value = ''; });
}

function resumenLeido(nombreArchivo, lista, texto, metodo) {
  const items = lista.filter(([, v]) => v).map(([k, v]) => `<li>${esc(k)}: <strong>${esc(v)}</strong></li>`).join('');
  return `<div><span class="nombre-archivo">${esc(nombreArchivo)}</span>
      <span class="leido">${metodo === 'ocr' ? 'leído con OCR (revisá con atención)' : 'leído'}</span></div>
    ${items ? `<ul class="ayuda" style="margin:4px 0 0 18px;padding:0">${items}</ul>` : '<div class="alerta-campo">No se encontraron datos reconocibles: completalos a mano.</div>'}
    <details class="texto-leido"><summary>Ver el texto que leyó el sistema</summary><pre>${esc(texto.slice(0, 6000))}</pre></details>`;
}

prepararZona('zona-factura', 'arch-factura', async ([archivo]) => {
  archivoFactura = archivo;
  $('estado-factura').innerHTML = '<div class="cargando" style="padding:4px 0">Leyendo…</div>';
  try {
    const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-factura').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
    const f = datosFactura(texto);
    const b = datosBancarios(texto);
    proponer('f-nombre', f.nombre ? tipoTitulo(f.nombre) : null);
    proponer('f-cuit', f.cuit);
    proponer('f-tipo', f.tipo);
    proponer('f-numero', f.puntoVenta && f.numero ? `${f.puntoVenta}-${f.numero}` : null);
    proponer('f-importe', f.importe != null ? formatoImporte(f.importe) : null);
    if (b.cbu) proponer('f-cbu', b.cbu);
    $('detalle-factura').textContent = f.detalleFactura ? `En la factura dice: “${f.detalleFactura}”` : '';
    $('estado-factura').innerHTML = resumenLeido(archivo.name, [
      ['Beneficiario', f.nombre], ['CUIT', f.cuit], ['Comprobante', f.tipo], ['Número', f.puntoVenta && f.numero ? `${f.puntoVenta}-${f.numero}` : null],
      ['Importe', f.importe != null ? `$${formatoImporte(f.importe)}` : null], ['Fecha de emisión', f.fechaEmision],
    ], texto, metodo);
    validar();
  } catch (e) {
    $('estado-factura').innerHTML = `<div class="alerta-campo">${esc(e.message)}</div><div class="ayuda">La factura igual se adjunta a la orden; completá los datos a mano.</div>`;
  }
});

prepararZona('zona-datos', 'arch-datos', async (archivos) => {
  const bloques = [];
  const alertasDatos = [];
  for (const archivo of archivos) {
    $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">Leyendo ${esc(archivo.name)}…</div>`;
    try {
      const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
      const b = datosBancarios(texto);
      const f = datosFactura(texto);
      if (b.cbu) proponer('f-cbu', b.cbu);
      // Beneficiario y CUIT: manda la factura. Solo se completan si están vacíos.
      if (!$('f-nombre').value.trim()) proponer('f-nombre', f.nombre ? tipoTitulo(f.nombre) : (b.titular ? tipoTitulo(b.titular) : null));
      if (!$('f-cuit').value.trim()) proponer('f-cuit', f.cuit ?? b.cuil);
      const cuitNota = soloDigitos($('f-cuit').value);
      if (b.cuil && cuitNota && soloDigitos(b.cuil) !== cuitNota) {
        alertasDatos.push(`${archivo.name}: el CUIL/CUIT del archivo (${b.cuil}) no coincide con el CUIT de la nota (${formatoCuit(cuitNota)}). Revisá que el CBU sea del beneficiario.`);
      }
      // Observaciones con el mismo formato que la nota modelo
      const lineas = [];
      if (b.cuenta) lineas.push(`Cuenta: ${b.cuenta}`);
      if (b.alias) lineas.push(`Alias: ${b.alias}`);
      if (b.cbu) lineas.push(`CBU: ${b.cbu}`);
      if (b.cuil) lineas.push(`CUIL: ${b.cuil}`);
      if (lineas.length) {
        const quien = $('f-nombre').value.trim();
        proponer('f-obs', `${quien ? `CBU de ${quien}:\n` : ''}${lineas.join('\n')}`);
      }
      bloques.push(resumenLeido(archivo.name, [['CBU', b.cbu ? `${b.cbu}${b.cbuValido ? '' : ' (no valida: revisalo)'}` : null], ['Alias', b.alias],
        ['Cuenta', b.cuenta], ['CUIL / CUIT', b.cuil], ['Titular', b.titular], ['Banco', b.banco]], texto, metodo));
    } catch (e) {
      bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span></div><div class="alerta-campo">${esc(e.message)}</div>`);
    }
  }
  $('estado-datos').innerHTML = alertasDatos.map((t) => `<div class="aviso aviso-alerta">${esc(t)}</div>`).join('')
    + bloques.join('<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">');
  validar();
});

// ---------- Armado del PDF ----------
function formatoImporte(n) {
  // Igual que la nota modelo: "$425000" (sin separador de miles); con centavos: "425000,50"
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
}
function fechaLarga(iso) {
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

function datosNota() {
  const importe = aNumero($('f-importe').value);
  return {
    fecha: $('f-fecha').value || hoyISO(),
    nombre: $('f-nombre').value.trim(),
    cuit: formatoCuit($('f-cuit').value),
    posgrado: $('f-posgrado').value.trim(),
    detalle: $('f-detalle').value.trim(),
    tipo: $('f-tipo').value.trim() || 'FACTURA',
    numero: $('f-numero').value.trim(),
    importe: importe != null ? `$${formatoImporte(importe)}` : $('f-importe').value.trim(),
    cbu: $('f-cbu').value.trim(),
    obs: $('f-obs').value.trim(),
  };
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

async function agregarFactura(pdf, archivo) {
  const bytes = await archivo.arrayBuffer();
  const esPdf = archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name);
  if (esPdf) {
    const origen = await window.PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
    const paginas = await pdf.copyPages(origen, origen.getPageIndices());
    paginas.forEach((p) => pdf.addPage(p));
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

async function armarOrden() {
  await cargarScript(URL_PDFLIB);
  const pdf = await window.PDFLib.PDFDocument.create();
  pdf.setTitle($('f-archivo').value.trim() || 'Orden de pago');
  await armarNota(pdf, datosNota());
  if (archivoFactura) await agregarFactura(pdf, archivoFactura);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

function faltantes() {
  const d = datosNota();
  return [['beneficiario', d.nombre], ['CUIT', d.cuit], ['posgrado / servicio', d.posgrado], ['detalle', d.detalle],
    ['número de comprobante', d.numero], ['importe', d.importe], ['CBU', d.cbu]].filter(([, v]) => !v).map(([k]) => k);
}

async function mostrarVista() {
  const blob = await armarOrden();
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista;
  $('vista').hidden = false;
  $('vista-vacia').hidden = true;
  return blob;
}

$('btn-previa').addEventListener('click', async () => {
  $('mensajes').innerHTML = '';
  try { await mostrarVista(); } catch (e) { avisar(e.message); }
});

$('form-op').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('mensajes').innerHTML = '';
  const falta = faltantes();
  if (!archivoFactura) falta.push('la factura (paso 1)');
  if (falta.length && !confirm(`Falta completar: ${falta.join(', ')}.\n¿Generar la orden de pago igual?`)) return;
  const avisos = [];
  if ($('f-cuit').value.trim() && !cuitValido($('f-cuit').value)) avisos.push('el CUIT no es válido');
  const cbu = soloDigitos($('f-cbu').value);
  if (cbu && !cbuValido(cbu)) avisos.push('el CBU no es válido');
  if (avisos.length && !confirm(`Atención: ${avisos.join(' y ')}.\n¿Generar la orden de pago igual?`)) return;
  try {
    $('btn-generar').disabled = true;
    const blob = await mostrarVista();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${($('f-archivo').value.trim() || nombreArchivoSugerido() || 'Orden de pago').replace(/[\\/:*?"<>|]/g, '')}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    avisar(`Orden de pago generada: ${a.download}`, 'ok');
  } catch (e) {
    avisar(e.message);
  } finally {
    $('btn-generar').disabled = false;
  }
});

$('btn-limpiar').addEventListener('click', () => {
  if (!confirm('¿Borrar los datos cargados y empezar otra orden de pago?')) return;
  $('form-op').reset();
  $('f-fecha').value = hoyISO();
  $('f-tipo').value = 'FACTURA';
  archivoFactura = null;
  leidos.clear();
  ['estado-factura', 'estado-datos', 'detalle-factura', 'v-cuit', 'v-cbu', 'mensajes'].forEach((id) => { $(id).innerHTML = ''; });
  $('vista').hidden = true; $('vista-vacia').hidden = false;
});
