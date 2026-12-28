-- The board as files behind the CDN: a visit does not wait for the database. `POST /publish` writes them (supabase/functions/board-v2/publish.mjs); here, how it knows
-- that there is something to write, and which files are in use. It only adds: with this applied and nothing else deployed, the site that is up goes on working.
--   search/now.json      which files there are, the first 60 thumbnails and the words of the home
--   search/<name>.bin    the whole list, as GET /board gives it but without the stars; and the two of the search (pipeline/pack.py)

create table public.tb2_files (
  name text primary key,
  kind text not null check (kind in ('board', 'index', 'looks')),
  left_at timestamptz                           -- null while it is in use. Then it stays a day, for a page that opens with an old now.json
);
-- One row for each transaction that changed something the list shows. `taken`: the turn that is writing it.
create table public.tb2_changes (tx bigint primary key, taken bigint);
-- One row: whose turn it is. Two at a time could leave the older list on top of the newer one.
create table public.tb2_publishing (one boolean primary key default true check (one), turn bigint not null default 0, since timestamptz, at timestamptz);
insert into public.tb2_publishing default values;

alter table public.tb2_files enable row level security;
alter table public.tb2_changes enable row level security;
alter table public.tb2_publishing enable row level security;
revoke all on public.tb2_files, public.tb2_changes, public.tb2_publishing from anon, authenticated;
grant all on public.tb2_files, public.tb2_changes, public.tb2_publishing to service_role;

-- Calls POST /publish, with the two secrets of supabase/schedule.sql. pg_net sends it once the transaction is over. Where there is no pg_net (a test, this Mac) it does nothing.
-- It never fails: what is noted down in tb2_changes stays there, and the clock asks again.
create function public.tb2_ask_publish() returns void language plpgsql security definer set search_path = '' as $$
declare address text; token text;
begin
  if to_regnamespace('net') is null or to_regclass('vault.decrypted_secrets') is null then return; end if;
  execute 'select max(decrypted_secret) filter (where name = ''tb_api_url''), max(decrypted_secret) filter (where name = ''tb_auth_token'') from vault.decrypted_secrets' into address, token;
  if address is null or token is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 60000)'
    using replace(address, '/board-api', '/board-v2') || '/publish', jsonb_build_object('Content-Type', 'application/json', 'X-Auth-Token', token), '{}'::jsonb;
exception when others then raise warning 'tb2_ask_publish: %', sqlerrm;
end $$;

-- ---- Something the list shows has changed ----
-- It notes it down and asks for it to be published. Whatever goes wrong here, what he was doing is done all the same: the next change, or the clock, publishes it.
create function public.tb2_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into tb2_changes(tx) values (txid_current()) on conflict do nothing;
    if found then perform tb2_ask_publish(); end if;
  exception when others then null; end;
  return null;
end $$;

-- These four are on the old tables. They read the row that changed and write only in tb2_changes: no row of tb_ is touched.
create trigger tb2_board_new after insert on public.tb_videos for each row when (new.status = 'board') execute function public.tb2_changed();
create trigger tb2_board_changed after update on public.tb_videos for each row
  when ((new.status = 'board' or old.status = 'board') and (new.status, new.deleted_at, new.position, new.data->>'title', new.data->>'channel', new.data->>'views', new.data->>'imageHash')
    is distinct from (old.status, old.deleted_at, old.position, old.data->>'title', old.data->>'channel', old.data->>'views', old.data->>'imageHash')) execute function public.tb2_changed();
create trigger tb2_saved after insert on public.tb_favorites for each row execute function public.tb2_changed();
create trigger tb2_not_saved after delete on public.tb_favorites for each row execute function public.tb2_changed();

create trigger tb2_variant_new after insert on public.tb2_variants for each row execute function public.tb2_changed();
create trigger tb2_variant_changed after update on public.tb2_variants for each row when ((new.saved_at, new.deleted_at, new.hash) is distinct from (old.saved_at, old.deleted_at, old.hash)) execute function public.tb2_changed();
create trigger tb2_picture_new after insert on public.tb2_images for each row when (new.light) execute function public.tb2_changed();
create trigger tb2_picture_light after update on public.tb2_images for each row when (new.light is distinct from old.light) execute function public.tb2_changed();
create trigger tb2_colour_new after insert on public.tb2_records for each row execute function public.tb2_changed();
create trigger tb2_colour_changed after update on public.tb2_records for each row when ((new.hash, new.palette->0->>0) is distinct from (old.hash, old.palette->0->>0)) execute function public.tb2_changed();

-- ---- Publishing it ----
-- Takes the turn and gives what there is to write: { turn, at, items, words, files }. Null when there is nothing, or another one is at it. `at`: from when the list is, in milliseconds.
create function public.tb2_publish_start() returns jsonb language plpgsql set search_path = public as $$
declare mine bigint; since_when timestamptz; last timestamptz;
begin
  update tb2_publishing set turn = turn + 1, since = clock_timestamp() where since is null or since < clock_timestamp() - interval '2 minutes' returning turn, tb2_publishing.at into mine, last;
  if mine is null then return null; end if;
  update tb2_changes set taken = mine;            -- first these, and then the list: each statement sees what was there when it began, so the list has them all
  if not found and last > now() - interval '1 day' then update tb2_publishing set since = null; return null; end if;
  since_when := clock_timestamp();
  return jsonb_build_object('turn', mine, 'at', floor(extract(epoch from since_when) * 1000),
    'items', (select coalesce(jsonb_agg(x.item - 'r' order by x.n), '[]') from jsonb_array_elements(tb2_board_list()) with ordinality x(item, n)),
    'words', tb2_suggest(), 'files', (select coalesce(jsonb_object_agg(f.kind, f.name), '{}') from tb2_files f where f.left_at is null and f.kind <> 'board'));
end $$;

-- It is written. → { more: something changed meanwhile, old: files nobody opens any more }. Null when the turn was lost for taking too long.
create function public.tb2_publish_done(mine bigint, file text, made double precision) returns jsonb language plpgsql set search_path = public as $$
declare gone text[];
begin
  update tb2_publishing set since = null, at = to_timestamp(made / 1000) where turn = mine and since is not null;
  if not found then return null; end if;
  delete from tb2_changes where taken = mine;
  update tb2_files set left_at = now() where kind = 'board' and name <> file and left_at is null;
  insert into tb2_files(name, kind) values (file, 'board') on conflict (name) do update set left_at = null;
  with old as (delete from tb2_files where kind = 'board' and left_at < now() - interval '1 day' returning name) select array_agg(name) into gone from old;
  return jsonb_build_object('more', exists (select 1 from tb2_changes), 'old', coalesce(to_jsonb(gone), '[]'));
end $$;

-- The Mac has left new files of the search: { index, looks }.
create function public.tb2_files_set(files jsonb) returns void language plpgsql set search_path = public as $$
begin
  update tb2_files set left_at = now() where kind in (select jsonb_object_keys(files)) and left_at is null;
  insert into tb2_files(name, kind) select f.value, f.key from jsonb_each_text(files) f on conflict (name) do update set left_at = null;
  insert into tb2_changes(tx) values (txid_current()) on conflict do nothing;
  perform tb2_ask_publish();
end $$;

-- What the page asks after drawing: whether there is something newer than what the CDN gave it, and the stars, that are not in the files. Four small tables, nothing else.
create function public.tb2_now() returns jsonb language sql stable set search_path = public as $$
  select (select coalesce(jsonb_object_agg(f.kind, f.name), '{}') from tb2_files f where f.left_at is null) || jsonb_build_object('at', floor(extract(epoch from p.at) * 1000),
    'busy', exists (select 1 from tb2_changes), 'stars', (select coalesce(jsonb_agg(jsonb_build_array(g.item_id, g.stars)), '[]') from tb2_ratings g)) from tb2_publishing p
$$;

-- For the clock (tools/v2-publish-schedule.sql): what a call that did not arrive left to be done; and once a day, so that an old date means that something is broken.
create function public.tb2_publish_late() returns void language sql set search_path = public as $$
  select tb2_ask_publish() from tb2_publishing p where exists (select 1 from tb2_changes) or p.at is null or p.at < now() - interval '1 day'
$$;

revoke execute on function public.tb2_ask_publish(), public.tb2_changed(), public.tb2_publish_start(), public.tb2_publish_done(bigint, text, double precision), public.tb2_files_set(jsonb), public.tb2_now(), public.tb2_publish_late() from public, anon, authenticated;
grant execute on function public.tb2_ask_publish(), public.tb2_publish_start(), public.tb2_publish_done(bigint, text, double precision), public.tb2_files_set(jsonb), public.tb2_now(), public.tb2_publish_late() to service_role;
