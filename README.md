# GESTIÓN · Procesos de Posgrado FCE

Sistema de gestión de programas y cursos de posgrado de la Facultad de Ciencias Económicas (UNCUYO).
Permite gestionar estudiantes, inscripciones, calificaciones, reconocimientos, readmisiones y trabajo final.

- **Sitio:** HTML + JavaScript (módulos) + `supabase-js`. No necesita compilación. Se publica con GitHub Pages.
- **Base de datos:** Supabase (Postgres). Toda la lógica sensible está en la base: políticas RLS, funciones y vistas.

## Seguridad

- Sin sesión no se ve ningún dato, y solo un usuario con rol **administrador** puede leer y modificar.
- `js/config.js` contiene **solo** la clave *publishable* (pública por diseño). **Nunca** subir la clave secreta (`service_role`).
- **No subir datos reales** a este repositorio: está configurado para ignorar planillas (`.xlsx`, `.csv`).
- Datos personales protegidos según la Ley 25.326.

## Estructura

```
index.html            Login
dashboard.html        Resumen global y tarjetas por programa
programa.html         Cohortes / ediciones de un programa (en construcción)
estudiante.html       Perfil del estudiante (en construcción)
css/estilos.css       Estilos
js/config.js          URL y clave pública de Supabase
js/comun.js           Sesión, formato de fechas (dd/mm/aaaa) y utilidades
tramites.html         Trámites (acceso a Órdenes de pago)
ordenes_pago.html     Registro de órdenes de pago (borradores y generadas)
orden_pago.html       Orden de pago: nota de pago + factura en un PDF (se arma en el navegador)
js/op_pdf.js          Armado del PDF de la orden (nota + factura)
js/lector.js          Lectura de PDF/imágenes (texto y OCR) y validación de CUIT/CBU
supabase/migrations/  Scripts SQL numerados, en el orden en que se aplican
```

## Base de datos (`supabase/migrations/`)

Los scripts se aplican **en orden numérico** y una sola vez cada uno.

| Archivo | Qué hace | ¿Específico de Supabase? |
|---|---|---|
| 0001_utilidades | Normalización de textos y calificaciones | No |
| 0002_seguridad | Roles, perfiles, `es_admin()` | Solo `usuario_actual()` (lee el token de sesión) |
| 0003_catalogos_academicos | Normativas, programas, planes, módulos, micros, reglas, cohortes | No |
| 0004_estudiantes_inscripciones | Estudiantes, inscripciones, períodos, historial de estados | No |
| 0005_academico | Intentos de examen, regularidades, reconocimientos, optativas, certificados, trabajo final | No |
| 0006_auditoria | Registro de auditoría | No |
| 0007_vistas | Cálculos: resultado vigente, estado por módulo, resumen, dashboard | No (requiere Postgres 15 o superior) |
| 0008_funciones | Readmitir, cambiar plan, confirmar egreso, reconocer micro, bajas automáticas | No |
| 0009_supabase_auth_rls | Vínculo con `auth.users` y políticas RLS | **Sí** |
| 0010_supabase_tarea_diaria | Tarea diaria con pg_cron (00:05 hora de Argentina) | **Sí** |
| 0011_datos_mrs | Datos de la MRS (sin datos personales) | No |
| 0012_endurecer_seguridad | `search_path` fijo; las funciones de trigger no se pueden llamar desde el sitio | No |
| 0013_permisos_usuarios_con_sesion | Permisos de tabla para el rol `authenticated` (RLS sigue filtrando) | **Sí** |
| 0014_calificaciones_numericas | Notas numéricas: 6 a 10 = Aprobado, 0 a 5 = No aprobado (se guarda el texto original) | No |
| 0015_nota_de_equivalencia | Las equivalencias muestran la nota del módulo de origen | No |
| 0016_buscador_estudiantes | Buscador general por apellido, nombre o documento (sin tildes) | No |
| 0017_rendimiento | Cálculo de notas por módulo en una sola pasada (de ~1,8 s a ~15 ms) | No |
| 0018_ordenes_pago | Registro de órdenes de pago (borradores y generadas) | No (permisos: sí) |
| 0019_supabase_archivos_ordenes_pago | Espacio privado para guardar las facturas (solo administradores) | **Sí** (Storage) |
| 0020_tramites_jurado | Trámite de Trabajo Final: designación de jurado (maestrías) y datos del Comité Académico por carrera | No |
| 0021_storage_tramites | Espacio privado para los documentos de los trámites (solo administradores) | **Sí** (Storage) |
| 0022_cvs_jurado | Banco de CV del jurado (se conservan al finalizar el trámite; se pueden eliminar) | No |
| 0023_tramites_jurado_dni_director | DNI del director/a y co-director/a en el trámite de jurado (lo usa la Especialización) | No |
| 0024_tramites_proyecto | Trámite de Trabajo Final: aprobación de proyecto y director/a (maestrías); el acta puede incluir varios estudiantes | No |
| 0025_tramites_readmision | Trámite de readmisión (maestrías y especialización); el acta puede incluir varios estudiantes | No |
| 0026_expediente_guardado | Se guarda el expediente final (PDF para SUDOCU) de cada trámite; límite de 50 MB por archivo | Sí (Storage) |
| 0027_acta_texto_editable | Texto del acta del Comité editable en cada trámite (jurado, proyecto y readmisión) | No |
| 0028_constancias | Constancias y certificados (estudiante regular, examen programado, calificaciones) y acreditación CONEAU por carrera | No |
| 0029_acta_titulo | Título del acta editable en cada trámite (para agregar el número de acta) | No |

## Reglas clave

- **Calificaciones:** Aprobado / Desaprobado / Ausente o un número de 0 a 10 (6 a 10 aprueba). Una celda vacía es "sin nota"; cualquier otra palabra se guarda pero no cuenta como nota.
- **Resultado vigente de una asignatura:** si tiene algún intento Aprobado, queda aprobada y no se pierde. Si no tiene ninguno, vale el último intento válido (Desaprobado o Ausente). Cualquier otra palabra se toma como "sin nota".
- **Plazo:** 36 meses desde la fecha de inscripción o readmisión. La baja automática se aplica una sola vez por período, y solo a inscripciones vigentes de carrera completa en estado Activo o Readmitido.
- **Egreso:** el sistema avisa "Cumple requisitos para egresar" y el egreso lo confirma una persona.
  - Plan con trabajo final: la fecha de egreso es la de la defensa aprobada.
  - Plan sin trabajo final: la fecha de egreso es la última fecha de aprobación.
- **Readmisión:** crea una inscripción nueva con 36 meses de plazo. Las notas pertenecen al estudiante y se conservan.
