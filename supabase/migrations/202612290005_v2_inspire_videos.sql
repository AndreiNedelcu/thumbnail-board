-- Supabase refuses a DELETE without a WHERE when it comes from the API, and his Mac could not leave the list of his videos. The rest stays as in 202612290002_v2_inspire.sql.
create or replace function public.tb2_inspire_next(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare o tb2_inspire;
begin
  perform pg_advisory_xact_lock(231029);
  insert into tb2_inspire_mac(seen_at) values (now()) on conflict (one) do update set seen_at = now();
  if p ? 'videos' then
    delete from tb2_inspire_videos where true;
    insert into tb2_inspire_videos(k, w, at, place) select v->>'k', v->>'w', (v->>'at')::date, n from jsonb_array_elements(p->'videos') with ordinality x(v, n);
  end if;
  if p ? 'busy' then update tb2_inspire set beat_at = now() where state = 'working' and claim in (select e::uuid from jsonb_array_elements_text(p->'busy') e); end if;
  -- Left half done: the Mac went off, or lost the network. Three times and it is given up.
  update tb2_inspire set state = case when tries < 3 then 'waiting' else 'failed' end, error = case when tries < 3 then null else 'other' end, claim = null
    where state = 'working' and (coalesce((p->>'start')::boolean, false) or beat_at < now() - interval '3 minutes');
  -- One that failed waits a week for him to try again. Then it goes, script and all; if it had found something, that stays.
  update tb2_inspire set state = 'done', script = null, error = null where state = 'failed' and beat_at < now() - interval '7 days' and ideas <> '[]';
  delete from tb2_inspire where state = 'failed' and beat_at < now() - interval '7 days';
  if coalesce((p->>'full')::boolean, false) then return null; end if;
  update tb2_inspire set state = 'working', claim = gen_random_uuid(), tries = tries + 1, beat_at = now(), said = null, ideas = '[]'
    where id = (select id from tb2_inspire where state = 'waiting' order by place limit 1) returning * into o;
  if o.id is null then return null; end if;
  return jsonb_build_object('id', o.id, 'claim', o.claim, 'title', o.title, 'script', o.script, 'video', o.video);
end $$;
