# RPG Companion

A self-hosted tabletop RPG companion web app. Fully useful to a single solo player with no
group at all — campaigns are an optional social layer on top of personal tools.

## Features

- **Character sheets** for D&D 5e (deep, auto-calculating), Pathfinder 2e, and a generic
  custom-field system. Full-screen sheets with a guided multi-step creation wizard (four stat
  methods: 4d6-drop-lowest, standard array, point buy, manual; class/race/background choices;
  starting-equipment picks that auto-equip armor and auto-generate attack rows). The 5e sheet
  offers selectable layout skins — per-class archetypes with auto-pick plus a manual toggle,
  including a Roll20-style skin (skill rail, ability/save grids, resource bars) alongside the
  structured editing view.
- **D&D 5e depth**: SRD spells/casting with a class-restricted picker and cast/attack/damage
  rolls, per-class spellcasting + martial progression, level-up flow with ASI/feats, inventory
  with weight/currency and equip effects (SRD and custom items — including equipment packs —
  resolve to real weight/AC/damage, not just names), conditions, death saves, Wild Shape (Druid),
  Warlock pact features, and more.
- **Visual dice rolling** app-wide: animated die-face rolls for every d20/damage formula, with
  automatic critical-hit/miss detection and crit damage doubling. Selectable **dice models** —
  pick a dice-set for the roll modal, saved per account.
- **Six selectable themes**, including a high-contrast mode — always renders paper-white on
  print regardless of which theme is active on screen.
- **Custom content**, system-scoped and admin-approved: homebrew races, subraces, classes,
  subclasses, backgrounds, feats, spells, items, monsters, deities, and languages — with the same
  mechanical depth as the built-in SRD content, plus a JSON pack importer for bulk authoring
  (generated packs can seed the whole library at once).
- **Bestiary** (full SRD monster set) and an **Arena** to simulate turn-by-turn 1v1 fights.
- **Campaigns** (optional): membership + roles, shared notes, a real-time initiative tracker,
  a live dice-roll feed, and a DM-run shop.
- Read-only public share links and portrait uploads for any character; a Hall of Heroes for
  characters marked dead or retired.
- Personal dice roller and notes usable with no campaign at all; the home page is split into
  **Play** and **Settings** tabs under a persistent header nav.
- Scriptable via [API tokens](#api) for automation outside the browser.

## Tech stack

- **Monorepo** via npm workspaces: `backend/`, `frontend/`, `shared/`.
- **Backend**: Express 5, Socket.IO, Drizzle ORM + better-sqlite3@12 (SQLite), express-session,
  bcrypt, multer (uploads), `@dice-roller/rpg-dice-roller` (server-authoritative dice).
- **Frontend**: React 19 + TypeScript + Vite (SPA).
- **Shared**: Zod schemas + a system-plugin architecture shared by both ends.
- **AI layer** (opt-in): pluggable OpenAI-compatible LLM backends + ComfyUI for image generation,
  configured by admins from the Settings tab with live connection tests. The same model can
  search the owner's own books through Grimoire and import a page into custom content.
- **Your books** (opt-in): an admin points the app at a self-hosted
  [Grimoire](https://github.com/hunter-read/grimoire) library. DMs can search pages, ask a
  question answered only from those pages (each claim links back to the page), and extract a
  monster, spell, item, or feat into custom content after reviewing it. Spell lists, the
  bestiary, the encounter generator, and initiative can open the same search, and an imported
  entry keeps a "View in book" link. Nothing here appears until Grimoire is saved.
- **Packaging**: Docker / docker-compose; the published image runs on Node 22.

## Development

```bash
# 1. Install dependencies (root installs all workspaces)
npm install

# 2. Create your environment file from the template
cp .env.example .env
# then edit .env and set SESSION_SECRET to a long random string

# 3. Apply database migrations
npm run db:migrate -w backend

# 4. Run everything (shared tsc watch + backend on :3001 + frontend on :5173)
npm run dev
```

The frontend dev server proxies API/socket calls to the backend.

Tests (`backend/` and `shared/`, Node's built-in test runner) and lint (`frontend/`, oxlint):

```bash
npm test -w backend
npm test -w shared
npm run lint -w frontend
```

## API

Everything under `/api/*` speaks JSON. Two ways to authenticate:

- **Browser session** — the normal cookie-based login the frontend itself uses.
- **API token** — an `Authorization: Bearer rpgc_...` header, for scripts and automation. Create
  one from the home page (DM/admin accounts see an **API tokens** panel there): name it, optionally
  set an expiry, then **Create token**. The plaintext value is shown exactly once — copy it
  immediately, it can't be retrieved again. A token authenticates as its owner with their normal
  permissions and can be revoked independently of changing your password; token requests never
  touch the session store, so scripted calls don't leave rows behind. The token-creation UI also
  hands you a ready-to-run `curl` example against `/api/custom-content/import`, the main scripted
  use case (bulk-importing homebrew content as a JSON pack).

| Base path | Covers |
|---|---|
| `/api/auth` | Register, login/logout, current session, account preferences (e.g. theme) |
| `/api/characters` | CRUD, campaign attach/detach, read-only share links, portrait upload |
| `/api/campaigns` | CRUD, membership/invite codes, and nested: notes, initiative tracker, dice-roll feed, DM shop |
| `/api/notes` | Personal notes (no campaign required) |
| `/api/encounters` | Personal (non-campaign) initiative tracker |
| `/api/rolls` | Personal dice-roll history |
| /api/custom-content | Homebrew races/subraces/classes/subclasses/backgrounds/feats/spells/items/monsters/deities/languages — CRUD, JSON pack import, admin approval |
| `/api/tokens` | Manage your own API tokens (session auth only — a token can't mint or list its own successors) |
| `/api/admin` | User/content/character management (admin role only) |
| `/api/library` | Search the owner's Grimoire books, ask a cited question, and extract a reviewed draft (Grimoire must be configured) |
| `/api/shared/characters/:token` | Public, unauthenticated read-only character view behind a share link |
| `/api/health` | Liveness + DB check |

There's no separate API reference document — request/response shapes live in the route handlers
(`backend/src/routes/`) and the Zod schemas in `shared/src/`, which both the frontend and backend
validate every request/response against, so the schemas are the source of truth for exact payloads.

## Books and a local model

Both pieces are optional. Search, "In my books", and import stay hidden or disabled until an
admin saves a Grimoire URL and API key. Questions and extraction also need a model.

### Grimoire

1. In Grimoire, create an API key (Settings → Connections → API Keys) with **Search: Read** and
   **Books: Read**. Content-pack permissions are only for the separate "Import from Grimoire"
   compendium tool. A library of PDFs, including scans that Grimoire OCRs, is enough — this
   feature reads page text, not content packs.
2. In this app, open **Admin → Settings**, set the Grimoire URL (for example
   `http://grimoire.local:9481`) and paste the `grim_…` key. The key is stored on the server
   and sent only as `X-API-Key`. It is never returned to the browser.
3. Page links open Grimoire's reader at `/library/book/{id}?page={n}` — the same URL Grimoire's
   own search hits use (v1.12.0). You need to be signed into Grimoire in that browser. The
   reader does not accept a text-highlight or selection anchor, so the match is highlighted in
   this app's snippet and the link opens the page.

### Open WebUI, Ollama, or any OpenAI-compatible server

The base URL is the prefix in front of `/chat/completions` and `/models`:

| Server | Base URL |
|---|---|
| Open WebUI | `https://chat.example/api` |
| Ollama | `http://host:11434/v1` |

1. In Open WebUI, open Settings → Account and create an API key.
2. In **Admin → Settings**, enter the base URL and the key (or leave the key blank for an
   Ollama server with no auth). Click **Load models**, pick one, **Save**, then **Test
   connections**. The test uses the saved settings, not unsaved form text.
3. HTTP basic auth, when a reverse proxy sits in front of the model:
   - **API key only (preferred for Open WebUI).** Exempt `/api/` from basic auth in the proxy
     and enter only the API key here. The website can stay behind the password; the API key is
     the credential for `/api`. Requests send `Authorization: Bearer …`.
   - **Basic auth only.** For Ollama, or Open WebUI with its own accounts off, enter the
     username and password and leave the API key blank. Requests send `Authorization: Basic …`.
   - **Both.** A proxy that requires basic auth consumes the `Authorization` header, so the
     bearer token cannot use it too. This app then sends the password as
     `Authorization: Basic …` and the API key as `X-LLM-Authorization: Bearer …`. After the
     proxy accepts the password it has to copy that header onward, for example in nginx:

     ```nginx
     proxy_set_header Authorization $http_x_llm_authorization;
     ```

     Put that only on the location that has already checked basic auth. If you can exempt
     `/api/` instead, do that and use the API key on its own.

Secrets are write-only. A blank key or password field keeps the saved value; **Remove API key**
and **Remove basic password** clear them. Clearing a value stores an empty secret, so an
environment variable does not fill back in. `AI_LLM_URL`, `AI_LLM_MODEL`, `AI_LLM_API_KEY`,
`AI_LLM_BASIC_USER`, and `AI_LLM_BASIC_PASSWORD` are the defaults until an admin saves.

### What the model is allowed to do

Search asks Grimoire for up to 80 matching pages. Grimoire's `GET /api/search` takes `limit`
(max 200) and `book_id` / `system_id`, and it has no offset, so one response is the whole
candidate page. Those hits are re-ranked locally. A page ranks higher when the query looks like
an entry heading (the term at the start of a line, or followed by a stat block such as
"3rd-level evocation", "Casting Time", "Armor Class", or "Challenge") and when the query words
sit close together. Spell lists, indexes, contents pages, and comma-heavy name lists rank lower.
For a 5e question the Player's Handbook, Dungeon Master's Guide, Monster Manual, and SRD are
preferred, and the query planner can name a book or one of those book types. Search returns the
top 8 after that ranking. Each hit includes `rank.score` and `rank.reasons` so the order can be
tuned; the server also logs those reasons for `/ask`.

A question is answered from at most 3 pages. Each page is trimmed to about 1,200 characters
around the match, not the start of the page. If an entry is cut off at the bottom, the next page
is included inside that same budget. If the first pages are only a list or an index, or nothing
useful came back, the app searches once more (a synonym, a singular or plural, or the core book)
before it says "The pages I checked do not contain that." Import reads at most 3 pages. The model
is told to answer only from that text. Every claim is cited as `[1]`, and those numbers are
turned into links to the pages that were actually fetched — the model cannot supply its own URL.

Page text is cleaned before ranking, display, and the model prompt. Runs of spaces are collapsed,
a word hyphenated across a line break is rejoined, and a soft-wrapped line is merged. A running
header made of wide gaps, or a lone page number at the edge of the page, is dropped. Book titles
get the same whitespace cleanup. If a page has almost no readable text, the app says to re-run
OCR in Grimoire. This app does not OCR pages.

Import (monster, spell, magic item, or feat/class feature) returns a draft. The review form
checks it against the custom-content schema. Unknown fields are dropped, numeric strings such as
`"1/4"` are coerced, and text that is too long is trimmed. Prose that is not JSON is rejected.
Nothing is written until **Save to custom content**.

Planning a question waits up to 45 seconds. The answer stream waits up to 3 minutes, and an
extract waits up to 2 minutes. A timeout is reported; it does not save anything. If the model
cannot call tools, the app asks for JSON queries and, if that fails, searches a few keywords
from the question.

## Production / deployment

Every push to `main` triggers a GitHub Action
([`.github/workflows/docker-image.yml`](.github/workflows/docker-image.yml)) that builds the
Docker image and publishes it to the GitHub Container Registry as
`ghcr.io/thegliffy/rpg-companion:latest`.

The repo's [`docker-compose.yml`](./docker-compose.yml) is a ready-to-use example — pulls the
published image (falling back to a local `docker compose build` via `build: .` if you'd rather
build it yourself), persists the SQLite database and uploaded portraits in a bind-mounted
`data/` volume, and binds to `127.0.0.1` only so it's meant to sit behind a reverse proxy
(Caddy, nginx, etc.) rather than being exposed directly:

```yaml
services:
  app:
    image: ghcr.io/thegliffy/rpg-companion:latest
    build: .
    ports:
      - "127.0.0.1:8090:3000"   # adjust the host port/binding to taste
    environment:
      NODE_ENV: production
      PORT: 3000
      DATABASE_PATH: /app/data/app.db
      SESSION_SECRET: ${SESSION_SECRET}
    volumes:
      - ./data:/app/data
    restart: unless-stopped
```

Copy [`.env.example`](./.env.example) to `.env` next to `docker-compose.yml` and set
`SESSION_SECRET` to a long random string, then deploy:

```bash
# one-time, if the GHCR package is private:
#   docker login ghcr.io -u <github-username>   (paste a PAT with read:packages)

docker compose pull        # fetch the freshly built image
docker compose up -d       # recreate the container
```

Migrations run automatically on container start. Persistent data (SQLite DB, uploaded
portraits, and AI Studio images) lives in the `data/` volume and is **not** checked into
version control. Generated portraits and tokens are written to `data/studio/`. A custom
ComfyUI workflow, if you upload one, is `data/comfy-workflow.json`. Both sit on the same
`./data:/app/data` mount, so `docker compose up -d` keeps them.

Browser logins are rows in the `sessions` table of that same `data/app.db` (created by the
existing sessions migration). Recreating the container does not log people out. The cookie
stays `HttpOnly` and `SameSite=Lax`, and `Secure` when `NODE_ENV` is production. A session
lasts 7 days and the clock rolls forward on use; expired rows are deleted. The process
checkpoints SQLite on SIGTERM, which is what Compose sends when it recreates the container.
Changing `SESSION_SECRET` invalidates old cookies, so everyone signs in once after a secret
change. No new migration is required for this.

## AI Studio and ComfyUI

AI Studio is in the header. It drafts 5e characters and NPCs with your local OpenAI-compatible
model (Open WebUI or Ollama) and, separately, portraits with a self-hosted ComfyUI. Text
generation works with only the language model set. Image generation works with only ComfyUI
set. Clear a base URL and save to turn that backend off.

Each generation can use **SRD + my homebrew**, **Homebrew preferred**, **Homebrew only**, or
**SRD only**. Homebrew means every custom-content row you can see: your own pending entries,
approved homebrew, Grimoire imports, import packs, and book imports. A campaign DM can save
that choice for the campaign. If a concept needs something that is not in the library yet,
the model can propose a homebrew entry. Its mechanics are editable on the review screen, and
creating the character also creates that custom-content row (pending, unless you are an admin).
Core math still blocks a bad point buy or an illegal spell-slot count. A custom species or
background is a warning, not a rejection. The Simplified sheet shows the portrait and an
**AI Studio** link in the header.

The language model settings (base URL, API key, optional HTTP basic auth, model list) are the
same ones book search uses. When basic auth and an API key are both set, basic auth stays on
`Authorization` and the key is sent as `X-LLM-Authorization`. ComfyUI uses that same header
split, and can also take extra headers from the admin form. Secrets stay on the server.

ComfyUI's default port is 8188. The app ships a text-to-image workflow in API format
(checkpoint, positive prompt, negative prompt, seed, width, height, steps). To use your own
graph, in ComfyUI choose **Save (API Format)** and upload that JSON in Admin. The built-in
mapping is:

| Placeholder | Node | Input |
|---|---|---|
| positive prompt | 6 | text |
| negative prompt | 7 | text |
| seed and steps | 3 | seed, steps |
| width and height | 5 | width, height |
| checkpoint | 4 | ckpt_name |

If your graph uses different node ids, the upload is rejected until those inputs exist. Point
the checkpoint at a name **Load checkpoints** lists from ComfyUI's `/object_info`. The browser
never talks to ComfyUI; the server calls `/prompt`, `/history/{id}`, `/view`, `/queue`, and `/ws`.

## Licensing & attribution

- Application code is released under the [MIT License](./LICENSE).
- Game rules content is from the **System Reference Document 5.1 ("SRD 5.1")** by Wizards of
  the Coast LLC, licensed under [Creative Commons Attribution 4.0 International
  (CC-BY-4.0)](https://creativecommons.org/licenses/by/4.0/legalcode). The structured SRD
  datasets were sourced from the open [5e-bits/5e-database](https://github.com/5e-bits/5e-database)
  project (also CC-BY-4.0). Pathfinder 2e structure follows the ORC-licensed rules.
