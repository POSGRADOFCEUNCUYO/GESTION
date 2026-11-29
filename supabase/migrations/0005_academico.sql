-- =====================================================================
-- 0005 · Calificaciones, regularidades, reconocimientos, optativas,
--        certificados de micromaestría y trabajo final
-- Todo pertenece al ESTUDIANTE (no a una cohorte), para que se conserve
-- cuando es readmitido en otra cohorte.
-- Postgres estándar (portable).
-- =====================================================================

-- Intentos de examen (regular o recuperatorio).
create table public.intentos_examen (
  id                 bigint generated always as identity primary key,
  estudiante_id      bigint not null references public.estudiantes(id) on delete cascade,
  obligacion_id      bigint not null references public.obligaciones_curriculares(id),
  tipo               text not null default 'regular' check (tipo in ('regular','recuperatorio')),
  nro_recuperatorio  int,
  fecha_examen       date,
  calificacion_texto text,
  -- Se calcula sola: 'aprobado' | 'desaprobado' | 'ausente' | NULL (= sin nota)
  resultado          text generated always as (public.normalizar_calificacion(calificacion_texto)) stored,
  inscripcion_id     bigint references public.inscripciones(id) on delete set null,  -- informativo
  observaciones      text,
  creado_por         uuid default public.usuario_actual(),
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now(),
  check ((tipo = 'regular' and nro_recuperatorio is null) or
         (tipo = 'recuperatorio' and nro_recuperatorio >= 1))
);
create index on public.intentos_examen (estudiante_id, obligacion_id);

-- Fecha de regularidad: una por estudiante y obligación (no por intento).
create table public.regularidades (
  estudiante_id     bigint not null references public.estudiantes(id) on delete cascade,
  obligacion_id     bigint not null references public.obligaciones_curriculares(id),
  fecha_regularidad date not null,
  observaciones     text,
  actualizado_en    timestamptz not null default now(),
  primary key (estudiante_id, obligacion_id)
);

-- Reconocimientos: obligaciones aprobadas SIN cursarlas.
-- (El cursado directo no se guarda acá: sale de los intentos de examen.)
create table public.reconocimientos (
  id                   bigint generated always as identity primary key,
  estudiante_id        bigint not null references public.estudiantes(id) on delete cascade,
  obligacion_id        bigint not null references public.obligaciones_curriculares(id),
  via                  text not null check (via in ('micromaestria','cambio_plan')),
  regla_id             bigint references public.reglas_reconocimiento(id),
  micromaestria_id     bigint references public.micromaestrias(id),
  obligacion_origen_id bigint references public.obligaciones_curriculares(id),
  normativa_id         bigint references public.normativas(id),
  resolucion           text,
  fecha                date not null default current_date,
  anulado              boolean not null default false,
  observaciones        text,
  creado_en            timestamptz not null default now(),
  actualizado_en       timestamptz not null default now()
);
create unique index reconocimientos_unico
  on public.reconocimientos (estudiante_id, obligacion_id, via) where not anulado;

-- Elección de optativa (ej.: Taller Ambiental o Taller de Balance Social).
create table public.elecciones_optativas (
  estudiante_id  bigint not null references public.estudiantes(id) on delete cascade,
  plan_id        bigint not null references public.planes_estudio(id),
  grupo_optativo text   not null,
  obligacion_id  bigint not null references public.obligaciones_curriculares(id),
  creado_en      timestamptz not null default now(),
  primary key (estudiante_id, plan_id, grupo_optativo)
);

-- Aprobación y certificado de micromaestría.
create table public.certificados_micro (
  id               bigint generated always as identity primary key,
  estudiante_id    bigint not null references public.estudiantes(id) on delete cascade,
  micromaestria_id bigint not null references public.micromaestrias(id),
  fecha_aprobacion date,
  asistencia_pct   numeric(5,2) check (asistencia_pct between 0 and 100),
  nro_certificado  text,
  fecha_emision    date,
  observaciones    text,
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  unique (estudiante_id, micromaestria_id)
);

-- Trabajo final: uno por estudiante y programa.
create table public.trabajos_finales (
  id             bigint generated always as identity primary key,
  estudiante_id  bigint not null references public.estudiantes(id) on delete cascade,
  programa_id    bigint not null references public.programas(id),
  titulo         text,
  director       text,
  codirector     text,
  estado_avance  text not null default 'sin_iniciar'
                 check (estado_avance in ('sin_iniciar','en_elaboracion','presentado','en_evaluacion','finalizado')),
  observaciones  text,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (estudiante_id, programa_id)
);

-- Cada presentación/defensa del trabajo final (se puede volver a rendir).
create table public.tf_instancias (
  id                 bigint generated always as identity primary key,
  trabajo_final_id   bigint not null references public.trabajos_finales(id) on delete cascade,
  numero             int not null default 1 check (numero >= 1),
  fecha_presentacion date,
  fecha_defensa      date,
  tribunal           text,
  nota               int check (nota between 0 and 10),
  observaciones      text,
  creado_en          timestamptz not null default now(),
  actualizado_en     timestamptz not null default now(),
  unique (trabajo_final_id, numero)
);

-- ---------------------------------------------------------------------
-- Escala: concepto y aprobación a partir de la nota.
-- Si el programa no tiene escala cargada, aprueba con 6 o más.
-- ---------------------------------------------------------------------
create or replace function public.concepto_nota(p_escala_id bigint, p_nota int)
returns text
language sql stable
as $$
  select concepto from public.escala_tramos
   where escala_id = p_escala_id and p_nota between nota_min and nota_max
   limit 1
$$;

create or replace function public.nota_aprueba(p_escala_id bigint, p_nota int)
returns boolean
language sql stable
as $$
  select case when p_nota is null then null else
    coalesce((select aprueba from public.escala_tramos
               where escala_id = p_escala_id and p_nota between nota_min and nota_max
               limit 1),
             p_nota >= 6)
  end
$$;

-- ---------------------------------------------------------------------
-- Validaciones
-- ---------------------------------------------------------------------

-- Notas y reconocimientos solo en obligaciones calificables;
-- y respeta el máximo de recuperatorios del programa.
create or replace function public.tg_validar_intento()
returns trigger
language plpgsql
as $$
declare
  v_calificable boolean;
  v_max int;
begin
  select o.es_calificable, p.max_recuperatorios
    into v_calificable, v_max
    from public.obligaciones_curriculares o
    join public.planes_estudio pl on pl.id = o.plan_id
    join public.programas p on p.id = pl.programa_id
   where o.id = new.obligacion_id;

  if not v_calificable then
    raise exception 'Esta obligación agrupa asignaturas: cargá la nota en cada asignatura.';
  end if;

  if tg_table_name = 'intentos_examen' and v_max is not null then
    if (to_jsonb(new) ->> 'tipo') = 'recuperatorio'
       and (to_jsonb(new) ->> 'nro_recuperatorio')::int > v_max then
      raise exception 'El programa permite como máximo % recuperatorio(s).', v_max;
    end if;
  end if;
  return new;
end;
$$;
create trigger validar_intento before insert or update on public.intentos_examen
  for each row execute function public.tg_validar_intento();
create trigger validar_reconocimiento before insert or update on public.reconocimientos
  for each row execute function public.tg_validar_intento();

-- La optativa elegida tiene que ser de ese plan y de ese grupo.
create or replace function public.tg_validar_eleccion()
returns trigger
language plpgsql
as $$
begin
  if not exists (select 1 from public.obligaciones_curriculares
                  where id = new.obligacion_id
                    and plan_id = new.plan_id
                    and grupo_optativo = new.grupo_optativo) then
    raise exception 'La opción elegida no pertenece a ese grupo optativo del plan.';
  end if;
  return new;
end;
$$;
create trigger validar_eleccion before insert or update on public.elecciones_optativas
  for each row execute function public.tg_validar_eleccion();
