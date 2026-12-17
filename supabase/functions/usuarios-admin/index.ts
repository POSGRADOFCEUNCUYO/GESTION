// Usuarios: crear una cuenta con contraseña provisoria, o restablecer la contraseña de una cuenta.
// Solo la puede usar un ADMINISTRADOR del sistema (se verifica con es_admin() usando su propia sesión).
// La clave de servicio vive solo en el servidor de Supabase: nunca llega al navegador.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Contraseña provisoria fácil de dictar: sin letras ni números que se confunden (l, 1, O, 0…)
function claveProvisoria(largo = 12): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digitos = '23456789';
  const todos = letras + digitos;
  const r = new Uint32Array(largo);
  crypto.getRandomValues(r);
  const c = [...r].map((n) => todos[n % todos.length]);
  c[r[0] % largo] = digitos[r[1] % digitos.length]; // al menos un número
  return c.join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Método no permitido.' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const servicio = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const publica = req.headers.get('apikey') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
    const auth = req.headers.get('Authorization') ?? '';
    if (!auth.startsWith('Bearer ')) return responder({ error: 'Tenés que iniciar sesión.' }, 401);

    // Cliente con la sesión de quien llama: para comprobar que es administrador y guardar con sus permisos
    const comoUsuario = createClient(url, publica, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: esAdmin, error: eAdm } = await comoUsuario.rpc('es_admin');
    if (eAdm || esAdmin !== true) return responder({ error: 'Solo un administrador puede crear o modificar cuentas.' }, 403);

    const admin = createClient(url, servicio, { auth: { persistSession: false, autoRefreshToken: false } });
    const d = await req.json();

    if (d.accion === 'crear') {
      const email = String(d.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return responder({ error: 'Escribí un correo válido.' }, 400);
      const clave = claveProvisoria();
      const { data: creado, error } = await admin.auth.admin.createUser({
        email, password: clave, email_confirm: true, user_metadata: { debe_cambiar_clave: true },
      });
      if (error) {
        const ya = /already|registered|exists/i.test(error.message);
        return responder({ error: ya ? 'Ya existe una cuenta con ese correo. Buscala en la lista y tocá “Editar”.' : `No se pudo crear la cuenta: ${error.message}` }, 400);
      }
      const id = creado.user!.id;
      const { error: eG } = await comoUsuario.rpc('usuarios_guardar', {
        p_usuario: id, p_nombre: d.nombre ?? null, p_rol: d.rol ?? null, p_activo: d.activo ?? true, p_programas: d.programas ?? [],
      });
      if (eG) { await admin.auth.admin.deleteUser(id); return responder({ error: eG.message }, 400); }
      return responder({ usuario_id: id, email, clave });
    }

    if (d.accion === 'restablecer') {
      const clave = claveProvisoria();
      const { error } = await admin.auth.admin.updateUserById(String(d.usuario_id), {
        password: clave, user_metadata: { debe_cambiar_clave: true },
      });
      if (error) return responder({ error: `No se pudo restablecer: ${error.message}` }, 400);
      return responder({ usuario_id: d.usuario_id, clave });
    }

    return responder({ error: 'Acción no válida.' }, 400);
  } catch (e) {
    return responder({ error: (e as Error).message ?? String(e) }, 500);
  }
});
