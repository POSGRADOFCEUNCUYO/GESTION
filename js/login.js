import { sb, esc } from './comun.js?v=202612010019';

const form = document.getElementById('form-login');
const mensaje = document.getElementById('mensaje');
const boton = document.getElementById('btn-ingresar');

function avisar(texto, tipo = 'error') {
  mensaje.innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}

if (new URLSearchParams(location.search).has('sin_permiso')) {
  avisar('Tu usuario no tiene permisos para usar el sistema. Consultá con el administrador.');
}

// Si ya hay sesión de administrador, entra directo.
const { data: { session } } = await sb.auth.getSession();
if (session) {
  const { data: esAdmin } = await sb.rpc('es_admin');
  if (esAdmin) location.replace('dashboard.html');
}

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

  const { data: esAdmin } = await sb.rpc('es_admin');
  if (!esAdmin) {
    await sb.auth.signOut();
    avisar('Tu usuario no tiene permisos para usar el sistema. Consultá con el administrador.');
    boton.disabled = false;
    boton.textContent = 'Ingresar';
    return;
  }

  location.replace('dashboard.html');
});
