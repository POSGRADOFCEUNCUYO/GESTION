// =====================================================================
// Importar estudiantes desde Excel y descargar los modelos
// Usa SheetJS (se carga solo cuando hace falta). El archivo se lee en el
// navegador: no se sube a ningún servidor, solo se guardan los datos en la base.
// =====================================================================
import { sb, esc, numero } from './comun.js?v=202612171509';

const URL_XLSX = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
let cargaXlsx = null;
export function xlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  cargaXlsx ??= new Promise((ok, mal) => {
    const s = document.createElement('script');
    s.src = URL_XLSX;
    s.onload = () => ok(window.XLSX);
    s.onerror = () => mal(new Error('No se pudo cargar la biblioteca de Excel. Revisá tu conexión.'));
    document.head.appendChild(s);
  });
  return cargaXlsx;
}

// Columnas de datos del estudiante: [encabezado, campo]
const COLUMNAS = [
  ['Apellido *', 'apellido'],
  ['Nombre', 'nombre'],
  ['Tipo de documento (DNI / Pasaporte / Otro)', 'tipo_documento'],
  ['Número de documento', 'nro_documento'],
  ['Fecha de nacimiento (dd/mm/aaaa)', 'fecha_nacimiento'],
  ['Nacionalidad', 'nacionalidad'],
  ['Correo electrónico', 'email'],
  ['Teléfono', 'telefono'],
  ['Domicilio', 'domicilio'],
  ['Título de grado', 'titulo_grado'],
  ['Universidad de egreso', 'universidad_egreso'],
  ['Año de egreso', 'anio_egreso'],
  ['País del título', 'pais_titulo'],
  ['Legajo', 'legajo'],
  ['Fecha de inscripción * (dd/mm/aaaa)', 'fecha_inscripcion'],
  ['Se inscribe a (Carrera / Micromaestrías)', 'alcance'],
  ['Observaciones', 'observaciones'],
];
const PREFIJO_FECHA = 'Fecha examen · ';

const quitarTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const soloAlfanum = (s) => String(s ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();

// ---------- Modelos ----------
export async function descargarModelo({ conNotas, cohorte, obligaciones }) {
  const X = await xlsx();
  const calificables = obligaciones.filter((o) => o.es_calificable);
  const enc = COLUMNAS.map((c) => c[0]);
  if (conNotas) {
    for (const o of calificables) enc.push(`${o.codigo} · ${o.nombre}`);
    for (const o of calificables) enc.push(`${PREFIJO_FECHA}${o.codigo}`);
  }
  const hoja = X.utils.aoa_to_sheet([enc]);
  hoja['!cols'] = enc.map((h) => ({ wch: Math.min(Math.max(h.length, 12), 40) }));

  const instr = [
    ['Cómo completar este modelo'],
    [''],
    ['• Una fila por estudiante. No cambies los encabezados de la hoja "Estudiantes".'],
    ['• Obligatorios: Apellido y Fecha de inscripción. El resto se puede dejar vacío y completar después.'],
    ['• Fechas en formato dd/mm/aaaa (por ejemplo 05/04/2026).'],
    ['• Si el número de documento ya existe en el sistema, se inscribe a esa misma persona (no se duplica).'],
    ['• "Se inscribe a": Carrera (por defecto) o Micromaestrías.'],
    [''],
    ...(conNotas ? [
      ['Calificaciones (una columna por asignatura u obligación):'],
      ['• De 6 a 10 → Aprobado. De 0 a 5 → No aprobado. Se puede escribir "8" o "8 (ocho)".'],
      ['• También valen las palabras Aprobado, Desaprobado y Ausente.'],
      ['• Celda VACÍA = sin nota (no es desaprobado).'],
      ['• Cualquier otra palabra se guarda en el historial, pero NO cuenta como nota.'],
      ['• Las columnas "Fecha examen · ..." son opcionales.'],
      ['• Para cargar recuperatorios, usá la grilla de la cohorte: esta planilla carga el intento regular.'],
    ] : []),
    [''],
    [`Cohorte: ${cohorte.nombre} · ${cohorte.plan_nombre}`],
    ['Protección de datos (Ley 25.326): no compartas esta planilla completa por medios inseguros.'],
  ];
  const hojaInstr = X.utils.aoa_to_sheet(instr);
  hojaInstr['!cols'] = [{ wch: 110 }];

  const libro = X.utils.book_new();
  X.utils.book_append_sheet(libro, hoja, 'Estudiantes');
  X.utils.book_append_sheet(libro, hojaInstr, 'Instrucciones');
  const nombre = `Modelo_${conNotas ? 'estudiantes_con_notas' : 'estudiantes'}_${cohorte.nombre.replace(/\W+/g, '_')}.xlsx`;
  X.writeFile(libro, nombre);
}

// ---------- Lectura y validación ----------
function aFecha(v) {
  if (v == null || v === '') return { ok: true, valor: null };
  if (v instanceof Date && !isNaN(v)) {
    const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000);
    return { ok: true, valor: d.toISOString().slice(0, 10) };
  }
  const m = String(v).trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (m) {
    let [, d, mes, a] = m;
    if (a.length === 2) a = `20${a}`;
    const iso = `${a}-${mes.padStart(2, '0')}-${d.padStart(2, '0')}`;
    const prueba = new Date(`${iso}T00:00:00`);
    if (!isNaN(prueba) && prueba.getDate() === Number(d)) return { ok: true, valor: iso };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v).trim())) return { ok: true, valor: String(v).trim() };
  return { ok: false, valor: null };
}

function texto(v) {
  if (v == null) return null;
  if (typeof v === 'number') return String(v);
  const s = String(v).trim();
  return s === '' ? null : s;
}

export async function leerArchivo(archivo, { obligaciones }) {
  const X = await xlsx();
  const libro = X.read(await archivo.arrayBuffer(), { cellDates: true });
  const nombreHoja = libro.SheetNames.find((n) => quitarTildes(n) === 'estudiantes') ?? libro.SheetNames[0];
  const filas = X.utils.sheet_to_json(libro.Sheets[nombreHoja], { header: 1, raw: true, defval: null });
  if (filas.length < 2) throw new Error('La planilla no tiene filas con estudiantes.');

  const enc = filas[0].map((h) => String(h ?? '').trim());
  const idx = {};
  COLUMNAS.forEach(([h, campo]) => {
    const base = quitarTildes(h.split(' (')[0].replace(' *', ''));
    const i = enc.findIndex((e) => quitarTildes(e.split(' (')[0].replace(' *', '')) === base);
    if (i >= 0) idx[campo] = i;
  });
  if (idx.apellido == null) throw new Error('No encontré la columna "Apellido". Usá el modelo descargable.');

  // Columnas de notas: "CÓDIGO · nombre" y "Fecha examen · CÓDIGO"
  const porCodigo = new Map(obligaciones.filter((o) => o.es_calificable).map((o) => [o.codigo.toUpperCase(), o]));
  const colNotas = [];
  const colFechas = new Map();
  enc.forEach((e, i) => {
    if (quitarTildes(e).startsWith(quitarTildes(PREFIJO_FECHA))) {
      const cod = e.slice(PREFIJO_FECHA.length).trim().toUpperCase();
      if (porCodigo.has(cod)) colFechas.set(cod, i);
      return;
    }
    const cod = e.split('·')[0].trim().toUpperCase();
    if (e.includes('·') && porCodigo.has(cod)) colNotas.push({ i, obligacion: porCodigo.get(cod) });
  });

  const registros = [];
  filas.slice(1).forEach((f, n) => {
    if (!f || f.every((c) => c == null || String(c).trim() === '')) return;
    const r = { fila: n + 2, errores: [], avisos: [], datos: {}, notas: [] };
    for (const [campo, i] of Object.entries(idx)) r.datos[campo] = f[i];

    const d = r.datos;
    d.apellido = texto(d.apellido);
    if (!d.apellido) r.errores.push('Falta el apellido');
    d.nombre = texto(d.nombre);
    for (const c of ['nacionalidad', 'email', 'telefono', 'domicilio', 'titulo_grado', 'universidad_egreso', 'pais_titulo', 'legajo', 'observaciones', 'nro_documento']) d[c] = texto(d[c]);

    const td = quitarTildes(d.tipo_documento);
    d.tipo_documento = d.nro_documento ? (td.startsWith('pas') ? 'Pasaporte' : td.startsWith('otr') ? 'Otro' : 'DNI') : null;

    const fn = aFecha(d.fecha_nacimiento);
    if (!fn.ok) r.errores.push('Fecha de nacimiento inválida (usá dd/mm/aaaa)');
    d.fecha_nacimiento = fn.valor;

    const fi = aFecha(d.fecha_inscripcion);
    if (!fi.ok || !fi.valor) r.errores.push('Falta o es inválida la fecha de inscripción');
    d.fecha_inscripcion = fi.valor;

    const anio = texto(d.anio_egreso);
    d.anio_egreso = anio ? Number(anio) : null;
    if (anio && !(d.anio_egreso >= 1900 && d.anio_egreso <= 2100)) { r.avisos.push('Año de egreso ignorado (no es un año válido)'); d.anio_egreso = null; }

    d.alcance = quitarTildes(d.alcance).startsWith('micro') ? 'micromaestrias' : 'carrera';

    for (const { i, obligacion } of colNotas) {
      const cal = texto(f[i]);
      if (!cal) continue;           // celda vacía = sin nota: no se carga nada
      const fe = colFechas.has(obligacion.codigo.toUpperCase()) ? aFecha(f[colFechas.get(obligacion.codigo.toUpperCase())]) : { ok: true, valor: null };
      if (!fe.ok) r.avisos.push(`Fecha de examen inválida en ${obligacion.codigo} (se carga sin fecha)`);
      r.notas.push({ obligacion, calificacion: cal, fecha: fe.ok ? fe.valor : null });
    }
    registros.push(r);
  });

  // Documentos repetidos dentro del archivo
  const vistos = new Map();
  for (const r of registros) {
    const k = r.datos.nro_documento ? `${r.datos.tipo_documento}:${soloAlfanum(r.datos.nro_documento)}` : null;
    if (!k) continue;
    if (vistos.has(k)) r.errores.push(`Documento repetido (igual que la fila ${vistos.get(k)})`);
    else vistos.set(k, r.fila);
  }
  return registros;
}

// Cruza con la base: ¿la persona ya existe? ¿ya está inscripta en el programa?
export async function cruzarConBase(registros, { programaId }) {
  const { data: existentes, error } = await sb.from('estudiantes')
    .select('id, apellido, nombre, tipo_documento, nro_documento').not('nro_documento', 'is', null);
  if (error) throw error;
  const porDoc = new Map(existentes.map((e) => [`${e.tipo_documento}:${soloAlfanum(e.nro_documento)}`, e]));

  const [{ data: vigentes, error: e2 }, { data: cohs, error: e3 }] = await Promise.all([
    sb.from('inscripciones').select('estudiante_id, cohorte_id').eq('programa_id', programaId).eq('es_vigente', true),
    sb.from('cohortes').select('id, nombre').eq('programa_id', programaId),
  ]);
  if (e2 || e3) throw e2 ?? e3;
  const nombreCoh = new Map(cohs.map((c) => [c.id, c.nombre]));
  const vigentePor = new Map(vigentes.map((v) => [v.estudiante_id, nombreCoh.get(v.cohorte_id)]));

  // Documentos que no aparecen: pueden ser de estudiantes de otra carrera que este usuario no ve.
  const faltan = registros.filter((r) => r.datos.nro_documento && !porDoc.has(`${r.datos.tipo_documento}:${soloAlfanum(r.datos.nro_documento)}`));
  const otros = await Promise.all(faltan.map((r) => sb.rpc('estudiante_id_por_documento', { p_documento: r.datos.nro_documento }).then(({ data }) => data)));
  faltan.forEach((r, i) => { if (otros[i]) r.existenteOtraCarrera = otros[i]; });

  for (const r of registros) {
    const d = r.datos;
    if (r.existenteOtraCarrera) {
      r.existente = { id: r.existenteOtraCarrera };
      if (vigentePor.has(r.existenteOtraCarrera)) r.errores.push(`Ya tiene una inscripción vigente en este programa (${vigentePor.get(r.existenteOtraCarrera)}). Si corresponde, usá Readmisión.`);
      else r.avisos.push('Ya existe en el sistema (inscripto en otra carrera): se inscribe a esa misma persona');
      continue;
    }
    const ex = d.nro_documento ? porDoc.get(`${d.tipo_documento}:${soloAlfanum(d.nro_documento)}`) : null;
    if (ex) {
      r.existente = ex;
      if (vigentePor.has(ex.id)) r.errores.push(`Ya tiene una inscripción vigente en este programa (${vigentePor.get(ex.id)}). Si corresponde, usá Readmisión.`);
      else r.avisos.push(`Ya existe en el sistema (${ex.apellido}, ${ex.nombre ?? ''}): se inscribe a esa persona`);
    }
  }
  return registros;
}

// ---------- Guardado ----------
export async function importar(registros, { cohorteId }, alProgresar = () => {}) {
  const resultado = { ok: 0, notas: 0, fallos: [] };
  const validos = registros.filter((r) => r.errores.length === 0);
  for (const [n, r] of validos.entries()) {
    alProgresar(n + 1, validos.length);
    try {
      const d = r.datos;
      let estudianteId = r.existente?.id;
      if (!estudianteId) {
        const { data, error } = await sb.from('estudiantes').insert({
          apellido: d.apellido, nombre: d.nombre, tipo_documento: d.tipo_documento, nro_documento: d.nro_documento,
          fecha_nacimiento: d.fecha_nacimiento, nacionalidad: d.nacionalidad, email: d.email, telefono: d.telefono,
          domicilio: d.domicilio, titulo_grado: d.titulo_grado, universidad_egreso: d.universidad_egreso,
          anio_egreso: d.anio_egreso, pais_titulo: d.pais_titulo, legajo: d.legajo, observaciones: d.observaciones,
        }).select('id').single();
        if (error) throw error;
        estudianteId = data.id;
      }
      const { data: ins, error: e2 } = await sb.from('inscripciones').insert({
        estudiante_id: estudianteId, cohorte_id: cohorteId, fecha_inscripcion: d.fecha_inscripcion, alcance: d.alcance,
      }).select('id').single();
      if (e2) throw e2;

      if (r.notas.length) {
        const { error: e3 } = await sb.from('intentos_examen').insert(r.notas.map((x) => ({
          estudiante_id: estudianteId, obligacion_id: x.obligacion.id, inscripcion_id: ins.id,
          tipo: 'regular', calificacion_texto: x.calificacion, fecha_examen: x.fecha,
        })));
        if (e3) throw e3;
        resultado.notas += r.notas.length;
      }
      resultado.ok += 1;
    } catch (e) {
      const msg = e.code === '23505' ? 'Documento o legajo ya registrado' : (e.message ?? String(e));
      resultado.fallos.push({ fila: r.fila, apellido: r.datos.apellido, error: msg });
    }
  }
  return resultado;
}

// ---------- Vista previa ----------
export function tablaPrevia(registros) {
  const ok = registros.filter((r) => !r.errores.length).length;
  const filas = registros.map((r) => `
    <tr class="${r.errores.length ? 'fila-error' : ''}">
      <td>${r.fila}</td>
      <td>${esc(r.datos.apellido ?? '')}${r.datos.nombre ? `, ${esc(r.datos.nombre)}` : ''}</td>
      <td>${esc(r.datos.nro_documento ?? '')}</td>
      <td>${numero(r.notas.length)}</td>
      <td>${r.errores.length ? `<span class="urgente">✗ ${r.errores.map(esc).join('<br>✗ ')}</span>`
        : r.existente ? '<span class="chip est-readmitido">Ya existe</span>' : '<span class="chip est-activo">Nuevo</span>'}
        ${r.avisos.length ? `<div class="ayuda">${r.avisos.map(esc).join('<br>')}</div>` : ''}</td>
    </tr>`).join('');
  return {
    validos: ok,
    html: `<div class="ayuda" style="margin-bottom:8px">${numero(registros.length)} fila(s) leída(s) · <strong>${numero(ok)}</strong> lista(s) para importar · ${numero(registros.length - ok)} con errores (se omiten)</div>
      <div class="tabla-previa"><table class="tabla-mini">
        <thead><tr><th>Fila</th><th>Estudiante</th><th>Documento</th><th>Notas</th><th>Resultado</th></tr></thead>
        <tbody>${filas}</tbody></table></div>`,
  };
}
