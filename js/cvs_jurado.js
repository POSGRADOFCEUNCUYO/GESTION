import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError } from './comun.js?v=202612181531';
import { dniConPuntos } from './tf_docs.js?v=202612181531';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'tramites';
let cvs = [];
const elegidos = new Set();

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; }
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);

// Antigüedad en años y meses desde que se guardó
function antiguedad(ts) {
  const d = new Date(ts), h = new Date();
  let meses = (h.getFullYear() - d.getFullYear()) * 12 + (h.getMonth() - d.getMonth());
  if (h.getDate() < d.getDate()) meses--;
  meses = Math.max(0, meses);
  const a = Math.floor(meses / 12), m = meses % 12;
  if (!a && !m) return 'menos de 1 mes';
  return [a && `${a} año${a > 1 ? 's' : ''}`, m && `${m} mes${m > 1 ? 'es' : ''}`].filter(Boolean).join(' y ');
}
const anios = (ts) => (Date.now() - new Date(ts).getTime()) / (365.25 * 24 * 3600 * 1000);

async function cargar() {
  const { data, error } = await sb.from('cvs_jurado')
    .select('*, tramite:tramites_jurado(id, estudiante_nombre), tramite_proyecto:tramites_proyecto(id, estudiante_nombre), programa:programas(codigo)')
    .order('persona').order('creado_en', { ascending: false });
  if (error) return mostrarError($('lista'), error);
  cvs = data;
  elegidos.clear();
  const viejos = data.filter((c) => anios(c.creado_en) >= 3).length;
  $('contadores').innerHTML = [['CV guardados', data.filter((c) => c.tipo !== 'merito').length], ['Resoluciones de mérito eq.', data.filter((c) => c.tipo === 'merito').length], ['Personas', new Set(data.map((c) => c.dni || c.persona)).size], ['Con más de 3 años', viejos]]
    .map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
}

function filtrados() {
  const q = sinTildes($('buscar').value.trim());
  const min = Number($('filtro').value) || 0;
  return cvs.filter((c) => anios(c.creado_en) >= min)
    .filter((c) => !q || sinTildes(`${c.persona} ${c.dni} ${c.titulo}`).includes(q));
}

function dibujar() {
  const filas = filtrados();
  $('btn-borrar-sel').disabled = !elegidos.size;
  $('btn-borrar-sel').textContent = elegidos.size ? `Eliminar seleccionados (${elegidos.size})` : 'Eliminar seleccionados';
  if (!cvs.length) { $('lista').innerHTML = '<div class="vacio">Todavía no hay CV guardados. Se guardan solos al finalizar un trámite de designación de jurado, o con “Agregar CV”.</div>'; return; }
  if (!filas.length) { $('lista').innerHTML = '<div class="vacio">Ningún CV coincide con la búsqueda.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th><input type="checkbox" id="todos" aria-label="Seleccionar todos" ${filas.every((c) => elegidos.has(c.id)) ? 'checked' : ''}></th>
      <th>Persona</th><th>DNI</th><th>Archivo</th><th>Guardado el</th><th>Antigüedad</th><th>Trámite</th><th></th></tr></thead>
    <tbody>${filas.map((c) => `<tr>
      <td><input type="checkbox" data-sel="${c.id}" ${elegidos.has(c.id) ? 'checked' : ''} aria-label="Seleccionar"></td>
      <td><strong>${esc([c.titulo, c.persona].filter(Boolean).join(' '))}</strong>${c.tipo === 'merito' ? '<div><span class="chip est-readmitido">Resolución de mérito equivalente</span></div>' : ''}</td>
      <td>${esc(dniConPuntos(c.dni) || '—')}</td>
      <td class="doc" style="word-break:break-all">${esc(c.archivo_nombre ?? '')}</td>
      <td>${fecha(c.creado_en.slice(0, 10))}</td>
      <td class="${anios(c.creado_en) >= 3 ? 'urgente' : ''}">${esc(antiguedad(c.creado_en))}</td>
      <td class="doc">${c.tramite ? `<a href="tramite_jurado.html?id=${c.tramite.id}">Jurado · ${esc(c.tramite.estudiante_nombre ?? `N.º ${c.tramite.id}`)}</a>` : c.tramite_proyecto ? `<a href="tramite_proyecto.html?id=${c.tramite_proyecto.id}">Proyecto · ${esc(c.tramite_proyecto.estudiante_nombre ?? `N.º ${c.tramite_proyecto.id}`)}</a>` : '—'}${c.programa ? ` · ${esc(c.programa.codigo)}` : ''}</td>
      <td style="white-space:nowrap">
        <button type="button" class="btn-link" data-bajar="${c.id}">Descargar</button>
        <button type="button" class="btn-link peligro" data-borrar="${c.id}" style="margin-left:10px">Eliminar</button>
      </td></tr>`).join('')}</tbody></table>`;
}

$('buscar').addEventListener('input', dibujar);
$('filtro').addEventListener('input', dibujar);

async function eliminar(lista) {
  const { error } = await sb.storage.from(CARPETA).remove(lista.map((c) => c.archivo_ruta));
  if (error) throw new Error(`No se pudieron borrar los archivos: ${error.message}`);
  const { error: e2 } = await sb.from('cvs_jurado').delete().in('id', lista.map((c) => c.id));
  if (e2) throw e2;
}

$('lista').addEventListener('change', (ev) => {
  if (ev.target.id === 'todos') { filtrados().forEach((c) => (ev.target.checked ? elegidos.add(c.id) : elegidos.delete(c.id))); dibujar(); return; }
  const s = ev.target.closest('[data-sel]'); if (!s) return;
  const id = Number(s.dataset.sel);
  s.checked ? elegidos.add(id) : elegidos.delete(id);
  dibujar();
});

$('lista').addEventListener('click', async (ev) => {
  const bBajar = ev.target.closest('[data-bajar]');
  const bBorrar = ev.target.closest('[data-borrar]');
  if (bBajar) {
    const c = cvs.find((x) => x.id === Number(bBajar.dataset.bajar));
    const { data: blob, error } = await sb.storage.from(CARPETA).download(c.archivo_ruta);
    if (error) return avisar(`No se pudo descargar el CV: ${error.message}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = c.archivo_nombre || `CV ${c.persona}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  if (bBorrar) {
    const c = cvs.find((x) => x.id === Number(bBorrar.dataset.borrar));
    if (!confirm(`¿Eliminar el CV de ${c.persona} guardado el ${fecha(c.creado_en.slice(0, 10))}?\nSe borra el archivo. No se puede deshacer.`)) return;
    try { await eliminar([c]); avisar('CV eliminado.', 'ok'); await cargar(); } catch (e) { avisar(e.message ?? String(e)); }
  }
});

$('btn-borrar-sel').addEventListener('click', async () => {
  const lista = cvs.filter((c) => elegidos.has(c.id));
  if (!lista.length) return;
  if (!confirm(`¿Eliminar ${lista.length} CV seleccionado(s)?\nSe borran los archivos. No se puede deshacer.`)) return;
  try { await eliminar(lista); avisar(`${lista.length} CV eliminado(s).`, 'ok'); await cargar(); } catch (e) { avisar(e.message ?? String(e)); }
});

// ---------- Agregar un CV a mano ----------
$('btn-subir').addEventListener('click', () => {
  let d = document.getElementById('dlg-cv');
  if (!d) { d = document.createElement('dialog'); d.id = 'dlg-cv'; d.className = 'dlg-ancho'; document.body.appendChild(d); }
  d.innerHTML = `<form method="dialog" novalidate>
    <h2>Agregar CV al banco</h2><div id="cv-error"></div>
    <div class="fila-3">
      <div><label for="cv-titulo">Título</label><input type="text" id="cv-titulo" maxlength="15" placeholder="Mgter."></div>
      <div><label for="cv-persona">Apellido, nombre *</label><input type="text" id="cv-persona" maxlength="120"></div>
      <div><label for="cv-dni">DNI</label><input type="text" id="cv-dni" maxlength="15"></div>
    </div>
    <label for="cv-archivo">Archivo (PDF o imagen) *</label><input type="file" id="cv-archivo" accept=".pdf,image/*">
    <div class="acciones"><button type="button" class="btn btn-secundario" data-cerrar>Cancelar</button><button type="submit" class="btn btn-primario">Guardar</button></div>
  </form>`;
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
  d.querySelector('form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const persona = $('cv-persona').value.trim(); const f = $('cv-archivo').files[0];
    const err = (t) => { $('cv-error').innerHTML = `<div class="aviso aviso-error">${esc(t)}</div>`; };
    if (!persona || !f) return err('Completá el nombre y elegí el archivo.');
    const dni = $('cv-dni').value.replace(/\D/g, '') || null;
    const ruta = `cvs/${dni || 'sin-dni'}/${Date.now()}-${nombreSeguro(f.name)}`;
    const { error } = await sb.storage.from(CARPETA).upload(ruta, f, { contentType: f.type || 'application/octet-stream' });
    if (error) return err(`No se pudo subir el archivo: ${error.message}`);
    const { error: e2 } = await sb.from('cvs_jurado').insert({ persona, titulo: $('cv-titulo').value.trim() || null, dni, archivo_ruta: ruta, archivo_nombre: f.name, archivo_tipo: f.type || null });
    if (e2) { await sb.storage.from(CARPETA).remove([ruta]); return err(e2.message); }
    d.close(); avisar('CV guardado en el banco.', 'ok'); await cargar();
  });
  d.showModal();
});

await cargar();
