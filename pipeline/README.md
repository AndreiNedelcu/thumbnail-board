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
```

| Command (from the repository) | What it does |
| --- | --- |
| `python pipeline/run.py` | asks the database what is missing and does only that; ends at once when there is nothing |
| `python pipeline/run.py --all` | checks the whole board: first load, or after changing `words.py`, `filters.py`, `ideas.txt` or `similar.py` |
| `python pipeline/upload.py --dry-run [--out folder]` | says what it would send, and writes it |
| `node pipeline/local-db.mjs folder "flecha roja"` | the real search on this Mac, with what `--out` wrote |
| `python pipeline/lexicon.py build` | gives an idea to the words of the board that have none (Haiku) and rewrites `lexicon.json` |
| `python -m unittest pipeline/test_pipeline.py` · `npm test` | the tests |

`run.py` and `upload.py` read `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from the environment. `tick.sh` runs `run.py` from launchd (`com.thumbnailboard.pipeline.plist.template`).

**To correct a search**: a word that means the same goes in its line of `ideas.txt`; then `run.py --all`.

A search also takes `sin`, `without`, `no` or a minus (what follows goes away, up to the next thing), quotes (that very word) and `#rrggbb` (that exact tone). How it is read: `tb2_read` in the migration.

The filters travel as keys of the index, `=people:one`. Their rules are in `filters.py`; how they are written and their order, in `supabase/functions/board-v2/search.mjs` (a test compares both). The stars (`tb2_ratings`) are put by hand: nothing here reads or writes them.
