-- The board as files behind the CDN: a visit does not wait for the database. `POST /publish` writes them (supabase/functions/board-v2/publish.mjs); here, how it knows
-- that there is something to write, and which files are in use. It only adds. His tables (tb_videos, tb_favorites) are only read: nothing is put on them.
--   search/now.bin       which files there are, the first 60 thumbnails and the words of the home
--   search/<name>.bin    the whole list, as GET /board gives it but without the stars; and the ones of the pipeline (pipeline/pack.py)

create table public.tb2_files (
  name text primary key,
  kind text not null check (kind in ('board', 'similar', 'index', 'looks')),
  left_at timestamptz                           -- null while it is in use. Then it stays a day, for a page that opens with an old now.bin
);
-- One row: what the published list has, and whose turn it is to write it. Two at a time could leave the older one on top of the newer one.
create table public.tb2_publishing (
  one boolean primary key default true check (one),
  mark text, at timestamptz,                    -- the mark of the board that is published, and from when it is
  turn bigint not null default 0, since timestamptz,
  asked timestamptz                             -- the last time POST /publish was called from here
);
insert into public.tb2_publishing default values;

alter table public.tb2_files enable row level security;
alter table public.tb2_publishing enable row level security;
revoke all on public.tb2_files, public.tb2_publishing from anon, authenticated;
grant all on public.tb2_files, public.tb2_publishing to service_role;

-- A mark of everything the list shows, only by reading: it is another one when a thumbnail comes, goes, changes or moves, and when one is saved or not any more.
-- Every function that writes in tb_videos moves `updated_at`. They are sums, and not the latest date: one that began before and ends after the last look counts too.
create function public.tb2_board_mark() returns text language sql stable set search_path = public as $$
  select concat_ws(' ',
    (select count(*) || ':' || coalesce(sum(hashtextextended(v.id || ' ' || v.position || ' ' || extract(epoch from v.updated_at), 0)), 0) from tb_videos v where v.status = 'board' and v.deleted_at is null),
    (select count(*) || ':' || coalesce(sum(hashtextextended(f.video_id, 0)), 0) from tb_favorites f),
    (select count(*) || ':' || coalesce(sum(hashtextextended(a.id || ' ' || a.hash || ' ' || (a.saved_at is not null), 0)), 0) from tb2_variants a where a.deleted_at is null),
    (select count(*) from tb2_images i where i.light),
    (select string_agg(f.name, ' ' order by f.kind) from tb2_files f where f.left_at is null and f.kind <> 'board'))
$$;

-- Calls POST /publish, with the two secrets of supabase/schedule.sql, once every ten seconds at most. pg_net sends it when the transaction is over; where there is
-- no pg_net (a test, this Mac) it does nothing. It never fails: the clock asks again.
create function public.tb2_ask_publish() returns void language plpgsql security definer set search_path = '' as $$
declare address text; token text;
begin
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return; end if;
  perform 1 from public.tb2_publishing where asked is null or asked < now() - interval '10 seconds' for update skip locked; if not found then return; end if;
  execute 'select max(decrypted_secret) filter (where name = ''tb_api_url''), max(decrypted_secret) filter (where name = ''tb_auth_token'') from vault.decrypted_secrets' into address, token;
  if address is null or token is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 60000)'
    using replace(address, '/board-api', '/board-v2') || '/publish', jsonb_build_object('Content-Type', 'application/json', 'X-Auth-Token', token), '{}'::jsonb;
  update public.tb2_publishing set asked = now();
exception when others then raise warning 'tb2_ask_publish: %', sqlerrm;
end $$;

-- Takes the turn and gives what there is to write: { turn, mark, at, items, words, files }. Null when there is nothing, or another one is at it. `at`: from when the
-- list is, in milliseconds.
create function public.tb2_publish_start() returns jsonb language plpgsql set search_path = public as $$
declare mine bigint; was text; last timestamptz; mark_now text; since_when timestamptz;
begin
  update tb2_publishing p set turn = p.turn + 1, since = clock_timestamp() where p.since is null or p.since < clock_timestamp() - interval '2 minutes' returning p.turn, p.mark, p.at into mine, was, last;
  if mine is null then return null; end if;
  mark_now := tb2_board_mark();                 -- first the mark and then the list: each sees what was there when it began, so the list has everything the mark says
  if mark_now = was and last > now() - interval '1 day' then update tb2_publishing set since = null; return null; end if;
  since_when := clock_timestamp();
  return jsonb_build_object('turn', mine, 'mark', mark_now, 'at', floor(extract(epoch from since_when) * 1000),
    'items', (select coalesce(jsonb_agg(x.item - 'r' order by x.n), '[]') from jsonb_array_elements(tb2_board_list()) with ordinality x(item, n)),
    'words', tb2_suggest(), 'files', (select coalesce(jsonb_object_agg(f.kind, f.name), '{}') from tb2_files f where f.left_at is null and f.kind <> 'board'));
end $$;

-- It is written. → { more: something changed meanwhile, old: files nobody opens any more }. Null when the turn was lost for taking too long.
create function public.tb2_publish_done(mine bigint, file text, made double precision, seen text) returns jsonb language plpgsql set search_path = public as $$
declare gone text[];
begin
  update tb2_publishing set since = null, asked = null, mark = seen, at = to_timestamp(made / 1000) where turn = mine and since is not null;
  if not found then return null; end if;
  update tb2_files set left_at = now() where kind = 'board' and name <> file and left_at is null;
  insert into tb2_files(name, kind) values (file, 'board') on conflict (name) do update set left_at = null;
  with old as (delete from tb2_files where kind = 'board' and left_at < now() - interval '1 day' returning name) select array_agg(name) into gone from old;
  return jsonb_build_object('more', tb2_board_mark() <> seen, 'old', coalesce(to_jsonb(gone), '[]'));
end $$;

-- The Mac has left new files: { similar, index, looks }.
create function public.tb2_files_set(files jsonb) returns void language plpgsql set search_path = public as $$
begin
  update tb2_files set left_at = now() where kind in (select jsonb_object_keys(files)) and left_at is null;
  insert into tb2_files(name, kind) select f.value, f.key from jsonb_each_text(files) f on conflict (name) do update set left_at = null;
  perform tb2_ask_publish();
end $$;

-- What the page asks after drawing: whether there is something newer than what the CDN gave it, and the stars, that are not in the files. `busy`: something has changed
-- and is not published yet; then it asks for it, so whoever opens the page does not wait for the clock.
create function public.tb2_now() returns jsonb language plpgsql set search_path = public as $$
declare p tb2_publishing; busy boolean;
begin
  select * into p from tb2_publishing; busy := p.mark is distinct from tb2_board_mark(); if busy then perform tb2_ask_publish(); end if;
  return (select coalesce(jsonb_object_agg(f.kind, f.name), '{}') from tb2_files f where f.left_at is null) || jsonb_build_object('at', floor(extract(epoch from p.at) * 1000), 'busy', busy,
    'stars', (select coalesce(jsonb_agg(jsonb_build_array(g.item_id, g.stars)), '[]') from tb2_ratings g));
end $$;

-- For the clock (tools/v2-publish-schedule.sql): what came from the extension, the old page or the Mac. And once a day anyway, so that an old date means that something is broken.
create function public.tb2_publish_late() returns void language sql set search_path = public as $$
  select tb2_ask_publish() from tb2_publishing p where p.at is null or p.at < now() - interval '1 day' or p.mark is distinct from tb2_board_mark()
$$;

revoke execute on function public.tb2_board_mark(), public.tb2_ask_publish(), public.tb2_publish_start(), public.tb2_publish_done(bigint, text, double precision, text), public.tb2_files_set(jsonb), public.tb2_now(), public.tb2_publish_late() from public, anon, authenticated;
grant execute on function public.tb2_board_mark(), public.tb2_ask_publish(), public.tb2_publish_start(), public.tb2_publish_done(bigint, text, double precision, text), public.tb2_files_set(jsonb), public.tb2_now(), public.tb2_publish_late() to service_role;
