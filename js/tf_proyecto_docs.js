// =====================================================================
// Trámite de Trabajo Final · Aprobación de proyecto y director/a (maestrías)
// - Nota al Secretario de Posgrado en Word (.docx), para firmar.
// - Acta del Comité Académico en PDF (uno o varios estudiantes).
// - Expediente completo en un solo PDF, en el orden del trámite modelo
//   (Guzmán, MAGNAGRO, 2026).
// =====================================================================
import {
  SECRETARIO, LOGO, fechaLarga, dniConPuntos, nombreNatural, run, par, docxDesdeCuerpo, seguro, partir, justificado,
} from './tf_docs.js?v=202612030054';
import { pdfLib, agregarArchivo } from './pdf_union.js?v=202612030054';

export const PIE = ['Centro Universitario – Parque General San Martín – (5500) Ciudad Mendoza-República Argentina',
  'Tel. +54 0261 4494006/9 – internos 2407 – 2498 – 2499 – 2406', 'posgrado@fce.uncu.edu.ar – http://fce.uncuyo.edu.ar/'];

export const DOCUMENTOS_PROYECTO = [
  { clave: 'nota', titulo: 'Nota al Secretario de Posgrado (firmada)', ayuda: 'La nota que descargaste en Word, firmada (PDF o imagen).', varios: false },
  { clave: 'formulario1', titulo: 'Formulario 1 · Ficha de Trabajo Final', ayuda: 'Ficha de Trabajo Final de Maestría.', varios: false },
  { clave: 'formulario2', titulo: 'Formulario 2 · Nota de presentación del proyecto', ayuda: 'Nota del/la maestrando/a con la conformidad del director/a.', varios: false },
  { clave: 'formulario3', titulo: 'Formulario 3 · Solicitud de inscripción del proyecto', ayuda: 'Proyecto y formulario del director/a o co-director/a.', varios: false },
  { clave: 'acta', titulo: 'Acta del Comité Académico', ayuda: 'La arma el sistema con los datos cargados.', generado: true },
  { clave: 'avales', titulo: 'Avales del acta', ayuda: 'Correos de los miembros del Comité con “Doy mi aval”. Podés subir varios.', varios: true },
  { clave: 'certificado', titulo: 'Certificado de Guaraní', ayuda: 'Certificado analítico descargado de Guaraní.', varios: false },
  { clave: 'cv_director', titulo: 'CV del director/a', ayuda: 'Se conserva en el banco de CV.', varios: false },
  { clave: 'cv_codirector', titulo: 'CV del co-director/a', ayuda: 'Solo si tiene co-director/a. Se conserva en el banco de CV.', varios: false, opcional: true },
];

const coCargo = (c) => (c === 'Codirectora' ? 'Co-Directora' : 'Co-Director');
const etiquetaAlumno = (t) => (t.tratamiento === 'el maestrando' ? 'Maestrando' : 'Maestranda');
const conDni = (nombre, dni) => `${nombre || '…'}${dni ? ` D.N.I.: ${dniConPuntos(dni)}` : ''}`;

// Renglones de datos de un estudiante: [[{t, b}], …] (b = negrita)
export function bloqueEstudiante(t, { conCohorte = false, nombreNegrita = false } = {}) {
  const r = [
    [{ t: `${etiquetaAlumno(t)}: `, b: true }, { t: nombreNatural(t.estudiante_nombre) || '…', b: nombreNegrita },
      { t: ` – DNI.: ${dniConPuntos(t.estudiante_dni) || '…'}${t.nro_registro ? ` N° de Reg. ${t.nro_registro}` : ''}${conCohorte && t.cohorte ? `, Cohorte ${t.cohorte}` : ''}` }],
    [{ t: 'Título: ', b: true }, { t: `“${t.titulo_tf || '…'}”` }],
    [{ t: `${t.director_cargo || 'Director'}: `, b: true }, { t: conDni(t.director, t.director_dni) }],
  ];
  if (t.codirector) r.push([{ t: `${coCargo(t.codirector_cargo).replace('-', ' ')}: `, b: true }, { t: conDni(t.codirector, t.codirector_dni) }]);
  return r;
}

export function textoNotaProyecto(t) {
  const quienes = t.codirector ? `Proyecto, ${t.director_cargo || 'Director'} y ${coCargo(t.codirector_cargo)}` : `Proyecto y ${t.director_cargo || 'Director'}`;
  return {
    lugarFecha: `Mendoza, ${fechaLarga(t.fecha_nota) || '……………………'}`,
    destinatario: ['Sr. Secretario de Postgrado, Investigación e Internacionalización', 'Facultad de Ciencias Económicas', 'Universidad Nacional de Cuyo', SECRETARIO],
    cuerpo: `Elevo a su consideración y para ser presentado ante el Consejo Directivo para su aprobación, el ${quienes} de Trabajo Final de Maestría propuestos por ${t.tratamiento || 'la maestranda'} ${nombreNatural(t.estudiante_nombre) || '…'}. Corresponde a la cohorte ${t.cohorte || '…'} de la ${t.carrera || '…'}.`,
    bloque: bloqueEstudiante(t),
    firma: [t.coordinador || '', `${t.coordinador_cargo || 'Coordinador'} ${t.codigo || ''}`.trim(), 'FCE-UNCUYO'],
  };
}

// Textos del acta para uno o varios estudiantes
export function textoActaProyecto(t, estudiantes) {
  const n = estudiantes.length;
  const dirs = estudiantes.map((e) => e.director_cargo || 'Director');
  const cos = estudiantes.filter((e) => e.codirector).map((e) => coCargo(e.codirector_cargo));
  const grupo = (l, plural) => (l.length > 1 ? plural : l[0]);
  const personas = [grupo(dirs, 'Directores'), cos.length ? grupo(cos, 'Co-Directores') : null].filter(Boolean);
  const varias = dirs.length + cos.length > 1;
  const sus = `${varias ? 'sus' : 'su'} ${personas.join(' y ')}`;
  return {
    fecha: `Mendoza, ${fechaLarga(t.fecha_acta) || '……………………'}`,
    p1: `En la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo, siendo las ${t.hora_inicio || '…'} horas se reúnen los miembros del Comité Académico abajo firmantes, a los fines de considerar ${n > 1 ? 'los siguientes proyectos' : 'el siguiente proyecto'} de Trabajo Final de Maestría y ${sus} ${varias ? 'propuestos' : `propuesto${dirs[0] === 'Directora' ? 'a' : ''}`} por ${n > 1 ? 'los maestrandos que se detallan' : `${estudiantes[0].tratamiento || 'la maestranda'} que se detalla`} a continuación:`,
    bloques: estudiantes.map((e) => bloqueEstudiante(e, { conCohorte: true, nombreNegrita: true })),
    p2: `Los miembros del Comité Académico de ${t.codigo || '…'} analizaron ${n > 1 ? 'los proyectos' : 'el proyecto'} de Trabajo Final de Maestría, así como el antecedente ${varias ? `de los ${personas.join(' y ')}` : `${dirs[0] === 'Directora' ? 'de la' : 'del'} ${personas[0]}`}, tomando la decisión de aceptar el Proyecto y Director propuesto a los efectos de ${n > 1 ? 'elevarlos' : 'elevarlo'} al Consejo Directivo para su aprobación.`,
    fin: `Siendo las ${t.hora_fin || '…'} horas se da por finalizada la reunión.`,
    comite: String(t.comite_academico ?? '').split('\n').map((x) => x.trim()).filter(Boolean),
  };
}

// ---------- Nota en Word ----------
export async function armarNotaProyectoDocx(t) {
  const n = textoNotaProyecto(t);
  const cuerpo = [
    par(run(n.lugarFecha), { alinear: 'right', despues: 120 }),
    ...n.destinatario.map((l) => par(run(l), { despues: 0 })),
    par(run('S__________________/__________________D'), { despues: 360 }),
    par(run(n.cuerpo), { alinear: 'both', despues: 360 }),
    ...n.bloque.map((r) => par(r.map((x) => run(x.t, { b: x.b })), { alinear: 'both', despues: 0 })),
    par(run(''), { despues: 1600 }),
    ...n.firma.map((l) => par(run(l), { alinear: 'center', despues: 0, sangria: 4500 })),
  ].join('');
  return docxDesdeCuerpo(cuerpo, { fuente: 'Arial', pie: PIE });
}

// ---------- Acta en PDF ----------
// Escribe renglones con partes en negrita, partiendo las líneas por palabra
function renglonRico(pag, partes, x, y, ancho, fuentes, tam, il) {
  // Palabras con su fuente; se arman los renglones y cada tramo de la misma fuente se escribe entero
  const palabras = [];
  for (const p of partes) {
    const f = p.b ? fuentes.negrita : fuentes.normal;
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

export async function agregarActaProyecto(pdf, t, estudiantes) {
  const { StandardFonts } = window.PDFLib;
  const fuentes = { normal: await pdf.embedFont(StandardFonts.TimesRoman), negrita: await pdf.embedFont(StandardFonts.TimesRomanBold) };
  const logo = await pdf.embedJpg(await (await fetch(LOGO)).arrayBuffer());
  const a = textoActaProyecto(t, estudiantes);
  const X = 60, ANCHO = 475, TAM = 12, IL = 20, ALTO = 841.89;
  let pag, y;
  const nuevaHoja = () => {
    pag = pdf.addPage([595.28, ALTO]);
    const lw = 250, lh = lw * logo.height / logo.width;
    pag.drawImage(logo, { x: 20, y: ALTO - 25 - lh, width: lw, height: lh });
    y = ALTO - 25 - lh - 40;
  };
  const lugar = (alto) => { if (y - alto < 60) nuevaHoja(); };
  nuevaHoja();
  const tit = 'Acta comité académico';
  pag.drawText(tit, { x: (595.28 - fuentes.negrita.widthOfTextAtSize(tit, TAM)) / 2, y, size: TAM, font: fuentes.negrita });
  y -= 1.5 * IL;
  const f = seguro(a.fecha);
  pag.drawText(f, { x: X + ANCHO - fuentes.normal.widthOfTextAtSize(f, TAM), y, size: TAM, font: fuentes.normal });
  y -= 2 * IL;
  y = justificado(pag, fuentes.normal, partir(fuentes.normal, a.p1, TAM, ANCHO), X, y, TAM, ANCHO, IL) - IL;
  for (const b of a.bloques) {
    lugar(IL * 6);
    y -= IL * 0.6;
    for (const r of b) y = renglonRico(pag, r, X, y, ANCHO, fuentes, TAM, IL);
  }
  y -= IL * 0.6;
  lugar(IL * 7);
  y = justificado(pag, fuentes.normal, partir(fuentes.normal, a.p2, TAM, ANCHO), X, y, TAM, ANCHO, IL) - 6;
  pag.drawText(seguro(a.fin), { x: X, y, size: TAM, font: fuentes.normal });
  y -= IL * 3;
  lugar(IL * 2 * Math.ceil(a.comite.length / 3));
  for (let i = 0; i < a.comite.length; i += 3) {
    const g = a.comite.slice(i, i + 3);
    const col = ANCHO / 3;
    g.forEach((nom, k) => {
      const s = seguro(nom); const tam = fuentes.normal.widthOfTextAtSize(s, 11) > col - 6 ? 9.5 : 11;
      pag.drawText(s, { x: X + col * k, y, size: tam, font: fuentes.normal });
    });
    y -= IL * 1.5;
  }
}

export async function armarActaProyectoPdf(t, estudiantes) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle('Acta comité académico · Proyecto de Trabajo Final');
  await agregarActaProyecto(pdf, t, estudiantes);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export async function armarExpedienteProyecto(t, estudiantes, archivos, alAvanzar = () => {}) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.nombre_archivo || 'Aprobación de proyecto y director');
  for (const d of DOCUMENTOS_PROYECTO) {
    alAvanzar(d.titulo);
    if (d.generado) { await agregarActaProyecto(pdf, t, estudiantes); continue; }
    for (const f of archivos[d.clave] ?? []) await agregarArchivo(pdf, f);
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export function faltantesProyecto(t, cantidades) {
  const falta = [];
  [['carrera', t.programa_id], ['estudiante', t.estudiante_nombre], ['DNI', t.estudiante_dni], ['cohorte', t.cohorte],
    ['título del trabajo', t.titulo_tf], ['director/a', t.director], ['DNI del director/a', t.director_dni],
    ['fecha de la nota', t.fecha_nota], ['fecha del acta', t.fecha_acta], ['horario del acta', t.hora_inicio && t.hora_fin],
    ['Comité Académico', t.comite_academico], ['quien firma la nota', t.coordinador]].forEach(([k, v]) => { if (!v) falta.push(k); });
  if (t.codirector && !t.codirector_dni) falta.push('DNI del co-director/a');
  for (const d of DOCUMENTOS_PROYECTO) {
    if (d.generado) continue;
    if (d.clave === 'cv_codirector' && !t.codirector) continue;
    if (!(cantidades[d.clave] > 0)) falta.push(d.titulo.split(' · ')[0].replace(' (firmada)', '').toLowerCase());
  }
  return falta;
}

export function nombreArchivoProyecto(nombre) {
  const apellido = String(nombre ?? '').split(',')[0].trim().split(/\s+/)[0] ?? '';
  return `TF Proyecto ${apellido.toUpperCase()}`.trim();
}
