-- The first ones of the board alone, for a browser that has none kept: the whole list takes its time to cross half the world.
-- The same items as tb2_board_list, in the same order (tests/v2-search.test.mjs compares them).
create function public.tb2_board_top(top integer) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'v', case when b.variant then b.video_id end, 't', nullif(b.title, ''), 'c', nullif(b.channel, ''),
    'n', nullif(b.views, ''), 's', case when b.saved then 1 end, 'h', b.hash, 'l', case when b.light then 1 end, 'k', r.palette->0->>0))
    order by b.position desc, b.created_at desc, b.id), '[]')
  from (select * from tb2_board order by position desc, created_at desc, id limit top) b left join tb2_records r on r.item_id = b.id and r.hash = b.hash
$$;

revoke execute on function public.tb2_board_top(integer) from public, anon, authenticated;
grant execute on function public.tb2_board_top(integer) to service_role;
