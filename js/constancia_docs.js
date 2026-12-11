// =====================================================================
// Constancias y certificados (MRS): estudiante regular, examen programado
// y calificaciones. Mismo formato para todas: logo, Times 12, texto
// justificado terminado en guiones, fecha en letras, firma de la carrera
// y pie institucional. Textos tomados de los modelos de la carrera.
// =====================================================================
import { LOGO, fechaCorta, dniConPuntos, nombreNatural, run, par, docxDesdeCuerpo, seguro, partesMarcadas } from './tf_docs.js?v=202612112222';
import { pdfLib } from './pdf_union.js?v=202612112222';
import { PIE } from './tf_proyecto_docs.js?v=202612112222';

export const TIPOS_CONSTANCIA = {
  regular: 'Estudiante regular',
  examen: 'Examen programado',
  calificaciones: 'Calificaciones',
};
export const MARCA_TABLA = '[TABLA DE CALIFICACIONES]';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ---------- Números en letras ----------
const UNI = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis',
  'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
export function enLetras(n) {
  n = Number(n);
  if (n < 30) return UNI[n];
  if (n < 100) return DEC[Math.floor(n / 10)] + (n % 10 ? ` y ${UNI[n % 10]}` : '');
  if (n >= 2000 && n < 2100) return `dos mil${n > 2000 ? ` ${enLetras(n - 2000)}` : ''}`;
  return String(n);
}
// "veintiuno" delante de "días" → "veintiún"
const diaEnLetras = (d) => enLetras(d).replace(/uno$/, 'ún');

// "a los treinta días del mes de noviembre de dos mil veintiséis (30/11/2026)"
export function fechaEmisionLetras(iso) {
  if (!iso) return '……………………';
  const [a, m, d] = iso.split('-').map(Number);
  const dia = d === 1 ? 'al primer día' : `a los ${diaEnLetras(d)} días`;
  return `${dia} del mes de ${MESES[m - 1]} de ${enLetras(a)} (${fechaCorta(iso)})`;
}
// "treinta de octubre de dos mil veintiséis"
export function fechaEnLetras(iso) {
  if (!iso) return '……………………';
  const [a, m, d] = iso.split('-').map(Number);
  return `${d === 1 ? 'primero' : enLetras(d)} de ${MESES[m - 1]} de ${enLetras(a)}`;
}

// Nota para la constancia: siempre con el número; "9" → "9 (nueve)"; "8 (ocho)" se respeta
export function notaConLetras(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return '';
  const m = t.match(/^(\d{1,2})$/);
  return m && Number(m[1]) <= 10 ? `${m[1]} (${enLetras(Number(m[1]))})` : t;
}

// ---------- Texto ----------
function parrafoInicial(c) {
  const quien = `${c.tratamiento ? `${c.tratamiento} ` : ''}**${nombreNatural(c.estudiante_nombre) || '…'}**`;
  const dni = `D.N.I. N° ${dniConPuntos(c.estudiante_dni) || '…'}`;
  const acr = c.acreditacion ? `acreditada por ${c.acreditacion}` : 'acreditada por CONEAU';
  if (c.tipo === 'examen') {
    return `Se deja constancia que ${quien}, ${dni}, tiene programado para el día ${fechaEnLetras(c.examen_fecha)} el examen de ${c.examen_detalle || '…'} en el marco de la ${c.carrera || '…'}, ${acr} y dictada de forma híbrida en la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo.`;
  }
  if (c.tipo === 'calificaciones') {
    return `Se deja constancia del desempeño académico de ${quien} ${dni}, en la carrera de Posgrado ${c.carrera || '…'} Cohorte ${c.cohorte || '…'}, ${acr} y desarrollada de forma híbrida en la sede de la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo.`;
  }
  return `Se deja constancia que ${quien} ${dni}, es estudiante regular de la carrera de Posgrado ${c.carrera || '…'} Cohorte ${c.cohorte || '…'}, ${acr} y que se dicta en la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo.`;
}

// Texto completo listo para editar (la tabla de calificaciones va en la marca)
export function textoConstancia(c) {
  const partes = [parrafoInicial(c)];
  if (c.tipo === 'calificaciones') partes.push(MARCA_TABLA);
  partes.push(`Se extiende la siguiente constancia para ser presentada ante las autoridades que lo requieran, en Mendoza, ${fechaEmisionLetras(c.fecha_emision)}.`);
  return partes.join('\n\n');
}
const textoFinal = (c) => (c.texto?.trim() ? c.texto : textoConstancia(c));
const firma = (c) => [c.coordinador || '', `${c.coordinador_cargo || 'Coordinador'} – ${c.codigo || ''}`, 'FCE-UNCUYO'];

// ---------- PDF ----------
const A4 = [595.28, 841.89];
const X = 70, ANCHO = 455, TAM = 12, IL = 20;

// Párrafo justificado con negritas; el último renglón se completa con guiones
function parrafoRico(pag, partes, y, f) {
  const palabras = [];
  for (const p of partes) {
    const fuente = p.b ? f.negrita : f.normal;
    seguro(p.t).split(/(\s+)/).forEach((w) => {
      if (!w) return;
      if (/^\s+$/.test(w)) { if (palabras.length) palabras.at(-1).esp = true; return; }
      palabras.push({ w, fuente, esp: false });
    });
  }
  const esp = (fu) => fu.widthOfTextAtSize(' ', TAM);
  const renglones = [[]];
  let usado = 0;
  for (const p of palabras) {
    const r = renglones.at(-1);
    const sep = r.length && r.at(-1).esp ? esp(r.at(-1).fuente) : 0;
    const w = p.fuente.widthOfTextAtSize(p.w, TAM);
    if (r.length && usado + sep + w > ANCHO) { renglones.push([p]); usado = w; } else { r.push(p); usado += sep + w; }
  }
  renglones.forEach((r, i) => {
    const ultimo = i === renglones.length - 1;
    const huecos = r.slice(0, -1).filter((p) => p.esp).length;
    const natural = r.reduce((a, p, k) => a + p.fuente.widthOfTextAtSize(p.w, TAM) + (k < r.length - 1 && p.esp ? esp(p.fuente) : 0), 0);
    const extra = !ultimo && huecos ? (ANCHO - natural) / huecos : 0;
    let x = X;
    r.forEach((p, k) => {
      pag.drawText(p.w, { x, y, size: TAM, font: p.fuente });
      x += p.fuente.widthOfTextAtSize(p.w, TAM) + (k < r.length - 1 && p.esp ? esp(p.fuente) + extra : 0);
    });
    if (ultimo) {
      // Guiones hasta el margen (como en los modelos)
      const g = f.normal.widthOfTextAtSize('-', TAM);
      const n = Math.floor((X + ANCHO - x) / g);
      if (n > 0) pag.drawText('-'.repeat(n), { x, y, size: TAM, font: f.normal });
    }
    y -= IL;
  });
  return y;
}

function tablaPdf(pag, y, c, f, nuevaHoja) {
  const conHoras = c.con_horas;
  const colNota = 95, colHoras = conHoras ? 70 : 0;
  const anchoNombre = ANCHO - colNota - colHoras - 10;
  const fila = (cols, fuente, alto) => {
    if (y - alto < 110) ({ pag, y } = nuevaHoja());
    cols.forEach(([texto, x, ancho, alinear]) => {
      const lineas = partirSimple(fuente, texto, ancho);
      lineas.forEach((l, k) => {
        const w = fuente.widthOfTextAtSize(l, 11);
        pag.drawText(l, { x: alinear === 'centro' ? x + (ancho - w) / 2 : x, y: y - k * 14, size: 11, font: fuente });
      });
    });
  };
  const cabecera = [['Asignatura', X, anchoNombre], ...(conHoras ? [['Carga horaria', X + anchoNombre + 10, colHoras, 'centro']] : []), ['Calificación', X + ANCHO - colNota, colNota, 'centro']];
  fila(cabecera, f.negrita, 16); y -= 22;
  for (const m of c.materias ?? []) {
    const lineas = partirSimple(m.titulo ? f.negrita : f.normal, m.nombre ?? '', anchoNombre).length;
    const alto = Math.max(1, lineas) * 14 + 6;
    fila([[m.nombre ?? '', X, anchoNombre], ...(conHoras ? [[m.horas ? `${m.horas} horas` : '', X + anchoNombre + 10, colHoras, 'centro']] : []),
      [m.titulo ? '' : notaConLetras(m.nota), X + ANCHO - colNota, colNota, 'centro']], m.titulo ? f.negrita : f.normal, alto);
    y -= alto + 2;
  }
  return { pag, y };
}
function partirSimple(fuente, texto, ancho) {
  const lineas = []; let actual = '';
  for (const w of seguro(texto).split(/\s+/).filter(Boolean)) {
    const prueba = actual ? `${actual} ${w}` : w;
    if (fuente.widthOfTextAtSize(prueba, 11) > ancho && actual) { lineas.push(actual); actual = w; } else actual = prueba;
  }
  if (actual) lineas.push(actual);
  return lineas.length ? lineas : [''];
}

export async function armarConstanciaPdf(c) {
  const { PDFDocument, StandardFonts, rgb } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Constancia de ${TIPOS_CONSTANCIA[c.tipo]?.toLowerCase() ?? ''} ${fechaCorta(c.fecha_emision)}`.trim());
  const f = { normal: await pdf.embedFont(StandardFonts.TimesRoman), negrita: await pdf.embedFont(StandardFonts.TimesRomanBold) };
  const ayuda = await pdf.embedFont(StandardFonts.Helvetica);
  const logo = await pdf.embedJpg(await (await fetch(LOGO)).arrayBuffer());
  const nuevaHoja = () => {
    const pag = pdf.addPage(A4);
    const lw = 250, lh = lw * logo.height / logo.width;
    pag.drawImage(logo, { x: 50, y: A4[1] - 35 - lh, width: lw, height: lh });
    // Pie institucional
    pag.drawLine({ start: { x: X, y: 62 }, end: { x: X + ANCHO, y: 62 }, thickness: 0.8, color: rgb(0, 0, 0) });
    PIE.forEach((l, i) => pag.drawText(seguro(l), { x: X, y: 52 - i * 9, size: 7.5, font: ayuda, color: i === 2 ? rgb(0.02, 0.27, 0.68) : rgb(0, 0, 0) }));
    return { pag, y: A4[1] - 35 - lh - 70 };
  };
  let { pag, y } = nuevaHoja();
  const grupos = textoFinal(c).replace(/\r/g, '').split(/\n\s*\n/).map((g) => g.trim()).filter(Boolean);
  for (const g of grupos) {
    if (g === MARCA_TABLA) { ({ pag, y } = tablaPdf(pag, y, c, f, nuevaHoja)); y -= IL; continue; }
    for (const linea of g.split('\n')) {
      if (y < 140) ({ pag, y } = nuevaHoja());
      y = parrafoRico(pag, partesMarcadas(linea.trim()), y, f);
    }
    y -= IL * 1.2;
  }
  // Firma
  y = Math.max(y - IL * 3, 150);
  if (y < 150) ({ pag, y } = nuevaHoja());
  firma(c).forEach((l, i) => {
    const s = seguro(l); const w = f.normal.widthOfTextAtSize(s, 11);
    pag.drawText(s, { x: X + ANCHO - 120 - w / 2, y: y - i * 14, size: 11, font: f.normal });
  });
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

// ---------- Word ----------
const TAB_GUIONES = '<w:tabs><w:tab w:val="right" w:leader="hyphen" w:pos="9070"/></w:tabs>';
function parrafoDocx(linea) {
  const runs = partesMarcadas(linea).map((p) => run(p.t, { b: p.b })).join('') + '<w:r><w:tab/></w:r>';
  return `<w:p><w:pPr>${TAB_GUIONES}<w:spacing w:before="0" w:after="240" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>${runs}</w:p>`;
}
function tablaDocx(c) {
  const conHoras = c.con_horas;
  const celda = (t, { b = false, w, centro = false } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="80"/>${centro ? '<w:jc w:val="center"/>' : ''}</w:pPr>${run(t, { b })}</w:p></w:tc>`;
  const anchos = conHoras ? [5600, 1500, 1900] : [7000, 2000];
  const filaXml = (cols) => `<w:tr>${cols.join('')}</w:tr>`;
  const filas = [filaXml([celda('Asignatura', { b: true, w: anchos[0] }), ...(conHoras ? [celda('Carga horaria', { b: true, w: anchos[1], centro: true })] : []), celda('Calificación', { b: true, w: anchos.at(-1), centro: true })])];
  for (const m of c.materias ?? []) {
    filas.push(filaXml([celda(m.nombre ?? '', { b: Boolean(m.titulo), w: anchos[0] }), ...(conHoras ? [celda(m.horas ? `${m.horas} horas` : '', { w: anchos[1], centro: true })] : []),
      celda(m.titulo ? '' : notaConLetras(m.nota), { w: anchos.at(-1), centro: true })]));
  }
  return `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${anchos.map((a) => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>${filas.join('')}</w:tbl>${par(run(''), { despues: 120 })}`;
}

export async function armarConstanciaDocx(c) {
  const grupos = textoFinal(c).replace(/\r/g, '').split(/\n\s*\n/).map((g) => g.trim()).filter(Boolean);
  const cuerpo = [
    par(run(''), { despues: 480 }),
    ...grupos.map((g) => (g === MARCA_TABLA ? tablaDocx(c) : g.split('\n').map((l) => parrafoDocx(l.trim())).join(''))),
    par(run(''), { despues: 1200 }),
    ...firma(c).map((l) => par(run(l), { alinear: 'center', despues: 0, sangria: 4500 })),
  ].join('');
  return docxDesdeCuerpo(cuerpo, { fuente: 'Times New Roman', pie: PIE });
}

export function nombreArchivoConstancia(c) {
  const apellido = String(c.estudiante_nombre ?? '').split(',')[0].trim().toUpperCase();
  return `Constancia ${(TIPOS_CONSTANCIA[c.tipo] ?? '').toLowerCase()} ${apellido}`.replace(/\s+/g, ' ').trim();
}

export function faltantesConstancia(c) {
  const falta = [];
  [['carrera', c.programa_id], ['estudiante', c.estudiante_nombre], ['DNI', c.estudiante_dni], ['fecha de emisión', c.fecha_emision], ['quien firma', c.coordinador]]
    .forEach(([k, v]) => { if (!v) falta.push(k); });
  if (c.tipo !== 'examen' && !c.cohorte) falta.push('cohorte');
  if (c.tipo === 'examen' && !c.examen_fecha) falta.push('fecha del examen');
  if (c.tipo === 'examen' && !c.examen_detalle) falta.push('qué examen');
  if (c.tipo === 'calificaciones' && !(c.materias ?? []).length) falta.push('asignaturas');
  return falta;
}
