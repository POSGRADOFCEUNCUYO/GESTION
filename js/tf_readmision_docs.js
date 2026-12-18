// =====================================================================
// Trámite de readmisión
// - Nota del coordinador al Secretario de Posgrado en Word (.docx), para firmar.
// - Acta del Comité Académico en PDF (uno o varios estudiantes).
// - Expediente completo en un solo PDF, en el orden indicado por Posgrado.
// Textos tomados del trámite modelo (readmisión, MAGNAGRO, 2026).
// =====================================================================
import {
  SECRETARIO, fechaLarga, fechaCorta, dniConPuntos, nombreNatural, run, par, docxDesdeCuerpo, seguro, ACTA, prepararActa, agregarActaDesdeTexto,
} from './tf_docs.js?v=202612181408';
import { pdfLib, agregarArchivo } from './pdf_union.js?v=202612181408';

export const DOCUMENTOS_READMISION = [
  { clave: 'nota', titulo: 'Nota al Secretario de Posgrado (firmada)', ayuda: 'La nota que descargaste en Word, firmada (PDF o imagen).', varios: false },
  { clave: 'acta', titulo: 'Acta del Comité Académico', ayuda: 'La arma el sistema con los datos cargados.', generado: true },
  { clave: 'avales', titulo: 'Avales del acta', ayuda: 'Correos de los miembros del Comité con “Doy mi aval”. Podés subir varios.', varios: true },
  { clave: 'nota_estudiante', titulo: 'Nota del estudiante solicitando la readmisión', ayuda: 'Nota firmada por el/la estudiante.', varios: false },
  { clave: 'arancel', titulo: 'Arancel', ayuda: 'Comprobante de pago del arancel.', varios: false },
  { clave: 'dni', titulo: 'DNI del estudiante', ayuda: 'Frente y dorso (podés subir dos archivos).', varios: true },
  { clave: 'diploma', titulo: 'Diploma de grado', ayuda: 'Frente y dorso (podés subir dos archivos).', varios: true },
  { clave: 'certificado', titulo: 'Certificado de Guaraní', ayuda: 'Certificado o historia académica de Guaraní.', varios: false },
];

// Desde 2020 el N° de registro es el DNI
export function registroDe(t) {
  if (t.nro_registro) return t.nro_registro;
  const anio = Number(String(t.cohorte ?? '').match(/\d{4}/)?.[0]);
  return anio >= 2020 && t.estudiante_dni ? dniConPuntos(t.estudiante_dni) : '';
}
// "a la Maestría", "a la Especialización", "al Doctorado"; otros programas (cursos, micromaestrías): "al programa"
const aNivel = (t) => ({ maestria: 'a la Maestría', especializacion: 'a la Especialización', doctorado: 'al Doctorado' })[t.tipo] ?? 'al programa';

export function textoNotaReadmision(t) {
  return {
    lugarFecha: `Mendoza, ${fechaLarga(t.fecha_nota) || '……………………'}`,
    destinatario: ['Sr. Secretario de Postgrado, Investigación e Internacionalización', 'Facultad de Ciencias Económicas', 'Universidad Nacional de Cuyo', SECRETARIO],
    referencia: `Nota: Readmisión ${nombreNatural(t.estudiante_nombre) || '…'}`,
    saludo: 'De mi mayor consideración:',
    cuerpo: [`Me es grato dirigirme a Ud. con el fin de elevar a su consideración y para ser presentado al Decano para su aprobación el pedido de readmisión a la carrera de posgrado `, t.carrera || '…', '.'],
    bloque: [['Estudiante', nombreNatural(t.estudiante_nombre) || '…'], ['DNI', dniConPuntos(t.estudiante_dni) || '…'], ['Cohorte', t.cohorte || '…']],
    cierre: 'Sin otro particular y a la espera de resolución favorable hago propicia la oportunidad para saludarlo cordialmente.',
    firma: [t.coordinador || '', `${t.coordinador_cargo || 'Coordinador'} – ${t.codigo || ''}`, 'FCE-UNCUYO'],
  };
}

export function textoActaReadmision(t, estudiantes) {
  const n = estudiantes.length;
  const uno = estudiantes[0] ?? {};
  const fem = uno.tratamiento !== 'el estudiante';
  return {
    titulo: `Acta comité académico ${fechaCorta(t.fecha_acta) || '…'}`,
    p1: `En la Facultad de Ciencias Económicas de la Universidad Nacional de Cuyo, siendo las ${t.hora_inicio || '…'} horas se reúne con los miembros del Comité Académico a los fines de considerar la readmisión a la carrera de Posgrado ${t.carrera || '…'} ${n > 1 ? 'a los siguientes estudiantes' : fem ? 'a la siguiente estudiante' : 'al siguiente estudiante'}:`,
    bloques: estudiantes.map((e) => [['Estudiante', nombreNatural(e.estudiante_nombre) || '…'], ['Cohorte', e.cohorte || '…'], ['Registro', registroDe(e) || '…'], ['DNI', dniConPuntos(e.estudiante_dni) || '…']]),
    p2: `Los miembros del Comité Académico de ${t.codigo || '…'} analizaron los antecedentes de ${n > 1 ? 'los estudiantes' : fem ? 'la estudiante' : 'el estudiante'} tomando la decisión de aceptar la readmisión ${aNivel(t)} y elevar tal decisión a Decanato para su aprobación. Siendo las ${t.hora_fin || '…'} horas se da por finalizada la reunión acordando que cada miembro enviará su ratificación de la presente acta mediante correo electrónico.`,
    comite: String(t.comite_academico ?? '').split('\n').map((x) => x.trim()).filter(Boolean),
  };
}

// ---------- Nota en Word ----------
export async function armarNotaReadmisionDocx(t) {
  const n = textoNotaReadmision(t);
  const cuerpo = [
    par(run(n.lugarFecha), { alinear: 'right', despues: 360 }),
    ...n.destinatario.map((l) => par(run(l), { despues: 0 })),
    par(run('S                    /                    D'), { despues: 360 }),
    par(run(n.referencia), { alinear: 'right', despues: 0 }),
    par(run(n.saludo), { despues: 240 }),
    par([run(n.cuerpo[0]), run(n.cuerpo[1], { b: true }), run(n.cuerpo[2])], { alinear: 'both', despues: 240 }),
    ...n.bloque.map(([e, v]) => par([run(`${e}: `, { b: true }), run(v)], { sangria: 1100, despues: 0 })),
    par(run(''), { despues: 360 }),
    par(run(n.cierre), { alinear: 'both', despues: 1200 }),
    ...n.firma.map((l) => par(run(l), { alinear: 'center', despues: 0 })),
  ].join('');
  return docxDesdeCuerpo(cuerpo, { fuente: 'Times New Roman' });
}

// ---------- Acta en PDF ----------
// Texto del acta, listo para editar
export function textoEditableActaReadmision(t, estudiantes) {
  const a = textoActaReadmision(t, estudiantes);
  return [a.p1, ...a.bloques.map((b) => b.map(([e, v]) => `    **${e}:** ${v}`).join('\n')), a.p2].join('\n\n');
}

export async function agregarActaReadmision(pdf, t, estudiantes) {
  if (t.acta_texto?.trim()) return agregarActaDesdeTexto(pdf, t, t.acta_texto);
  const { f, encabezado, firmas, lugar, parrafo } = await prepararActa(pdf);
  const { X, TAM, IL } = ACTA;
  const a = textoActaReadmision(t, estudiantes);
  const h = encabezado(t.fecha_acta, t.acta_titulo);
  parrafo(h, a.p1); h.y -= IL;
  for (const b of a.bloques) {
    lugar(h, IL * 5);
    for (const [e, v] of b) {
      const et = seguro(`${e}: `);
      h.pag.drawText(et, { x: X + 22, y: h.y, size: TAM, font: f.negrita });
      h.pag.drawText(seguro(v), { x: X + 22 + f.negrita.widthOfTextAtSize(et, TAM), y: h.y, size: TAM, font: f.normal });
      h.y -= IL;
    }
    h.y -= IL * 0.7;
  }
  parrafo(h, a.p2);
  firmas(h, a.comite);
}

export async function armarActaReadmisionPdf(t, estudiantes) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${String(t.acta_titulo ?? '').trim() || 'Acta comité académico'} ${fechaCorta(t.fecha_acta)}`);
  await agregarActaReadmision(pdf, t, estudiantes);
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export async function armarExpedienteReadmision(t, estudiantes, archivos, alAvanzar = () => {}) {
  const { PDFDocument } = await pdfLib();
  const pdf = await PDFDocument.create();
  pdf.setTitle(t.nombre_archivo || 'Readmisión');
  for (const d of DOCUMENTOS_READMISION) {
    alAvanzar(d.titulo);
    if (d.generado) { await agregarActaReadmision(pdf, t, estudiantes); continue; }
    for (const f of archivos[d.clave] ?? []) await agregarArchivo(pdf, f);
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

export function faltantesReadmision(t, cantidades) {
  const falta = [];
  [['carrera', t.programa_id], ['estudiante', t.estudiante_nombre], ['DNI', t.estudiante_dni], ['cohorte', t.cohorte],
    ['N° de registro', registroDe(t)], ['fecha de la nota', t.fecha_nota], ['fecha del acta', t.fecha_acta],
    ['horario del acta', t.hora_inicio && t.hora_fin], ['Comité Académico', t.comite_academico], ['quien firma la nota', t.coordinador],
  ].forEach(([k, v]) => { if (!v) falta.push(k); });
  for (const d of DOCUMENTOS_READMISION) if (!d.generado && !(cantidades[d.clave] > 0)) falta.push(d.titulo.replace(' (firmada)', '').toLowerCase());
  return falta;
}

export function nombreArchivoReadmision(nombre) {
  const apellido = String(nombre ?? '').split(',')[0].trim().split(/\s+/)[0] ?? '';
  return `Readmisión ${apellido.toUpperCase()}`.trim();
}
