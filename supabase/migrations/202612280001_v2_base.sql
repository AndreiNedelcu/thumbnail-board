-- Shared base of Thumbnail Board v2. It only adds: nothing here changes a tb_ table or its rows.
-- tb_videos and tb_favorites stay the truth for what the owner did by hand: tags, saved, deleted.

-- One row per picture in the bucket, by content. `light` = the small WebP copies exist.
create table public.tb2_images (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  width integer not null,
  height integer not null,
  light boolean not null default false,
  created_at timestamptz not null default now()
);

-- The other thumbnails of a video's A/B test, each one a separate reference. id = <video id>.<first 8 of the hash>
create table public.tb2_variants (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{11}\.[0-9a-f]{8}$'),
  video_id text not null references public.tb_videos(id),
  hash text not null references public.tb2_images(hash),
  tags text[] not null default '{}',
  saved_at timestamptz,
  position bigint generated always as identity,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (video_id, hash)
);

-- Everything on the board: each video's picture, then the variants. A variant is a reference of its own:
-- it stays when the video's main picture is deleted.
create view public.tb2_board with (security_invoker = true) as
  select v.id, v.id as video_id, false as variant, v.data->>'imageHash' as hash,
    coalesce(i.width, (v.data->>'imageWidth')::integer) as width, coalesce(i.height, (v.data->>'imageHeight')::integer) as height,
    coalesce(i.light, false) as light, v.data->>'title' as title, v.data->>'channel' as channel, v.data->>'views' as views,
    coalesce(v.data->'tags', '[]'::jsonb) as tags, f.created_at is not null as saved, v.position, v.created_at
  from public.tb_videos v
  left join public.tb_favorites f on f.video_id = v.id
  left join public.tb2_images i on i.hash = v.data->>'imageHash'
  where v.status = 'board' and v.deleted_at is null
  union all
  select a.id, a.video_id, true, a.hash, i.width, i.height, i.light, v.data->>'title', v.data->>'channel', v.data->>'views',
    to_jsonb(a.tags), a.saved_at is not null, v.position, a.created_at
  from public.tb2_variants a
  join public.tb_videos v on v.id = a.video_id
  join public.tb2_images i on i.hash = a.hash
  where a.deleted_at is null;

alter table public.tb2_images enable row level security;
alter table public.tb2_variants enable row level security;
revoke all on public.tb2_images, public.tb2_variants, public.tb2_board from anon, authenticated;
grant all on public.tb2_images, public.tb2_variants to service_role;
grant select on public.tb2_board to service_role;
grant usage, select on sequence public.tb2_variants_position_seq to service_role;
