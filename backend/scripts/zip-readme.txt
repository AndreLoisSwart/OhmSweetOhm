Ohm Sweet Ohm {version}
A workbench for electronics projects: parts, wiring designs and board layouts.

The full guide, with help for warnings from Windows and macOS:
https://github.com/AndreLoisSwart/OhmSweetOhm/blob/main/docs/install.md

START IT
1. Install uv, a small free tool that fetches Python for the app:
   https://docs.astral.sh/uv/getting-started/installation/
2. Unpack the whole zip.
3. Start the file for your system, from the unpacked folder:
   Windows  ohm.bat
   Mac      ohm.command
   Linux    ohm.sh

The first start needs internet and can take a few minutes. Your browser then opens
the app at http://127.0.0.1:8097. Keep the terminal window open while you use it, and
close it to stop the app. Only this PC can reach it.

YOUR DATA
It is kept apart from the app, so you can replace or delete this folder:
   Windows  %LOCALAPPDATA%\OhmSweetOhm
   Mac      ~/Library/Application Support/OhmSweetOhm
   Linux    ~/.local/share/OhmSweetOhm
To back it up, stop the app and copy that folder.

UPDATE
Stop the app, unpack the new zip and start that one. It finds your data by itself, and
keeps a copy of the database from before the update in the data folder, under backups.

LICENCE
Free to use, change and share. What you make with it is yours, and you may sell it:
products built from your designs, the firmware in them, and the designs themselves. You
may not make money from the app itself: no selling it or a changed copy, putting it in
something you sell, or charging for access to it. It comes without any warranty. LICENSE
has the exact terms, and frontend/dist/third-party-licenses.md those of other people's
code in the app.
