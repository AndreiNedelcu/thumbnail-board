-- Capture: saving the chosen pictures of a video, acting on its variants, and the light copies.
-- tb_videos is only written through its own functions, but for one thing: opening again what he saves by hand.

-- YouTube gives Chrome some thumbnails as AVIF, and we keep the bytes he saw.
update storage.buckets set allowed_mime_types = allowed_mime_types || '{image/avif}'
  where id = 'thumbnails' and not 'image/avif' = any(allowed_mime_types);

-- What a video or a variant was, whole, before it came back: refused, or deleted with its tags and its picture.
create table public.tb2_reopened (
  video_id text not null references public.tb_videos(id),
  was jsonb not null,
  at timestamptz not null default now()
);
create index tb2_reopened_video on public.tb2_reopened(video_id);
-- The saved mark of a deleted video: tb_delete takes it away, and it comes back with the video.
create table public.tb2_marks (video_id text primary key references public.tb_videos(id), saved_at timestamptz not null);
alter table public.tb2_reopened enable row level security;
alter table public.tb2_marks enable row level security;
revoke all on public.tb2_reopened, public.tb2_marks from anon, authenticated;
grant all on public.tb2_reopened, public.tb2_marks to service_role;

create function public.tb2_delete(ids text[]) returns jsonb language sql set search_path = public as $$
  insert into tb2_marks(video_id, saved_at) select video_id, created_at from tb_favorites where video_id = any(ids)
    on conflict (video_id) do update set saved_at = excluded.saved_at;
  select tb_delete(ids);
$$;

-- Notes what these videos were and opens them again with everything he had put on them.
create function public.tb2_reopen(ids text[], new_status text) returns void language sql set search_path = public as $$
  insert into tb2_reopened(video_id, was) select id, to_jsonb(v) from tb_videos v where id = any(ids);
  update tb_videos set status = new_status, deleted_at = null, updated_at = now() where id = any(ids);
  insert into tb_favorites(video_id, created_at) select video_id, saved_at from tb2_marks where video_id = any(ids) on conflict do nothing;
  delete from tb2_marks where video_id = any(ids);
$$;

-- Puts the pictures he chose for one video on the board, all or nothing. Only for what he saves by hand.
-- pictures: [{ hash, width, height, url, main }]. A picture already on the board is told in `existed` and never added
-- twice. The first new one is the video's own if it has none on the board; the rest are variants, each a separate reference.
-- A rejected video comes back; one he deleted only with `restore`, and without it the answer is refused: "deleted".
create function public.tb2_capture(vid text, info jsonb, pictures jsonb, restore boolean default false) returns jsonb
language plpgsql set search_path = public as $$
declare
  video tb_videos; picture jsonb; patch jsonb; found_id text; free boolean;
  added text[] := '{}'; existed text[] := '{}';
begin
  perform pg_advisory_xact_lock(hashtext('tb2_capture'), hashtext(vid));
  select * into video from tb_videos where id = vid for update;
  if (video.deleted_at is not null or video.status = 'rejected')
    and exists (select from jsonb_array_elements(pictures) p where not exists (select from tb2_board b where b.hash = p->>'hash')) then
    if video.deleted_at is not null and not coalesce(restore, false) then
      return jsonb_build_object('ok', true, 'added', '[]'::jsonb, 'existed', '[]'::jsonb, 'refused', 'deleted');
    end if;
    perform tb2_reopen(array[vid], 'inbox');
    select * into video from tb_videos where id = vid;
  end if;
  insert into tb2_images(hash, width, height)
    select p->>'hash', (p->>'width')::integer, (p->>'height')::integer from jsonb_array_elements(pictures) p on conflict do nothing;
  -- What the video already knows stays: a title he corrected is not replaced by YouTube's.
  select coalesce(jsonb_object_agg(key, value), '{}') into info from jsonb_each(info)
    where coalesce(video.data->>key, '') = '';

  for picture in
    select p from jsonb_array_elements(pictures) with ordinality as list(p, n) order by coalesce((p->>'main')::boolean, false) desc, n
  loop
    select b.id into found_id from tb2_board b where b.hash = picture->>'hash' order by b.video_id = vid desc, b.id limit 1;
    if found then
      if not found_id = any(existed || added) then existed := existed || found_id; end if;
      continue;
    end if;
    free := video.id is null or video.status <> 'board' or coalesce(video.data->>'imageHash', '') = '';
    if not free then
      found_id := vid || '.' || left(picture->>'hash', 8);
      insert into tb2_variants(id, video_id, hash) values (found_id, vid, picture->>'hash')
        on conflict (video_id, hash) do update set deleted_at = null, created_at = now();
      added := added || found_id;
      continue;
    end if;
    patch := info || jsonb_build_object('thumbnailUrl', picture->>'url', 'imageHash', picture->>'hash',
      'imageWidth', picture->'width', 'imageHeight', picture->'height', 'archivedAt', now());
    if video.id is null then
      perform tb_save(jsonb_build_array(patch || jsonb_build_object('id', vid, 'tags', '[]'::jsonb)), 'add', 'board');
    elsif video.status = 'pending' then
      perform tb_save(jsonb_build_array(patch || jsonb_build_object('id', vid)), 'add', 'board');
    else
      if video.status = 'discovery' then perform tb_collect(jsonb_build_array(jsonb_build_object('id', vid)), '[]'::jsonb, 500); end if;
      perform tb_decide(array[vid], 'board');
      perform tb_register_image(vid, patch);
    end if;
    select * into video from tb_videos where id = vid;
    if video.status is distinct from 'board' then raise exception 'The board did not take %', vid; end if;
    added := added || vid;
  end loop;
  return jsonb_build_object('ok', true, 'added', to_jsonb(added), 'existed', to_jsonb(existed));
end $$;

-- What is on the board: every video id, or the pictures of one video.
create function public.tb2_captured(vid text default null) returns jsonb
language sql stable set search_path = public as $$
  select case when vid is null
    then (select jsonb_build_object('videos', coalesce(jsonb_agg(distinct b.video_id), '[]'::jsonb)) from tb2_board b)
    else (select jsonb_build_object('pictures', coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'hash', b.hash) order by b.variant, b.id), '[]'::jsonb))
      from tb2_board b where b.video_id = vid and b.hash is not null) end;
$$;

-- Saves, tags or deletes variants, and answers with the ones that exist. A deleted one keeps its row and its picture.
create function public.tb2_change_variants(ids text[], change jsonb) returns jsonb
language sql set search_path = public as $$
  with changed as (
    update tb2_variants set
      saved_at = case when not change ? 'saved' then saved_at when (change->>'saved')::boolean then coalesce(saved_at, now()) end,
      tags = case when change ? 'tags' then array(select jsonb_array_elements_text(change->'tags')) else tags end,
      deleted_at = case when change ? 'deleted' then now() end
    where id = any(ids) and deleted_at is null returning id)
  select coalesce(jsonb_agg(id), '[]'::jsonb) from changed;
$$;

-- What he deleted, the last first, in the shape of tb2_board_list. Without `h` it never had a picture. One whose picture is
-- on the board again under the same video is not gone.
create function public.tb2_deleted() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'v', nullif(g.video_id, g.id), 't', nullif(g.data->>'title', ''), 'c', nullif(g.data->>'channel', ''),
    'n', nullif(g.data->>'views', ''), 's', case when g.saved then 1 end, 'h', g.hash, 'l', case when i.light then 1 end, 'k', r.palette->0->>0))
    order by g.deleted_at desc, g.id), '[]')
  from (
    select v.id, v.id as video_id, v.data, v.data->>'imageHash' as hash, m.video_id is not null as saved, v.deleted_at
      from tb_videos v left join tb2_marks m on m.video_id = v.id where v.deleted_at is not null and v.status in ('board', 'pending')
    union all
    select a.id, a.video_id, v.data, a.hash, a.saved_at is not null, a.deleted_at
      from tb2_variants a join tb_videos v on v.id = a.video_id where a.deleted_at is not null) g
  left join tb2_images i on i.hash = g.hash left join tb2_records r on r.item_id = g.id and r.hash = g.hash
  where not exists (select from tb2_board b where b.video_id = g.video_id and b.hash = g.hash);
$$;

-- Puts deleted videos and variants back where they were, and answers with them.
create function public.tb2_restore(ids text[]) returns jsonb language plpgsql set search_path = public as $$
declare videos text[]; variants text[];
begin
  select coalesce(array_agg(id), '{}') into videos from (select id from tb_videos where id = any(ids) and deleted_at is not null for update) v;
  perform tb2_reopen(videos, 'board');
  select coalesce(array_agg(id), '{}') into variants from (select id from tb2_variants where id = any(ids) and deleted_at is not null for update) a;
  insert into tb2_reopened(video_id, was) select video_id, to_jsonb(a) from tb2_variants a where id = any(variants);
  update tb2_variants set deleted_at = null where id = any(variants);
  return to_jsonb(videos || variants);
end $$;

-- The pictures in use that still have no light copies, the newest first.
create function public.tb2_without_light() returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(hash order by newest desc nulls last, hash), '[]'::jsonb) from (
    select hash, max(newest) as newest from (
      select data->>'imageHash' as hash, position as newest from tb_videos
        where deleted_at is null and status in ('board', 'pending', 'inbox') and data->>'imageHash' ~ '^[0-9a-f]{64}$'
      union all select hash, null from tb2_images where not light) every_one
    group by hash) picture
  where not exists (select 1 from tb2_images i where i.hash = picture.hash and i.light);
$$;

-- Notes that a picture has its light copies. False when nobody knows that picture.
create function public.tb2_light(picture text) returns boolean
language plpgsql set search_path = public as $$
begin
  insert into tb2_images(hash, width, height, light)
    select picture, (data->>'imageWidth')::integer, (data->>'imageHeight')::integer, true from tb_videos
      where data->>'imageHash' = picture and data ? 'imageWidth' and data ? 'imageHeight' limit 1
    on conflict (hash) do update set light = true;
  update tb2_images set light = true where hash = picture;
  return found;
end $$;

revoke execute on function public.tb2_capture(text,jsonb,jsonb,boolean), public.tb2_captured(text), public.tb2_change_variants(text[],jsonb), public.tb2_delete(text[]), public.tb2_reopen(text[],text), public.tb2_deleted(), public.tb2_restore(text[]), public.tb2_without_light(), public.tb2_light(text) from public, anon, authenticated;
grant execute on function public.tb2_capture(text,jsonb,jsonb,boolean), public.tb2_captured(text), public.tb2_change_variants(text[],jsonb), public.tb2_delete(text[]), public.tb2_reopen(text[],text), public.tb2_deleted(), public.tb2_restore(text[]), public.tb2_without_light(), public.tb2_light(text) to service_role;
