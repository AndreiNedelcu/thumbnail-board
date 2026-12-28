# The pipeline

Works out, on the Mac, what the site needs to search and to find similar thumbnails, and sends it to the `tb2_` tables. The site then answers alone, with the Mac off and no model online.

```
picture ─┬─ measure.py   Apple Vision (text, faces) and the CIELAB palette
         ├─ vectors.py   SigLIP2 (what), CSD (style), DINOv2 (composition)
         └─ fichas.py    the record, by Haiku through Claude Code (record.py)
              ↓ store.py: one SQLite file, .local/pipeline/pipeline.db, by content of the picture
words.py + ideas.txt + lexicon.json   what each picture answers to
filters.py                            what each picture can be picked by in the filters
similar.py                            the similar lists
index.py → upload.py                  the rows of the database, only the ones that changed
         → pack.py                    the same in files, for the page to search by itself
```

| Command (from the repository) | What it does |
| --- | --- |
| `python pipeline/run.py` | asks the database what is missing and does only that; ends at once when there is nothing |
| `python pipeline/run.py --all` | checks the whole board: first load, or after changing `words.py`, `filters.py`, `ideas.txt` or `similar.py` |
| `python pipeline/upload.py --dry-run [--out folder]` | says what it would send, and writes it |
| `node pipeline/local-db.mjs folder "flecha roja"` | the real search on this Mac, with what `--out` wrote |
| `node pipeline/compare.mjs folder [how many] [seed]` | searches made up from the words of the board, in the page and in the database: they have to answer the same |
| `python pipeline/lexicon.py build` | gives an idea to the words of the board that have none (Haiku) and rewrites `lexicon.json` |
| `python -m unittest pipeline/test_pipeline.py` · `npm test` | the tests |

`run.py` and `upload.py` read `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the environment. `tick.sh` runs `run.py` from launchd (`com.thumbnailboard.pipeline.plist.template`).

**To correct a search**: a word that means the same goes in its line of `ideas.txt`; then `run.py --all`.

A search also takes `sin`, `without`, `no` or a minus (what follows goes away, up to the next thing), quotes (that very word) and `#rrggbb` (that exact tone). How it is read: `tb2_read` in the migration.

**The page searches by itself.** `web/search/search.js` is `tb2_read`, `tb2_answers`, `tb2_left` and `tb2_filters` written again, over two files that `pack.py` leaves in the bucket `search` after each sending: `index` (what each picture answers to, some 0.8 MB, another one each time) and `looks` (how pictures and ideas look, 1.8 MB, nearly always the same one). A third one, `similar` (0.2 MB), is what `/similar` answers, and comes first. `now.bin` says which ones are in use. The database answers until they have come, and searches inside the similar ones of a picture. A rule changed in one has to be changed in the other: `npm test` compares them over a made-up board (`tests/fixtures/search`, made by `example.py`), `compare.mjs` over the real one.

**No visit waits for the database.** `now.bin` also has the first 60 thumbnails, the words of the home and the name of another file, `board`, with the whole list. A clock each minute (`tools/v2-publish-schedule.sql`), and whoever opens the page, look at a mark of the board, that only reads (`tb2_board_mark`): when it is another they call `POST /publish` (`supabase/functions/board-v2/publish.mjs`), that writes them again. The files have what `/board` gives to anybody, without the stars. The page draws with them and then asks `/now`, a few rows: whether there is something newer, and the stars. What he does stays on his page until the list that comes knows it (`his` in `web/board.js`). Each run asks for the first pictures from this Mac (`near`), so that the CDN has them close to him.

The looks are rounded to whole steps (`Grid` in `pack.py`) and the database keeps those same numbers, so both give the same order and not a similar one.

The filters travel as keys of the index, `=people:one`. Their rules are in `filters.py`; how they are written and their order, in `supabase/functions/board-v2/search.mjs` (a test compares both). The stars (`tb2_ratings`) are put by hand: nothing here reads or writes them.
