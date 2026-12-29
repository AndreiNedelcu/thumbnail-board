# Maintaining Thumbnail Board

How it is used: [README.md](README.md). Inside the search: [pipeline/README.md](pipeline/README.md).

## The parts

The page (`index.html`, `web/`: plain ES modules, no build) draws from files in the public bucket `search`, behind the CDN, so that no visit waits for the database; for the rest it asks one Supabase function, `board-v2`, over Postgres and the public bucket `thumbnails`. The Mac works out what the search needs and sends it: with the Mac off everything answers, but new thumbnails wait.

How a new thumbnail travels:
1. **It arrives with its picture.** The extension sends the bytes he saw; from a link, the function takes the largest public thumbnail; the collector fills the inbox, and what he keeps goes to the board.
2. **Our copy goes first**, to the bucket, named by its SHA-256: `<hash>.jpg`, even when it is WebP or AVIF inside. Then its row: it is on the board at once.
3. **The Mac does the rest** (`pipeline/tick.sh`): `pipeline/run.py` measures it, asks Haiku for its record and sends the rows; `tools/v2-inbox-rank.py` orders the inbox; `tools/v2-images.py` makes the light copies. Until then no search finds it, not even by its title.

## The data

| Where | What | |
| --- | --- | --- |
| `tb_videos`, `tb_favorites`, `tb_settings` | each video, its tags and status; saved; blocked channels | truth |
| `tb2_variants` | other thumbnails of an A/B test, `<video id>.<8 of the hash>` | truth |
| `tb2_reopened`, `tb2_marks` | what came back and how it was; the saved mark of deleted ones | truth |
| `tb2_candidates`, `tb2_channels` | what the collector found and he decided: a refusal never comes back, and teaches the order | truth |
| `tb2_ratings` | the stars | truth |
| bucket, `<hash>.jpg` | the originals | truth |
| bucket, `w640/`, `w320/` | light copies, noted in `tb2_images.light` | `v2-images.py upload` |
| `tb2_records`, `_index`, `_tones`, `_similar`, `_ideas`, `_words` | record, search and similar | `run.py --all` |
| bucket `search`: `now.bin` and the files it names; `tb2_files`, `tb2_publishing` | the list, what is like what and the search, as the page reads them | `POST /publish` and `run.py --all` |
| `tb2_inspire`, `_videos`, `_mac` | ideas for a video from its script, in Ideas | `tools/v2-inspire.py` |
| `.local/pipeline/pipeline.db`, on the Mac | all it has worked out | the same, asking Haiku again for everything |

- The view `tb2_board` is all that is on the board. Deleting only sets `deleted_at`.
- `tb_videos` is only changed through functions (`tb_save`, `tb_delete`, `tb_decide`…).
- The Mac sends only what changed. If those tables are emptied, first: `sqlite3 .local/pipeline/pipeline.db "delete from sent"`.
- Supabase's database backups leave out the bucket. `.local/asset-backup/images` (Mac) has copies of the originals; nothing adds to it by itself.

## The API

`https://zdodflwtphnzvfkuarmn.supabase.co/functions/v1/board-v2`. Every POST, and each GET marked (token), needs the header `X-Auth-Token`.

| Route | |
| --- | --- |
| `GET /board` | all, newest first: `id`, `v` video of a variant, `t` title, `c` channel, `n` views, `s` saved, `h` hash, `l` light copies, `k` colour |
| `GET /search?q=&like=` | ids, best first; with `like=<id>`, also by how close to its design |
| `GET /similar?id=` · `/item?id=` · `/suggest` | ids · everything about one · words for the search box |
| `GET /filters` · `/palettes` · `/tags` | what can be picked and how many have it · the colours of each one · the tags put by hand |
| `GET /now` · `POST /publish` | which files are in use, whether something changed, and the stars · writes them again |
| `POST /capture` | `{ video, images?, restore? }` → `added`, `existed`, `refused: "deleted"` until `restore: true` |
| `POST /save` · `/rate` · `/tags` · `/delete` | `{ id, saved }` · `{ id, stars }` · `{ id, tags }` · `{ ids }` |
| `GET /deleted` (token) · `POST /restore` | the deleted ones · `{ ids }` |
| `GET /inbox` (token) · `POST /inbox/decide` | best first · `{ keep, drop, seen }`; what is not named stays |
| `GET /inspire` (token) · `POST /inspire` | his videos and what he asked for, or with `?id=` the ideas of one · `{ text, title }`, `{ video }` or `{ again }` |
| `POST /inspire/forget` | `{ id }` |
| `POST /collect` | one round of the collector |
| `GET /captured?video=` · `/light` · `/inbox/rank` | for the extension · for the Mac, GET (token) and POST |

## What runs by itself

| When | What | Set in |
| --- | --- | --- |
| push to `main` | publishes the page | `.github/workflows/deploy.yml` |
| every 5 minutes, Mac on | `pipeline/tick.sh` | launchd; `pipeline/com.thumbnailboard.pipeline.plist.template` says how |
| always, Mac on | `tools/v2-inspire.py`, waiting for a script | launchd; `tools/com.thumbnailboard.inspire.plist.template` says how |
| every hour, minute 7 | `POST /collect` | `tools/v2-inbox-schedule.sql`, pg_cron |
| every minute | the files of the board, if it has changed | `tools/v2-publish-schedule.sql`, pg_cron |
| every minute | a second function, `board-api`, fills in the channel and title YouTube did not give | `supabase/schedule.sql`, pg_cron |

Run the `.sql` with `npx supabase db query --linked -f FILE`, `schedule.sql` first: the other removes a collector it adds, `thumbnail-board-discovery`.

Atlas, his canvas app, reads the board from `GET /api/data` of `board-api`: that route stays as it is.

## On a Mac, without Supabase

```sh
npm ci && npm test
PY=.local/lab/venv/bin/python     # Python 3.12, pipeline/requirements.txt; and cwebp
$PY -m unittest pipeline/test_pipeline.py
$PY pipeline/upload.py --dry-run --out .local/export
$PY tools/v2-images.py make
node tests/v2-web-server.mjs --backup FOLDER --export .local/export --light .local/light --pictures .local/asset-backup/images
```
It opens on http://127.0.0.1:8130, token `only-for-this-mac`. FOLDER has the rows of `tb_videos.json`, `tb_favorites.json` and `tb_settings.json`.

## Deploy and go back

In this order:
```sh
npx supabase login && npx supabase link --project-ref zdodflwtphnzvfkuarmn   # once
npx supabase db push
npx supabase functions deploy board-v2 --project-ref zdodflwtphnzvfkuarmn --use-api
```
Then merge to `main`, pull in the checkout launchd runs from, and reload the extension. The workflow has a fixed list of files: a new one outside `web/` has to be added.

- Page: `git revert` on `main` and push. Function: deploy it again from the last good commit.
- Database: a pushed migration is never edited; another one corrects it.
- Stop the Mac: `launchctl bootout gui/$(id -u)/com.thumbnailboard.pipeline`. Stop the collector: `select cron.unschedule('thumbnail-board-v2-collect');`

## Correct a search

In `pipeline/ideas.txt` each line is `idea: every way to write it`. Add the word to its line (in two, the first wins). Then:
```sh
TB_PYTHON=.local/lab/venv/bin/python bash pipeline/tick.sh --all
```
The log says `sent … rows`; if not, the job was already running: again. To try it first: the `upload.py` line above and `node pipeline/local-db.mjs .local/export "flecha roja"`.

## When something fails

| What | Look at |
| --- | --- |
| No board | `/health`, then the logs of `board-v2` in the Supabase dashboard |
| A new one has no similar ones or is not found | `~/Library/Logs/thumbnail-board-pipeline.log`. What fails waits longer each time, up to a day. "The plan's limit was reached" goes on by itself. Haiku needs `~/.local/bin/claude` signed in |
| The inbox does not fill | `select * from tb2_inbox_runs order by at desc limit 5` (`stats`: `errors`, and `stopped` = no YouTube quota left); `cron.job_run_details` |
| The inbox is badly ordered, new pictures are heavy | the same log; `.local/access-token.txt` has to be there |

## Secrets

The repository is public: names and places only.

| | Where |
| --- | --- |
| Access token | function secret `TB_AUTH_TOKEN`; Vault `tb_auth_token`; `.local/access-token.txt`; each browser, the extension, the phone's shortcut. It changes in all at once |
| `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_PASSWORD` | `.env.migration`; the function gets its key from Supabase |
| `YOUTUBE_API_KEY` | function secret |
| `tb_api_url` | Vault: the address of `board-api`; both cron jobs use it |
