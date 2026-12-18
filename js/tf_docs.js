// =====================================================================
// Trámite de Trabajo Final · Designación de jurado (maestrías y especialización)
// - Nota de elevación en Word (.docx) para que la firme el coordinador.
// - Acta del Comité Académico en PDF.
// - Expediente completo en un solo PDF, en el orden de SUDOCU.
// Textos tomados de los trámites modelo de cada tipo de carrera (nota de
// elevación y acta del Comité): maestría (MAGNAGRO) y especialización (Esp. en Costos).
// =====================================================================
import { cargarScript } from './lector.js?v=202612181427';
import { pdfLib, agregarArchivo } from './pdf_union.js?v=202612181427';

const URL_JSZIP = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
export const LOGO = 'img/logo_posgrado.jpg';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const SECRETARIO = 'Dr. Carlos Diego Martínez Cinca';
export const ROLES_JURADO = ['Titular', 'Titular', 'Titular externo', 'Suplente', 'Suplente externo'];

// Orden de los documentos en el expediente (el acta la arma el sistema)
export const DOCUMENTOS = [
  { clave: 'nota', titulo: 'Nota de elevación firmada', ayuda: 'La nota que descargaste en Word, firmada por el coordinador (PDF o imagen).', varios: false },
  { clave: 'certificado', titulo: 'Certificado de calificaciones (Guaraní)', ayuda: 'Certificado analítico descargado de Guaraní.', varios: false },
  { clave: 'formulario', titulo: 'Formulario 4 · Solicitud de defensa', ayuda: 'Firmado por el/la maestrando/a y el/la director/a.', varios: false },
  { clave: 'acta', titulo: 'Acta del Comité Académico', ayuda: 'La arma el sistema con los datos cargados.', generado: true },
  { clave: 'avales', titulo: 'Avales del acta', ayuda: 'Correos de los miembros del Comité con “Doy mi aval”. Podés subir varios.', varios: true },
  { clave: 'cvs', titulo: 'CV del jurado', ayuda: 'Un archivo por miembro del jurado, en el orden en que figuran. Podés subir varios.', varios: true },
  { clave: 'merito', titulo: 'Resolución de mérito equivalente', ayuda: 'Solo si alguien del jurado o de la dirección tiene mérito equivalente. Va al final del expediente. Podés subir varias.', varios: true, opcional: true },
];

// Especialización: el orden de SUDOCU es otro (sin avales; con conformidad y CV del director/a)
export const DOCUMENTOS_ESP = [
  { clave: 'nota', titulo: 'Nota de elevación firmada', ayuda: 'La nota que descargaste en Word, firmada por la coordinadora (PDF o imagen).', varios: false },
  { clave: 'certificado', titulo: 'Constancia de Guaraní', ayuda: 'Constancia o certificado descargado de Guaraní.', varios: false },
  { clave: 'formulario', titulo: 'Formulario 4 · Solicitud de evaluación de TFI', ayuda: 'Formulario de evaluación del Trabajo Final Integrador, firmado.', varios: false },
  { clave: 'conformidad', titulo: 'Conformidad para presentación del TFI', ayuda: 'Conformidad del director/a, firmada.', varios: false },
  { clave: 'acta', titulo: 'Acta del Comité Académico', ayuda: 'La arma el sistema con los datos cargados.', generado: true },
  { clave: 'cv_director', titulo: 'CV del director/a', ayuda: 'Se conserva en el banco de CV.', varios: false },
  { clave: 'cvs', titulo: 'CV del jurado', ayuda: 'Un archivo por miembro del jurado, en el orden en que figuran. Podés subir varios.', varios: true },
  { clave: 'merito', titulo: 'Resolución de mérito equivalente', ayuda: 'Solo si alguien del jurado o de la dirección tiene mérito equivalente. Va al final del expediente. Podés subir varias.', varios: true, opcional: true },
];
export const CLAVES_ARCHIVOS = ['nota', 'certificado', 'formulario', 'conformidad', 'avales', 'cv_director', 'cvs', 'merito'];
// Se agrega al lado de la persona en la nota y el acta
export const MERITO = ' – (Mérito equivalente)';
export const DOC_MERITO = { clave: 'merito', titulo: 'Resolución de mérito equivalente', ayuda: 'Solo si alguien del jurado o de la dirección tiene mérito equivalente. Va al final del expediente. Podés subir varias.', varios: true, opcional: true };
export const esEspecializacion = (t) => t?.tipo === 'especializacion';
export const documentosDe = (t) => (esEspecializacion(t) ? DOCUMENTOS_ESP : DOCUMENTOS);

// ---------- Textos ----------
export function fechaLarga(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}
export function fechaCorta(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}
export function dniConPuntos(dni) {
  const s = String(dni ?? '').replace(/\D/g, '');
  return s ? s.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
}
const art = (cargo) => (/a$/i.test(cargo) ? 'la' : 'el');

function frasesDirector(t) {
  let f = `cuyo ${t.director_cargo || 'Director'} es ${art(t.director_cargo || 'Director')} ${t.director || '…'}${t.director_merito ? MERITO : ''}`;
  if (t.codirector) f += ` y su ${t.codirector_cargo || 'Codirector'} es ${art(t.codirector_cargo || 'Codirector')} ${t.codirector}${t.codirector_merito ? MERITO : ''}`;
  return f;
}

export function lineasJurado(t) {
  if (esEspecializacion(t)) {
    return (t.jurado ?? []).filter((j) => j.nombre).map((j) => `${j.rol}: ${[j.titulo, j.nombre].filter(Boolean).join(' ')}${j.dni ? ` – DNI ${dniConPuntos(j.dni)}` : ''}${j.merito ? MERITO : ''}`);
  }
  return (t.jurado ?? []).filter((j) => j.nombre).map((j) =>
    `${j.rol}: ${[j.titulo, j.nombre].filter(Boolean).join(' ')}${j.dni ? ` D.N.I. ${dniConPuntos(j.dni)}` : ''}${j.merito ? MERITO : ''}`);
}
const titulares = (t) => lineasJurado(t).filter((l) => l.startsWith('Titular'));
const suplentes = (t) => lineasJurado(t).filter((l) => l.startsWith('Suplente'));

// "PÉREZ, Ana María" → "Ana María PÉREZ" (como en los documentos de la Especialización)
export function nombreNatural(s) {
  const [ap, ...resto] = String(s ?? '').split(',');
  const nom = resto.join(',').trim();
  return nom ? `${nom} ${ap.trim()}` : ap.trim();
}
const juradoEsp = (t, tipo) => (t.jurado ?? []).filter((j) => j.nombre && j.rol.startsWith(tipo)).map((j) =>
  `${[j.titulo, j.nombre].filter(Boolean).join(' ')}${j.dni ? ` – DNI: ${dniConPuntos(j.dni)}` : ''}${j.merito ? MERITO : ''}${/externo/i.test(j.rol) ? ' - externo' : ''}`);
const conDni = (nombre, dni, merito) => `${nombre || '…'}${dni ? ` – DNI ${dniConPuntos(dni)}` : ''}${merito ? MERITO : ''}`;

// Bloque de datos (nota y acta de la Especialización): [etiqueta, valor] o [etiqueta, null] para subtítulos con lista
export function bloqueEsp(t) {
  const b = [
    ['Estudiante', `${nombreNatural(t.estudiante_nombre) || '…'} DNI ${dniConPuntos(t.estudiante_dni) || '…'}`],
    ['Cohorte', t.cohorte || '…'],
    ['Tema', `“${t.titulo_tf || '…'}”`],
    [t.director_cargo || 'Director', conDni(t.director, t.director_dni, t.director_merito)],
  ];
  if (t.codirector) b.push([t.codirector_cargo || 'Codirector', conDni(t.codirector, t.codirector_dni, t.codirector_merito)]);
  b.push(['Jurado titular', null, juradoEsp(t, 'Titular')], ['Jurado suplente', null, juradoEsp(t, 'Suplente')]);
  return b;
}
const listaNombres = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} y ${l[l.length - 1]}` : l[0] ?? '…');

export function textoNotaEsp(t) {
  return {
    lugarFecha: `Mendoza, ${fechaLarga(t.fecha_nota) || '……………………'}.`,
    destinatario: ['Sr. Secretario de Postgrado, Investigación e Internacionalización', 'Facultad de Ciencias Económicas', 'Universidad Nacional de Cuyo', SECRETARIO],
    saludo: 'De mi mayor consideración:',
    cuerpo: `Me es grato dirigirme a Ud. con el fin de elevar a su consideración y para ser presentado al Consejo Directivo para su aprobación la designación de Tribunal Evaluador correspondiente al Trabajo Final que se detalla a continuación, el estudiante pertenece a la carrera de posgrado ${t.carrera || '…'}:`,
    bloque: bloqueEsp(t),
    cierre: 'Sin otro particular y a la espera de resolución favorable hago propicia la oportunidad para saludarlo cordialmente.',
    firma: [t.coordinador || '', `${t.coordinador_cargo || 'Coordinadora'} – ${t.codigo || ''}`, 'FCE-UNCUYO'],
  };
}

export function textoActaEsp(t) {
  const comite = String(t.comite_academico ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  return {
    titulo: 'Acta de Comité Académico',
    fecha: fechaLarga(t.fecha_acta) || '…',
    p1: `Se reúne en la Facultad de Ciencias Económicas los miembros del Comité Académico de la ${t.carrera || '…'}${t.resolucion_comite ? `, creado por ${t.resolucion_comite.trim().replace(/\.$/, '')}` : ''}, ${listaNombres(comite)}, con el objeto de tratar los temas según la orden del día que se presenta a continuación:`,
    orden: ['Orden del día:', ' Aprobación de Jurado Evaluador.'],
    p2: `Se reúne en Comisión y decide aprobar el Jurado Evaluador del estudiante que se detalla a continuación, perteneciente a la carrera de posgrado “${t.carrera || '…'}”:`,
    bloque: bloqueEsp(t),
    comite,
  };
}

export function textoNota(t) {
  return {
    lugarFecha: `Mendoza, ${fechaLarga(t.fecha_nota) || '……………………'}`,
    destinatario: ['Sr. Secretario de Postgrado, Investigación e Internacionalización', 'Facultad de Ciencias Económicas', 'Universidad Nacional de Cuyo', SECRETARIO],
    saludo: 'De mi mayor consideración:',
    // el título va aparte para escribirlo en cursiva
    cuerpo: [
      `Me es grato dirigirme a Ud. con el fin de elevar a su consideración y para ser presentado al Consejo Directivo para su aprobación, el Jurado propuesto por el Comité Académico de la ${t.carrera || '…'}, para la evaluación del trabajo final de ${t.tratamiento || 'la maestranda'} ${t.estudiante_nombre || '…'} D.N.I. ${dniConPuntos(t.estudiante_dni) || '…'}, Cohorte ${t.cohorte || '…'}, titulada `,
      `“${t.titulo_tf || '…'}”`,
      ` ${frasesDirector(t)}. La integración de Jurado propuesto responde al siguiente detalle:`,
    ],
    subtitulo: 'Miembros del jurado propuesto',
    titulares: titulares(t),
    suplentes: suplentes(t),
    cierre: 'Sin otro particular y a la espera de resolución favorable hago propicia la oportunidad para saludarlo cordialmente.',
    firma: [`${t.coordinador_cargo || 'Coordinador'} ${t.coordinador || ''}`.trim(), `${t.codigo || ''} - FCE-UNCUYO`],
  };
}

export function textoActa(t) {
  return {
    titulo: `${fechaCorta(t.fecha_acta) || '…'} - Acta comité académico`,
    parrafos: [
      `En la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo, siendo las ${t.hora_inicio || '…'} horas se reúnen los siguientes miembros del Comité Académico de la ${t.carrera || '…'}${t.resolucion_comite ? ` creado por ${t.resolucion_comite.trim().replace(/\.$/, '')}` : ''}.`,
      `A efectos de elevar a consideración del Consejo Directivo para su aprobación el Comité Académico de ${t.codigo || '…'} propone el Jurado para la defensa del trabajo final de maestría presentado por ${t.tratamiento || 'la maestranda'} ${t.estudiante_nombre || '…'} D.N.I. ${dniConPuntos(t.estudiante_dni) || '…'}, Cohorte ${t.cohorte || '…'}, titulado: “${t.titulo_tf || '…'}”, ${frasesDirector(t)}. La integración de Jurado propuesto responde al siguiente detalle:`,
    ],
    subtitulo: 'Miembros del jurado propuesto',
    titulares: titulares(t),
    suplentes: suplentes(t),
    decision: `Los miembros del Comité Académico de ${t.codigo || '…'} analizaron los antecedentes de los jurados propuestos tomando la decisión de aceptarlos a efectos de elevarlo al Consejo Directivo para su aprobación.`,
    fin: `Siendo las ${t.hora_fin || '…'} horas se da por finalizada la reunión.`,
    comite: String(t.comite_academico ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
  };
}

// ---------- Nota de elevación en Word (.docx) ----------
export const xml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const run = (texto, { b = false, i = false } = {}) =>
  `<w:r><w:rPr>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${xml(texto)}</w:t></w:r>`;
export const par = (runs, { alinear = 'left', antes = 0, despues = 160, sangria = 0 } = {}) =>
  `<w:p><w:pPr><w:spacing w:before="${antes}" w:after="${despues}"/>${sangria ? `<w:ind w:left="${sangria}"/>` : ''}<w:jc w:val="${alinear}"/></w:pPr>${Array.isArray(runs) ? runs.join('') : runs}</w:p>`;

function cuerpoNotaEsp(t) {
  const n = textoNotaEsp(t);
  const sang = 567;     // 1 cm
  const filas = [];
  for (const [etq, valor, lista] of n.bloque) {
    if (lista) {
      filas.push(par(run(`${etq}:`, { b: true }), { sangria: sang, despues: 40 }));
      lista.forEach((l) => filas.push(par(run(l), { sangria: sang, despues: 40 })));
    } else filas.push(par([run(`${etq}: `, { b: true }), run(valor)], { sangria: sang, despues: 40 }));
  }
  return [
    par(run(n.lugarFecha), { alinear: 'right', despues: 360 }),
    ...n.destinatario.map((l) => par(run(l), { despues: 0 })),
    par(run('S____________/____________D'), { despues: 360 }),
    par(run(n.saludo), { sangria: sang, despues: 360 }),
    par(run(n.cuerpo), { alinear: 'both', despues: 360 }),
    ...filas,
    par(run(''), { despues: 200 }),
    par(run(n.cierre), { alinear: 'both', despues: 1200 }),
    ...n.firma.map((l) => par(run(l, { b: true }), { alinear: 'center', despues: 0 })),
  ].join('');
}

export async function armarNotaDocx(t) {
  await cargarScript(URL_JSZIP);
  const esp = esEspecializacion(t);
  const n = textoNota(t);
  const cuerpo = esp ? cuerpoNotaEsp(t) : [
    par(run(n.lugarFecha), { alinear: 'right', despues: 360 }),
    ...n.destinatario.map((l) => par(run(l), { despues: 40 })),
    par(run('S__________________/____________D'), { despues: 360 }),
    par(run(n.saludo), { despues: 240 }),
    par([run(n.cuerpo[0]), run(n.cuerpo[1], { i: true }), run(n.cuerpo[2])], { alinear: 'both', despues: 240 }),
    par(run(n.subtitulo, { b: true }), { despues: 200 }),
    ...n.titulares.map((l) => par(run(l), { sangria: 720, despues: 40 })),
    par(run(''), { despues: 40 }),
    ...n.suplentes.map((l) => par(run(l), { sangria: 720, despues: 40 })),
    par(run(''), { despues: 240 }),
    par(run(n.cierre), { alinear: 'both', despues: 1000 }),
    ...n.firma.map((l) => par(run(l), { alinear: 'center', despues: 0 })),
  ].join('');

  return docxDesdeCuerpo(cuerpo, { fuente: esp ? 'Times New Roman' : 'Calibri' });
}

// Arma el .docx (A4, logo de Posgrado en el encabezado, pie institucional opcional)
export async function docxDesdeCuerpo(cuerpo, { fuente = 'Calibri', pie = null, logo = true } = {}) {
  await cargarScript(URL_JSZIP);
  const documento = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>${cuerpo}<w:sectPr>${logo ? '<w:headerReference w:type="default" r:id="rIdHeader"/>' : ''}${pie ? '<w:footerReference w:type="default" r:id="rIdFooter"/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1800" w:right="1417" w:bottom="1417" w:left="1417" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  // Logo: 11 cm de ancho (proporción del archivo 1109 × 135)
  const cx = 3960000, cy = Math.round(cx * 135 / 1109);
  const encabezado = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logo"/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.jpg"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:hdr>`;

  const estilos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${fuente}" w:hAnsi="${fuente}" w:cs="${fuente}" w:eastAsia="${fuente}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="es-AR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

  const zip = new window.JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${pie ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${pie ? '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>`);
  zip.file('word/_rels/header1.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.jpg"/></Relationships>`);
  zip.file('word/document.xml', documento);
  zip.file('word/header1.xml', encabezado);
  zip.file('word/styles.xml', estilos);
  if (pie) {
    zip.file('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr><w:spacing w:after="0"/></w:pPr></w:p>${pie.map((l) => `<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join('')}</w:ftr>`);
  }
  zip.file('word/media/logo.jpg', await (await fetch(LOGO)).arrayBuffer());
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

// ---------- Acta del Comité Académico (PDF) ----------
// Helvetica solo admite el juego de caracteres occidental: se cambia lo que no entra.
export const seguro = (s) => String(s ?? '').normalize('NFC').replace(/[^\x20-\x7E\xA0-\xFF“”‘’–—…•]/g, '?');

export function partir(fuente, texto, tam, ancho) {
  const lineas = [];
  for (const parrafo of seguro(texto).split('\n')) {
    let actual = '';
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) > ancho && actual) { lineas.push(actual); actual = palabra; } else actual = prueba;
    }
    lineas.push(actual);
  }
  return lineas;
}

// Dibuja líneas justificadas (la última del párrafo queda alineada a la izquierda)
// Cada renglón se escribe entero; para justificar se agranda el espacio entre palabras
// (así el visor nunca pisa una palabra con la siguiente).
export function justificado(pag, fuente, lineas, x, y, tam, ancho, interlinea) {
  const { setWordSpacing } = window.PDFLib;
  lineas.forEach((l, i) => {
    const espacios = (l.match(/ /g) ?? []).length;
    const ultima = i === lineas.length - 1;
    if (ultima || !espacios) pag.drawText(l, { x, y, size: tam, font: fuente });
    else {
      const extra = (ancho - fuente.widthOfTextAtSize(l, tam)) / espacios;
      pag.pushOperators(setWordSpacing(extra));
      pag.drawText(l, { x, y, size: tam, font: fuente });
      pag.pushOperators(setWordSpacing(0));
    }
    y -= interlinea;
  });
  return y;
}

export function renglonRico(pag, partes, x, y, ancho, fuentes, tam, il) {
  // Palabras con su fuente; se arman los renglones y cada tramo de la misma fuente se escribe entero
  const palabras = [];
  for (const p of partes) {
    const f = p.b && p.i ? (fuentes.negCurs ?? fuentes.negrita) : p.b ? fuentes.negrita : fuentes.normal;
    const t = seguro(p.t);
    t.split(' ').forEach((w, k) => { if (w) palabras.push({ w, f, pegada: k === 0 && !/^ /.test(t) && palabras.length > 0 && !/ $/.test(palabras.at(-1)?.fin ?? ' ') }); });
    if (palabras.length) palabras.at(-1).fin = t;
  }
  const esp = (f) => f.widthOfTextAtSize(' ', tam);
  const renglones = [[]];
  let usado = 0;
  for (const p of palabras) {
    const w = p.f.widthOfTextAtSize(p.w, tam);
    const sep = renglones.at(-1).length && !p.pegada ? esp(p.f) : 0;
    if (usado + sep + w > ancho && renglones.at(-1).length) { renglones.push([]); usado = 0; p.pegada = false; }
    usado += (renglones.at(-1).length && !p.pegada ? esp(p.f) : 0) + w;
    renglones.at(-1).push(p);
  }
  for (const r of renglones) {
    let cx = x;
    let k = 0;
    while (k < r.length) {
      const f = r[k].f;
      let texto = '';
      while (k < r.length && r[k].f === f) { texto += (texto && !r[k].pegada ? ' ' : '') + r[k].w; k++; }
      if (cx > x && !r[k - texto.split(' ').length]?.pegada) cx += esp(f);
      pag.drawText(texto, { x: cx, y, size: tam, font: f });
      cx += f.widthOfTextAtSize(texto, tam);
    }
    y -= il;
  }
  return y;
}


// ---------- Acta con texto editado ----------
// Formato del texto: ***negrita cursiva***, **negrita**; una línea en blanco separa párrafos;
// renglones seguidos van uno debajo del otro; un renglón que empieza con espacios va con sangría.
export function partesMarcadas(linea) {
  return linea.split(/(\*\*\*[^*]+?\*\*\*|\*\*[^*]+?\*\*)/).filter((x) => x !== '').map((x) => {
    if (/^\*\*\*[\s\S]+\*\*\*$/.test(x)) return { t: x.slice(3, -3), b: true, i: true };
    if (/^\*\*[\s\S]+\*\*$/.test(x)) return { t: x.slice(2, -2), b: true };
    return { t: x };
  });
}
// [{t, b}] → texto con marcas
export const marcar = (partes) => partes.map((p) => (p.b ? `**${p.t.trimEnd()}**${/\s$/.test(p.t) ? ' ' : ''}` : p.t)).join('');

// Párrafo justificado que admite negritas. Cada tramo de la misma letra se escribe entero y el
// espacio entre palabras se agranda (así el visor no pisa palabras). El último renglón no se estira.
function justificadoRico(h, partes, f, lugar) {
  const { X, ANCHO, TAM, IL } = ACTA;
  const { setWordSpacing } = window.PDFLib;
  const palabras = [];
  for (const p of partes) {
    const fuente = p.b && p.i ? f.negCurs : p.b ? f.negrita : f.normal;
    seguro(p.t).split(/(\s+)/).forEach((w) => {
      if (!w) return;
      if (/^\s+$/.test(w)) { if (palabras.length) palabras.at(-1).esp = true; return; }
      palabras.push({ w, fuente, esp: false });
    });
  }
  if (!palabras.length) { h.y -= IL; return; }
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
    lugar(h, IL);
    const ultimo = i === renglones.length - 1;
    const huecos = r.slice(0, -1).filter((p) => p.esp).length;
    const natural = r.reduce((a, p, k) => a + p.fuente.widthOfTextAtSize(p.w, TAM) + (k < r.length - 1 && p.esp ? esp(p.fuente) : 0), 0);
    const extra = !ultimo && huecos ? (ANCHO - natural) / huecos : 0;
    let x = X, k = 0;
    while (k < r.length) {
      const fuente = r[k].fuente;
      let texto = '', espacios = 0;
      while (k < r.length && r[k].fuente === fuente) {
        texto += r[k].w;
        const sigueMismo = k + 1 < r.length && r[k + 1].fuente === fuente;
        if (r[k].esp && sigueMismo) { texto += ' '; espacios++; }
        k++;
      }
      if (extra) h.pag.pushOperators(setWordSpacing(extra));
      h.pag.drawText(texto, { x, y: h.y, size: TAM, font: fuente });
      if (extra) h.pag.pushOperators(setWordSpacing(0));
      x += fuente.widthOfTextAtSize(texto, TAM) + espacios * extra;
      if (k < r.length && r[k - 1].esp) x += esp(fuente) + extra;
    }
    h.y -= IL;
  });
}

export async function agregarActaDesdeTexto(pdf, t, texto) {
  const { f, encabezado, firmas, lugar } = await prepararActa(pdf);
  const { X, ANCHO, TAM, IL } = ACTA;
  const h = encabezado(t.fecha_acta, t.acta_titulo);
  const grupos = String(texto).replace(/\r/g, '').split(/\n\s*\n/).map((g) => g.replace(/\s+$/, '')).filter((g) => g.trim());
  grupos.forEach((g, n) => {
    const lineas = g.split('\n');
    if (n) h.y -= IL * 0.6;
    for (const l of lineas) {
      lugar(h, IL);
      // Renglón con sangría (datos, jurado): alineado a la izquierda. El resto: párrafo justificado.
      if (/^\s{2,}|^\t/.test(l)) h.y = renglonRico(h.pag, partesMarcadas(l.trim()), X + 30, h.y, ANCHO - 30, f, TAM, IL);
      else justificadoRico(h, partesMarcadas(l.trim()), f, lugar);
    }
  });
  h.y -= IL * 0.5;
  firmas(h, String(t.comite_academico ?? '').split('\n').map((x) => x.trim()).filter(Boolean));
}

// Texto del acta de designación de jurado, listo para editar
export function textoEditableActaJurado(t) {
  if (esEspecializacion(t)) {
    const a = textoActaEsp(t);
    const bloque = a.bloque.flatMap(([etq, valor, lista]) => (lista ? [`    **${etq}:**`, ...lista.map((l) => `    ${l}`)] : [`    **${etq}:** ${valor}`]));
    return [a.p1, `    ***${a.orden[0]}***${a.orden[1].replace(/^ (.*)$/, ' **$1**')}`, a.p2, bloque.join('\n')].join('\n\n');
  }
  const a = textoActa(t);
  return [...a.parrafos, `**${a.subtitulo}**`, a.titulares.map((l) => `    ${l}`).join('\n'), a.suplentes.map((l) => `    ${l}`).join('\n'), a.decision, a.fin]
    .filter((x) => x.trim()).join('\n\n');
}

// ---------- Formato común de TODAS las actas del Comité ----------
export const TITULO_ACTA = 'Acta comité académico';
// Logo arriba, "Acta comité académico" centrado en negrita, "Mendoza, fecha" a la derecha,
// letra Times 12 y los nombres del Comité al pie.
export const ACTA = { X: 60, ANCHO: 475, TAM: 12, IL: 20, ALTO: 841.89 };

export async function prepararActa(pdf) {
  const { StandardFonts } = window.PDFLib;
  const f = {
    normal: await pdf.embedFont(StandardFonts.TimesRoman),
    negrita: await pdf.embedFont(StandardFonts.TimesRomanBold),
    negCurs: await pdf.embedFont(StandardFonts.TimesRomanBoldItalic),
  };
  const logo = await pdf.embedJpg(await (await fetch(LOGO)).arrayBuffer());
  const { X, ANCHO, TAM, IL, ALTO } = ACTA;
  const hoja = () => {
    const pag = pdf.addPage([595.28, ALTO]);
    const lw = 250, lh = lw * logo.height / logo.width;
    pag.drawImage(logo, { x: 20, y: ALTO - 25 - lh, width: lw, height: lh });
    return { pag, y: ALTO - 25 - lh - 40 };
  };
  const encabezado = (fechaIso, titulo) => {
    const h = hoja();
    const tit = seguro(String(titulo ?? '').trim() || TITULO_ACTA);
    h.pag.drawText(tit, { x: (595.28 - f.negrita.widthOfTextAtSize(tit, TAM)) / 2, y: h.y, size: TAM, font: f.negrita });
    h.y -= 1.5 * IL;
    const fe = seguro(`Mendoza, ${fechaLarga(fechaIso) || '……………………'}`);
    h.pag.drawText(fe, { x: X + ANCHO - f.normal.widthOfTextAtSize(fe, TAM), y: h.y, size: TAM, font: f.normal });
    h.y -= 2 * IL;
    return h;
  };
  // Nombres del Comité al pie (sin firmas), de a tres por renglón
  const firmas = (h, comite) => {
    if (h.y - IL * (3 + 1.5 * Math.ceil(comite.length / 3)) < 60) Object.assign(h, hoja());
    h.y -= IL * 3;
    const col = ANCHO / 3;
    for (let i = 0; i < comite.length; i += 3) {
      comite.slice(i, i + 3).forEach((nom, k) => {
        const s = seguro(nom); const tam = f.normal.widthOfTextAtSize(s, 11) > col - 6 ? 9.5 : 11;
        h.pag.drawText(s, { x: X + col * k, y: h.y, size: tam, font: f.normal });
      });
      h.y -= IL * 1.5;
    }
  };
  // Si no entra lo que sigue, pasa a una hoja nueva
  const lugar = (h, alto) => { if (h.y - alto < 60) Object.assign(h, hoja()); };
  const parrafo = (h, texto) => { lugar(h, IL * 2); h.y = justificado(h.pag, f.normal, partir(f.normal, texto, TAM, ANCHO), X, h.y, TAM, ANCHO, IL); };
  return { f, hoja, encabezado, firmas, lugar, parrafo };
}

// Acta de la Especialización
async function agregarActaEsp(pdf, t) {
  if (t.acta_texto?.trim()) return agregarActaDesdeTexto(pdf, t, t.acta_texto);
  const { f, encabezado, firmas, lugar, parrafo } = await prepararActa(pdf);
  const { X, TAM, IL } = ACTA;
  const a = textoActaEsp(t);
  const h = encabezado(t.fecha_acta, t.acta_titulo);
  parrafo(h, a.p1); h.y -= IL;
  h.pag.drawText(seguro(a.orden[0]), { x: X + 30, y: h.y, size: TAM, font: f.negCurs });
  h.pag.drawText(seguro(a.orden[1]), { x: X + 30 + f.negCurs.widthOfTextAtSize(seguro(a.orden[0]), TAM), y: h.y, size: TAM, font: f.negrita });
  h.y -= IL * 2;
  parrafo(h, a.p2); h.y -= IL * 0.6;
  for (const [etq, valor, lista] of a.bloque) {
    lugar(h, IL * 2);
    const e = seguro(`${etq}: `);
    h.pag.drawText(e, { x: X + 30, y: h.y, size: TAM, font: f.negrita });
    if (lista) {
      h.y -= IL;
      for (const l of lista) { lugar(h, IL); h.pag.drawText(seguro(l), { x: X + 30, y: h.y, size: TAM, font: f.normal }); h.y -= IL; }
    } else {
      const ew = f.negrita.widthOfTextAtSize(e, TAM);
      partir(f.normal, valor, TAM, ACTA.ANCHO - 30 - ew).forEach((l, i) => { h.pag.drawText(l, { x: X + 30 + (i ? 0 : ew), y: h.y, size: TAM, font: f.normal }); h.y -= IL; });
    }
  }
  firmas(h, a.comite);
}

// Acta de las maestrías (designación de jurado)
export async function agregarActa(pdf, t) {
  if (t.acta_texto?.trim()) return agregarActaDesdeTexto(pdf, t, t.acta_texto);
  if (esEspecializacion(t)) return agregarActaEsp(pdf, t);
  const { f, encabezado, firmas, lugar, parrafo } = await prepararActa(pdf);
  const { X, TAM, IL } = ACTA;
  const a = textoActa(t);
  const h = encabezado(t.fecha_acta, t.acta_titulo);
  for (const p of a.parrafos) { parrafo(h, p); h.y -= IL * 0.5; }
  lugar(h, IL * 8);
  h.y -= IL * 0.5;
  h.pag.drawText(seguro(a.subtitulo), { x: X, y: h.y, size: TAM, font: f.negrita }); h.y -= IL * 1.3;
  for (const l of a.titulares) { h.pag.drawText(seguro(l), { x: X + 36, y: h.y, size: TAM, font: f.normal }); h.y -= IL; }
  h.y -= IL * 0.5;
  for (const l of a.suplentes) { h.pag.drawText(seguro(l), { x: X + 36, y: h.y, size: TAM, font: f.normal }); h.y -= IL; }
  h.y -= IL * 0.7;
  parrafo(h, a.decision); h.y -= IL;
  lugar(h, IL);
  h.pag.drawText(seguro(a.fin), { x: X, y: h.y, size: TAM, font: f.normal });
  h.y -= IL;
  firmas(h, a.comite);
}

export async function armarActaPdf(t) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${String(t.acta_titulo ?? '').trim() || 'Acta comité académico'} ${fechaCorta(t.fecha_acta)}`);
  await agregarActa(pdf, t);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

/**
 * Expediente completo para SUDOCU.
 * archivos: { nota: [File], certificado: [File], formulario: [File], avales: [File…], cvs: [File…] }
 */
export async function armarExpediente(t, archivos, alAvanzar = () => {}) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.nombre_archivo || 'Designación de jurado');
  for (const d of documentosDe(t)) {
    alAvanzar(d.titulo);
    if (d.generado) { await agregarActa(pdf, t); continue; }
    for (const f of archivos[d.clave] ?? []) await agregarArchivo(pdf, f);
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export function faltantesTramite(t, cantidades) {
  const falta = [];
  [['carrera', t.programa_id], ['estudiante', t.estudiante_nombre], ['DNI', t.estudiante_dni], ['cohorte', t.cohorte],
    ['título del trabajo', t.titulo_tf], ['director/a', t.director], ['fecha de la nota', t.fecha_nota],
    ['fecha del acta', t.fecha_acta], ['Comité Académico', t.comite_academico], ['coordinador/a', t.coordinador],
    ...(esEspecializacion(t) ? [['DNI del director/a', t.director_dni]] : [['horario del acta', t.hora_inicio && t.hora_fin]]),
  ].forEach(([k, v]) => { if (!v) falta.push(k); });
  const jur = (t.jurado ?? []).filter((j) => j.nombre);
  if (jur.length < 3) falta.push('jurado (al menos 3)');
  if ((t.jurado ?? []).some((j) => j.nombre && !j.dni)) falta.push('DNI de jurado');
  for (const d of documentosDe(t)) if (!d.generado && !d.opcional && !(cantidades[d.clave] > 0)) falta.push(d.titulo.split(' · ')[0].toLowerCase());
  const conMerito = t.director_merito || (t.codirector && t.codirector_merito) || (t.jurado ?? []).some((j) => j.nombre && j.merito);
  if (conMerito && !(cantidades.merito > 0)) falta.push('resolución de mérito equivalente');
  return falta;
}

export function nombreArchivoSugerido(nombre) {
  const apellido = String(nombre ?? '').split(',')[0].trim().split(/\s+/)[0] ?? '';
  return `TF Jurado ${apellido.toUpperCase()}`.trim();
}
