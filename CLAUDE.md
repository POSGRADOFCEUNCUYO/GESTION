# Instrucciones para trabajar en este proyecto

## Reglas obligatorias (pedidas por la responsable del sistema)

1. **NO INVENTAR. SIEMPRE CORROBORAR.**
   - No suponer datos, reglas ni características de los programas (por ejemplo: las micromaestrías NO tienen nota final).
   - Antes de afirmar algo, verificarlo en la base de datos, en los documentos normativos o preguntando.
   - Si algo no se sabe, decir "no lo sé" y preguntar. No presentar suposiciones como hechos ni sugerir campos o datos que no existen.

2. **Las notas se muestran SIEMPRE.** En toda pantalla, listado o exportación, mostrar la nota (el número) y no solo "Aprobado". La nota permite detectar errores de carga.

3. Hablar en español (Argentina), claro y sin jerga. Fechas en formato dd/mm/aaaa.

4. Una sola pregunta por vez. Trabajar por fases y esperar confirmación antes de avanzar.

## Diseño

- Estilo minimalista (guía "diseño web minimalista"), acento bordó FCE.
- SIEMPRE en modo claro: no adaptar el sitio al modo oscuro del sistema (se veía mal).
- Revisar visualmente con capturas antes de publicar cambios de diseño.

## Reglas de calificación (confirmadas)

- Notas de módulos/asignaturas: 0 a 5 = No aprobado; 6 a 10 = Aprobado. Se guarda el texto original ("8 (ocho)").
- "Aprobado" = aprobado; "Desaprobado" y "Ausente" = no aprobado.
- Celda vacía = sin nota (NO es desaprobado).
- Cualquier otra palabra se guarda pero no cuenta como nota.
- Si un módulo tiene algún intento aprobado, queda aprobado (un aprobado no se pierde).
- Trabajo final: 0-5 No Aprobado · 6 Bueno · 7 Muy Bueno · 8 Distinguido · 9 Sobresaliente · 10 Sobresaliente con Mención de Honor. Se puede volver a rendir.
- Las micromaestrías NO tienen nota final. El reconocimiento por micro (Acta 55) no lleva nota.

## Datos de estudiantes (confirmados)

- Número de registro de alumno de posgrado: desde 2020 es el número de DNI (cohortes que empiezan en 2020 o después). Antes de 2020 es un número propio (ej.: 2941).

## Seguridad y datos

- Nunca subir datos personales reales al repositorio ni la clave `service_role`.
- Los datos reales viven solo en Supabase (proyecto POSGRADOFCEUNCUYO).
- Antes de cargar datos reales, probar en una base local y verificar.
- Antes de publicar cambios en JS/CSS, correr `python3 actualizar_version.py` para evitar copias viejas en caché.
