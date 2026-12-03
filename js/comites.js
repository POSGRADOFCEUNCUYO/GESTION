import { sb, exigirSesion, prepararEncabezado, esc, TIPOS_PROGRAMA, mostrarError } from './comun.js?v=202612031357';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
let programas = [];
const lineas = (t) => String(t ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; }

async function cargar() {
  const { data, error } = await sb.from('programas').select('id, codigo, nombre, tipo, comite_academico, activo')
    .in('tipo', ['maestria', 'especializacion', 'doctorado']).order('nombre');
  if (error) return mostrarError($('lista'), error);
  programas = data;
  dibujar();
}

function dibujar() {
  if (!programas.length) { $('lista').innerHTML = '<div class="vacio">No hay carreras cargadas.</div>'; return; }
  $('lista').innerHTML = programas.map((p) => {
    const m = lineas(p.comite_academico);
    return `<section class="seccion comite" data-prog="${p.id}">
      <div class="seccion-titulo"><h2>${esc(p.nombre)}</h2><span class="tenue">${esc(TIPOS_PROGRAMA[p.tipo] ?? p.tipo)} · ${esc(p.codigo)} · ${m.length} miembro(s)</span></div>
      <ol class="lista-comite">
        ${m.map((n, i) => `<li data-i="${i}">
          <span class="miembro">${esc(n)}</span>
          <span class="acciones-miembro">
            ${i > 0 ? `<button type="button" class="btn-link" data-accion="subir" title="Subir en el orden">↑</button>` : ''}
            <button type="button" class="btn-link" data-accion="editar">Editar</button>
            <button type="button" class="btn-link peligro" data-accion="eliminar">Eliminar</button>
          </span></li>`).join('') || '<li class="tenue">Sin miembros cargados.</li>'}
      </ol>
      <form class="agregar-miembro" data-agregar="${p.id}">
        <input type="text" maxlength="150" placeholder="Agregar miembro: título, nombre y apellido (ej.: Mgter. Juan Pérez)" aria-label="Nuevo miembro del Comité de ${esc(p.codigo)}">
        <button type="submit" class="btn btn-secundario">Agregar</button>
      </form>
    </section>`;
  }).join('');
}

async function guardar(p, miembros, texto) {
  const { error } = await sb.from('programas').update({ comite_academico: miembros.length ? miembros.join('\n') : null }).eq('id', p.id);
  if (error) { avisar(error.message); return; }
  p.comite_academico = miembros.join('\n');
  dibujar();
  avisar(texto, 'ok');
}

$('lista').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-accion]'); if (!b) return;
  const p = programas.find((x) => x.id === Number(b.closest('[data-prog]').dataset.prog));
  const i = Number(b.closest('[data-i]').dataset.i);
  const m = lineas(p.comite_academico);
  if (b.dataset.accion === 'eliminar') {
    if (!confirm(`¿Quitar a ${m[i]} del Comité Académico de ${p.codigo}?`)) return;
    const [quitado] = m.splice(i, 1);
    await guardar(p, m, `${quitado} quitado del Comité de ${p.codigo}.`);
  } else if (b.dataset.accion === 'subir') {
    [m[i - 1], m[i]] = [m[i], m[i - 1]];
    await guardar(p, m, `Orden del Comité de ${p.codigo} actualizado.`);
  } else if (b.dataset.accion === 'editar') {
    const li = b.closest('li');
    li.innerHTML = `<form class="agregar-miembro" data-editar="${i}"><input type="text" maxlength="150" value="${esc(m[i])}" aria-label="Editar miembro">
      <button type="submit" class="btn btn-primario">Guardar</button><button type="button" class="btn btn-secundario" data-cancelar>Cancelar</button></form>`;
    const inp = li.querySelector('input'); inp.focus(); inp.select();
    li.querySelector('[data-cancelar]').addEventListener('click', dibujar);
    li.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = inp.value.trim().replace(/\s+/g, ' ');
      if (!v) return;
      m[i] = v;
      await guardar(p, m, `Miembro del Comité de ${p.codigo} actualizado.`);
    });
  }
});

$('lista').addEventListener('submit', async (ev) => {
  const f = ev.target.closest('[data-agregar]'); if (!f) return;
  ev.preventDefault();
  const p = programas.find((x) => x.id === Number(f.dataset.agregar));
  const v = f.querySelector('input').value.trim().replace(/\s+/g, ' ');
  if (!v) return;
  await guardar(p, [...lineas(p.comite_academico), v], `${v} agregado al Comité de ${p.codigo}.`);
});

await cargar();
