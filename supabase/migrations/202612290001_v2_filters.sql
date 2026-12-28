-- Stars, filters and any colour for Thumbnail Board v2. It only adds, and replaces functions by others that answer the same and more:
-- the site that is up goes on working with this applied and nothing else deployed.

-- ---- Stars -------------------------------------------------------------------------------------------------------
-- 1 to 5, put by hand, for videos and variants. A row stays when its thumbnail is deleted, so the stars come back with it.
-- Nothing but tb2_rate writes here: the Mac's pipeline must never touch this table.
create table public.tb2_ratings (
  item_id text primary key,
  stars smallint not null check (stars between 1 and 5),
  rated_at timestamptz not null default now()
);
alter table public.tb2_ratings enable row level security;
revoke all on public.tb2_ratings from anon, authenticated;
grant all on public.tb2_ratings to service_role;

-- 0 clears. False when it is not on the board.
create function public.tb2_rate(item text, value integer) returns boolean language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from tb2_board where id = item) then return false; end if;
  if value = 0 then delete from tb2_ratings where item_id = item;
  else insert into tb2_ratings(item_id, stars) values (item, value) on conflict (item_id) do update set stars = excluded.stars, rated_at = now(); end if;
  return true;
end $$;

-- The same as before, and `r`, the stars.
create or replace function public.tb2_board_list() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'v', case when b.variant then b.video_id end, 't', nullif(b.title, ''), 'c', nullif(b.channel, ''),
    'n', nullif(b.views, ''), 's', case when b.saved then 1 end, 'h', b.hash, 'l', case when b.light then 1 end, 'k', r.palette->0->>0, 'r', g.stars))
    order by b.position desc, b.created_at desc, b.id), '[]')
  from tb2_board b left join tb2_records r on r.item_id = b.id and r.hash = b.hash left join tb2_ratings g on g.item_id = b.id
$$;
create or replace function public.tb2_board_top(top integer) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'v', case when b.variant then b.video_id end, 't', nullif(b.title, ''), 'c', nullif(b.channel, ''),
    'n', nullif(b.views, ''), 's', case when b.saved then 1 end, 'h', b.hash, 'l', case when b.light then 1 end, 'k', r.palette->0->>0, 'r', g.stars))
    order by b.position desc, b.created_at desc, b.id), '[]')
  from (select * from tb2_board order by position desc, created_at desc, id limit top) b left join tb2_records r on r.item_id = b.id and r.hash = b.hash left join tb2_ratings g on g.item_id = b.id
$$;
create or replace function public.tb2_item(item text) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', b.id, 'video_id', b.video_id, 'title', b.title, 'channel', b.channel, 'views', b.views, 'tags', b.tags, 'saved', b.saved, 'stars', coalesce(g.stars, 0), 'hash', b.hash,
    'palette', coalesce(r.palette, '[]'), 'record', r.record,
    'variants', (select coalesce(jsonb_agg(o.id order by o.variant, o.created_at, o.id), '[]') from tb2_board o where o.video_id = b.video_id and o.id <> b.id))
  from tb2_board b left join tb2_records r on r.item_id = b.id and r.hash = b.hash left join tb2_ratings g on g.item_id = b.id where b.id = item
$$;

-- ---- Searching with colours ---------------------------------------------------------------------------------------
-- tb2_search of 202612280002_v2_search.sql, with the tones picked apart from the words, and without a limit. How a tone counts is new:
-- it changes little by little from one to the next, so that dragging along a bar of colours does not jump.
create function public.tb2_answers(q text, colours text[], alike text) returns table(id text, score real, place bigint)
language plpgsql stable set search_path = public, extensions set jit = off as $$
declare said jsonb := tb2_read(q) || (select coalesce(jsonb_agg(case when left(c, 1) = '-' then jsonb_build_object('not_tone', substr(c, 2)) else jsonb_build_object('tone', c, 'apart', true) end), '[]') from unnest(colours) c); units jsonb; n integer; least_fit real := .62; only_tones boolean; target halfvec(256); wish halfvec(256); video text;
begin
  if jsonb_array_length(said) = 0 then return; end if;
  select coalesce(jsonb_agg(u order by o), '[]') into units from jsonb_array_elements(said) with ordinality x(u, o) where not u ?| array['not', 'not_tone'];
  n := jsonb_array_length(units);
  -- A tone alone: every picture with some 6% of it, where the eye finds it, and when they are few the 24 nearest.
  only_tones := n > 0 and not exists (select 1 from jsonb_array_elements(units) u where not u ? 'tone'); if only_tones then least_fit := .5; end if;
  -- What it should look like: each thing, and twice each two that go together, when the Mac knows how that looks.
  select avg(i.look) into target from (
    select t as idea from jsonb_array_elements(units) u cross join lateral jsonb_array_elements_text(u->'ideas') t where not u ? 'must'
    union all select tb2_pair(s, t) from generate_series(0, n - 2) k cross join generate_series(1, 2)
      cross join lateral jsonb_array_elements_text(units->k->'ideas') s cross join lateral jsonb_array_elements_text(units->(k + 1)->'ideas') t where not units->(k + 1) ? 'apart') w
    join tb2_ideas i on i.idea = w.idea;
  select r.design, b.video_id into wish, video from tb2_records r join tb2_board b on b.id = r.item_id where r.item_id = alike;
  return query
  with unit as (select g.n, g.v, g.part, count(*) over (partition by g.part) as many from (
    select u.n::integer as n, u.v, count(u.v->'apart') over (order by u.n) as part from jsonb_array_elements(units) with ordinality u(v, n)) g),
  -- How near a colour is to the tone, as the eye sees it (CIE94): about half at 8 steps, fading out until 14, with no edge that a colour could fall off.
  -- And by a tenth, the same hue lighter or darker: it fills in where the board has little of the tone.
  tone as (
    select d.n, d.gone, d.item_id, sum(d.share * (d.near * d.near + d.kin * d.same * d.same)) as much from (
      select e.n, e.gone, e.item_id, e.share, greatest(0, 1 - (e.dl * e.dl / 1.69 + e.dc * e.dc / e.sc + e.dh / e.sh) / 196) as near,
        case when e.kin > 0 then greatest(0, 1 - (e.dl * e.dl / 12.25 + e.dh * e.c / (e.tc * e.sh)) / 196) else 0 end as same, e.kin
      from (
        select c.*, t.item_id, t.share, t.l - c.l as dl, t.c - c.c as dc, 2 * (t.c * c.c - t.a * c.a - t.b * c.b) as dh, t.c as tc,
          case when c.gone or c.c <= 8 or t.c <= .3 * c.c then 0 else .1 * least(1, (c.c - 8) / 16) * least(1, (t.c / c.c - .3) / .3) end as kin
        from (select x.*, (1 + .045 * x.c) ^ 2 as sc, (1 + .015 * x.c) ^ 2 as sh from (select y.n, y.gone, y.lab[1] as l, y.lab[2] as a, y.lab[3] as b, sqrt(y.lab[2] ^ 2 + y.lab[3] ^ 2) as c from (
          select unit.n, false as gone, tb2_lab(unit.v->>'tone') as lab from unit where unit.v ? 'tone'
          union all select 0, true, tb2_lab(u->>'not_tone') from jsonb_array_elements(said) u where u ? 'not_tone') y offset 0) x offset 0) c
        cross join (select o.*, sqrt(o.a::double precision * o.a + o.b::double precision * o.b) as c from tb2_tones o offset 0) t where t.l between c.l - 49 and c.l + 49 offset 0) e offset 0) d
    where d.near > 0 or d.same > 0 group by 1, 2, 3),
  single as (
    select k.n, x.item_id, max(x.weight) as w from (
      select unit.n, t as key from unit cross join lateral jsonb_array_elements_text(unit.v->'ideas') t
      union select unit.n, '"' || (unit.v->>'word') from unit where unit.v ? 'word') k
    join tb2_index x on x.key = k.key group by 1, 2
    union all select t.n, t.item_id, least(1, t.much / .8) ^ .25 from tone t where not t.gone and t.much > .0065),
  -- What an "and" sets apart does not go together, unless it is one thing alone: a red and yellow background.
  pairs as (
    select a.n as a, b.n as b, a.part = b.part as one, tb2_pair(s, t) as key from unit a join unit b on b.n > a.n and b.n <= a.n + 2 and (a.part = b.part or b.part = a.part + 1 and b.many = 1)
      cross join lateral jsonb_array_elements_text(a.v->'ideas') s cross join lateral jsonb_array_elements_text(b.v->'ideas') t where s <> t),
  joined as (select p.a, p.b, p.one, x.item_id, max(x.weight) as w from pairs p join tb2_index x on x.key = p.key group by 1, 2, 3, 4),
  -- Two that somebody has already seen together count as one thing more to find: apart, they answer by half.
  parts as (
    select u.n as part, i.item_id, greatest(s.w, max(j.w)) as w
    from unit u cross join (select distinct item_id from single union select item_id from joined) i
    left join single s on s.n = u.n and s.item_id = i.item_id left join joined j on j.item_id = i.item_id and u.n in (j.a, j.b) group by u.n, i.item_id, s.w
    union all
    select 100 + k.a, i.item_id, coalesce(j.w, .3) from (select distinct a, b from joined where b = a + 1 and one) k cross join (select distinct item_id from single union select item_id from joined) i
    left join joined j on j.a = k.a and j.b = k.b and j.item_id = i.item_id),
  -- What is taken away: it has the thing (a mention in the title is not having it), or it lacks what must be there.
  gone as (
    select x.item_id from (select o, u->'not' as keys from jsonb_array_elements(said) with ordinality y(u, o) where u ? 'not') g cross join lateral jsonb_array_elements_text(g.keys) k
      join tb2_index x on x.key = k and x.weight > case when left(k, 1) = '"' then .5 else .29 end group by g.o, g.keys, x.item_id having count(*) = jsonb_array_length(g.keys)
    union select t.item_id from tone t where t.gone and t.much > .04
    union select r.item_id from unit u cross join tb2_records r left join single s on s.n = u.n and s.item_id = r.item_id where u.v ? 'must' and s.item_id is null),
  asked as (
    select p.item_id, exp(avg(ln(greatest(coalesce(p.w, 0), .03)))) as w from parts p where p.item_id not in (select g.item_id from gone g) group by 1
    union all select r.item_id, 1 from tb2_records r where n = 0 and exists (select 1 from gone) and r.item_id not in (select g.item_id from gone g)),
  -- The name of a channel, or how it starts when nothing else answers, gives all of its thumbnails.
  words as (select a.item_id, max(a.w) as w, bool_or(a.channel) as channel from (
    select *, false as channel from asked
    union all select x.item_id, x.weight, true from tb2_index x where x.key = '@' || tb2_fold(q)
    union all select x.item_id, x.weight, true from tb2_index x where length(tb2_fold(q)) >= 3 and starts_with(x.key, '@' || tb2_fold(q)) and not exists (select 1 from asked where w >= .3)) a group by 1),
  seen as (select r.item_id, case when target is null then 0 else -(r.look <#> target) end as s from tb2_records r),
  looks as (select v.item_id, (v.s - avg(v.s) over ()) / nullif(stddev_pop(v.s) over (), 0) as z from seen v),
  total as (
    select b.id, b.video_id, b.position, coalesce(w.w, 0) as w, coalesce(l.z, 0) as z, coalesce(w.w, 0) + .3 * least(1, greatest(0, (coalesce(l.z, 0) - .5) / 4)) as s
    from tb2_board b left join words w on w.item_id = b.id left join looks l on l.item_id = b.id where coalesce(w.channel, false) or b.id not in (select g.item_id from gone g)),
  answers as (select f.id, f.video_id, f.position, f.s, f.fit from (
    select t.id, t.video_id, t.position, t.s, t.s / max(t.s) over () as fit, row_number() over (order by t.s desc, t.position desc) as place from total t where (t.w >= .3 or t.z >= 3.5) and t.s >= least_fit * (select max(m.s) from total m)) f
    where not only_tones or f.place <= 24 or f.s >= .523),
  near as (select r.item_id, -(r.design <#> wish) as d from tb2_records r where wish is not null),
  designs as (select v.item_id, (v.d - avg(v.d) over ()) / nullif(stddev_pop(v.d) over (), 0) as z from near v),
  ordered as (
    select a.id, a.position, case when wish is null then a.s else a.fit + least(1, greatest(0, (coalesce(d.z, 0) + 1) / 4)) end as s
    from answers a left join designs d on d.item_id = a.id where wish is null or a.video_id <> video)
  select o.id, o.s::real, row_number() over (order by o.s desc, o.position desc) from ordered o;
end $$;

create or replace function public.tb2_search(q text, max_results integer default 200, alike text default null) returns table(id text, score real) language sql stable set search_path = public as $$
  select a.id, a.score from tb2_answers(q, '{}', alike) a order by a.place limit least(greatest(max_results, 1), 500)
$$;

-- ---- Filters -----------------------------------------------------------------------------------------------------
-- What each picture can be picked by is in tb2_index as `=kind:pick` (pipeline/filters.py). Channels, tags and stars are read from the board itself.
-- p: { q, like, colours: [rrggbb, -rrggbb], stars, picks: { people: [...], text: [...], layout: [...], style: [...], tags: [...], channels: [...] }, all: [kinds], nots: { as picks } }.
-- Any of the picks of a kind, or every one of them for the kinds in `all`; all the kinds; and none of `nots`. stars: that or more, and 0 for those without any.

-- Everything that answers p without its filters, in order, with how many of them each one misses and which: 'people' none of its picks, 'tags all' one of them
-- at least, '-tags:arrow' that it has what was taken away. Those that miss none are the answer.
create function public.tb2_left(p jsonb) returns table(id text, place bigint, misses bigint, missing text) language plpgsql stable set search_path = public, extensions set jit = off as $$
declare
  q text := btrim(coalesce(p->>'q', '')); alike text := p->>'like'; asked_stars integer := (p->>'stars')::integer;
  colours text[] := array(select jsonb_array_elements_text(coalesce(p->'colours', '[]'))); wish halfvec(256); video text; kind_of text;
begin
  if q <> '' or cardinality(colours) > 0 then kind_of := 'answers'; elsif alike is not null then kind_of := 'alike'; else kind_of := 'board'; end if;
  if kind_of = 'alike' then select r.design, b.video_id into wish, video from tb2_records r join tb2_board b on b.id = r.item_id where r.item_id = alike; end if;
  return query
  with base as (
    select a.id, a.place from tb2_answers(q, colours, alike) a where kind_of = 'answers'
    -- Like a picture and nothing else: its list of similar ones, and after them the nearest, up to 200.
    union all select s.id, s.place from (
      select b.id, row_number() over (order by u.n nulls last, r.design <#> wish, b.id) as place from tb2_records r join tb2_board b on b.id = r.item_id
      left join (select x.id, x.n from tb2_similar t cross join lateral unnest(t.ids) with ordinality x(id, n) where t.item_id = alike) u on u.id = b.id
      where kind_of = 'alike' and wish is not null and b.video_id <> video) s where s.place <= 200
    union all select b.id, row_number() over (order by b.position desc, b.created_at desc, b.id) from tb2_board b where kind_of = 'board'),
  wanted as (
    select k.key as kind, v.pick, false as away, case when coalesce(p->'all', '[]') ? k.key then k.key || ' all' else k.key end as filter from jsonb_each(coalesce(p->'picks', '{}')) k cross join lateral jsonb_array_elements_text(k.value) v(pick)
    union all select k.key, v.pick, true, '-' || k.key || ':' || v.pick from jsonb_each(coalesce(p->'nots', '{}')) k cross join lateral jsonb_array_elements_text(k.value) v(pick)),
  has as (
    select w.filter, x.item_id, w.pick from wanted w join tb2_index x on x.key = '=' || w.kind || ':' || w.pick
    union select w.filter, b.id, w.pick from wanted w join tb2_board b on w.kind = 'tags' and b.tags ? w.pick
    union select w.filter, b.id, w.pick from wanted w join tb2_board b on w.kind = 'channels' and b.channel = w.pick),
  -- How many of its picks a picture needs, from one to all of them; none, for what is taken away.
  need as (select w.filter, w.away, case when w.filter like '% all' and not w.away then count(distinct w.pick) else 1 end as many from wanted w group by 1, 2),
  found as (select h.filter, h.item_id, count(*) as many from has h group by 1, 2),
  failed as (
    select b.id, n.filter from base b cross join need n left join found f on f.filter = n.filter and f.item_id = b.id where (coalesce(f.many, 0) >= n.many) = n.away
    union all select b.id, 'stars' from base b left join tb2_ratings g on g.item_id = b.id where asked_stars is not null and case when asked_stars = 0 then g.stars is not null else coalesce(g.stars, 0) < asked_stars end)
  select b.id, b.place, count(f.filter), min(f.filter) from base b left join failed f on f.id = b.id group by 1, 2;
end $$;

create function public.tb2_find(p jsonb) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(l.id order by l.place), '[]') from tb2_left(p) l where l.misses = 0
$$;

-- How many are left with each pick: { picks: { people: { one: 3 } … }, channels: [[name, 3]], stars: [without any, with 1, 2 … 5] }.
-- Each kind is counted with the others applied and not its own picks: with "one person" picked, "several" says how many it would give. When all of its picks
-- are asked for, how many would stay with one more. And what is taken away, how many would come back.
create function public.tb2_filters(p jsonb) returns jsonb language sql stable set search_path = public set jit = off as $$
  with near as materialized (select l.id, l.missing from tb2_left(p) l where l.misses <= 1),
  picks as (
    select split_part(substr(x.key, 2), ':', 1) as kind, split_part(x.key, ':', 2) as pick, x.item_id as id from tb2_index x where x.key >= '=' and x.key < '>'
    union select 'tags', t, b.id from tb2_board b cross join lateral jsonb_array_elements_text(case when jsonb_typeof(b.tags) = 'array' then b.tags else '[]' end) t),
  counted as (select k.kind, k.pick, count(*) as n from picks k join near l on l.id = k.id where l.missing is null or l.missing in (k.kind, '-' || k.kind || ':' || k.pick) group by 1, 2),
  channels as (select b.channel, count(*) as n from near l join tb2_board b on b.id = l.id where b.channel <> '' and (l.missing is null or l.missing in ('channels', '-channels:' || b.channel)) group by 1)
  select jsonb_build_object(
    'picks', (select coalesce(jsonb_object_agg(g.kind, g.found), '{}') from (select c.kind, jsonb_object_agg(c.pick, c.n) as found from counted c group by 1) g),
    'channels', (select coalesce(jsonb_agg(jsonb_build_array(c.channel, c.n) order by c.n desc, lower(c.channel)), '[]') from channels c),
    'stars', (select jsonb_agg(s.n order by s.stars) from (
      select e.stars, (select count(*) from near l left join tb2_ratings g on g.item_id = l.id where coalesce(g.stars, 0) = e.stars and (l.missing is null or l.missing = 'stars')) as n from generate_series(0, 5) e(stars)) s))
$$;

-- The colours of the whole board, newest first, for the page to follow the bar of colours by itself: a question to the server takes too long while dragging.
-- [[id, 'rrggbbsss…']], sss = the share in thousandths, in hexadecimal.
create function public.tb2_palettes() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(b.id, t.tones) order by b.position desc, b.created_at desc, b.id), '[]') from tb2_board b join tb2_records r on r.item_id = b.id
  cross join lateral (select string_agg((p.c->>0) || lpad(to_hex(round((p.c->>1)::numeric * 1000)::integer), 3, '0'), '' order by p.n) as tones from jsonb_array_elements(r.palette) with ordinality p(c, n)) t where t.tones is not null
$$;

revoke execute on function public.tb2_rate(text, integer), public.tb2_answers(text, text[], text), public.tb2_left(jsonb), public.tb2_find(jsonb), public.tb2_filters(jsonb), public.tb2_palettes() from public, anon, authenticated;
grant execute on function public.tb2_rate(text, integer), public.tb2_answers(text, text[], text), public.tb2_left(jsonb), public.tb2_find(jsonb), public.tb2_filters(jsonb), public.tb2_palettes() to service_role;
