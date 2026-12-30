# Standalone version

The same app on a friend's own PC, without Home Assistant. Planned 2026-12-29; everything but the trial with friends (step 9) is done. Ideas for after the first version are in [future-enhancements.md](future-enhancements.md) (Standalone version, later).

## First version

For friends on Windows and Mac who are comfortable installing `uv`. Linux works too.

- **Get it:** install `uv`, download a zip from GitHub Releases, unpack it, start `ohm.bat` (Windows), `ohm.command` (Mac) or `ohm.sh` (Linux). No git or Node. The first start needs internet: `uv` fetches Python and the packages.
- **Use it:** a terminal window runs the app and the browser opens on `http://127.0.0.1:8097`. Closing the window stops it.
- **Update it:** unpack the new zip and start that one. Data lives elsewhere, so it carries over, and the database is backed up before it is changed.

Not in it: one-click updates (an update notice was added 2026-12-30, below), the Shelf-help link, a smaller tool set, a Docker image, a native installer, code signing, HACS.

## Decisions

- **One codebase, no fork.** The add-on's behaviour doesn't change.
- **`OHM_STANDALONE=true`** turns standalone mode on; the launcher sets it. `OHM_SHELF_HELP` (default true) is separate; the launcher sets it to false unless it's already set.
- **Localhost only, no login.** Binds to `127.0.0.1`. `/mcp` needs no token there: any program on the PC could reach the whole API anyway. Protection from websites is by Host and Origin (step 2).
- **Data folder:** `%LOCALAPPDATA%\OhmSweetOhm` (Windows), `~/Library/Application Support/OhmSweetOhm` (Mac), `$XDG_DATA_HOME/OhmSweetOhm`, else `~/.local/share/OhmSweetOhm` (Linux). `OHM_DATA_DIR` overrides it.
- **`config.yaml` stays the one place for the version.** HA needs it there, so the app reads it from that file, which ships in the image and the zip. (Replaces the earlier idea of a `VERSION` file.)
- **Any AI assistant, not just Claude,** in the add-on too (step 4). The app says "AI assistant"; product names appear only in the connection instructions.
- **Licence:** for makers, by makers. Free to use, change and share; makers may sell what they make with it, and take paid work using it; nobody may make money from the app itself. PolyForm Noncommercial 1.0.0 with our own permission for makers added (`LICENSE`, step 8). PolyForm alone doesn't cover makers who sell. The Commons Clause was dropped: it lets the app go inside a larger paid product. PolyForm Shield was too: it bars even free competing copies.
- **The name stays** Ohm Sweet Ohm, although an iOS breadboard game has it too (step 8).
- **The repo is public,** so friends can download releases.

## How changes reach both versions

There is one `main` branch and one app, so nothing is ported or merged between versions.

- **HA add-on:** gets a change when you pull `main` and rebuild, as now.
- **Standalone:** gets everything on `main` up to a version tag. Tag when a version has run well on HA for a while, so HA is the trial run. Not every HA version needs a release; standalone version numbers may skip.
- **It works both ways:** a fix made for a standalone user reaches HA at the next rebuild.
- **Differences go through switches,** never copied code: `standalone` and `shelf_help` (step 2). A new feature is in both unless it needs HA or Shelf-help, in which case it goes behind its switch.
- **Tests cover both modes** on every push.
- **Never tag half-finished work.** Migrations count as released once they're on `main`, as HA has run them.
- **Release notes** list what changed since the last tag, in plain words, leaving out HA-only changes.

## Update notice (built 2026-12-30)

Standalone only: a line at the top of the app when GitHub has a newer release, with links to what's new and to the zip. Hiding it lasts until the release after. Nothing is downloaded or installed by itself.

- **The browser asks, not the backend** (`frontend/src/lib/updates.ts`), so it goes through whatever proxy a work PC uses. At most one request a day per browser, answered or not; when offline it says nothing.
- **Nothing is sent** about the user or the app: no cookies, no page address, no version. GitHub does see the internet address.
- **Links are built from the version number,** never taken from the answer, and only a plain `vX.Y.Z` tag counts. GitHub's "latest release" leaves out drafts and pre-releases.
- **On by default,** switched off in Settings → Updates. The switch is per browser, like the theme.
- The release must keep its tag (`v<version>`) and zip name (`OhmSweetOhm-v<version>.zip`), or the links break.
- 0.5.0 doesn't have it, so the update after that is found by hand.

## Shelf-help later

Once Shelf-help has a standalone version too, there are two levels:

1. **The link as it works on HA: mostly a switch.** The apps never talk to each other; the AI assistant is connected to both and matches them by the stored ids. Turning on `shelf_help` brings back the id fields and the assistant's instructions. By then the switch should be in Settings, not an environment variable. The ports don't clash (8097 and 8099).
2. **Stock shown inside this app: a separate feature,** on HA too. It needs a read-only stock endpoint in Shelf-help and a call from this backend (future-enhancements.md, Stock status).

Ids belong to one Shelf-help database, so designs shared between people must drop them. Most of the work is making Shelf-help itself standalone; steps 1, 2 and 5–9 are written so they can be copied there.

## Build order

Each step ends with tests passing, docs updated and its own commit.

### 1. Tests on all three systems (built 2026-12-29)
First, so every later step is tested on Windows and Mac as it's built.
- The repo is already public: search it and its history for secrets and personal data first.
- GitHub Actions on every push: backend tests on Linux, Windows and macOS; lint, frontend tests and build on Linux.
- `.gitattributes` with LF line endings, so checkouts match on Windows (`ohm.bat` stays CRLF).
- Read and write text files as UTF-8 explicitly (`core/frontend.py`, `mcp/token.py`, tests), and fix whatever else Windows turns up.

**Done when:** all three systems are green.

### 2. Standalone mode and localhost protection (built 2026-12-29)
- Settings `standalone` and `shelf_help`; in standalone, only loopback is trusted.
- `GET /api/app-info`: app name, version, `standalone`, `shelf_help`. The frontend and the launcher both use it.
- In standalone, refuse any request, `/mcp` included, whose `Host` isn't `127.0.0.1` or `localhost` on our port (stops DNS rebinding), or that has an `Origin` other than our own (stops other websites posting to the app). Programs such as Claude Code send no `Origin` and pass.

To try it in dev, build the frontend and open the backend directly: `OHM_STANDALONE=true OHM_SHELF_HELP=false OHM_DATA_DIR=<a test folder>`. Through Vite, saving is refused, as its port is a different origin.

**Done when:** tests cover a foreign Host, a foreign Origin, a file upload from another site and a normal MCP call, and add-on access tests pass unchanged.

### 3. Screens without Home Assistant or Shelf-help (built 2026-12-29)
- With `shelf_help` off, hide its ids and badges (designs page, design inspector, part page, new layout form, layout inspector) and the build sheet's Shelf-help text. The columns stay, so no migration.
- Leave the Shelf-help lines out of the MCP instructions and say to leave `shelf_*` fields empty. The tools keep the same arguments. In `mcp/server.py`, `{{…}}` marks text only for users with Shelf-help and `[[…]]` text only for those without.

**Done when:** no screen but the connection page (step 4) mentions Home Assistant or Shelf-help in standalone.

### 4. Any AI assistant (built 2026-12-29)
For both versions.
- Replace "Claude" with "AI assistant" in the history, part page, tooltips, change notices, starter parts and README. The stored author value stays `claude`: it only means "over MCP", so no migration.
- Settings → **AI assistant (MCP)**: pick your client and get its instructions. Claude Code, Claude Desktop, VS Code (Copilot), Cursor, Codex, Antigravity (which replaced Gemini CLI), and **Other** with the plain address (and the token on HA). Take each format from the client's current docs.
- In standalone, the address is `http://127.0.0.1:<port>/mcp`, with no token or HA text. Say which clients need Node.js for the `mcp-remote` bridge.
- Web assistants (ChatGPT, claude.ai) can't reach localhost; the page says so.
- The server's rules (nothing deleted, revisions, unverified parts) already hold for any client. Check that the MCP instructions name no product.

Tested: Claude Code connects with the command shown, and a plain client built on the Python MCP SDK creates a design. Not tested: Claude Desktop, VS Code, Cursor, Codex and Antigravity; try at least one non-Claude product in the step 9 trial.

**Done when:** Claude Code and one non-Claude client connect with the instructions shown and change a design.

### 5. Launcher (built 2026-12-29)
- `backend/app/launcher.py`, run through `uv run --frozen --no-dev`: sets the environment, creates the data folder, migrates, serves on `127.0.0.1`, and opens the browser once the app answers.
- **Already running:** same version, open the browser and exit; another version, ask the user to close it first.
- **Port taken by another program:** say so and explain `--port`.
- **Same data folder on another port:** refused, by a lock file (`in-use.lock`) the system releases when the app stops.
- `--no-browser` starts it without opening the browser. `OHM_DATA_DIR` must be a full path.
- Wrappers `ohm.bat`, `ohm.command` and `ohm.sh`: find `uv` (also in its default install folder when it isn't on the PATH), explain how to install it if missing, and keep the window open on an error.

**Done when:** CI starts the launcher on all three systems, gets a page and stops it; second start and taken port are tested.

### 6. Safe database upgrades (built 2026-12-29)
`backend/app/core/upgrade.py`, used by the launcher only; the add-on still migrates in `addon/run.sh` and relies on HA's backups.

- When migrations are pending, copy the database with SQLite's backup API to `backups/ohm-<date>-before-v<version>.db` in the data folder first. Keep the last 5, pruned only after an upgrade that worked. (Named for the version upgraded *to*: the database doesn't record which one it came from.)
- The migrations run on a second copy (`upgrading.db`), which replaces the database only when all of them worked. If one fails, or the PC goes off halfway, the database was never touched: say so, say where the backup is, and don't start. (Safer than the earlier plan to restore the backup after a failure.)
- If the database is newer than the app, refuse to start and say to use the newer version.
- Migration rules from here on: never edit a released migration; write each for a database with data in it; handle nulls; the backup is the rollback.

**Done when:** tests cover an upgrade with data, a failing migration that changes nothing, a newer database and the pruning of old backups.

### 7. Release zip (built 2026-12-29)
- Pushing a tag `vX.Y.Z` runs the tests, checks the tag matches `config.yaml`, builds the frontend, and attaches the zip and its SHA-256 to a **draft** release, published by hand (`.github/workflows/release.yml`).
- Every push builds the zip too (`backend/scripts/build_zip.py`), and each system unpacks and uses it (`try_zip.py`), so a release holds no surprises.
- The zip holds only what's needed to run: the backend without tests, `uv.lock`, `frontend/dist`, `config.yaml`, wrappers (executable on Mac and Linux), licence files and a short README.
- Save a filled database from each release as a test fixture (`make_release_database.py` → `backend/tests/fixtures/databases/`; made-up data only); tests upgrade every one to the latest and open it.

**Done when:** a zip built by CI starts on all three systems from an unpacked folder with a space in its path.

#### Making a release
1. The version on `main` has run well on HA for a while, and `config.yaml` names it.
2. `cd backend && uv run python scripts/make_release_database.py`, commit the new database, and push.
3. When the tests pass, tag that commit `v<version>` and push the tag. The release workflow refuses a tag that doesn't match `config.yaml` or has no sample database.
4. Open the draft on GitHub, write what changed in plain words, and publish it.

### 8. Licence and checks before sharing (built 2026-12-29)
- Confirm the licence, add `LICENSE`, and explain it in plain words in the README ("source available", not "open source"). Say outright that your designs, build sheets and generated firmware are yours, products made from them may be sold, and the app or a changed copy may not.
- Check dependency licences and ship their notices with the zip, since the built frontend contains other people's code.
- Check the name isn't already taken by something similar.

What was found (2026-12-29):
- **Dependencies:** all under permissive licences (MIT, ISC, BSD, Apache-2.0, 0BSD, and the OFL for the Geist font), so none clashes with ours. The zip contains only the frontend's; `uv` fetches the Python packages from their makers.
- **Notices:** the frontend build writes `third-party-licenses.md`: Vite lists the scripts it bundles, and `frontend/third-party-licenses.ts` adds the font and styles, which Vite leaves out. A new package imported in `src/index.css` must be added there.
- **Name:** not unique. An iOS breadboard game, "Ohm Sweet Ohm", came out on 2026-10-05, and many small GitHub projects use the pun, one of them an API for electronic circuit blocks. Trademark registers weren't checked. The name stays (Decisions).

**Done when:** `LICENSE` and the notices are in the zip.

### 9. Install guide and trial (guide written 2026-12-29)
The guide is [install.md](install.md); the trial's steps and checklists are in [trial.md](trial.md).

- A guide for Windows and Mac: install `uv`, download, first start, connect an AI assistant, update, where the data is, back up, remove.
- Cover the unsigned-app warnings: SmartScreen on Windows; on recent macOS, System Settings → Privacy & Security → Open Anyway (right-click → Open no longer works there). Check the wording on real machines.
- One friend on each system follows it without help; then update both to a second release and check their designs survive.

**Done when:** both have installed, made a design and updated. Then share it wider.

## Still to decide

- **Licence check by a lawyer.** The PolyForm text is standard, but the permission for makers is our own wording. Fine among friends; have it read before sharing much wider.
