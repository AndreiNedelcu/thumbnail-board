-- Inbox v2: the channels it follows, the thumbnails it has found and what he decided about each.
-- tb_* is only read here, or changed through its own functions (tb_save, tb_decide).

create table public.tb2_channels (
  id text primary key check (id ~ '^UC[A-Za-z0-9_-]{22}$'),
  name text not null default '',
  source text not null check (source in ('board','near')),
  -- trial = found near his channels, still to show that its look is his
  state text not null default 'follow' check (state in ('follow','trial','paused')),
  via text,                                   -- the kept video whose search found it
  norm real,                                  -- views its videos usually reach
  visited_at timestamptz,
  created_at timestamptz not null default now()
);
create index tb2_channels_due on public.tb2_channels(visited_at nulls first) where state <> 'paused';

-- The board only knows channels by name. tries = videos already asked without an answer (deleted from YouTube).
create table public.tb2_channel_names (
  name text primary key,
  channel_id text references public.tb2_channels(id),
  tries integer not null default 0
);

-- Every video found, for good: that is what stops a decided or discarded one from coming back.
create table public.tb2_candidates (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{11}$'),
  channel_id text,
  channel text not null default '',
  title text not null default '',
  published_at timestamptz,
  views bigint,
  pace real,                                  -- views against what this channel usually has at that age; 1 = normal
  hash text not null,
  image_url text not null,
  width integer,
  height integer,
  kb real,
  stored boolean not null default true,       -- its picture is still in the bucket
  -- open = in the inbox or waiting for it; out = it made room for better ones, he never decided
  state text not null default 'open' check (state in ('open','kept','dropped','out')),
  score real,                                 -- chance that he keeps it (0-1), from the pictures; null until the Mac ranks it
  near text[] not null default '{}',          -- other open ones with the same look
  found_at timestamptz not null default now(),
  ranked_at timestamptz,
  seen_at timestamptz,
  decided_at timestamptz
);
create index tb2_candidates_open on public.tb2_candidates(found_at) where state = 'open';
create index tb2_candidates_channel on public.tb2_candidates(channel_id);
create index tb2_candidates_hash on public.tb2_candidates(hash);

create table public.tb2_searches (video_id text primary key, at timestamptz not null default now(), found integer not null default 0);
create table public.tb2_inbox_runs (at timestamptz primary key default clock_timestamp(), units integer not null, searches integer not null, stats jsonb not null);

-- What he does with each channel. An old rejection counts a quarter: approving some used to reject everything else shown.
create view public.tb2_channel_taste with (security_invoker = true) as
  with kept as (
    select coalesce(v.data->>'channelId', n.channel_id) as id, count(*) as n
    from public.tb_videos v left join public.tb2_channel_names n on n.name = v.data->>'channel'
    where v.status = 'board' and v.deleted_at is null group by 1
  ), old as (
    select v.data->>'channelId' as id, count(*) as n from public.tb_videos v
    where v.status = 'rejected' and not exists (select 1 from public.tb2_candidates c where c.id = v.id) group by 1
  ), dropped as (
    select c.channel_id as id, count(*) as n from public.tb2_candidates c where c.state = 'dropped' group by 1
  )
  select c.id, coalesce(k.n, 0) as kept, coalesce(o.n, 0) as old_refused, coalesce(d.n, 0) as dropped,
    ((coalesce(k.n, 0) + 1) / (coalesce(k.n, 0) + .25 * coalesce(o.n, 0) + coalesce(d.n, 0) + 2))::real as weight
  from public.tb2_channels c left join kept k on k.id = c.id left join old o on o.id = c.id left join dropped d on d.id = c.id;

-- First order, until the picture is ranked: the chance fitted on his 27 approvals and 789 rejections (AUC .64; by views it is .49).
create function public.tb2_first(weight real, kb real) returns real language sql immutable as $$
  select (1 / (1 + exp(-(-2.70 + 2.16 * coalesce(weight, .5) - .37 * ln(greatest(coalesce(kb, 200), 20))))))::real;
$$;

-- What orders the inbox: the chance, losing half every three weeks, with a small push for views.
create view public.tb2_inbox_open with (security_invoker = true) as
  select c.*, (coalesce(c.score, public.tb2_first(t.weight, c.kb))
      * power(.5, extract(epoch from now() - c.found_at) / 1814400)
      * (1 + .1 * least(2, greatest(-1, ln(greatest(coalesce(c.pace, 1), .01)) / ln(2)))))::real as value
  from public.tb2_candidates c left join public.tb2_channel_taste t on t.id = c.channel_id
  -- Saved by hand or decided on the old page a moment ago: it is gone at once.
  where c.state = 'open' and not exists (select 1 from public.tb_videos v where v.id = c.id and (v.status <> 'inbox' or v.deleted_at is not null));

-- Start of a run: learns from what changed on the board, then hands out the work. p: {channels, names, trials}
create function public.tb2_inbox_due(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare chans jsonb; names jsonb; seed jsonb;
begin
  perform pg_advisory_xact_lock(231028);
  -- Whatever waits in the old inbox competes here too.
  insert into tb2_candidates(id, channel_id, channel, title, published_at, views, hash, image_url, width, height, found_at)
    select v.id, v.data->>'channelId', coalesce(v.data->>'channel',''), coalesce(v.data->>'title',''), (v.data->>'publishedAt')::timestamptz,
      (v.data->>'viewsRaw')::bigint, v.data->>'imageHash', v.data->>'thumbnailUrl', (v.data->>'imageWidth')::integer, (v.data->>'imageHeight')::integer, v.created_at
    from tb_videos v where v.status = 'inbox' and v.deleted_at is null and v.data->>'imageHash' is not null and v.data->>'thumbnailUrl' is not null
    on conflict do nothing;
  -- Decided somewhere else (the old page, the extension): not open any more.
  update tb2_candidates c set state = case when v.status in ('board','pending') and v.deleted_at is null then 'kept' else 'dropped' end, decided_at = now()
    from tb_videos v where v.id = c.id and ((c.state in ('open','out') and (v.status in ('board','pending','rejected') or v.deleted_at is not null))
      or (c.state = 'dropped' and v.status = 'board' and v.deleted_at is null));       -- refused here, then saved by hand: he likes it

  insert into tb2_channels(id, name, source)
    select distinct on (v.data->>'channelId') v.data->>'channelId', coalesce(v.data->>'channel',''), 'board' from tb_videos v
    where v.status = 'board' and v.deleted_at is null and v.data->>'channelId' ~ '^UC[A-Za-z0-9_-]{22}$'
    on conflict (id) do update set source = 'board', state = case when tb2_channels.state = 'trial' then 'follow' else tb2_channels.state end
      where tb2_channels.source <> 'board' or tb2_channels.state = 'trial';
  insert into tb2_channel_names(name, channel_id)
    select v.data->>'channel', max(c.id) from tb_videos v left join tb2_channels c on c.id = v.data->>'channelId'
    where v.status = 'board' and v.deleted_at is null and coalesce(v.data->>'channel','') <> '' group by 1
    on conflict (name) do update set channel_id = excluded.channel_id where tb2_channel_names.channel_id is null and excluded.channel_id is not null;

  -- Paused: blocked by him, refused again and again, or a trial whose pictures never made the cut.
  update tb2_channels c set state = n.state from (
    select c.id, case
      when exists (select 1 from tb_settings s, jsonb_array_elements(s.value) b where s.name = 'blocked_channels' and b->>'channelId' = c.id) then 'paused'
      when t.weight < case when c.source = 'near' then .2 else .12 end then 'paused'   -- a new one: four refused, none kept
      when c.source = 'board' or t.kept > 0 then 'follow'
      when r.good > 0 then 'follow'
      when r.ranked >= 3 or (c.state = 'trial' and c.created_at < now() - interval '30 days') then 'paused'
      else c.state end as state
    from tb2_channels c join tb2_channel_taste t on t.id = c.id
    left join lateral (select count(*) as ranked, count(*) filter (where k.score >= .03) as good from tb2_candidates k where k.channel_id = c.id and k.score is not null) r on true
  ) n where n.id = c.id and n.state <> c.state;

  with due as (
    select c.id from tb2_channels c join tb2_channel_taste t on t.id = c.id
    where c.state <> 'paused' and (c.visited_at is null or c.visited_at < now() - interval '23 hours')
    order by c.visited_at nulls first, t.weight desc, c.id limit least(100, coalesce((p->>'channels')::integer, 40))
  ), taken as (
    update tb2_channels c set visited_at = now() from due where due.id = c.id returning c.id, c.name, c.state
  ) select coalesce(jsonb_agg(to_jsonb(taken)), '[]') into chans from taken;

  -- One video per board channel whose id is still unknown.
  with pick as (
    select n.name, (select v.id from tb_videos v where v.status = 'board' and v.deleted_at is null and v.data->>'channel' = n.name order by v.position desc offset n.tries limit 1) as video
    from tb2_channel_names n where n.channel_id is null and n.tries < 5 order by n.tries, n.name limit least(50, coalesce((p->>'names')::integer, 50))
  ), asked as (
    update tb2_channel_names n set tries = n.tries + 1 from pick where pick.name = n.name returning n.name, pick.video
  ) select coalesce(jsonb_agg(to_jsonb(asked)) filter (where video is not null), '[]') into names from asked;

  -- The next kept thumbnail to look around: the latest he approved, then his saved ones, then any of the board.
  if (select count(*) from tb2_channels where state = 'trial') < coalesce((p->>'trials')::integer, 60)
     and (select count(*) from tb2_channels where source = 'near' and state <> 'paused') < 300
     and (select count(*) from tb2_searches where at > now() - interval '24 hours') < 30 then
    with s as (
      insert into tb2_searches(video_id) select v.id from tb_videos v left join tb_favorites f on f.video_id = v.id
      where v.status = 'board' and v.deleted_at is null and length(coalesce(v.data->>'title','')) > 8 and not exists (select 1 from tb2_searches q where q.video_id = v.id)
      order by (v.data->>'approvedAt') desc nulls last, f.created_at desc nulls last, random() limit 1 returning video_id
    ) select jsonb_build_object('video', s.video_id, 'title', v.data->>'title') into seed from s join tb_videos v on v.id = s.video_id;
  end if;
  return jsonb_build_object('channels', chans, 'names', names, 'seed', seed);
end $$;

-- Of these video ids, the ones never seen before, plus the open ones (their views are refreshed). p: {ids}
create function public.tb2_inbox_known(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'known', coalesce((select jsonb_agg(i.id) from jsonb_array_elements_text(p->'ids') i(id)
      where exists (select 1 from tb_videos v where v.id = i.id) or exists (select 1 from tb2_candidates c where c.id = i.id)), '[]'),
    'open', coalesce((select jsonb_agg(c.id) from tb2_candidates c where c.state = 'open' and p->'ids' ? c.id), '[]'));
$$;

-- What a run brought. `again` = could not be visited, try in three hours; `small` = a trial too small to follow.
-- p: {channels: [{id, name, norm, again, small}], names: [{name, id, channel}], items: [...], views: [{id, views, pace}], near: [{id, name}] best first, take, seed, run: {units, searches, stats}}
create function public.tb2_inbox_add(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare added integer; fresh integer := 0;
begin
  perform pg_advisory_xact_lock(231028);
  update tb2_channels c set name = coalesce(nullif(x.name,''), c.name), norm = coalesce(x.norm, c.norm),
      visited_at = case when x.again then now() - interval '20 hours' else c.visited_at end, state = case when x.small and c.state = 'trial' then 'paused' else c.state end
    from jsonb_to_recordset(coalesce(p->'channels','[]')) as x(id text, name text, norm real, again boolean, small boolean) where x.id = c.id;
  insert into tb2_channels(id, name, source) select distinct on (x.id) x.id, x.channel, 'board' from jsonb_to_recordset(coalesce(p->'names','[]')) as x(name text, id text, channel text)
    on conflict (id) do update set source = 'board', state = case when tb2_channels.state = 'trial' then 'follow' else tb2_channels.state end;
  update tb2_channel_names n set channel_id = x.id from jsonb_to_recordset(coalesce(p->'names','[]')) as x(name text, id text) where x.name = n.name;

  insert into tb2_candidates(id, channel_id, channel, title, published_at, views, pace, hash, image_url, width, height, kb, state)
    select distinct on (x.hash) x.id, x.channel_id, x.channel, x.title, x.published_at, x.views, x.pace, x.hash, x.image_url, x.width, x.height, x.kb,
      -- The same picture is already on the board, decided or waiting.
      case when exists (select 1 from tb_videos v where v.data->>'imageHash' = x.hash) or exists (select 1 from tb2_candidates c where c.hash = x.hash)
        or exists (select 1 from tb2_variants a where a.hash = x.hash) then 'out' else 'open' end
    from jsonb_to_recordset(coalesce(p->'items','[]')) as x(id text, channel_id text, channel text, title text, published_at timestamptz, views bigint, pace real, hash text, image_url text, width integer, height integer, kb real)
    where not exists (select 1 from tb_videos v where v.id = x.id)
    order by x.hash, x.published_at on conflict do nothing;
  get diagnostics added = row_count;
  update tb2_candidates c set views = x.views, pace = x.pace from jsonb_to_recordset(coalesce(p->'views','[]')) as x(id text, views bigint, pace real) where x.id = c.id and c.state = 'open';

  insert into tb2_channels(id, name, source, state, via)
    select x.value->>'id', x.value->>'name', 'near', 'trial', p->>'seed' from jsonb_array_elements(coalesce(p->'near','[]')) with ordinality x
    where not exists (select 1 from tb2_channels c where c.id = x.value->>'id') and not exists (select 1 from tb_videos v where v.status = 'rejected' and v.data->>'channelId' = x.value->>'id')
    order by x.ordinality limit coalesce((p->>'take')::integer, 8) on conflict do nothing;
  get diagnostics fresh = row_count;
  update tb2_searches set found = fresh where video_id = p->>'seed';
  if p ? 'run' then
    insert into tb2_inbox_runs(units, searches, stats) values((p#>>'{run,units}')::integer, (p#>>'{run,searches}')::integer, coalesce(p#>'{run,stats}','{}'));
    delete from tb2_inbox_runs where at < now() - interval '60 days';
  end if;
  return jsonb_build_object('added', added, 'near', fresh);
end $$;

-- Makes room, so it never fills up, and says which pictures nothing uses any more. What he has seen waits for him a month.
create function public.tb2_inbox_tidy(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare pushed integer; hashes jsonb;
begin
  perform pg_advisory_xact_lock(231028);
  with place as (
    select o.id, o.score, o.seen_at, o.found_at,
      exists (select 1 from tb_settings s, jsonb_array_elements(s.value) b where s.name = 'blocked_channels' and b->>'channelId' = o.channel_id) as blocked,
      row_number() over (partition by o.score is null, o.seen_at is null order by o.value desc, o.id) as n
    from tb2_inbox_open o
  ), gone as (
    select id from place where
      (seen_at is null and score is not null and (score < .03 or n > coalesce((p->>'ranked')::integer, 200) or found_at < now() - interval '60 days'))
      or (seen_at is null and score is null and n > coalesce((p->>'waiting')::integer, 1200))
      or seen_at < now() - interval '30 days' or blocked
  ) update tb2_candidates c set state = 'out' from gone where gone.id = c.id;
  get diagnostics pushed = row_count;
  select coalesce(jsonb_agg(h), '[]') into hashes from (
    select distinct c.hash as h from tb2_candidates c
    where c.stored and (c.state = 'out' or (c.state = 'dropped' and c.decided_at < now() - interval '30 days'))
      and not exists (select 1 from tb_videos v where v.data->>'imageHash' = c.hash)
      and not exists (select 1 from tb2_variants a where a.hash = c.hash)
      and not exists (select 1 from tb2_candidates k where k.hash = c.hash and (k.state in ('open','kept') or (k.state = 'dropped' and k.decided_at >= now() - interval '30 days')))
    limit least(200, coalesce((p->>'free')::integer, 200))
  ) t;
  return jsonb_build_object('pushed', pushed, 'free', hashes);
end $$;

create function public.tb2_inbox_freed(p jsonb) returns jsonb language plpgsql set search_path = public as $$
begin
  update tb2_candidates c set stored = false where p->'hashes' ? c.hash and c.state in ('out','dropped');
  delete from tb2_images i where p->'hashes' ? i.hash and not exists (select 1 from tb2_variants a where a.hash = i.hash) and not exists (select 1 from tb_videos v where v.data->>'imageHash' = i.hash);
  return '{"ok": true}';
end $$;

create function public.tb2_inbox_list(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 't', o.title, 'c', o.channel, 'n', o.views, 'h', o.hash, 'l', case when i.light then 1 else 0 end,
      'd', o.published_at, 'channel_id', coalesce(o.channel_id, o.channel), 'near', o.near, 'seen', o.seen_at is not null, 'ranked', o.score is not null, 'value', o.value)
    order by o.value desc, o.id), '[]')
  from tb2_inbox_open o left join tb2_images i on i.hash = o.hash;
$$;

-- Only what is named is decided. p: {keep, drop, seen}
create function public.tb2_inbox_decide(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare c tb2_candidates; kept text[] := '{}'; dropped text[] := '{}'; missing text[] := '{}'; vid text; st text; gone timestamptz; n integer;
begin
  perform pg_advisory_xact_lock(231028);
  for vid in select distinct jsonb_array_elements_text(coalesce(p->'keep','[]')) loop
    select * into c from tb2_candidates where id = vid;
    -- Without its picture it would come back empty: better to say no.
    if not found or not c.stored then missing := missing || vid; continue; end if;
    select status, deleted_at into st, gone from tb_videos where id = vid;
    if found and gone is not null then missing := missing || vid; continue; end if;
    if st = 'inbox' then perform tb_decide(array[vid], 'board');
    elsif st is null then
      perform tb_save(jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', vid, 'title', c.title, 'channel', c.channel, 'channelId', c.channel_id,
        'views', case when c.views >= 1000000 then regexp_replace(round(c.views / 1000000.0, 1)::text, '\.0$', '') || 'M' when c.views >= 1000 then regexp_replace(round(c.views / 1000.0, 1)::text, '\.0$', '') || 'K' else c.views::text end,
        'viewsRaw', c.views, 'publishedAt', c.published_at, 'imageHash', c.hash, 'imageWidth', c.width, 'imageHeight', c.height, 'thumbnailUrl', c.image_url,
        'archivedAt', c.found_at, 'addedAt', c.found_at, 'approvedAt', now(), 'tags', '[]'::jsonb))), 'add', 'board');
    elsif st = 'rejected' then missing := missing || vid; continue;
    end if;
    insert into tb2_images(hash, width, height) values(c.hash, coalesce(c.width, 1280), coalesce(c.height, 720)) on conflict do nothing;
    update tb2_candidates set state = 'kept', decided_at = now() where id = vid;
    kept := kept || vid;
  end loop;
  for vid in select distinct jsonb_array_elements_text(coalesce(p->'drop','[]')) loop
    update tb2_candidates set state = 'dropped', decided_at = now() where id = vid and state in ('open','out');
    get diagnostics n = row_count;
    if n = 0 then missing := missing || vid; continue; end if;
    perform tb_decide(array[vid], 'rejected');           -- only does something for the ones that came from the old inbox
    dropped := dropped || vid;
  end loop;
  update tb2_candidates set seen_at = now() where state = 'open' and seen_at is null and coalesce(p->'seen','[]') ? id;
  return jsonb_build_object('ok', true, 'kept', to_jsonb(kept), 'dropped', to_jsonb(dropped), 'missing', to_jsonb(missing));
end $$;

-- Everything the Mac needs to learn his taste and rank what is open. `due` = there is something new to rank or to learn from.
create function public.tb2_inbox_to_rank(p jsonb) returns jsonb language plpgsql stable set search_path = public as $$
declare due boolean;
begin
  select exists (select 1 from tb2_candidates where state = 'open' and score is null)
    or coalesce((select max(decided_at) from tb2_candidates) > (select max(ranked_at) from tb2_candidates), false) into due;
  if not due and not coalesce((p->>'all')::boolean, false) then return '{"due": false}'; end if;
  return jsonb_build_object('due', due,
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'hash', c.hash, 'url', c.image_url, 'channel', coalesce(c.channel_id, c.channel)) order by c.id)
      from tb2_candidates c where c.state = 'open'), '[]'),
    -- kept: 1 = on the board by hand, 2 = approved from the inbox. no: 1 = he dropped it, 0 = an old rejection
    'kept', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'hash', v.data->>'imageHash', 'url', v.data->>'thumbnailUrl', 'channel', coalesce(v.data->>'channelId', n.channel_id, v.data->>'channel'),
        'k', case when v.data ? 'outlierScore' or c.id is not null then 2 else 1 end) order by v.position)
      from tb_videos v left join tb2_channel_names n on n.name = v.data->>'channel' left join tb2_candidates c on c.id = v.id
      where v.status = 'board' and v.deleted_at is null and v.data->>'imageHash' is not null), '[]'),
    'no', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', v.id, 'hash', v.data->>'imageHash', 'url', v.data->>'thumbnailUrl', 'channel', coalesce(v.data->>'channelId', v.data->>'channel'), 'k', 0) as x
        from tb_videos v where v.status = 'rejected' and v.data->>'imageHash' is not null and not exists (select 1 from tb2_candidates c where c.id = v.id)
      union all select jsonb_build_object('id', c.id, 'hash', c.hash, 'url', c.image_url, 'channel', coalesce(c.channel_id, c.channel), 'k', 1)
        from tb2_candidates c where c.state = 'dropped') q), '[]'));
end $$;

-- p: {scores: {id: chance}, near: {id: [ids]}}. The good ones get a row in tb2_images, so their light copies are made.
create function public.tb2_inbox_ranked(p jsonb) returns jsonb language plpgsql set search_path = public as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(231028);
  update tb2_candidates c set score = (s.value #>> '{}')::real, ranked_at = now(),
      near = coalesce((select array_agg(e) from jsonb_array_elements_text(p->'near'->c.id) e), '{}')
    from jsonb_each(p->'scores') s where s.key = c.id and c.state = 'open';
  get diagnostics n = row_count;
  insert into tb2_images(hash, width, height) select c.hash, coalesce(c.width, 1280), coalesce(c.height, 720) from tb2_candidates c
    where c.state = 'open' and c.score >= .03 on conflict do nothing;
  return jsonb_build_object('ok', true, 'ranked', n);
end $$;

alter table public.tb2_channels enable row level security;
alter table public.tb2_channel_names enable row level security;
alter table public.tb2_candidates enable row level security;
alter table public.tb2_searches enable row level security;
alter table public.tb2_inbox_runs enable row level security;
revoke all on public.tb2_channels, public.tb2_channel_names, public.tb2_candidates, public.tb2_searches, public.tb2_inbox_runs, public.tb2_channel_taste, public.tb2_inbox_open from anon, authenticated;
grant all on public.tb2_channels, public.tb2_channel_names, public.tb2_candidates, public.tb2_searches, public.tb2_inbox_runs to service_role;
grant select on public.tb2_channel_taste, public.tb2_inbox_open to service_role;
revoke execute on function public.tb2_first(real,real), public.tb2_inbox_due(jsonb), public.tb2_inbox_known(jsonb), public.tb2_inbox_add(jsonb), public.tb2_inbox_tidy(jsonb), public.tb2_inbox_freed(jsonb),
  public.tb2_inbox_list(jsonb), public.tb2_inbox_decide(jsonb), public.tb2_inbox_to_rank(jsonb), public.tb2_inbox_ranked(jsonb) from public, anon, authenticated;
grant execute on function public.tb2_first(real,real), public.tb2_inbox_due(jsonb), public.tb2_inbox_known(jsonb), public.tb2_inbox_add(jsonb), public.tb2_inbox_tidy(jsonb), public.tb2_inbox_freed(jsonb),
  public.tb2_inbox_list(jsonb), public.tb2_inbox_decide(jsonb), public.tb2_inbox_to_rank(jsonb), public.tb2_inbox_ranked(jsonb) to service_role;
