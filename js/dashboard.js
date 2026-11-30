import { abrirFormPrograma } from './admin_programas.js?v=202611300132';
import { sb, exigirSesion, prepararEncabezado, esc, fecha, numero, chipEstado, TIPOS_PROGRAMA, mostrarError } from './comun.js?v=202611300132';

await exigirSesion();
prepararEncabezado();

const ESTADOS_ORDEN = [
  ['total', 'Total vigentes'], ['activos', 'Activos'], ['readmitidos', 'Readmitidos'],
  ['abandonos', 'Abandonó'], ['bajas', 'Bajas'], ['egresados', 'Egresados'],
];
const CLASE = { total: 'total', activos: 'activo', readmitidos: 'readmitido', abandonos: 'abandono', bajas: 'baja', egresados: 'egresado' };

// ---------- Programas (totales y tarjetas) ----------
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

  document.getElementById('indicadores').innerHTML = ESTADOS_ORDEN.map(([campo, etq]) => `
    <div class="indicador ${CLASE[campo]}"><div class="etq">${esc(etq)}</div><div class="val">${numero(suma(campo))}</div></div>
  `).join('');

  // Alertas
  const alertas = [];
  const cumplen = suma('cumplen_requisitos');
  const planVencido = suma('en_plan_vencido');
  if (cumplen > 0) {
    alertas.push(`<div class="aviso aviso-ok">✓ <strong>${numero(cumplen)}</strong> estudiante(s) cumplen los requisitos para egresar. Confirmá el egreso desde su perfil.</div>`);
  }
  if (planVencido > 0) {
    alertas.push(`<div class="aviso aviso-alerta">⚠ <strong>${numero(planVencido)}</strong> estudiante(s) siguen en un plan de estudios vencido. Hay que pasarlos al plan vigente.</div>`);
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
              ${chipEstado('activo')} ${numero(p.activos)}
              ${chipEstado('readmitido')} ${numero(p.readmitidos)}
              ${chipEstado('baja')} ${numero(p.bajas)}
              ${chipEstado('abandono')} ${numero(p.abandonos)}
              ${chipEstado('egresado')} ${numero(p.egresados)}
            </div>
            ${p.vencen_90_dias > 0 ? `<div class="meta urgente" style="margin-top:10px">${numero(p.vencen_90_dias)} con plazo por vencer en 90 días</div>` : ''}
          </a>`;
      }).join('');
}

// ---------- Próximos vencimientos ----------
const hoy = new Date();
const limite = new Date(hoy.getTime() + 90 * 24 * 3600 * 1000);
const iso = (d) => d.toISOString().slice(0, 10);

const { data: venc, error: errVenc } = await sb
  .from('v_resumen_inscripcion')
  .select('inscripcion_id, estudiante_id, apellido_nombre, programa_codigo, cohorte_nombre, estado, fecha_vencimiento, dias_para_vencer, faltantes')
  .eq('es_vigente', true)
  .eq('alcance', 'carrera')
  .in('estado', ['activo', 'readmitido'])
  .gte('fecha_vencimiento', iso(hoy))
  .lte('fecha_vencimiento', iso(limite))
  .order('fecha_vencimiento')
  .limit(50);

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
