import { abrirFormPrograma } from './admin_programas.js?v=202612171402';
import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, chipEstado, TIPOS_PROGRAMA, mostrarError } from './comun.js?v=202612171402';

await exigirSesion();
prepararEncabezado();

const ESTADOS_ORDEN = [
  ['total', 'Estudiantes'], ['activos', 'Activos'], ['readmitidos', 'Readmitidos'],
  ['abandonos', 'Abandonó'], ['bajas', 'Bajas'], ['egresados', 'Egresados'],
];
const CLASE = { total: 'total', activos: 'activo', readmitidos: 'readmitido', abandonos: 'abandono', bajas: 'baja', egresados: 'egresado' };

// ---------- Programas (totales y tarjetas) ----------
const hoy = new Date();
const limite = new Date(hoy.getTime() + 90 * 24 * 3600 * 1000);
const iso = (d) => d.toISOString().slice(0, 10);

const pVenc = sb
  .from('v_resumen_inscripcion')
  .select('inscripcion_id, estudiante_id, apellido_nombre, programa_codigo, cohorte_nombre, estado, fecha_vencimiento, dias_para_vencer, faltantes')
  .eq('es_vigente', true)
  .eq('alcance', 'carrera')
  .in('estado', ['activo', 'readmitido'])
  .gte('fecha_vencimiento', iso(hoy))
  .lte('fecha_vencimiento', iso(limite))
  .order('fecha_vencimiento')
  .limit(50)
  .then((r) => r); // .then() la envía ya, sin esperar a la otra

// Las dos consultas salen juntas (no una después de la otra).
const { data: programas, error: errProg } = await sb
  .from('v_dashboard_programas')
  .select('*')
  .order('nombre');

if (errProg) {
  mostrarError(document.getElementById('tarjetas'), errProg);
} else {
  // Totales globales: cada estudiante cuenta una vez por programa (inscripción vigente).
  const suma = (campo) => programas.reduce((acc, p) => acc + (p[campo] ?? 0), 0);

  document.getElementById('contadores').innerHTML = ESTADOS_ORDEN.map(([campo, etq]) => `
    <div class="contador"><div class="etq">${esc(etq)}</div><div class="val">${numero(suma(campo))}</div></div>
  `).join('') + `
    <div class="contador"><div class="etq">Programas</div><div class="val">${numero(programas.length)}</div></div>`;



  // Alertas
  const alertas = [];
  const cumplen = suma('cumplen_requisitos');
  const planVencido = suma('en_plan_vencido');
  if (cumplen > 0) {
    alertas.push(`<div class="aviso aviso-ok"><strong>${numero(cumplen)}</strong> estudiante(s) cumplen los requisitos para egresar. Confirmá el egreso desde su perfil.</div>`);
  }
  if (planVencido > 0) {
    alertas.push(`<div class="aviso aviso-alerta"><strong>${numero(planVencido)}</strong> estudiante(s) siguen en un plan de estudios vencido. Hay que pasarlos al plan vigente.</div>`);
  }
  document.getElementById('alertas').innerHTML = alertas.join('');

  // Tarjetas por programa
  document.getElementById('tarjetas').innerHTML = programas.length === 0
    ? '<div class="vacio">Todavía no hay programas cargados.</div>'
    : programas.map((p) => {
        const division = p.tipo === 'curso' ? 'edición(es)' : 'cohorte(s)';
        return `
          <a class="tarjeta" href="programa.html?id=${encodeURIComponent(p.programa_id)}">
            <div class="tipo">${esc(TIPOS_PROGRAMA[p.tipo] ?? p.tipo)} · ${esc(p.codigo)}</div>
            <h3>${esc(p.nombre)}</h3>
            <div class="meta">${numero(p.cantidad_cohortes)} ${division} · ${numero(p.total)} estudiante(s) vigente(s)</div>
            <div class="mini-estados">
              ${[['activos', 'activos'], ['readmitidos', 'readmitidos'], ['bajas', 'bajas'], ['abandonos', 'abandonaron'], ['egresados', 'egresados']]
                .filter(([c]) => p[c] > 0).map(([c, t]) => `<span><strong>${numero(p[c])}</strong> ${t}</span>`).join('<span class="tenue">·</span>') || '<span class="tenue">Sin estudiantes</span>'}
            </div>
            ${p.vencen_90_dias > 0 ? `<div class="meta urgente" style="margin-top:8px">${numero(p.vencen_90_dias)} con plazo por vencer en 90 días</div>` : ''}
          </a>`;
      }).join('');
}

// ---------- Próximos vencimientos ----------
const { data: venc, error: errVenc } = await pVenc;

const contVenc = document.getElementById('vencimientos');
if (errVenc) {
  mostrarError(contVenc, errVenc);
} else if (venc.length === 0) {
  contVenc.innerHTML = '<div class="vacio">No hay plazos que venzan en los próximos 90 días.</div>';
} else {
  contVenc.innerHTML = `
    <table>
      <thead><tr><th>Estudiante</th><th>Programa</th><th>Cohorte</th><th>Estado</th><th>Vence</th><th>Días</th><th>Obligaciones pendientes</th></tr></thead>
      <tbody>
        ${venc.map((v) => `
          <tr>
            <td><a href="estudiante.html?id=${encodeURIComponent(v.estudiante_id)}">${esc(v.apellido_nombre)}</a></td>
            <td>${esc(v.programa_codigo)}</td>
            <td>${esc(v.cohorte_nombre)}</td>
            <td>${chipEstado(v.estado)}</td>
            <td>${fecha(v.fecha_vencimiento)}</td>
            <td class="${v.dias_para_vencer <= 30 ? 'urgente' : ''}">${numero(v.dias_para_vencer)}</td>
            <td>${numero(v.faltantes)}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

document.getElementById('btn-nuevo-prog').addEventListener('click', () =>
  abrirFormPrograma(null, (id) => location.assign(`programa.html?id=${encodeURIComponent(id)}`)));

// =====================================================================
// Buscador general (apellido, nombre o DNI; sin importar tildes)
// =====================================================================
const cajaBuscar = document.getElementById('buscar-global');
const cajaRes = document.getElementById('resultados');
let espera = null, ultimaBusqueda = '';

async function buscar() {
  const texto = cajaBuscar.value.trim();
  ultimaBusqueda = texto;
  if (texto.length < 2) { cajaRes.innerHTML = ''; return; }
  const { data, error } = await sb.rpc('buscar_estudiantes', { p_texto: texto, p_limite: 30 });
  if (texto !== ultimaBusqueda) return;           // llegó una respuesta vieja
  if (error) { cajaRes.innerHTML = `<div class="resultado"><span class="urgente">${esc(error.message)}</span></div>`; return; }
  if (!data.length) { cajaRes.innerHTML = `<div class="resultado"><span class="tenue">No se encontraron estudiantes para “${esc(texto)}”.</span></div>`; return; }

  // Una fila por persona; la inscripción vigente primero
  const porPersona = new Map();
  for (const r of data) {
    if (!porPersona.has(r.estudiante_id)) porPersona.set(r.estudiante_id, []);
    porPersona.get(r.estudiante_id).push(r);
  }
  cajaRes.innerHTML = [...porPersona.values()].map((ins) => {
    const v = ins.find((x) => x.es_vigente) ?? ins[0];
    const otras = ins.filter((x) => x !== v);
    return `<a class="resultado" role="listitem" href="estudiante.html?id=${encodeURIComponent(v.estudiante_id)}">
      <span class="r-nombre">${esc(v.apellido_nombre)}</span>
      ${chipEstado(v.estado)}
      <span class="r-detalle">${[v.documento, `${v.programa_codigo} · ${v.cohorte_nombre}`, v.plan_nombre,
        otras.length ? `antes en ${otras.map((o) => o.cohorte_nombre).join(', ')}` : null].filter(Boolean).map(esc).join(' · ')}</span>
    </a>`;
  }).join('');
}

cajaBuscar.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(buscar, 250); });
cajaBuscar.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') { const primero = cajaRes.querySelector('a.resultado'); if (primero) location.assign(primero.href); }
  if (ev.key === 'Escape') { cajaBuscar.value = ''; cajaRes.innerHTML = ''; }
});
cajaBuscar.focus();
