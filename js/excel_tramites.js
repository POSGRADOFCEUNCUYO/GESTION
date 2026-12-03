// =====================================================================
// Descarga en Excel del detalle de los trámites (lo que se ve en el listado).
// columnas: [[título, (fila) => valor, ancho?], …]
// =====================================================================
import { xlsx } from './importar.js?v=202612030054';

// aaaa-mm-dd o fecha/hora → dd/mm/aaaa
export function fechaExcel(v) {
  if (!v) return '';
  const s = String(v).slice(0, 10);
  const [a, m, d] = s.split('-');
  return d && m && a ? `${d}/${m}/${a}` : s;
}

export async function descargarExcel({ hoja, archivo, columnas, filas }) {
  const X = await xlsx();
  const datos = [columnas.map(([t]) => t), ...filas.map((f) => columnas.map(([, fn]) => {
    const v = fn(f);
    return v == null ? '' : v;
  }))];
  const ws = X.utils.aoa_to_sheet(datos);
  ws['!cols'] = columnas.map(([t, , ancho]) => ({ wch: ancho ?? Math.max(12, Math.min(40, t.length + 4)) }));
  ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: datos.length - 1, c: columnas.length - 1 } }) };
  const libro = X.utils.book_new();
  X.utils.book_append_sheet(libro, ws, hoja.slice(0, 31));
  const hoy = new Date().toISOString().slice(0, 10).split('-').reverse().join('-');
  X.writeFile(libro, `${archivo}_${hoy}.xlsx`);
}
