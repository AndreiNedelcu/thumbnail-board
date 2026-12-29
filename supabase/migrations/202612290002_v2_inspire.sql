-- Inspiration for a video: he gives a script, his Mac answers with visual ideas and the thumbnails of his board that would serve each one.
-- It only adds. The scripts are private: nobody but the service role reads these tables, and a script is erased from here as soon as its ideas are ready, or a week after it failed.

create table public.tb2_inspire (
  id uuid primary key default gen_random_uuid(),
  place bigint generated always as identity,               -- the order they were asked in
  title text not null,
  script text,                                             -- empty when it is one of the videos of his Mac: that text never leaves the Mac
  video text,                                              -- the key of that video
  said text,                                               -- the video in one sentence
  ideas jsonb not null default '[]',                       -- [{name, why, ids}], best thumbnails first
  state text not null default 'waiting' check (state in ('waiting', 'working', 'done', 'failed')),
  error text check (error in ('limit', 'gone', 'other')),  -- limit: his plan has no more left for now. gone: the text is no longer on the Mac
  at timestamptz not null default clock_timestamp(),
  claim uuid,                                              -- whoever has it. Without the right one nothing can be written
  tries integer not null default 0,
  beat_at timestamptz,
  check (script is not null or video is not null or state = 'done')
);
create index tb2_inspire_open on public.tb2_inspire (place) where state in ('waiting', 'working');

-- The videos of his Mac that have a script or a transcript: only their names.
create table public.tb2_inspire_videos (k text primary key, w text not null, at date, place integer not null);

-- The last time his Mac was heard.
create table public.tb2_inspire_mac (one boolean primary key default true check (one), seen_at timestamptz not null);

-- p: {title, script} or {video} or {again: id of a failed one} → its id, or null. Asked twice in a row, it is the same one.
create function public.tb2_inspire_ask(p jsonb) returns uuid language plpgsql set search_path = public as $$
declare found_id uuid; name text := p->>'title';
begin
  perform pg_advisory_xact_lock(231029);
  if p ? 'again' then
    update tb2_inspire set state = 'waiting', error = null, tries = 0, claim = null, said = null, ideas = '[]' where id = (p->>'again')::uuid and state = 'failed' returning id into found_id;
    return found_id;
  end if;
  if p ? 'video' then
    select w into name from tb2_inspire_videos where k = p->>'video';
    if name is null then return null; end if;
  end if;
  select id into found_id from tb2_inspire where state in ('waiting', 'working') and video is not distinct from p->>'video' and script is not distinct from p->>'script' limit 1;
  if found_id is null then insert into tb2_inspire(title, script, video) values (name, p->>'script', p->>'video') returning id into found_id; end if;
  return found_id;
end $$;

create function public.tb2_inspire_list(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'on', exists (select 1 from tb2_inspire_mac where seen_at > now() - interval '150 seconds'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'at', i.at, 'state', i.state) order by i.place desc) from (select * from tb2_inspire order by place desc limit 200) i), '[]'),
    'videos', coalesce((select jsonb_agg(jsonb_build_object('k', v.k, 'w', v.w, 'at', v.at) order by v.place) from tb2_inspire_videos v), '[]'))
$$;

-- One of them. A thumbnail he has deleted since then does not come, nor an idea left without any.
create function public.tb2_inspire_get(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('id', i.id, 'title', i.title, 'state', i.state, 'error', i.error)) || jsonb_build_object('video', coalesce(i.said, ''),
    'ideas', coalesce((select jsonb_agg(jsonb_build_object('name', q.idea->>'name', 'why', q.idea->>'why', 'ids', q.ids) order by q.n) from (
      select e.idea, e.n, (select jsonb_agg(b.id order by t.n) from jsonb_array_elements_text(e.idea->'ids') with ordinality t(id, n) join tb2_board b on b.id = t.id) as ids
      from jsonb_array_elements(i.ideas) with ordinality e(idea, n)) q where q.ids is not null), '[]'))
  from tb2_inspire i where i.id = (p->>'id')::uuid
$$;

create function public.tb2_inspire_forget(p jsonb) returns boolean language sql set search_path = public as $$
  with gone as (delete from tb2_inspire where id = (p->>'id')::uuid returning 1) select exists (select 1 from gone)
$$;

-- For the Mac: "I am here", and the next one to do, if any, for nobody else. p:
--   start: it has just started, so whatever was half done was left by the one before
--   busy: [claims it is still working on]    videos: [{k, w, at}], only when they have changed    full: it takes no more for now
create function public.tb2_inspire_next(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare o tb2_inspire;
begin
  perform pg_advisory_xact_lock(231029);
  insert into tb2_inspire_mac(seen_at) values (now()) on conflict (one) do update set seen_at = now();
  if p ? 'videos' then
    delete from tb2_inspire_videos;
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

-- What the Mac has found so far. p: {id, claim, said, ideas, state, error}; what is not named stays. False: it was forgotten, or is somebody else's now.
create function public.tb2_inspire_save(p jsonb) returns boolean language plpgsql set search_path = public as $$
declare next_state text;
begin
  select case when p->>'state' = 'waiting' and tries >= 3 then 'failed' else coalesce(p->>'state', state) end into next_state
    from tb2_inspire where id = (p->>'id')::uuid and state = 'working' and claim = (p->>'claim')::uuid for update;
  if next_state is null then return false; end if;
  update tb2_inspire set said = coalesce(p->>'said', said), ideas = coalesce(p->'ideas', ideas), state = next_state, beat_at = now(),
      error = case when next_state = 'failed' then coalesce(p->>'error', 'other') end,
      script = case when next_state = 'done' then null else script end,
      claim = case when next_state = 'working' then claim end
    where id = (p->>'id')::uuid;
  return true;
end $$;

alter table public.tb2_inspire enable row level security;
alter table public.tb2_inspire_videos enable row level security;
alter table public.tb2_inspire_mac enable row level security;
revoke all on public.tb2_inspire, public.tb2_inspire_videos, public.tb2_inspire_mac from anon, authenticated;
grant all on public.tb2_inspire, public.tb2_inspire_videos, public.tb2_inspire_mac to service_role;
grant usage, select on sequence public.tb2_inspire_place_seq to service_role;
revoke execute on function public.tb2_inspire_ask(jsonb), public.tb2_inspire_list(jsonb), public.tb2_inspire_get(jsonb), public.tb2_inspire_forget(jsonb), public.tb2_inspire_next(jsonb), public.tb2_inspire_save(jsonb) from public, anon, authenticated;
grant execute on function public.tb2_inspire_ask(jsonb), public.tb2_inspire_list(jsonb), public.tb2_inspire_get(jsonb), public.tb2_inspire_forget(jsonb), public.tb2_inspire_next(jsonb), public.tb2_inspire_save(jsonb) to service_role;
