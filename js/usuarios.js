// Usuarios: tipo de usuario (administrador / gestor de carrera) y carreras asignadas.
import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, mostrarError, ES_ADMIN } from './comun.js?v=202612181153';

await exigirSesion();
prepararEncabezado();
if (!(await ES_ADMIN)) location.replace('dashboard.html');

const $ = (id) => document.getElementById(id);
const ROLES = { administrador: 'Administrador', gestor_carrera: 'Gestor de carrera' };
let usuarios = [];
let programas = [];
let editando = null;

function avisar(texto, tipo = 'error') { $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`; window.scrollTo({ top: 0, behavior: 'smooth' }); }
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

async function cargar() {
  const [r1, r2] = await Promise.all([
    sb.rpc('usuarios_listar'),
    sb.from('programas').select('id, codigo, nombre').order('nombre'),
  ]);
  if (r1.error) return mostrarError($('lista'), r1.error);
  if (r2.error) return mostrarError($('lista'), r2.error);
  usuarios = r1.data ?? []; programas = r2.data ?? [];
  const con = (f) => usuarios.filter(f).length;
  $('contadores').innerHTML = [
    ['Cuentas', usuarios.length],
    ['Administradores', con((u) => u.rol === 'administrador' && u.activo)],
    ['Gestores de carrera', con((u) => u.rol === 'gestor_carrera' && u.activo)],
    ['Sin acceso', con((u) => !u.rol || !u.activo)],
  ].map(([e, v]) => `<div class="contador"><div class="etq">${esc(e)}</div><div class="val">${numero(v)}</div></div>`).join('');
  dibujar();
}

const carrerasDe = (u) => (u.programas ?? []).map((id) => programas.find((p) => p.id === id)?.codigo ?? `#${id}`);

function dibujar() {
  if (!usuarios.length) { $('lista').innerHTML = '<div class="vacio">No hay cuentas.</div>'; return; }
  $('lista').innerHTML = `<table>
    <thead><tr><th>Estado</th><th>Persona</th><th>Tipo de usuario</th><th>Carreras</th><th>Último ingreso</th><th></th></tr></thead>
    <tbody>${usuarios.map((u) => {
      const estado = !u.rol ? '<span class="chip est-baja">Sin acceso</span>'
        : !u.activo ? '<span class="chip est-baja">Inactivo</span>' : '<span class="chip est-activo">Activo</span>';
      return `<tr>
        <td>${estado}${u.confirmado ? '' : '<div class="doc">Invitación sin aceptar</div>'}</td>
        <td><strong>${esc(u.nombre || '—')}</strong>${u.soy_yo ? ' <span class="doc">(vos)</span>' : ''}<div class="doc">${esc(u.email ?? '')}</div></td>
        <td>${esc(ROLES[u.rol] ?? '—')}</td>
        <td>${u.rol === 'administrador' ? '<span class="tenue">Todas</span>' : (carrerasDe(u).map(esc).join(', ') || '<span class="tenue">—</span>')}</td>
        <td>${u.ultimo_ingreso ? esc(fechaHora(u.ultimo_ingreso)) : '<span class="tenue">Nunca</span>'}</td>
        <td><button type="button" class="btn-link" data-editar="${esc(u.usuario_id)}">Editar</button></td></tr>`;
    }).join('')}</tbody></table>`;
}

function mostrarCarreras() { $('u-carreras-caja').hidden = $('u-rol').value !== 'gestor_carrera'; }
$('u-rol').addEventListener('change', () => { mostrarCarreras(); $('u-aviso').innerHTML = ''; });
$('u-carreras').addEventListener('change', () => { $('u-aviso').innerHTML = ''; });

function abrir(u) {
  editando = u;
  $('u-email-caja').hidden = true; $('u-restablecer').hidden = false;
  $('dlg-titulo').textContent = u.nombre || u.email;
  $('u-email').textContent = `${u.email}${u.soy_yo ? ' · es tu cuenta' : ''}`;
  $('u-nombre').value = u.nombre ?? '';
  $('u-rol').value = u.rol ?? '';
  $('u-activo').checked = u.rol ? u.activo : true;
  $('u-carreras').innerHTML = programas.map((p) => `<label class="check"><input type="checkbox" value="${p.id}" ${(u.programas ?? []).includes(p.id) ? 'checked' : ''}> ${esc(p.nombre)} (${esc(p.codigo)})</label>`).join('');
  $('u-aviso').innerHTML = '';
  mostrarCarreras();
  $('dlg-usuario').showModal();
}

// ---------- Cuenta nueva ----------
$('btn-nueva').addEventListener('click', () => {
  abrir({ usuario_id: null, email: '', nombre: '', rol: 'gestor_carrera', activo: true, programas: [] });
  $('dlg-titulo').textContent = 'Nueva cuenta';
  $('u-email').textContent = 'Se crea con una contraseña provisoria que vas a ver al guardar.';
  $('u-email-caja').hidden = false; $('u-restablecer').hidden = true;
  $('u-email-nuevo').value = '';
  setTimeout(() => $('u-email-nuevo').focus(), 50);
});

// Llama a la función del servidor que crea cuentas o restablece contraseñas (solo administradores)
async function servidor(cuerpo) {
  const { data, error } = await sb.functions.invoke('usuarios-admin', { body: cuerpo });
  if (error) {
    let msj = error.message;
    try { msj = (await error.context.json()).error ?? msj; } catch { /* sin detalle */ }
    throw new Error(msj);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

function mostrarClave(email, clave) {
  $('clave-email').textContent = email;
  $('clave-valor').textContent = clave;
  $('clave-url').textContent = new URL('index.html', location.href).href;
  $('clave-copiar').textContent = 'Copiar';
  $('dlg-clave').showModal();
}
$('clave-copiar').addEventListener('click', async () => {
  await navigator.clipboard.writeText(`Correo: ${$('clave-email').textContent}\nContraseña provisoria: ${$('clave-valor').textContent}\nIngreso: ${$('clave-url').textContent}`);
  $('clave-copiar').textContent = 'Copiado';
});

$('u-restablecer').addEventListener('click', async () => {
  if (!confirm(`¿Generar una contraseña provisoria nueva para ${editando.email}? La anterior deja de funcionar.`)) return;
  $('u-restablecer').disabled = true;
  try {
    const r = await servidor({ accion: 'restablecer', usuario_id: editando.usuario_id });
    $('dlg-usuario').close();
    mostrarClave(editando.email, r.clave);
  } catch (e) { $('u-aviso').innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-3)">${esc(e.message)}</div>`; }
  $('u-restablecer').disabled = false;
});

$('lista').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-editar]');
  if (b) abrir(usuarios.find((u) => u.usuario_id === b.dataset.editar));
});
$('u-cancelar').addEventListener('click', () => $('dlg-usuario').close());
$('u-guardar').addEventListener('click', async () => {
  const rol = $('u-rol').value || null;
  const progs = [...$('u-carreras').querySelectorAll('input:checked')].map((i) => Number(i.value));
  if (rol === 'gestor_carrera' && $('u-activo').checked && !progs.length) {
    $('u-aviso').innerHTML = '<div class="aviso aviso-error" style="margin-top:var(--space-3)">Marcá al menos una carrera.</div>'; return;
  }
  if (!editando.usuario_id) {   // cuenta nueva
    const email = $('u-email-nuevo').value.trim();
    if (!email) { $('u-aviso').innerHTML = '<div class="aviso aviso-error" style="margin-top:var(--space-3)">Escribí el correo.</div>'; return; }
    if (!rol) { $('u-aviso').innerHTML = '<div class="aviso aviso-error" style="margin-top:var(--space-3)">Elegí el tipo de usuario.</div>'; return; }
    $('u-guardar').disabled = true;
    try {
      const r = await servidor({ accion: 'crear', email, nombre: $('u-nombre').value.trim() || null, rol, activo: $('u-activo').checked, programas: rol === 'gestor_carrera' ? progs : [] });
      $('dlg-usuario').close();
      await cargar();
      mostrarClave(r.email, r.clave);
    } catch (e) { $('u-aviso').innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-3)">${esc(e.message)}</div>`; }
    $('u-guardar').disabled = false;
    return;
  }
  if (editando.soy_yo && rol !== 'administrador' && !confirm('Estás quitándote el permiso de administrador. Si seguís, vas a perder acceso a esta pantalla. ¿Continuar?')) return;
  $('u-guardar').disabled = true;
  const { error } = await sb.rpc('usuarios_guardar', {
    p_usuario: editando.usuario_id, p_nombre: $('u-nombre').value.trim() || null, p_rol: rol,
    p_activo: $('u-activo').checked, p_programas: rol === 'gestor_carrera' ? progs : [],
  });
  $('u-guardar').disabled = false;
  if (error) { $('u-aviso').innerHTML = `<div class="aviso aviso-error" style="margin-top:var(--space-3)">${esc(error.message)}</div>`; return; }
  $('dlg-usuario').close();
  avisar('Usuario guardado.', 'ok');
  await cargar();
});

await cargar();
