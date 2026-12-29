-- The search in the page (web/search/search.js). The files it searches in are made by pipeline/pack.py; here, where they are kept and what they do not have.
-- It only adds, but for one word of tb2_read: the site that is up goes on working with this applied and nothing else deployed.

-- Read by anybody, like the pictures; written only with service_role.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('search', 'search', true, 20971520, array['application/octet-stream', 'application/json']) on conflict (id) do nothing;

-- The tags put by hand, that change without the Mac knowing: [[id, [tag, …]], …].
create function public.tb2_tags() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(b.id, b.tags) order by b.position desc, b.created_at desc, b.id), '[]') from tb2_board b where jsonb_typeof(b.tags) = 'array' and b.tags <> '[]'
$$;
revoke execute on function public.tb2_tags() from public, anon, authenticated;
grant execute on function public.tb2_tags() to service_role;

-- "sin flecha casco": a word learnt from the records has no kind, and with a null in it the condition was neither true nor false. The helmet went away with the arrow
-- instead of being what he looks for. The rest of tb2_read stays as it is in 202612280002_v2_search.sql.
do $$
declare was text := pg_get_functiondef('public.tb2_read(text)'::regprocedure); now text := replace(was, 'or known and noun > 0 and kind = ''quality''', 'or known and noun > 0 and kind is not distinct from ''quality''');
begin
  if now = was then raise exception 'tb2_read is not the one this migration knows'; end if;
  execute now;
end $$;
