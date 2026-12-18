// Resoluciones de mérito equivalente: se guardan en el banco (tabla cvs_jurado, tipo 'merito')
// con el DNI de la persona y se proponen solas en cualquier trámite futuro donde aparezca.
import { sb, esc } from './comun.js?v=202612181531';

const CARPETA = 'tramites';
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
const fechaCorta = (ts) => (ts ? new Date(ts).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

/**
 * personas(): [{ quien, nombre, titulo, dni, merito, celda }]  (celda = id del elemento donde va el control)
 * archivos.merito: [{ nombre, tipo, file?, ruta?, banco?, persona }]
 */
export function crearBancoMerito({ archivos, personas, alCambiar, rutasABorrar, programaId, tramiteCampo, tramiteId }) {
  let banco = new Map();   // dni → resolución guardada más nueva

  const de = (quien) => archivos.merito.find((a) => a.persona === quien);
  function quitar(quien) {
    const k = archivos.merito.findIndex((a) => a.persona === quien);
    if (k < 0) return;
    const [a] = archivos.merito.splice(k, 1);
    if (a.ruta && !a.banco) rutasABorrar.push(a.ruta);
  }
  function poner(quien, item) { quitar(quien); archivos.merito.push({ ...item, persona: quien }); alCambiar(); }

  function dibujar() {
    for (const p of personas()) {
      const el = document.getElementById(p.celda);
      if (!el) continue;
      if (!p.merito) { el.innerHTML = ''; continue; }
      const actual = de(p.quien);
      if (actual) {
        el.innerHTML = `<span class="cv-ok" title="${esc(actual.nombre)}">✓ Resolución ${esc(actual.banco ? 'guardada' : actual.ruta ? 'guardada' : 'subida')}</span>
          <button type="button" class="btn-link peligro" data-merquitar="${p.quien}">Quitar</button>`;
        continue;
      }
      const b = p.dni && banco.get(p.dni);
      el.innerHTML = `${b ? `<button type="button" class="btn-link" data-merbanco="${p.quien}" title="${esc(b.archivo_nombre ?? '')}">Usar la resolución guardada (${esc(fechaCorta(b.creado_en))})</button><br>` : ''}
        <label class="btn-link cv-subir">Subir resolución<input type="file" accept=".pdf,image/*" data-mersubir="${p.quien}" hidden></label>`;
    }
  }

  async function sugerir() {
    // Si se desmarcó el mérito de alguien, su resolución sale del trámite
    let quitada = false;
    for (const p of personas()) if (!p.merito && de(p.quien)) { quitar(p.quien); quitada = true; }
    if (quitada) alCambiar();
    const dnis = [...new Set(personas().filter((p) => p.merito && p.dni).map((p) => p.dni))];
    banco = new Map();
    if (dnis.length) {
      const { data } = await sb.from('cvs_jurado').select('id, persona, dni, archivo_ruta, archivo_nombre, archivo_tipo, creado_en')
        .eq('tipo', 'merito').in('dni', dnis).order('creado_en', { ascending: false });
      for (const c of data ?? []) if (!banco.has(c.dni)) banco.set(c.dni, c);
      // Si la persona tiene mérito marcado y hay una resolución guardada, se agrega sola
      let cambio = false;
      for (const p of personas()) {
        const c = p.merito && p.dni && banco.get(p.dni);
        if (c && !de(p.quien)) { archivos.merito.push({ nombre: c.archivo_nombre || 'Resolución de mérito equivalente', tipo: c.archivo_tipo, ruta: c.archivo_ruta, banco: c.id, persona: p.quien }); cambio = true; }
      }
      if (cambio) { alCambiar(); return; }
    }
    dibujar();
  }

  document.addEventListener('click', (ev) => {
    const q = ev.target.closest('[data-merquitar]'); const b = ev.target.closest('[data-merbanco]');
    if (q) { quitar(q.dataset.merquitar); alCambiar(); }
    if (b) {
      const p = personas().find((x) => x.quien === b.dataset.merbanco);
      const c = p && banco.get(p.dni);
      if (c) poner(p.quien, { nombre: c.archivo_nombre || 'Resolución de mérito equivalente', tipo: c.archivo_tipo, ruta: c.archivo_ruta, banco: c.id });
    }
  });
  document.addEventListener('change', (ev) => {
    const inp = ev.target.closest('[data-mersubir]'); if (!inp?.files.length) return;
    const f = inp.files[0];
    poner(inp.dataset.mersubir, { nombre: f.name, tipo: f.type, file: f });
  });

  // Al guardar el trámite: las resoluciones nuevas de una persona con DNI quedan en el banco
  async function guardarEnBanco() {
    for (const a of archivos.merito) {
      if (a.banco || !a.persona) continue;
      const p = personas().find((x) => x.quien === a.persona);
      if (!p?.dni) continue;
      if (!a.ruta) {
        const ruta = `cvs/${p.dni}/${Date.now()}-merito-${nombreSeguro(a.nombre || 'resolucion')}`;
        const { error } = await sb.storage.from(CARPETA).upload(ruta, a.file, { contentType: a.tipo || 'application/octet-stream' });
        if (error) throw new Error(`No se pudo guardar la resolución “${a.nombre}”: ${error.message}`);
        a.ruta = ruta;
      }
      const { data, error } = await sb.from('cvs_jurado').insert({
        tipo: 'merito', persona: p.nombre || a.nombre.replace(/\.[^.]+$/, ''), titulo: p.titulo || null, dni: p.dni,
        archivo_ruta: a.ruta, archivo_nombre: a.nombre, archivo_tipo: a.tipo || null, [tramiteCampo]: tramiteId(), programa_id: programaId(),
      }).select('id').single();
      if (error) throw new Error(`No se pudo guardar la resolución “${a.nombre}” en el banco: ${error.message}`);
      a.banco = data.id;
    }
  }

  return { sugerir, dibujar, guardarEnBanco };
}
