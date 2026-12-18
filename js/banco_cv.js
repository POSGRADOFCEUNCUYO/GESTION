// Banco de CV: busca el CV guardado de una persona por DNI y, si no hay DNI (o no aparece), por apellido y nombre.
import { sb } from './comun.js?v=202612181531';

let todos = null;
export async function cargarBancoCv() {
  if (todos) return todos;
  const { data } = await sb.from('cvs_jurado').select('id, persona, titulo, dni, archivo_ruta, archivo_nombre, archivo_tipo, creado_en')
    .eq('tipo', 'cv').order('creado_en', { ascending: false }).limit(5000);
  todos = data ?? [];
  return todos;
}
export function olvidarBancoCv() { todos = null; }

// Palabras del nombre, sin títulos ni tildes: "Mgter. Marcela Flavia ASENSIO" → {MARCELA, FLAVIA, ASENSIO}
const TITULOS = new Set(['MGTER', 'MG', 'MAG', 'MSC', 'DR', 'DRA', 'LIC', 'LICDA', 'CDOR', 'CDORA', 'CDRA', 'CR', 'CRA', 'ESP', 'ING', 'PROF', 'ARQ', 'ABOG', 'PHD', 'CPN', 'CP']);
function palabras(s) {
  return new Set(String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
    .split(/[^A-ZÑ]+/).filter((w) => w.length >= 3 && !TITULOS.has(w)));
}

/** Devuelve { c, porNombre } con el CV más nuevo de esa persona, o null. */
export function cvDe(lista, dni, nombre) {
  if (!lista?.length) return null;
  if (dni) {
    const c = lista.find((x) => x.dni === dni);
    if (c) return { c, porNombre: false };
  }
  const p = palabras(nombre);
  if (p.size < 2) return null;
  // Coinciden al menos dos palabras (apellido y nombre). Se busca aunque se haya escrito un DNI
  // (el CV puede haberse guardado sin DNI o con otro): se avisa con otroDni para que se verifique.
  const c = lista.find((x) => {
    const q = palabras(`${x.persona ?? ''}`);
    let comunes = 0;
    for (const w of q) if (p.has(w)) comunes++;
    return comunes >= 2;
  });
  return c ? { c, porNombre: true, otroDni: Boolean(dni && c.dni && c.dni !== dni) } : null;
}
