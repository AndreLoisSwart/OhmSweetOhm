# Trial of the standalone version

Step 9 of [standalone.md](standalone.md): one friend on Windows and one on a Mac install the app from [install.md](install.md) without help, then update it. The guide was written from Apple's, Microsoft's and uv's own pages, not from watching it happen, so its wording is part of the trial.

## Before you ask them

1. Push the branch and see the tests pass on Windows, Mac and Linux. They include unpacking the zip and using it.
2. Merge into `main`, bump `version` in `config.yaml`, update the add-on, and use it on Home Assistant for a while.
3. Make the first release (standalone.md, Making a release) and check that its zip downloads without being signed in to GitHub.

## Message to send

> I've made an app for designing electronics projects, and I'd like to know if you can get it running without my help. Please follow this guide: https://github.com/AndreLoisSwart/OhmSweetOhm/blob/main/docs/install.md
>
> It should take about 15 minutes. If you get stuck, first write down where and what the screen said (a photo is fine), then ask me. Those are exactly the things I need to know.
>
> Once it runs: add the starter parts, make a small design with a few parts and wires, close the app, start it again and check that your design is still there. Keep it: I'll send you an update later, to see if it survives that.

On a work computer they need their employer's OK first. The guide's *Everything in one folder* is easiest to remove afterwards, but it skips the double click and the system's warnings, so that part of the guide then stays untested: note it in the table, and try to find someone else for it.

## Round 1: install

| Check | Windows | Mac |
|---|---|---|
| System version (Windows: `winver`; Mac: Apple menu → About This Mac, with Intel or Apple chip) | | |
| uv installed with the guide's command | | |
| What the system's warnings said, word for word (screenshot) | | |
| The guide's way past them worked | | |
| Smart App Control on? (Windows Security → App & browser control) | | — |
| Time from the first double click to the page | | |
| The browser opened by itself | | |
| Starter parts added, design made | | |
| Design still there after closing and starting again | | |
| AI assistant connected, and which (optional; one that isn't Claude if possible) | | |
| Where they got stuck or had to guess | | |

Fix the guide and the app from this before round 2.

## Round 2: update

Make a second release, preferably one with a database migration, since that's the riskiest part. They follow only the guide's Update section.

| Check | Windows | Mac |
|---|---|---|
| Old version closed, new one started | | |
| The window said the data was updated, and `backups` has a copy (only with a migration) | | |
| Design is there and opens | | |
| AI assistant still works, if connected | | |

**Done when** both columns are filled and nobody needed help that the guide doesn't give. Then share it wider.
