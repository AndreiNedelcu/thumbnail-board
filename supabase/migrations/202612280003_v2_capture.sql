-- Capture: saving the chosen pictures of a video, acting on its variants, and the light copies.
-- tb_videos is only written through its own functions, but for one thing: opening again what he saves by hand.

-- YouTube gives Chrome some thumbnails as AVIF, and we keep the bytes he saw.
update storage.buckets set allowed_mime_types = allowed_mime_types || '{image/avif}'
  where id = 'thumbnails' and not 'image/avif' = any(allowed_mime_types);

-- What a video was, whole, before he saved it again: refused, or deleted with its tags and its picture.
create table public.tb2_reopened (
  video_id text not null references public.tb_videos(id),
  was jsonb not null,
  at timestamptz not null default clock_timestamp(),
  primary key (video_id, at)
);
alter table public.tb2_reopened enable row level security;
revoke all on public.tb2_reopened from anon, authenticated;
grant all on public.tb2_reopened to service_role;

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
    insert into tb2_reopened(video_id, was) values (vid, to_jsonb(video));
    update tb_videos set status = 'inbox', deleted_at = null, updated_at = now() where id = vid returning * into video;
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

revoke execute on function public.tb2_capture(text,jsonb,jsonb,boolean), public.tb2_captured(text), public.tb2_change_variants(text[],jsonb), public.tb2_without_light(), public.tb2_light(text) from public, anon, authenticated;
grant execute on function public.tb2_capture(text,jsonb,jsonb,boolean), public.tb2_captured(text), public.tb2_change_variants(text[],jsonb), public.tb2_without_light(), public.tb2_light(text) to service_role;
