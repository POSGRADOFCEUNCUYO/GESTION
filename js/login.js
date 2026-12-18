import { sb, esc } from './comun.js?v=202612181219';

const form = document.getElementById('form-login');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btn-ingresar');

function avisar(texto, tipo = 'error') {
  mensaje.innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}

if (new URLSearchParams(location.search).has('sin_permiso')) {
  avisar('Tu usuario no tiene permisos para usar el sistema. Consultá con el administrador.');
}

// Cuenta creada con contraseña provisoria: antes de entrar tiene que elegir una propia.
const debeCambiar = (user) => user?.user_metadata?.debe_cambiar_clave === true;
function pedirClaveNueva() {
  form.hidden = true;
  document.getElementById('form-clave').hidden = false;
  document.getElementById('clave-nueva').focus();
}
function entrar(user) {
  if (debeCambiar(user)) pedirClaveNueva();
  else location.replace('dashboard.html');
}

// Si ya hay sesión de un usuario habilitado (administrador o gestor), entra directo.
const { data: { session } } = await sb.auth.getSession();
if (session) {
  const { data: esUsuario } = await sb.rpc('es_usuario');
  if (esUsuario) entrar(session.user);
}

document.getElementById('form-clave').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const a = document.getElementById('clave-nueva').value;
  const b = document.getElementById('clave-repetir').value;
  const msj = document.getElementById('mensaje-clave');
  const aviso = (t) => { msj.innerHTML = `<div class="aviso aviso-error">${esc(t)}</div>`; };
  if (a.length < 10) return aviso('La contraseña tiene que tener al menos 10 caracteres.');
  if (a !== b) return aviso('Las dos contraseñas no coinciden.');
  const btn = document.getElementById('btn-clave');
  btn.disabled = true; btn.textContent = 'Guardando…';
  const { error } = await sb.auth.updateUser({ password: a, data: { debe_cambiar_clave: false } });
  if (error) {
    aviso(/different|same/i.test(error.message) ? 'Elegí una contraseña distinta de la provisoria.' : `No se pudo guardar: ${error.message}`);
    btn.disabled = false; btn.textContent = 'Guardar y entrar';
    return;
  }
  location.replace('dashboard.html');
});

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = document.getElementById('email').value.trim();
  const clave = document.getElementById('clave').value;
  if (!email || !clave) {
    avisar('Completá el correo y la contraseña.');
    return;
  }

  boton.disabled = true;
  boton.textContent = 'Ingresando…';
  mensaje.innerHTML = '';

  const { error } = await sb.auth.signInWithPassword({ email, password: clave });
  if (error) {
    avisar('Correo o contraseña incorrectos.');
    boton.disabled = false;
    boton.textContent = 'Ingresar';
    return;
  }

  const { data: esUsuario } = await sb.rpc('es_usuario');
  if (!esUsuario) {
    await sb.auth.signOut();
    avisar('Tu usuario no tiene permisos para usar el sistema. Consultá con el administrador.');
    boton.disabled = false;
    boton.textContent = 'Ingresar';
    return;
  }

  const { data: { session: s2 } } = await sb.auth.getSession();
  entrar(s2?.user);
});
