-- =====================================================================
-- 0042 · Velocidad: las reglas de seguridad (RLS) llamaban a es_admin()
-- una vez POR CADA FILA leída. Envolviéndola en (select ...) Postgres la
-- evalúa UNA sola vez por consulta. No cambia quién puede ver qué.
-- =====================================================================

do $$
declare r record; q text; w text; sql text;
begin
  for r in
    select n.nspname, c.relname, p.polname,
           pg_get_expr(p.polqual, p.polrelid) as q, pg_get_expr(p.polwithcheck, p.polrelid) as w
      from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'storage')
       and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~ '(^|[^.])(es_admin|usuario_actual)\(\)'
         or coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~ '(^|[^.])(es_admin|usuario_actual)\(\)')
  loop
    q := regexp_replace(r.q, '(?<!SELECT public\.)(?<!SELECT )\m(es_admin|usuario_actual)\(\)', '(SELECT public.\1())', 'g');
    w := regexp_replace(r.w, '(?<!SELECT public\.)(?<!SELECT )\m(es_admin|usuario_actual)\(\)', '(SELECT public.\1())', 'g');
    sql := format('alter policy %I on %I.%I', r.polname, r.nspname, r.relname);
    if q is not null then sql := sql || format(' using (%s)', q); end if;
    if w is not null then sql := sql || format(' with check (%s)', w); end if;
    execute sql;
  end loop;
end $$;
