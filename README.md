# Thumbnail Board

Andrei's board of YouTube thumbnails, kept as design references: https://andreinedelcu.github.io/thumbnail-board/

Anybody with the address can look. Changing something, the inbox and the deleted ones ask for the access token, once per browser.

## How it is used

**The page** opens on the newest thumbnails, under a row of things to look for. A click on one opens it large over the wall: below it, its title, the stars, YouTube, save, copy, its details and the bin; and further down, the ones with the same design. The X, Esc or a click beside it closes it, and the wall is where it was. Deleting leaves five seconds to undo.

**The filters**, behind the icon of the search box: any colour, tags, look, rating and channel. Each one can also be taken away.

**The search** gives the same in Spanish and in English:

| Written | Found |
| --- | --- |
| `flecha roja`, `red arrow` | things and how they are |
| `rojo sin flecha`, `red without arrow`, `rojo -flecha` | what follows is taken away |
| `texto a la izquierda, cara a la derecha` | a comma or an "and" keeps two things apart |
| `"red"` | that very word, on the picture, in the title or in the channel |
| `vox` | a channel |
| `#1fb5ad` | that exact tone; a click on a colour of a thumbnail does the same |
| `borradas`, `deleted` | the deleted ones, each with its way back |

**Keys**: `/` or ⌘K search · arrows move · Space large · `0` to `5` stars · `s` save · `c` copy the picture · `i` inbox · `z` undo · Esc back.

**The inbox** fills by itself with thumbnails close to his taste, best first, all on one page. Mark the good ones; the button (or Enter) keeps those and drops the rest of what has been on the screen.

**The extension** saves from YouTube the thumbnail being seen. In the browser's extensions page, with developer mode on, load the folder `extension/`, and paste the token in its options. The + is on the thumbnail under the pointer and in the corner of an open video; the toolbar button and the right-click menu do the same. If the video is testing several thumbnails, it shows them to choose one or more.

**From the phone**, a shortcut in the share menu sends the link of the video, and its largest public thumbnail is saved. In Shortcuts, "Get Contents of URL":
- address `https://zdodflwtphnzvfkuarmn.supabase.co/functions/v1/board-v2/capture`, method `POST`
- header `X-Auth-Token`, with the token
- JSON body with one text field, `video`, that holds what was shared

The answer brings `msg`, the text to show.

## Where each part lives

| | |
| --- | --- |
| `index.html`, `web/` | the page, on GitHub Pages |
| `extension/` | the browser extension |
| `supabase/functions/board-v2/` | the API |
| `supabase/migrations/` | the database |
| `pipeline/` | what the Mac works out for the search and the similar ones |
| `tools/v2-*` | the light copies of the pictures, the order of the inbox, the ideas for a video (its screen is still to be made) and the schedules |
| `tests/` | the tests, and the site on this Mac without Supabase |

To maintain it: [ONBOARDING.md](ONBOARDING.md).
