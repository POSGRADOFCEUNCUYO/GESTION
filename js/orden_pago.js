import { sb, exigirSesion, prepararEncabezado, esc } from './comun.js?v=202612112124';
import { leerTexto, datosFactura, datosBancarios, cuitValido, cbuValido, formatoCuit, soloDigitos, aNumero, tipoTitulo } from './lector.js?v=202612112124';
import { armarOrdenPdf, formatoImporte, faltantesOrden, nombreArchivoSugerido, descargarBlob } from './op_pdf.js?v=202612112124';
import { SECRETARIO } from './tf_docs.js?v=202612112124';

await exigirSesion();
prepararEncabezado();

const $ = (id) => document.getElementById(id);
const CARPETA = 'ordenes-pago';          // espacio privado de archivos (solo administradores)

let ordenId = Number(new URLSearchParams(location.search).get('id')) || null;
let orden = null;                        // registro guardado (si existe)
let archivoFactura = null;               // File/Blob de la factura
let facturaNueva = false;                // true si hay que subirla al guardar
let urlVista = null;
let cambiosSinGuardar = false;
const leidos = new Set();                // campos completados automáticamente

const CAMPOS = ['f-fecha', 'f-archivo', 'f-nombre', 'f-cuit', 'f-posgrado', 'f-detalle', 'f-tipo', 'f-numero', 'f-importe', 'f-cbu', 'f-obs'];

function avisar(texto, tipo = 'error') {
  $('mensajes').innerHTML = `<div class="aviso aviso-${tipo}">${esc(texto)}</div>`;
}
const hoyISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fechaHora = (ts) => ts ? new Date(ts).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

// ---------- Campos ----------
function proponer(id, valor) {
  if (valor == null || valor === '') return false;
  const campo = $(id);
  if (campo.value.trim() && !leidos.has(id)) return false;   // no pisa lo que escribió la persona
  campo.value = valor;
  leidos.add(id);
  campo.dispatchEvent(new Event('input'));
  return true;
}
CAMPOS.forEach((id) => $(id).addEventListener('input', (ev) => {
  if (ev.isTrusted) leidos.delete(id);
  cambiosSinGuardar = true;
  actualizarCorreos();
}));

// ---------- Correos (al director/coordinador y al Secretario) ----------
let programas = [];                      // {codigo, nombre, coordinador, coordinador_cargo}
const correoEditado = { 1: false, 2: false };
function armarCorreos(d) {
  const p = programas.find((x) => x.codigo.toLowerCase() === d.posgrado.toLowerCase());
  const comprobante = [d.tipo ? tipoTitulo(d.tipo) : '', d.numero].filter(Boolean).join(' ');
  const importe = d.importe != null ? `$${formatoImporte(d.importe)}` : '[importe]';
  const beneficiario = d.nombre || '[beneficiario]';
  const datos = `a favor de ${beneficiario}${d.cuit ? `, CUIT ${d.cuit}` : ''}, correspondiente a ${comprobante ? `la ${comprobante}` : '[comprobante]'} por un importe de ${importe}`
    + `${d.detalle ? `, en concepto de: ${d.detalle}` : ''}${d.posgrado ? ` (${d.posgrado})` : ''}`;
  const ref = [beneficiario, comprobante, d.posgrado].filter(Boolean).join(' – ');
  const femenino = /a$/i.test(p?.coordinador_cargo?.trim() ?? '');
  const saludo = p?.coordinador ? `${femenino ? 'Estimada' : 'Estimado'} ${p.coordinador}:` : 'Estimado/a [director/a o coordinador/a del programa]:';
  return {
    1: { asunto: `Autorización de orden de pago – ${ref}`,
      texto: `${saludo}\n\nLe envío para su autorización la orden de pago ${datos}.\n\nAdjunto la orden de pago y el comprobante. Quedo a la espera de su conformidad para continuar con el trámite.\n\nSaludos cordiales,\n` },
    2: { asunto: `Orden de pago – ${ref}`,
      texto: `Sr. Secretario de Posgrado, Investigación e Internacionalización\n${SECRETARIO}:\n\nMe dirijo a usted para remitirle la orden de pago ${datos}.\n\nAdjunto la orden de pago y el comprobante.\n\nSaludos cordiales,\n` },
  };
}
function actualizarCorreos(forzar = null) {
  const c = armarCorreos(datosFormulario());
  for (const n of [1, 2]) {
    if (forzar === n) correoEditado[n] = false;
    if (correoEditado[n]) continue;
    $(`c${n}-asunto`).value = c[n].asunto; $(`c${n}-texto`).value = c[n].texto;
  }
}
for (const n of [1, 2]) [`c${n}-asunto`, `c${n}-texto`].forEach((id) => $(id).addEventListener('input', () => { correoEditado[n] = true; }));
$('caja-correos').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-copiar],[data-abrir],[data-rearmar]'); if (!b) return;
  const n = Number(b.dataset.copiar ?? b.dataset.abrir ?? b.dataset.rearmar);
  const aviso = document.querySelector(`[data-aviso="${n}"]`);
  if (b.dataset.rearmar) { actualizarCorreos(n); aviso.textContent = 'Armado de nuevo con los datos de la orden.'; return; }
  const asunto = $(`c${n}-asunto`).value; const texto = $(`c${n}-texto`).value;
  if (b.dataset.copiar) {
    try { await navigator.clipboard.writeText(`Asunto: ${asunto}\n\n${texto}`); aviso.textContent = 'Copiado. Pegalo en tu correo.'; }
    catch { aviso.textContent = 'No se pudo copiar: seleccioná el texto y copialo a mano.'; }
    return;
  }
  location.href = `mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(texto)}`;
  aviso.textContent = 'Se abrió tu programa de correo. Adjuntá la orden de pago en PDF.';
});
window.addEventListener('beforeunload', (ev) => { if (cambiosSinGuardar) { ev.preventDefault(); ev.returnValue = ''; } });

function validar() {
  const cuit = $('f-cuit').value;
  $('v-cuit').innerHTML = !cuit.trim() ? '' : cuitValido(cuit)
    ? '<div class="ok-campo">CUIT válido</div>' : '<div class="alerta-campo">El CUIT no es válido (revisá los números)</div>';
  const cbu = soloDigitos($('f-cbu').value);
  $('v-cbu').innerHTML = !cbu ? '' : cbu.length !== 22
    ? `<div class="alerta-campo">El CBU tiene ${cbu.length} dígitos (debe tener 22)</div>`
    : cbuValido(cbu) ? '<div class="ok-campo">CBU válido</div>' : '<div class="alerta-campo">El CBU no es válido (revisá los números)</div>';
}
$('f-cuit').addEventListener('input', validar);

// ---------- CBU de la última orden de pago de la misma persona ----------
// Busca por CUIT (o, si no hay CUIT, por el nombre) y propone el CBU de su última orden.
let esperaCbu = null;
async function proponerCbuAnterior() {
  const cuit = soloDigitos($('f-cuit').value);
  const nombre = $('f-nombre').value.trim();
  if (cuit.length !== 11 && nombre.length < 4) return;
  let q = sb.from('ordenes_pago').select('id, cbu, fecha_nota, actualizado_en, beneficiario').not('cbu', 'is', null)
    .order('actualizado_en', { ascending: false }).limit(1);
  q = cuit.length === 11 ? q.eq('cuit', formatoCuit(cuit)) : q.ilike('beneficiario', nombre);
  if (ordenId) q = q.neq('id', ordenId);
  const { data } = await q;
  const previa = data?.[0];
  if (!previa?.cbu) return;
  if (!$('f-cbu').value.trim() && proponer('f-cbu', previa.cbu)) {
    const f = previa.fecha_nota ? previa.fecha_nota.split('-').reverse().join('/') : new Date(previa.actualizado_en).toLocaleDateString('es-AR');
    $('cbu-origen').textContent = `Tomado de la última orden de pago de esta persona (${f}, N.º ${previa.id}). Revisá que siga vigente.`;
    validar();
  }
}
['f-cuit', 'f-nombre'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(esperaCbu); esperaCbu = setTimeout(proponerCbuAnterior, 400); }));
$('f-cbu').addEventListener('input', (ev) => { if (ev.isTrusted) $('cbu-origen').textContent = ''; });
$('f-cbu').addEventListener('input', validar);

['f-nombre', 'f-numero'].forEach((id) => $(id).addEventListener('input', () => {
  if (!$('f-archivo').value.trim() || leidos.has('f-archivo')) {
    $('f-archivo').value = nombreArchivoSugerido($('f-nombre').value, $('f-numero').value);
    leidos.add('f-archivo');
  }
}));

function datosFormulario() {
  return {
    fecha: $('f-fecha').value || hoyISO(),
    nombre: $('f-nombre').value.trim(),
    cuit: $('f-cuit').value.trim(),
    posgrado: $('f-posgrado').value.trim(),
    detalle: $('f-detalle').value.trim(),
    tipo: $('f-tipo').value.trim() || 'FACTURA',
    numero: $('f-numero').value.trim(),
    importe: aNumero($('f-importe').value),
    cbu: $('f-cbu').value.trim(),
    obs: $('f-obs').value.trim(),
    titulo: $('f-archivo').value.trim(),
  };
}

function mostrarEstado() {
  const st = $('estado-orden');
  const falta = faltantesOrden(datosFormulario(), Boolean(archivoFactura));
  if (!orden) {
    st.innerHTML = '<span class="chip est-readmitido">Nueva</span> <span class="tenue">Todavía no se guardó</span>';
    $('btn-guardar').textContent = 'Guardar borrador';
    return;
  }
  st.innerHTML = orden.estado === 'generada'
    ? `<span class="chip est-activo">Generada</span> <span class="tenue">el ${esc(fechaHora(orden.generada_en))}</span>`
    : `<span class="chip est-abandono">Borrador</span> <span class="tenue">guardado el ${esc(fechaHora(orden.actualizado_en))}${falta.length ? ` · Falta: ${esc(falta.join(', '))}` : ' · Completo'}</span>`;
  $('btn-guardar').textContent = orden.estado === 'generada' ? 'Guardar cambios' : 'Guardar borrador';
}

// ---------- Zonas para arrastrar archivos ----------
function prepararZona(zonaId, inputId, alRecibir) {
  const zona = $(zonaId);
  ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.add('arrastrando'); }));
  ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (ev) => { ev.preventDefault(); zona.classList.remove('arrastrando'); }));
  zona.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) alRecibir([...ev.dataTransfer.files]); });
  $(inputId).addEventListener('change', () => { if ($(inputId).files.length) alRecibir([...$(inputId).files]); $(inputId).value = ''; });
}

function resumenLeido(nombreArchivo, lista, texto, metodo) {
  const items = lista.filter(([, v]) => v).map(([k, v]) => `<li>${esc(k)}: <strong>${esc(v)}</strong></li>`).join('');
  return `<div><span class="nombre-archivo">${esc(nombreArchivo)}</span>
      <span class="leido">${metodo === 'ocr' ? 'leído con OCR (revisá con atención)' : 'leído'}</span></div>
    ${items ? `<ul class="ayuda" style="margin:4px 0 0 18px;padding:0">${items}</ul>` : '<div class="alerta-campo">No se encontraron datos reconocibles: completalos a mano.</div>'}
    <details class="texto-leido"><summary>Ver el texto que leyó el sistema</summary><pre>${esc(texto.slice(0, 6000))}</pre></details>`;
}

prepararZona('zona-factura', 'arch-factura', async ([archivo]) => {
  archivoFactura = archivo;
  facturaNueva = true;
  cambiosSinGuardar = true;
  $('estado-factura').innerHTML = '<div class="cargando" style="padding:4px 0">Leyendo…</div>';
  try {
    const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-factura').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
    const f = datosFactura(texto);
    const b = datosBancarios(texto);
    proponer('f-nombre', f.nombre ? tipoTitulo(f.nombre) : null);
    proponer('f-cuit', f.cuit);
    proponer('f-tipo', f.tipo);
    proponer('f-numero', f.puntoVenta && f.numero ? `${f.puntoVenta}-${f.numero}` : null);
    proponer('f-importe', f.importe != null ? formatoImporte(f.importe) : null);
    if (b.cbu) proponer('f-cbu', b.cbu);
    proponer('f-detalle', f.detalleFactura);
    const pos = buscarPosgrado(texto);
    if (pos && proponer('f-posgrado', pos.valor)) $('posgrado-origen').textContent = `Encontrado en la factura (${pos.origen}): podés modificarlo.`;
    $('detalle-factura').textContent = f.detalleFactura ? 'Tomado de la factura: podés modificarlo.' : '';
    $('estado-factura').innerHTML = resumenLeido(archivo.name, [
      ['Beneficiario', f.nombre], ['CUIT', f.cuit], ['Comprobante', f.tipo], ['Número', f.puntoVenta && f.numero ? `${f.puntoVenta}-${f.numero}` : null],
      ['Importe', f.importe != null ? `$${formatoImporte(f.importe)}` : null], ['Detalle', f.detalleFactura], ['Fecha de emisión', f.fechaEmision],
    ], texto, metodo);
  } catch (e) {
    $('estado-factura').innerHTML = `<div><span class="nombre-archivo">${esc(archivo.name)}</span></div><div class="alerta-campo">${esc(e.message)}</div><div class="ayuda">La factura igual se adjunta a la orden; completá los datos a mano.</div>`;
  }
  validar();
  mostrarEstado();
});

prepararZona('zona-datos', 'arch-datos', async (archivos) => {
  const bloques = [];
  const alertasDatos = [];
  for (const archivo of archivos) {
    $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">Leyendo ${esc(archivo.name)}…</div>`;
    try {
      const { texto, metodo } = await leerTexto(archivo, (m) => { $('estado-datos').innerHTML = `<div class="cargando" style="padding:4px 0">${esc(m)}</div>`; });
      const b = datosBancarios(texto);
      const f = datosFactura(texto);
      if (b.cbu) proponer('f-cbu', b.cbu);
      // Beneficiario y CUIT: manda la factura. Solo se completan si están vacíos.
      if (!$('f-nombre').value.trim()) proponer('f-nombre', f.nombre ? tipoTitulo(f.nombre) : (b.titular ? tipoTitulo(b.titular) : null));
      if (!$('f-cuit').value.trim()) proponer('f-cuit', f.cuit ?? b.cuil);
      const cuitNota = soloDigitos($('f-cuit').value);
      if (b.cuil && cuitNota && soloDigitos(b.cuil) !== cuitNota) {
        alertasDatos.push(`${archivo.name}: el CUIL/CUIT del archivo (${b.cuil}) no coincide con el CUIT de la nota (${formatoCuit(cuitNota)}). Revisá que el CBU sea del beneficiario.`);
      }
      const lineas = [];
      if (b.cuenta) lineas.push(`Cuenta: ${b.cuenta}`);
      if (b.alias) lineas.push(`Alias: ${b.alias}`);
      if (b.cbu) lineas.push(`CBU: ${b.cbu}`);
      if (b.cuil) lineas.push(`CUIL: ${b.cuil}`);
      if (lineas.length) {
        const quien = $('f-nombre').value.trim();
        proponer('f-obs', `${quien ? `CBU de ${quien}:\n` : ''}${lineas.join('\n')}`);
      }
      bloques.push(resumenLeido(archivo.name, [['CBU', b.cbu ? `${b.cbu}${b.cbuValido ? '' : ' (no valida: revisalo)'}` : null], ['Alias', b.alias],
        ['Cuenta', b.cuenta], ['CUIL / CUIT', b.cuil], ['Titular', b.titular], ['Banco', b.banco]], texto, metodo));
    } catch (e) {
      bloques.push(`<div><span class="nombre-archivo">${esc(archivo.name)}</span></div><div class="alerta-campo">${esc(e.message)}</div>`);
    }
  }
  $('estado-datos').innerHTML = alertasDatos.map((t) => `<div class="aviso aviso-alerta">${esc(t)}</div>`).join('')
    + bloques.join('<hr style="border:0;border-top:1px solid var(--border);margin:8px 0">')
    + '<div class="ayuda" style="margin-top:6px">Estos archivos no se guardan: solo los datos que pasaron a la nota.</div>';
  validar();
  mostrarEstado();
});

// ---------- Guardar (borrador o generada) ----------
function nombreSeguro(nombre) {
  return String(nombre).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80);
}

async function guardar(estado) {
  const d = datosFormulario();
  const fila = {
    estado, fecha_nota: d.fecha, beneficiario: d.nombre || null, cuit: d.cuit ? formatoCuit(d.cuit) : null,
    posgrado: d.posgrado || null, detalle: d.detalle || null, comprobante_tipo: d.tipo, comprobante_numero: d.numero || null,
    importe: d.importe, cbu: d.cbu || null, observaciones: d.obs || null, nombre_archivo: d.titulo || null,
  };
  if (estado === 'generada') fila.generada_en = new Date().toISOString();

  if (!ordenId) {
    const { data, error } = await sb.from('ordenes_pago').insert(fila).select('*').single();
    if (error) throw error;
    orden = data;
    ordenId = data.id;
    history.replaceState(null, '', `orden_pago.html?id=${ordenId}`);
  }

  // Factura: se sube solo si es nueva; si reemplaza a otra, se borra la anterior
  if (archivoFactura && facturaNueva) {
    const ruta = `orden-${ordenId}/${Date.now()}-${nombreSeguro(archivoFactura.name || 'factura')}`;
    const { error: e1 } = await sb.storage.from(CARPETA).upload(ruta, archivoFactura, { contentType: archivoFactura.type || 'application/octet-stream' });
    if (e1) throw new Error(`No se pudo guardar la factura: ${e1.message}`);
    if (orden?.factura_ruta && orden.factura_ruta !== ruta) await sb.storage.from(CARPETA).remove([orden.factura_ruta]);
    Object.assign(fila, { factura_ruta: ruta, factura_nombre: archivoFactura.name || 'factura', factura_tipo: archivoFactura.type || null });
    facturaNueva = false;
  }

  const { data, error } = await sb.from('ordenes_pago').update(fila).eq('id', ordenId).select('*').single();
  if (error) throw error;
  orden = data;
  cambiosSinGuardar = false;
  mostrarEstado();
  return orden;
}

$('btn-guardar').addEventListener('click', async () => {
  const btn = $('btn-guardar');
  btn.disabled = true;
  try {
    // Una orden ya generada sigue como generada; si no, queda como borrador
    await guardar(orden?.estado === 'generada' ? 'generada' : 'borrador');
    const falta = faltantesOrden(datosFormulario(), Boolean(archivoFactura));
    avisar(orden.estado === 'generada' ? 'Cambios guardados.'
      : falta.length ? `Borrador guardado. Falta: ${falta.join(', ')}. Podés terminarlo más tarde desde el listado de órdenes de pago.`
        : 'Borrador guardado. Ya está completo: podés generar la orden.', 'ok');
  } catch (e) {
    avisar(e.message ?? String(e));
  } finally {
    btn.disabled = false;
  }
});

// ---------- Vista previa y generar ----------
async function mostrarVista() {
  const blob = await armarOrdenPdf(datosFormulario(), archivoFactura);
  if (urlVista) URL.revokeObjectURL(urlVista);
  urlVista = URL.createObjectURL(blob);
  $('vista').src = urlVista;
  $('vista').hidden = false;
  $('vista-vacia').hidden = true;
  return blob;
}

$('btn-previa').addEventListener('click', async () => {
  $('mensajes').innerHTML = '';
  try { await mostrarVista(); } catch (e) { avisar(e.message); }
});

$('form-op').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('mensajes').innerHTML = '';
  const falta = faltantesOrden(datosFormulario(), Boolean(archivoFactura));
  if (falta.length && !confirm(`Falta completar: ${falta.join(', ')}.\n\nSi te falta un dato, usá “Guardar borrador” y terminala más tarde.\n¿Generar la orden de pago igual?`)) return;
  const avisos = [];
  if ($('f-cuit').value.trim() && !cuitValido($('f-cuit').value)) avisos.push('el CUIT no es válido');
  const cbu = soloDigitos($('f-cbu').value);
  if (cbu && !cbuValido(cbu)) avisos.push('el CBU no es válido');
  if (avisos.length && !confirm(`Atención: ${avisos.join(' y ')}.\n¿Generar la orden de pago igual?`)) return;
  const btn = $('btn-generar');
  try {
    btn.disabled = true;
    const blob = await mostrarVista();
    await guardar('generada');
    const nombre = descargarBlob(blob, $('f-archivo').value.trim() || nombreArchivoSugerido($('f-nombre').value, $('f-numero').value));
    avisar(`Orden de pago generada y registrada: ${nombre}`, 'ok');
  } catch (e) {
    avisar(e.message ?? String(e));
  } finally {
    btn.disabled = false;
  }
});

$('btn-limpiar').addEventListener('click', () => {
  if (cambiosSinGuardar && !confirm('Hay cambios sin guardar. ¿Empezar otra orden de pago igual?')) return;
  cambiosSinGuardar = false;
  location.assign('orden_pago.html');
});

// ---------- Abrir una orden guardada ----------
async function abrirOrden(id) {
  const { data, error } = await sb.from('ordenes_pago').select('*').eq('id', id).single();
  if (error) { avisar('No se encontró la orden de pago.'); ordenId = null; return; }
  orden = data;
  const valores = {
    'f-fecha': data.fecha_nota ?? hoyISO(), 'f-archivo': data.nombre_archivo, 'f-nombre': data.beneficiario, 'f-cuit': data.cuit,
    'f-posgrado': data.posgrado, 'f-detalle': data.detalle, 'f-tipo': data.comprobante_tipo ?? 'FACTURA', 'f-numero': data.comprobante_numero,
    'f-importe': data.importe != null ? formatoImporte(Number(data.importe)) : '', 'f-cbu': data.cbu, 'f-obs': data.observaciones,
  };
  for (const [idCampo, v] of Object.entries(valores)) $(idCampo).value = v ?? '';
  if (data.factura_ruta) {
    $('estado-factura').innerHTML = '<div class="cargando" style="padding:4px 0">Recuperando la factura guardada…</div>';
    const { data: blob, error: e2 } = await sb.storage.from(CARPETA).download(data.factura_ruta);
    if (e2) {
      $('estado-factura').innerHTML = `<div class="alerta-campo">No se pudo recuperar la factura guardada (${esc(e2.message)}). Volvé a adjuntarla.</div>`;
    } else {
      archivoFactura = new File([blob], data.factura_nombre || 'factura', { type: data.factura_tipo || blob.type });
      facturaNueva = false;
      $('estado-factura').innerHTML = `<div><span class="nombre-archivo">${esc(data.factura_nombre || 'factura')}</span> <span class="leido">guardada</span></div>
        <div class="ayuda">Si arrastrás otra factura, reemplaza a esta al guardar.</div>`;
    }
  }
  cambiosSinGuardar = false;
  validar();
  mostrarEstado();
}

// ---------- Posgrados conocidos: programas del sistema y los usados en órdenes anteriores ----------
let posgradosConocidos = [];
const normal = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
async function cargarPosgrados() {
  const [{ data: progs }, { data: previos }] = await Promise.all([
    sb.from('programas').select('codigo, nombre, coordinador, coordinador_cargo'),
    sb.from('ordenes_pago').select('posgrado').not('posgrado', 'is', null),
  ]);
  programas = progs ?? [];
  const lista = [];
  for (const p of progs ?? []) {
    lista.push({ buscar: p.codigo, valor: p.codigo, origen: `programa ${p.codigo}` });
    lista.push({ buscar: p.nombre, valor: p.codigo, origen: `programa ${p.codigo}` });
  }
  for (const v of new Set((previos ?? []).map((o) => o.posgrado.trim()).filter(Boolean))) {
    lista.push({ buscar: v, valor: v, origen: 'usado en órdenes anteriores' });
  }
  posgradosConocidos = lista.filter((x) => normal(x.buscar).length >= 3);
  $('lista-posgrados').innerHTML = [...new Set(posgradosConocidos.map((x) => x.valor))].sort()
    .map((v) => `<option value="${esc(v)}"></option>`).join('');
}
// Devuelve el posgrado conocido que aparece en el texto (palabra completa); si hay varios distintos, ninguno
function buscarPosgrado(texto) {
  const t = ` ${normal(texto).replace(/[^A-Z0-9]+/g, ' ')} `;
  const hallados = posgradosConocidos.filter((x) => t.includes(` ${normal(x.buscar).replace(/[^A-Z0-9]+/g, ' ').trim()} `));
  const distintos = [...new Set(hallados.map((x) => x.valor))];
  return distintos.length === 1 ? hallados.find((x) => x.valor === distintos[0]) : null;
}
$('f-posgrado').addEventListener('input', (ev) => { if (ev.isTrusted) $('posgrado-origen').textContent = ''; });
await cargarPosgrados();

$('f-fecha').value = hoyISO();
if (ordenId) await abrirOrden(ordenId);
mostrarEstado();
actualizarCorreos();
