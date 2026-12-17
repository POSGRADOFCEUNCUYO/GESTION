// Solicitudes de readmisión recibidas en línea (preinscripción) → trámite de readmisión.
// Arma un BORRADOR en Trámites → Readmisión con los datos y copia los documentos que subió el estudiante.
import { sb } from './comun.js?v=202612171418';
import { nombreArchivoReadmision } from './tf_readmision_docs.js?v=202612171418';

// Documentos de la solicitud en línea que tienen su lugar en el trámite (misma clave)
const DOCS = ['nota_estudiante', 'arancel', 'dni', 'diploma'];
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const digitos = (s) => String(s ?? '').replace(/\D/g, '');
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').slice(-80);

// Solicitudes de readmisión pendientes que todavía no se pasaron a trámite
export async function solicitudesSinTramite() {
  const { data, error } = await sb.from('preinscripciones')
    .select('id, programa_id, apellido, nombre, tipo_documento, nro_documento, email, telefono, cohorte_cursada, archivos, faltantes, completada_en, creado_en')
    .eq('tipo', 'readmision').eq('revision', 'pendiente').is('tramite_readmision_id', null)
    .order('creado_en', { ascending: false });
  if (error) throw error;
  return data;
}

// Crea el borrador del trámite y devuelve su id. Si algo falla, deshace lo hecho.
export async function pasarATramite(preinscId) {
  const { data: p, error: e0 } = await sb.from('preinscripciones').select('*').eq('id', preinscId).single();
  if (e0) throw e0;
  if (p.tipo !== 'readmision') throw new Error('Solo las solicitudes de readmisión se pasan a trámite.');
  if (p.tramite_readmision_id) return p.tramite_readmision_id;

  const { data: prog } = await sb.from('programas').select('comite_academico, coordinador, coordinador_cargo').eq('id', p.programa_id).single();
  // ¿El estudiante ya está en el sistema? (por número de documento)
  let estudianteId = null;
  const dni = digitos(p.nro_documento);
  if (dni) {
    const { data: est } = await sb.from('estudiantes').select('id, nro_documento').ilike('nro_documento', `%${dni.slice(-6)}%`);
    estudianteId = (est ?? []).find((e) => digitos(e.nro_documento) === dni)?.id ?? null;
  }
  const nombre = [String(p.apellido ?? '').trim().toUpperCase(), String(p.nombre ?? '').trim()].filter(Boolean).join(', ');

  const { data: t, error: e1 } = await sb.from('tramites_readmision').insert({
    estado: 'borrador', programa_id: p.programa_id, estudiante_id: estudianteId,
    estudiante_nombre: nombre || null, estudiante_dni: dni || null, cohorte: p.cohorte_cursada || null,
    comite_academico: prog?.comite_academico ?? null, coordinador: prog?.coordinador ?? null, coordinador_cargo: prog?.coordinador_cargo ?? null,
    nombre_archivo: nombreArchivoReadmision(nombre),
    fecha_nota: hoyISO(),   // igual que un trámite nuevo: la nota al Secretario se fecha hoy (se puede cambiar)
    observaciones: `Solicitud recibida en línea el ${new Date(p.creado_en).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}.`
      + (p.email ? ` Correo: ${p.email}.` : '') + (p.telefono ? ` Teléfono: ${p.telefono}.` : ''),
  }).select('id').single();
  if (e1) throw e1;

  const subidas = [];
  try {
    const archivos = {};
    for (const clave of DOCS) {
      archivos[clave] = [];
      for (const a of p.archivos?.[clave] ?? []) {
        const { data: blob, error } = await sb.storage.from('preinscripciones').download(a.ruta);
        if (error) throw new Error(`No se pudo leer “${a.nombre}”: ${error.message}`);
        const ruta = `readmision-${t.id}/${clave}/${Date.now()}-${nombreSeguro(a.nombre || 'archivo')}`;
        const tipo = a.tipo || blob.type || 'application/pdf';
        const { error: e2 } = await sb.storage.from('tramites').upload(ruta, blob, { contentType: tipo });
        if (e2) throw new Error(`No se pudo copiar “${a.nombre}”: ${e2.message}`);
        subidas.push(ruta);
        archivos[clave].push({ nombre: a.nombre, tipo, ruta, banco: null });
      }
    }
    const { error: e3 } = await sb.from('tramites_readmision').update({ archivos }).eq('id', t.id);
    if (e3) throw e3;
    const { error: e4 } = await sb.from('preinscripciones').update({ tramite_readmision_id: t.id }).eq('id', p.id);
    if (e4) throw e4;
  } catch (err) {
    if (subidas.length) await sb.storage.from('tramites').remove(subidas);
    await sb.from('tramites_readmision').delete().eq('id', t.id);
    throw err;
  }
  return t.id;
}
