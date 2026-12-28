-- Search and similar for Thumbnail Board v2. Everything here is worked out by the Mac (pipeline/) and can be made again:
-- the board itself stays in tb_videos and tb2_variants. A search needs no model and no Mac: only this file.

-- What is known of each picture on the board.
create table public.tb2_records (
  item_id text primary key,
  hash text not null,                         -- the picture this was worked out from
  about text not null default '',             -- the title and channel it was indexed with
  record jsonb,                               -- pipeline/record.py: what is seen, what is interpreted. Null when it could not be read
  palette jsonb not null default '[]',        -- [[rrggbb, share]], most of the area first
  look extensions.halfvec(256) not null,      -- what it looks like, in the same space as tb2_ideas.look
  design extensions.halfvec(256) not null,    -- how it is designed: the higher the product of two, the more alike
  updated_at timestamptz not null default now()
);
-- The colours of each picture in CIELAB, to find an exact tone. Made from the palette.
create table public.tb2_tones (
  item_id text not null references public.tb2_records(item_id) on delete cascade,
  l real not null, a real not null, b real not null, share real not null
);
create index tb2_tones_item on public.tb2_tones(item_id);
create table public.tb2_similar (
  item_id text primary key,
  ids text[] not null,                        -- best first and varied
  updated_at timestamptz not null default now()
);

-- What each picture answers to, and how well (0 to 1). Keys: arrow · arrow+red (they belong together) · "dead (that very word) · @vox (the channel). See pipeline/words.py
create table public.tb2_index (
  key text collate "C" not null,
  item_id text not null references public.tb2_records(item_id) on delete cascade,
  weight real not null,
  primary key (key, item_id) include (weight)
);
create index tb2_index_item on public.tb2_index(item_id);

-- Every way to write an idea, in Spanish and English: flechas, flecha, arrows → arrow. An empty idea is a word that says nothing.
-- `seen`: only what is seen answers, not the word written on the picture (red, woman, big). In quotes, "red", the search is for the word.
-- `kind`, for the ideas chosen by hand: a thing (arrow, face) or how a thing is (red, big, surprise).
create table public.tb2_words (word text collate "C" primary key, idea text collate "C" not null, seen boolean not null default false, kind text);
create table public.tb2_ideas (
  idea text collate "C" primary key,          -- also pairs: arrow+red
  look extensions.halfvec(256) not null,
  label text,                                 -- how the search box writes it, when it is worth offering
  rank integer,
  shown text[]                                -- and the pictures that show it best
);

alter table public.tb2_records enable row level security;
alter table public.tb2_similar enable row level security;
alter table public.tb2_tones enable row level security;
alter table public.tb2_index enable row level security;
alter table public.tb2_words enable row level security;
alter table public.tb2_ideas enable row level security;
revoke all on public.tb2_records, public.tb2_similar, public.tb2_tones, public.tb2_index, public.tb2_words, public.tb2_ideas from anon, authenticated;
grant all on public.tb2_records, public.tb2_similar, public.tb2_tones, public.tb2_index, public.tb2_words, public.tb2_ideas to service_role;

-- The same as `fold` in pipeline/words.py.
create function public.tb2_fold(t text) returns text language sql immutable parallel safe as $$
  select btrim(regexp_replace(translate(regexp_replace(lower(coalesce(t, '')), '[''’]s\M', '', 'g'),
    'áàäâãåéèëêíìïîóòöôõúùüûñç''’', 'aaaaaaeeeeiiiiooooouuuunc'), '[^a-z0-9$%€+#]+', ' ', 'g'))
$$;
create function public.tb2_pair(a text, b text) returns text language sql immutable parallel safe as $$
  select case when a collate "C" < b collate "C" then a || '+' || b else b || '+' || a end
$$;
create function public.tb2_about(title text, channel text) returns text language sql immutable parallel safe as $$
  select coalesce(title, '') || chr(10) || coalesce(channel, '')
$$;

-- rrggbb → CIELAB.
create function public.tb2_lab(hex text) returns double precision[] language sql immutable strict parallel safe as $$
  select array[116 * y - 16, 500 * (x - y), 200 * (y - z)] from (
    select max(f) filter (where n = 0) as x, max(f) filter (where n = 1) as y, max(f) filter (where n = 2) as z from (
      select n, case when t > 0.008856 then cbrt(t) else 7.787 * t + 16.0 / 116 end as f from (
        select n, sum(c * (array[[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])[n + 1][k + 1]) / (array[0.95047, 1, 1.08883])[n + 1] as t
        from generate_series(0, 2) n cross join (
          select k, case when v <= 0.04045 then v / 12.92 else power((v + 0.055) / 1.055, 2.4) end as c
          from (select k, get_byte(decode(hex, 'hex'), k) / 255.0::double precision as v from generate_series(0, 2) k) g) rgb group by n) xyz) f) m
$$;

-- ---- Written by the Mac ------------------------------------------------------------------------------------------

-- rows: [{ id, hash, about, record, palette, look, design, keys: { key: weight } }]
create function public.tb2_put_records(rows jsonb) returns integer language plpgsql set search_path = public, extensions as $$
declare n integer;
begin
  insert into tb2_records(item_id, hash, about, record, palette, look, design)
    select r->>'id', r->>'hash', r->>'about', nullif(r->'record', 'null'), r->'palette', (r->>'look')::halfvec(256), (r->>'design')::halfvec(256) from jsonb_array_elements(rows) r
    on conflict (item_id) do update set hash = excluded.hash, about = excluded.about, record = excluded.record, palette = excluded.palette, look = excluded.look, design = excluded.design, updated_at = now();
  get diagnostics n = row_count;
  delete from tb2_index where item_id in (select r->>'id' from jsonb_array_elements(rows) r);
  insert into tb2_index(key, item_id, weight)
    select k.key, r->>'id', k.value::real from jsonb_array_elements(rows) r cross join lateral jsonb_each_text(r->'keys') k;
  delete from tb2_tones where item_id in (select r->>'id' from jsonb_array_elements(rows) r);
  insert into tb2_tones(item_id, l, a, b, share)
    select r->>'id', c.lab[1], c.lab[2], c.lab[3], c.share from jsonb_array_elements(rows) r cross join lateral jsonb_array_elements(r->'palette') p
      cross join lateral (select tb2_lab(p->>0) as lab, (p->>1)::real as share) c;
  return n;
end $$;

-- What on the board has no record yet, or changed its picture, title or channel since. Usually nothing: the Mac asks this every few minutes.
create function public.tb2_todo() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'hash', b.hash) order by b.position desc), '[]')
  from tb2_board b left join tb2_records r on r.item_id = b.id
  where b.hash is not null and (r.record is null or r.hash <> b.hash or r.about <> tb2_about(b.title, b.channel))
$$;

-- ---- Read by the site --------------------------------------------------------------------------------------------

-- The whole board, newest first, as small as it can be: fields that say nothing are left out.
create function public.tb2_board_list() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', b.id, 'v', case when b.variant then b.video_id end, 't', nullif(b.title, ''), 'c', nullif(b.channel, ''),
    'n', nullif(b.views, ''), 's', case when b.saved then 1 end, 'h', b.hash, 'l', case when b.light then 1 end, 'k', r.palette->0->>0))
    order by b.position desc, b.created_at desc, b.id), '[]')
  from tb2_board b left join tb2_records r on r.item_id = b.id and r.hash = b.hash
$$;

create function public.tb2_item(item text) returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id', b.id, 'video_id', b.video_id, 'title', b.title, 'channel', b.channel, 'views', b.views, 'tags', b.tags, 'saved', b.saved, 'hash', b.hash,
    'palette', coalesce(r.palette, '[]'), 'record', r.record,
    'variants', (select coalesce(jsonb_agg(o.id order by o.variant, o.created_at, o.id), '[]') from tb2_board o where o.video_id = b.video_id and o.id <> b.id))
  from tb2_board b left join tb2_records r on r.item_id = b.id and r.hash = b.hash where b.id = item
$$;

create function public.tb2_similar_to(item text) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(u.id order by u.n), '[]') from tb2_similar s cross join lateral unnest(s.ids) with ordinality u(id, n)
  join tb2_board b on b.id = u.id where s.item_id = item
$$;

-- [{ w, h, l }]: the word and the best picture of it that is still on the board.
create function public.tb2_suggest() returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('w', i.label, 'h', p.hash, 'l', case when p.light then 1 end)) order by i.rank), '[]')
  from tb2_ideas i cross join lateral (select b.hash, b.light from unnest(i.shown) with ordinality u(id, n) join tb2_board b on b.id = u.id order by u.n limit 1) p
  where i.rank is not null
$$;

-- The words of a search → what it asks for, in order, and what it takes away:
--   { ideas, word, apart, must }  one per thing asked for. `word`: that very word on the picture answers too. `apart`: an "and", a comma or something taken away
--                                 leaves behind what came before (text on the left and face on the right). `must`: it is not there at all without it
--   { tone, apart }               #1fb5ad, that exact tone
--   { not } · { not_tone }        what goes away: the pictures that have all of these keys
-- The longest known phrase first. A word nobody has used is read as what it starts (the search runs while typing) or, failing that, as the known word it looks most like.
-- `sin`, `without`, `no`, `ni` and a minus take away the next thing with what is said of it: "rojo sin flecha", "-red arrow", "sin texto grande y con cara".
-- They are plain words between quotes, inside another ("no-code") or when a picture has the whole search written on it ("no excuses").
create function public.tb2_read(q text) returns jsonb language plpgsql stable set search_path = public as $$
#variable_conflict use_variable
declare
  w text[] := '{}'; how text[] := '{}';       -- the words, and how each was written: '' alone, part of another, said (in quotes), minus, tone
  m text[]; part text[]; n integer; i integer := 1; k integer; one text; phrase text; known boolean; idea text; seen boolean; kind text; near text[]; written boolean := false; last_no text;
  apart boolean; out jsonb := '[]'; off boolean := false;
  gone text[] := '{}'; noun integer := 0; before boolean; linked boolean := false; gone_word text;     -- what is being taken away, and which of them is the thing
begin
  for m in select x from regexp_matches(left(q, 200), '([-−–]?)["“«]([^"“”«»]+)["”»]|([^[:space:]"“”«»]+)', 'g') x loop
    if m[2] is not null then
      part := string_to_array(nullif(tb2_fold(m[2]), ''), ' ');
      if part is null then continue; end if;
      if m[1] <> '' then w := w || ''::text; how := how || 'minus'::text; end if;
      w := w || part; how := how || array_fill('said'::text, array[cardinality(part)]);
    else
      if m[3] ~ '^[-−–](?![0-9.,]+%?$)[^-−–]' then w := w || ''::text; how := how || 'minus'::text; m[3] := substr(m[3], 2); end if;
      if m[3] ~* '^#([0-9a-f]{3}|[0-9a-f]{6})[,;]?$' then
        one := lower(rtrim(substr(m[3], 2), ',;')); w := w || case when length(one) = 3 then regexp_replace(one, '(.)', '\1\1', 'g') else one end; how := how || 'tone'::text;
      else
        part := string_to_array(nullif(tb2_fold(m[3]), ''), ' ');
        if part is not null then w := w || part; how := how || array_fill(case when cardinality(part) > 1 then 'part' else '' end::text, array[cardinality(part)]); end if;
      end if;
      if m[3] ~ '[,;]$' then w := w || 'y'::text; how := how || ''::text; end if;
    end if;
  end loop;
  n := cardinality(w);
  if n between 2 and 6 and w && array['no', 'sin', 'without'] and not how && array['minus', 'tone', 'said'] then
    select true into written from tb2_index x where x.key in (select '"' || t from unnest(w) t) and x.weight > .5 group by x.item_id having count(*) = (select count(distinct t) from unnest(w) t) limit 1;
  end if;

  while i <= n + 1 and jsonb_array_length(out) < 12 loop
    one := w[i]; k := 1; known := false; idea := null; seen := false; kind := null; near := null;
    if i <= n and how[i] in ('', 'part') then
      k := least(4, n - i + 1);
      loop
        if not how[i:i + k - 1] && array['said', 'minus', 'tone'] then
          phrase := array_to_string(w[i:i + k - 1], ' ');
          select x.idea, x.seen, x.kind into idea, seen, kind from tb2_words x where x.word = phrase; known := found;
          -- "sin camisa" is a word of its own; "sin cara" is without a face.
          if known and k > 1 and how[i] = '' and one in ('sin', 'without', 'no') and exists (select 1 from tb2_words x where x.word = array_to_string(w[i + 1:i + k - 1], ' ') and x.kind is not null) then known := false; idea := null; kind := null; end if;
        end if;
        exit when known or k = 1; k := k - 1;
      end loop;
    end if;

    -- Does this one go on with what is being taken away? If not, that is finished.
    if off and noun <> 0 then
      if i <= n and k = 1 and how[i] = '' and one in ('de', 'del', 'of') then linked := true; i := i + 1; continue; end if;
      if i <= n and known and idea = '' and one not in ('y', 'e', 'o', 'and', 'or', 'con', 'with') then i := i + k; continue; end if;
      if not (i <= n and how[i] in ('', 'part') and one not in ('y', 'e', 'o', 'and', 'or', 'ni', 'nor', 'con', 'with', 'sin', 'without', 'no', 'ningun', 'ninguna') and (linked
          or known and noun > 0 and kind = 'quality' and (phrase <> idea or i + k > n)                    -- flecha roja
          or known and noun < 0 and before and kind is distinct from 'quality'                                 -- red arrow
          or known and noun > 0 and kind is null and exists (select 1 from tb2_index x where x.key = tb2_pair(gone[noun], idea)))) then
        if gone = array['text'] or gone = array['person'] then
          out := out || jsonb_build_object('ideas', array['none+' || gone[1]], 'apart', true, 'must', true);
        elsif cardinality(gone) = 1 then
          if noun < 0 and out->-1->'ideas'->>0 is not null then out := out || jsonb_build_object('not', array[tb2_pair(out->-1->'ideas'->>0, gone[1])]); end if;    -- "car -red": the red cars too
          out := out || jsonb_build_object('not', gone);
          if gone_word is not null then out := out || jsonb_build_object('not', array['"' || gone_word]); end if;
        else
          noun := abs(noun);
          out := out || jsonb_build_object('not', (select array_agg(distinct t) from unnest(gone) with ordinality u(g, o) cross join lateral
            unnest(case when exists (select 1 from tb2_index x where x.key = tb2_pair(gone[noun], g)) then array[tb2_pair(gone[noun], g)] else array[gone[noun], g] end) t where o <> noun));
        end if;
        gone := '{}'; noun := 0; linked := false; apart := true;
        off := i <= n and how[i] = '' and one in ('ni', 'nor', 'o', 'or'); if off then i := i + 1; end if;
        continue;
      end if;
    end if;
    exit when i > n;

    if how[i] = 'minus' then off := true;
    elsif how[i] = 'tone' then
      out := out || case when off then jsonb_build_object('not_tone', one) else jsonb_strip_nulls(jsonb_build_object('tone', one, 'apart', apart)) end; off := false; apart := null;
    elsif how[i] = 'said' then
      if off then
        k := 0; while how[i + k] = 'said' loop k := k + 1; end loop;
        out := out || jsonb_build_object('not', (select array_agg(distinct '"' || t) from unnest(w[i:i + k - 1]) t)); off := false; apart := true;
      else out := out || jsonb_build_object('ideas', '[]'::jsonb, 'word', one); end if;
    elsif k = 1 and how[i] = '' and one in ('sin', 'without', 'no', 'ningun', 'ninguna', 'ni', 'nor') then
      if written then out := out || jsonb_build_object('ideas', '[]'::jsonb, 'word', one); else off := true; last_no := one; end if;
    elsif k = 1 and one in ('y', 'e', 'o', 'and', 'or') then apart := jsonb_array_length(out) > 0;
    elsif known and idea = '' then null;
    else
      if known then near := array[idea];
      elsif length(one) >= 3 and not exists (select 1 from tb2_index x where x.key = one or x.key = '"' || one) then
        if not off then
          select array_agg(distinct p.idea) into near from
            (select x.idea from tb2_words x where starts_with(x.word, one) and x.word not like '% %' and x.idea <> '' order by length(x.word), x.word limit 6) p;
        end if;
        if near is null and length(one) >= 5 and not exists (select 1 from tb2_index x where starts_with(x.key, '@' || one)) then
          select array[s.idea] into near from (
            select x.idea, x.word,
              (select count(*) from generate_series(1, length(one) - 1) g where position(substr(one, g, 2) in x.word) > 0)::real / (length(one) - 1)
              + (select count(*) from generate_series(1, length(one)) g where position(substr(one, g, 1) in substr(x.word, greatest(g - 1, 1), case when g = 1 then 2 else 3 end)) > 0)::real / length(one)
              - abs(length(x.word) - length(one)) * .1 as alike
            from tb2_words x where starts_with(x.word, left(one, 1)) and x.idea <> '' and abs(length(x.word) - length(one)) <= 1) s
          where s.alike >= 1.35 order by s.alike desc, s.word limit 1;
        end if;
      end if;
      if off then
        gone := gone || coalesce(near[1], one); gone_word := case when k = 1 and not coalesce(seen, false) then one end;
        if noun <= 0 and kind is distinct from 'quality' then noun := cardinality(gone); elsif noun = 0 then noun := -1; before := phrase = idea; end if;
        linked := false;
      else
        out := out || jsonb_strip_nulls(jsonb_build_object('ideas', coalesce(near, array[one]), 'word', case when k = 1 and not (known and seen) then one end, 'apart', apart)); apart := null;
      end if;
    end if;
    i := i + k;
  end loop;
  -- "no" and nothing else is the word.
  if out = '[]' and last_no is not null then out := jsonb_build_array(jsonb_build_object('ideas', '[]'::jsonb, 'word', last_no)); end if;
  return out;
end $$;

-- One search, best first. Every thing asked for has to be there; two things that go together (red arrow) are worth more together than apart.
-- What it looks like only orders what already answers, and lets in what the words missed when it is very clear.
-- An exact tone counts by how near the colours of the picture are to it, as the eye sees it, and how much of it they cover.
-- `alike`, a thumbnail: the same answers, ordered by both, how well they answer and how close their design is to it.
create function public.tb2_search(q text, max_results integer default 200, alike text default null) returns table(id text, score real)
language plpgsql stable set search_path = public, extensions set jit = off as $$
declare said jsonb := tb2_read(q); units jsonb; n integer; least_fit real := .62; target halfvec(256); wish halfvec(256); video text;
begin
  if jsonb_array_length(said) = 0 then return; end if;
  select coalesce(jsonb_agg(u order by o), '[]') into units from jsonb_array_elements(said) with ordinality x(u, o) where not u ?| array['not', 'not_tone'];
  n := jsonb_array_length(units);
  if n > 0 and not exists (select 1 from jsonb_array_elements(units) u where not u ? 'tone') then least_fit := .5; end if;    -- a tone alone answers with less of it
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
  -- Half as near at 8 steps of what the eye tells apart (CIE94); from 11 on it is another colour, however much there is of it.
  tone as (
    select d.n, d.gone, d.item_id, sum(d.share * exp(-.6931 * d.far / 64)) as much from (
      select c.n, c.gone, t.item_id, t.share, ((t.l - c.l) / 1.3) ^ 2 + ((sqrt(t.a ^ 2 + t.b ^ 2) - c.c) / (1 + .045 * c.c)) ^ 2
        + greatest(0, (t.a - c.a) ^ 2 + (t.b - c.b) ^ 2 - (sqrt(t.a ^ 2 + t.b ^ 2) - c.c) ^ 2) / (1 + .015 * c.c) ^ 2 as far
      from (select x.n, x.gone, x.lab[1] as l, x.lab[2] as a, x.lab[3] as b, sqrt(x.lab[2] ^ 2 + x.lab[3] ^ 2) as c from (
        select unit.n, false as gone, tb2_lab(unit.v->>'tone') as lab from unit where unit.v ? 'tone'
        union all select 0, true, tb2_lab(u->>'not_tone') from jsonb_array_elements(said) u where u ? 'not_tone') x) c cross join tb2_tones t) d
    where d.far < 121 group by 1, 2, 3),
  single as (
    select k.n, x.item_id, max(x.weight) as w from (
      select unit.n, t as key from unit cross join lateral jsonb_array_elements_text(unit.v->'ideas') t
      union select unit.n, '"' || (unit.v->>'word') from unit where unit.v ? 'word') k
    join tb2_index x on x.key = k.key group by 1, 2
    union all select t.n, t.item_id, least(1, t.much / .8) ^ .25 from tone t where not t.gone and t.much > .02),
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
  answers as (select t.id, t.video_id, t.position, t.s, t.s / max(t.s) over () as fit from total t where (t.w >= .3 or t.z >= 3.5) and t.s >= least_fit * (select max(m.s) from total m)),
  near as (select r.item_id, -(r.design <#> wish) as d from tb2_records r where wish is not null),
  designs as (select v.item_id, (v.d - avg(v.d) over ()) / nullif(stddev_pop(v.d) over (), 0) as z from near v),
  ordered as (
    select a.id, a.position, case when wish is null then a.s else a.fit + least(1, greatest(0, (coalesce(d.z, 0) + 1) / 4)) end as s
    from answers a left join designs d on d.item_id = a.id where wish is null or a.video_id <> video)
  select o.id, o.s::real from ordered o order by o.s desc, o.position desc limit least(greatest(max_results, 1), 500);
end $$;

revoke execute on function public.tb2_fold(text), public.tb2_pair(text, text), public.tb2_about(text, text), public.tb2_lab(text), public.tb2_put_records(jsonb), public.tb2_todo(), public.tb2_board_list(), public.tb2_item(text),
  public.tb2_similar_to(text), public.tb2_suggest(), public.tb2_read(text), public.tb2_search(text, integer, text) from public, anon, authenticated;
grant execute on function public.tb2_fold(text), public.tb2_pair(text, text), public.tb2_about(text, text), public.tb2_lab(text), public.tb2_put_records(jsonb), public.tb2_todo(), public.tb2_board_list(), public.tb2_item(text),
  public.tb2_similar_to(text), public.tb2_suggest(), public.tb2_read(text), public.tb2_search(text, integer, text) to service_role;
