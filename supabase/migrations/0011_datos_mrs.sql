-- =====================================================================
-- 0011 · Datos iniciales de la Maestría en Responsabilidad Social y
--        Desarrollo Sostenible (MRS): normativas, escala, planes 2015 y
--        2023, micromaestrías, equivalencias (Acta 55 y Res. 0793/2026).
-- NO contiene datos personales.
-- Las inconsistencias detectadas quedan en "aviso_pendiente" para
-- confirmarlas con la Facultad (no se resolvieron).
-- =====================================================================

do $$
declare
  v_ord2015 bigint; v_ord2023 bigint; v_res218 bigint; v_acta55 bigint; v_res793 bigint;
  v_escala  bigint; v_prog bigint; v_p15 bigint; v_p23 bigint;
  v_mi1 bigint; v_mi2 bigint; v_mi3 bigint;
  c_inc1 constant text := 'Inconsistencia 1: las micromaestrías dictan 180, 120 y 180 hs, pero el plan reconoce 120, 120 y 240 hs.';
  c_inc2 constant text := 'Inconsistencia 2: se reconoce por la Micro 3, pero no figura con ese nombre en el contenido de esa micro.';
  c_inc3 constant text := 'Inconsistencia 3: la Micro 2 enseña "Economía Circular" (Res. 0218/2024) pero reconoce "Economía Ambiental" (Acta 55).';
  c_inc4 constant text := 'Inconsistencia 4: el Acta 55 y la Res. 0793 la llaman "Herramientas de Planificación Estratégica y Prospectiva".';
  c_inc5 constant text := 'Inconsistencia 5: en la Res. 0793 el seminario de informes ambientales equivale al Taller de Balance Social y el de informes sociales al Taller Ambiental; parece cruzado.';
  c_inc6 constant text := 'Inconsistencia 6: la Res. 0793 menciona "Organizaciones sociales" como obligación aparte del Módulo 4; el plan 2023 no la tiene como tal. Se asignó a "Las organizaciones sociales: Gestión y trabajo en Red".';
begin
  -- -------------------------------------------------------------------
  -- Normativas
  -- -------------------------------------------------------------------
  insert into public.normativas (codigo, tipo, numero, organo, fecha, titulo, aviso_pendiente)
  values ('ORD-004-2015-CS', 'ordenanza', '004/2015', 'CS', null,
          'Plan de estudios 2015 de la MRS', null)
  returning id into v_ord2015;

  insert into public.normativas (codigo, tipo, numero, organo, fecha, titulo, aviso_pendiente)
  values ('ORD-0003-2023-CD', 'ordenanza', '0003/2023', 'CD', null,
          'Plan de estudios 2023 de la MRS',
          'Inconsistencia 7: la Res. 0793 y el Acta 55 citan el plan como Ord. 0010/2024-CS. Parece ser la misma norma ratificada por el Consejo Superior (no confirmado).')
  returning id into v_ord2023;

  insert into public.normativas (codigo, tipo, numero, organo, fecha, titulo)
  values ('RES-0218-2024', 'resolucion', '0218/2024', null, null,
          'Crea el Programa de Posgrado con 3 micromaestrías (480 hs, virtuales, plataforma ECONET)')
  returning id into v_res218;

  insert into public.normativas (codigo, tipo, numero, organo, fecha, titulo, aviso_pendiente)
  values ('ACTA-55-2026', 'acta', '55', null, date '2026-07-30',
          'Equivalencias entre micromaestrías y módulos del plan 2023',
          'Inconsistencia 8: el encabezado tiene fecha 30/07/2026, pero el texto dice que la reunión fue el 27 de julio.')
  returning id into v_acta55;

  insert into public.normativas (codigo, tipo, numero, organo, fecha, titulo)
  values ('RES-0793-2026', 'resolucion', '0793/2026', null, date '2026-10-02',
          'Fin del plan 2015 y equivalencias plan 2015 → plan 2023 (Anexo II)')
  returning id into v_res793;

  -- -------------------------------------------------------------------
  -- Escala de calificación del trabajo final
  -- -------------------------------------------------------------------
  insert into public.escalas_calificacion (nombre, descripcion)
  values ('Escala FCE 0 a 10', 'Escala de calificación del trabajo final (nota entera de 0 a 10)')
  returning id into v_escala;

  insert into public.escala_tramos (escala_id, nota_min, nota_max, concepto, pct_desde, pct_hasta, aprueba) values
    (v_escala, 0,  5,  'No Aprobado',                        0,  59.99, false),
    (v_escala, 6,  6,  'Bueno',                              60, 64.99, true),
    (v_escala, 7,  7,  'Muy Bueno',                          65, 74.99, true),
    (v_escala, 8,  8,  'Distinguido',                        75, 84.99, true),
    (v_escala, 9,  9,  'Sobresaliente',                      85, 94.99, true),
    (v_escala, 10, 10, 'Sobresaliente con Mención de Honor', 95, 100,   true);

  -- -------------------------------------------------------------------
  -- Programa
  -- -------------------------------------------------------------------
  insert into public.programas (codigo, nombre, tipo, plazo_meses, max_recuperatorios, escala_tf_id, observaciones)
  values ('MRS', 'Maestría en Responsabilidad Social y Desarrollo Sostenible', 'maestria', 36, null, v_escala,
          'Cursado híbrido (virtual y presencial solo los viernes). Se puede hacer toda la carrera de forma virtual. Límite de recuperatorios: a confirmar.')
  returning id into v_prog;

  -- -------------------------------------------------------------------
  -- Planes de estudio
  -- -------------------------------------------------------------------
  insert into public.planes_estudio (programa_id, nombre, normativa_id, tiene_trabajo_final, horas_totales, creditos,
                                     duracion_meses, meses_trabajo_final, vigente_hasta, observaciones)
  values (v_prog, 'Plan 2015', v_ord2015, true, 700, 36, 24, 24, date '2027-03-31',
          'Maestría profesional presencial. 8 módulos de 60 hs, seminario optativo de 45 hs, seminario de tesis de 20 hs y 155 hs de asesorías y tutorías para el trabajo final. Hasta el 31/03/2027 se puede egresar con este plan; desde el 01/04/2027 los trayectos pendientes y las readmisiones se tramitan por el plan 2023 (Res. 0793/2026).')
  returning id into v_p15;

  insert into public.planes_estudio (programa_id, nombre, normativa_id, tiene_trabajo_final, horas_totales, creditos,
                                     duracion_meses, meses_trabajo_final, aviso_pendiente, observaciones)
  values (v_prog, 'Plan 2023', v_ord2023, true, 700, null, 24, 12,
          'Inconsistencia 7: figura como Ord. 0003/2023-CD y como Ord. 0010/2024-CS.',
          'Maestría profesional presencial con enfoque de cuádruple valor (ético, social, económico, ambiental). 8 módulos (480 hs) + talleres (540 hs) + trabajo final de 160 hs (700 hs). Hasta 12 meses para aprobar el trabajo final desde que completa el cursado. Sin correlatividades entre módulos.')
  returning id into v_p23;

  update public.planes_estudio set plan_sucesor_id = v_p23 where id = v_p15;

  -- -------------------------------------------------------------------
  -- Micromaestrías (Res. 0218/2024)
  -- -------------------------------------------------------------------
  insert into public.micromaestrias (programa_id, numero, nombre, horas_dictadas, horas_reconocidas, duracion, normativa_id, aviso_pendiente, observaciones)
  values (v_prog, 1, 'Planificación estratégica para la sostenibilidad', 180, 120, '1 cuatrimestre', v_res218, c_inc1,
          'Reconoce Módulo 1 y Módulo 6 (Acta 55). Aprobación: 70% de asistencia a clases virtuales y evaluación aprobada. Certificado Institucional de la Facultad.')
  returning id into v_mi1;

  insert into public.micromaestrias (programa_id, numero, nombre, horas_dictadas, horas_reconocidas, duracion, normativa_id, aviso_pendiente, observaciones)
  values (v_prog, 2, 'Gestión ambiental para la sostenibilidad', 120, 120, '1 semestre', v_res218, c_inc1 || ' ' || c_inc3,
          'Reconoce Módulo 2 y Módulo 3 (Acta 55). Aprobación: 70% de asistencia a clases virtuales y evaluación aprobada. Certificado Institucional de la Facultad.')
  returning id into v_mi2;

  insert into public.micromaestrias (programa_id, numero, nombre, horas_dictadas, horas_reconocidas, duracion, normativa_id, aviso_pendiente, observaciones)
  values (v_prog, 3, 'Gestión estratégica de la sostenibilidad organizacional', 180, 240, '1 semestre', v_res218,
          c_inc1 || ' Inconsistencia 2: "Análisis sistémico" y "Mecanismos para el desarrollo sostenible" se reconocen por esta micro, pero no figuran con ese nombre en su contenido.',
          'Reconoce Módulos 4, 5, 7 y 8 (Acta 55). Aprobación: 70% de asistencia a clases virtuales y evaluación aprobada. Certificado Institucional de la Facultad.')
  returning id into v_mi3;

  -- -------------------------------------------------------------------
  -- Plan 2015: módulos (se califican enteros)
  -- -------------------------------------------------------------------
  insert into public.obligaciones_curriculares (plan_id, codigo, nombre, tipo, horas, creditos, orden, es_calificable, grupo_optativo)
  select v_p15, v.codigo, v.nombre, v.tipo, v.horas, v.creditos, v.orden, true, v.grupo
  from (values
    ('M1', 'Nivelación: Introducción y Fundamentos del Desarrollo Sostenible', 'modulo', 60, 4, 1, null),
    ('M2', 'Enfoque Ambiental 1 – Recursos', 'modulo', 60, 4, 2, null),
    ('M3', 'Enfoque Ambiental 2 – Contaminantes y Legislación', 'modulo', 60, 4, 3, null),
    ('M4', 'Valor Social: Responsabilidad Social hacia las Personas y Comunidad Cercana', 'modulo', 60, 4, 4, null),
    ('M5', 'Valor Social: Responsabilidad Social de las Organizaciones hacia la Sociedad', 'modulo', 60, 4, 5, null),
    ('M6', 'Herramientas de Gestión de las Organizaciones con un Enfoque Sostenible y de Responsabilidad Social', 'modulo', 60, 4, 6, null),
    ('M7', 'Negocios Sostenibles', 'modulo', 60, 4, 7, null),
    ('M8', 'Consumo Sostenible', 'modulo', 60, 4, 8, null),
    ('SEM-INF-AMB', 'Seminario optativo: Informes de Sostenibilidad Ambiental Sectorial I', 'seminario', 45, 3, 9,  'SEMINARIO_OPTATIVO'),
    ('SEM-INF-SOC', 'Seminario optativo: Confección y Auditoría de Informes Sociales',      'seminario', 45, 3, 10, 'SEMINARIO_OPTATIVO'),
    ('SEM-TESIS',   'Seminario de Introducción a la investigación y preparación de tesis',  'seminario', 20, 1, 11, null)
  ) as v(codigo, nombre, tipo, horas, creditos, orden, grupo);

  -- -------------------------------------------------------------------
  -- Plan 2023: módulos (agrupan asignaturas) y talleres
  -- -------------------------------------------------------------------
  insert into public.obligaciones_curriculares (plan_id, codigo, nombre, tipo, horas, orden, es_calificable, micromaestria_id, grupo_optativo)
  select v_p23, v.codigo, v.nombre, v.tipo, v.horas, v.orden, v.calificable,
         case v.micro when 1 then v_mi1 when 2 then v_mi2 when 3 then v_mi3 end, v.grupo
  from (values
    ('M1', 'Módulo 1', 'modulo', 60, 10, false, 1, null),
    ('M2', 'Módulo 2', 'modulo', 60, 20, false, 2, null),
    ('M3', 'Módulo 3', 'modulo', 60, 30, false, 2, null),
    ('M4', 'Módulo 4', 'modulo', 60, 40, false, 3, null),
    ('M5', 'Módulo 5', 'modulo', 60, 50, false, 3, null),
    ('M6', 'Módulo 6', 'modulo', 60, 60, false, 1, null),
    ('M7', 'Módulo 7', 'modulo', 60, 70, false, 3, null),
    ('M8', 'Módulo 8', 'modulo', 60, 80, false, 3, null),
    ('TALLER-MET', 'Taller de Metodología para presentación de Trabajo Final de Maestría', 'taller', 15, 90, true, null, null),
    ('TALLER-AMB', 'Taller Ambiental (optativo)',        'taller', 45, 91, true, null, 'TALLER_OPTATIVO'),
    ('TALLER-BS',  'Taller de Balance Social (optativo)', 'taller', 45, 92, true, null, 'TALLER_OPTATIVO')
  ) as v(codigo, nombre, tipo, horas, orden, calificable, micro, grupo);

  -- Asignaturas de cada módulo del plan 2023
  insert into public.obligaciones_curriculares (plan_id, padre_id, codigo, nombre, tipo, horas, orden, es_calificable, micromaestria_id, aviso_pendiente)
  select v_p23, p.id, v.codigo, v.nombre, 'asignatura', v.horas, p.orden + v.sub, true, p.micromaestria_id, v.aviso
  from (values
    ('M1', 'M1.1', 'Desarrollo Sostenible', 20, 1, null),
    ('M1', 'M1.2', 'Responsabilidad Social. Fundamentos y Gestión', 20, 2, null),
    ('M1', 'M1.3', 'Ética', 20, 3, null),
    ('M2', 'M2.1', 'Cambio Climático: Introducción a los asuntos ambientales', 20, 1, null),
    ('M2', 'M2.2', 'Recursos: Agua, Energía y Biodiversidad', 20, 2, null),
    ('M2', 'M2.3', 'Estándares para la medición de diferentes huellas. Análisis de Ciclo de Vida', 20, 3, null),
    ('M3', 'M3.1', 'Sociología Ambiental', 20, 1, null),
    ('M3', 'M3.2', 'Economía Ambiental', 20, 2, c_inc3),
    ('M3', 'M3.3', 'Legislación Ambiental', 20, 3, null),
    ('M4', 'M4.1', 'Análisis sistémico', 20, 1, c_inc2),
    ('M4', 'M4.2', 'Las organizaciones sociales: Gestión y trabajo en Red', 20, 2, c_inc6),
    ('M4', 'M4.3', 'Capacidades de las Organizaciones Sociales', 20, 3, null),
    ('M5', 'M5.1', 'Modernización del Estado', 20, 1, null),
    ('M5', 'M5.2', 'Transparencia e Integridad en el Sector Público', 20, 2, null),
    ('M5', 'M5.3', 'Mecanismos para el desarrollo sostenible', 20, 3, c_inc2),
    ('M6', 'M6.1', 'Herramientas de Planificación para la sostenibilidad', 20, 1, c_inc4),
    ('M6', 'M6.2', 'Reportes de sostenibilidad', 20, 2, null),
    ('M6', 'M6.3', 'Gestión de indicadores de sostenibilidad', 20, 3, null),
    ('M7', 'M7.1', 'Gestión de Negocios sostenibles', 30, 1, null),
    ('M7', 'M7.2', 'Modelos de Negocios y gestión sostenible', 30, 2, null),
    ('M8', 'M8.1', 'Desarrollo Sostenible y Consumo Responsable', 30, 1, null),
    ('M8', 'M8.2', 'Comunicación para la Sostenibilidad', 30, 2, null)
  ) as v(padre, codigo, nombre, horas, sub, aviso)
  join public.obligaciones_curriculares p on p.plan_id = v_p23 and p.codigo = v.padre;

  -- -------------------------------------------------------------------
  -- Reconocimiento por micromaestría (Acta 55): cada micro reconoce
  -- todas las asignaturas de sus módulos en el plan 2023.
  -- -------------------------------------------------------------------
  insert into public.reglas_reconocimiento (tipo, normativa_id, origen_micromaestria_id, destino_obligacion_id, aviso_pendiente)
  select 'micromaestria', v_acta55, h.micromaestria_id, h.id,
         case h.codigo
           when 'M4.1' then c_inc2
           when 'M5.3' then c_inc2
           when 'M3.2' then c_inc3
           when 'M6.1' then c_inc4
         end
  from public.obligaciones_curriculares h
  where h.plan_id = v_p23 and h.padre_id is not null;

  -- -------------------------------------------------------------------
  -- Equivalencias plan 2015 → plan 2023 (Res. 0793/2026, Anexo II).
  -- Un módulo "completo" se expande a todas sus asignaturas.
  -- -------------------------------------------------------------------
  insert into public.reglas_reconocimiento (tipo, normativa_id, origen_obligacion_id, destino_obligacion_id, aviso_pendiente)
  select 'cambio_plan', v_res793, o.id, d.id,
         nullif(concat_ws(' ',
           case when v.origen in ('SEM-INF-AMB','SEM-INF-SOC') and d.codigo in ('TALLER-AMB','TALLER-BS') then c_inc5 end,
           case when d.codigo = 'M4.2' then c_inc6 end,
           case when d.codigo = 'M6.1' then c_inc4 end), '')
  from (values
    ('M1', 'M1'), ('M1', 'M4.1'),
    ('M2', 'M2'),
    ('M3', 'M3'), ('M3', 'TALLER-AMB'),
    ('M4', 'M4.2'), ('M4', 'M5.1'), ('M4', 'M7'), ('M4', 'M8.2'),
    ('M5', 'M5'), ('M5', 'M1.3'), ('M5', 'M4.2'), ('M5', 'M4.3'), ('M5', 'M7.2'),
    ('M6', 'M6'),
    ('M7', 'M7'), ('M7', 'M8.1'),
    ('M8', 'M8'),
    ('SEM-INF-AMB', 'TALLER-BS'), ('SEM-INF-AMB', 'M6.2'), ('SEM-INF-AMB', 'M6.3'),
    ('SEM-INF-SOC', 'TALLER-AMB'), ('SEM-INF-SOC', 'M6.2'), ('SEM-INF-SOC', 'M6.3'),
    ('SEM-TESIS', 'TALLER-MET')
  ) as v(origen, destino)
  join public.obligaciones_curriculares o on o.plan_id = v_p15 and o.codigo = v.origen
  join public.obligaciones_curriculares x on x.plan_id = v_p23 and x.codigo = v.destino
  -- si el destino es un módulo, se toman sus asignaturas; si no, el propio destino
  join public.obligaciones_curriculares d
    on d.plan_id = v_p23
   and d.es_calificable
   and (d.id = x.id or d.padre_id = x.id);
end;
$$;
