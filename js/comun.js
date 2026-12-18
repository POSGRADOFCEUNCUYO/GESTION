// Funciones compartidas por todas las pantallas.
import { createClient } from './supabase-2.45.4.js';   // copia local (antes venía de un sitio externo, en varias partes)
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=202612180055';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- Sesión ----------

// Exige sesión. La verificación de rol administrador corre EN PARALELO con la
// carga de datos (ahorra un viaje a la base): si no es administrador, la base
// igual no devuelve datos (RLS) y la pantalla vuelve al login.
export async function exigirSesion() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    location.replace('index.html');
    return new Promise(() => {}); // detiene la pantalla mientras redirige
  }
  if (session.user?.user_metadata?.debe_cambiar_clave === true) {   // contraseña provisoria: primero la cambia
    location.replace('index.html');
    return new Promise(() => {});
  }
  // Gestor de carrera: se ocultan las opciones de administración (se recuerda para no mostrarlas ni un instante)
  try { if (sessionStorage.getItem('es_gestor') === '1') document.body.classList.add('es-gestor'); } catch { /* sin almacenamiento */ }
  ES_ADMIN = Promise.all([sb.rpc('es_usuario'), sb.rpc('es_admin')]).then(async ([u, a]) => {
    if (u.error || !u.data) {
      await sb.auth.signOut();
      location.replace('index.html?sin_permiso=1');
      return false;
    }
    const admin = a.data === true;
    document.body.classList.toggle('es-gestor', !admin);
    try { sessionStorage.setItem('es_gestor', admin ? '0' : '1'); } catch { /* sin almacenamiento */ }
    return admin;
  });
  return session;
}

// true si quien usa el sistema es administrador (false: gestor de carrera). Se completa al llamar exigirSesion().
export let ES_ADMIN = Promise.resolve(false);

export async function cerrarSesion() {
  await sb.auth.signOut();
  location.replace('index.html');
}

// ---------- Formato ----------

// Escapa texto para insertarlo en HTML sin riesgo (los datos vienen de la base).
export function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// '2026-04-01' -> '01/04/2026'
export function fecha(iso) {
  if (!iso) return '—';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

export function numero(n) {
  return new Intl.NumberFormat('es-AR').format(n ?? 0);
}

export const ESTADOS = {
  activo:     { nombre: 'Activo',     clase: 'est-activo' },
  readmitido: { nombre: 'Readmitido', clase: 'est-readmitido' },
  abandono:   { nombre: 'Abandonó',   clase: 'est-abandono' },
  baja:       { nombre: 'Baja',       clase: 'est-baja' },
  egresado:   { nombre: 'Egresado',   clase: 'est-egresado' },
};

export function chipEstado(codigo) {
  const e = ESTADOS[codigo] ?? { nombre: codigo, clase: '' };
  return `<span class="chip ${e.clase}">${esc(e.nombre)}</span>`;
}

export const TIPOS_PROGRAMA = {
  maestria: 'Maestría', especializacion: 'Especialización', doctorado: 'Doctorado',
  curso: 'Curso', otro: 'Otro',
};

// Muestra un mensaje de error comprensible.
export function mostrarError(contenedor, error) {
  console.error(error);
  contenedor.innerHTML = `<div class="aviso aviso-error">No se pudieron cargar los datos: ${esc(error?.message ?? error)}</div>`;
}

// Conecta el botón "Cerrar sesión" del encabezado.
export function prepararEncabezado() {
  document.getElementById('btn-salir')?.addEventListener('click', cerrarSesion);
}

// Trae TODAS las filas de una consulta, de a 1000 (límite de Supabase por pedido).
// Uso: await traerTodo((desde, hasta) => sb.from('vista').select('*').eq(...).range(desde, hasta))
export async function traerTodo(armarConsulta, tamanio = 1000) {
  const filas = [];
  for (let desde = 0; ; desde += tamanio) {
    const { data, error } = await armarConsulta(desde, desde + tamanio - 1);
    if (error) return { data: null, error };
    filas.push(...data);
    if (data.length < tamanio) return { data: filas, error: null };
  }
}
