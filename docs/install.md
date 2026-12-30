# Installing Ohm Sweet Ohm on your own PC

For Windows, Mac and Linux, without Home Assistant. The app runs on your PC and opens in your browser. Only your PC can reach it, and there's no account.

You need internet for the download and the first start. After that the app works offline.

**On this page:** [Windows](#windows) · [Mac](#mac) · [Linux](#linux) · [Everything in one folder](#everything-in-one-folder) · [Using it](#using-it) · [Connect an AI assistant](#connect-an-ai-assistant) · [Update](#update) · [Your data and backups](#your-data-and-backups) · [Remove it](#remove-it) · [Problems](#problems)

## Windows

1. **Install uv,** a small free tool that fetches Python for the app. Open *Terminal* from the Start menu, paste this and press Enter:

   ```powershell
   winget install --id=astral-sh.uv -e
   ```

   No winget? Use the [other ways to install uv](https://docs.astral.sh/uv/getting-started/installation/).
2. **Download** `OhmSweetOhm-v….zip` from the [releases page](https://github.com/AndreLoisSwart/OhmSweetOhm/releases).
3. **Unblock it.** Right-click the zip and choose *Properties*. If there is an *Unblock* box at the bottom, tick it and press *OK*. Windows marks files from the internet, and this tells it that you trust this one.
4. **Unpack it.** Right-click the zip and choose *Extract All*. Don't start the app from inside the zip.
5. **Start it.** Open the unpacked folder and double-click `ohm.bat`.

If Windows says it protected your PC, choose *More info*, then *Run anyway*. It says so because the app isn't signed: a signing certificate costs money every year. See [Problems](#problems) if there is no *Run anyway*.

## Mac

1. **Install uv,** a small free tool that fetches Python for the app. Open *Terminal* (in Applications → Utilities), paste this and press Enter:

   ```bash
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```

   If you use Homebrew, `brew install uv` works too.
2. **Download** `OhmSweetOhm-v….zip` from the [releases page](https://github.com/AndreLoisSwart/OhmSweetOhm/releases). Double-click it to unpack it, if Safari hasn't already.
3. **Move the unpacked folder** out of Downloads, for example to your home folder. macOS asks for extra permission for apps in Downloads, Documents and on the Desktop.
4. **Start it.** Open the folder and double-click `ohm.command`. The first time, macOS refuses, because the app isn't signed with a paid Apple certificate. Close that message *without* moving the file to the Bin.
5. **Allow it.** Open *System Settings* → *Privacy & Security*, scroll down to *Security*, and click *Open Anyway* next to the message about `ohm.command`. Confirm, with your password if it asks. The button is only there for a while after step 4.

From then on a double click is enough, until you install a new version.

**Or start it from Terminal,** which skips steps 4 and 5: type `sh` and a space, drag the file `ohm.sh` from the folder into the Terminal window, and press Enter.

## Linux

1. Install uv: `curl -LsSf https://astral.sh/uv/install.sh | sh`, or from your package manager.
2. Download the zip from the [releases page](https://github.com/AndreLoisSwart/OhmSweetOhm/releases) and unpack it.
3. Run `./ohm.sh` in the unpacked folder.

## Everything in one folder

For Mac and Linux. Everything goes in one folder in your home folder, uv and your designs included, so removing it all is deleting that folder. Handy for trying the app, or on a computer that isn't only yours. **On a work computer, ask your employer first** whether you may run it.

1. Paste this into Terminal. It makes the folder `ohm-trial` and puts uv in it, leaving the rest of your system alone:

   ```bash
   mkdir -p ~/ohm-trial && curl -LsSf https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL="$HOME/ohm-trial/uv" sh
   ```

2. Download the zip from the [releases page](https://github.com/AndreLoisSwart/OhmSweetOhm/releases) and move the unpacked folder into `ohm-trial`.
3. Start the app with this, every time. Change `v0.5.0` to the version you have:

   ```bash
   cd ~/ohm-trial && PATH="$PWD/uv:$PATH" UV_CACHE_DIR="$PWD/cache" UV_PYTHON_INSTALL_DIR="$PWD/python" OHM_DATA_DIR="$PWD/data" sh OhmSweetOhm-v0.5.0/ohm.sh
   ```

Always start it this way: a double click would use the usual folders instead, and your designs wouldn't be there. They are in `ohm-trial/data`, so that's the folder to back up.

**To update,** put the new version's folder next to the old one and use its number in the command. **To remove it,** close the app and delete `ohm-trial`. If you connected an AI assistant, take `ohm-sweet-ohm` out of its settings too.

## Using it

- The first start fetches Python and the packages the app needs, which can take a few minutes. Later starts take seconds.
- Your browser opens the app at <http://127.0.0.1:8097>. If it doesn't, open that address yourself.
- **Keep the terminal window open** while you use the app. To stop it, close that window.
- Starting it a second time just opens the browser again.
- **First things to try:** click *Starter parts* on the Parts page to add about 20 common modules, then make a design and put a few of them on it.

## Connect an AI assistant

Optional. An assistant such as Claude, Codex or Copilot can read your designs and build new ones.

1. In the app, open *Settings* and find *AI assistant (MCP)*.
2. Pick your assistant and copy what it shows. The page says where it goes.
3. Restart the assistant and ask it: "List my designs in Ohm Sweet Ohm."

The assistant must run on the same PC, and the app must be running. An assistant on a website can't reach it.

## Update

From version 0.7.0 on, a line at the top of the app tells you when a new version is out, with a link to download it. For this the app asks GitHub at most once a day. Nothing about you or your designs is sent, though GitHub sees your internet address, as any website does. You can switch it off in Settings → Updates. Nothing is installed by itself:

1. Stop the app by closing its terminal window.
2. Download the new zip and unpack it next to the old folder.
3. Start the new one, as you did the first time. The same warnings appear again, because these are new files.

Your designs are still there: they're kept outside the app's folder. If an update changes how they are stored, the app first saves a copy (see below). Once you're happy with the new version, delete the old folder.

## Your data and backups

Parts, designs, layouts and attachments are all in one folder:

| System | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\OhmSweetOhm` (paste that into the address bar of File Explorer) |
| Mac | `~/Library/Application Support/OhmSweetOhm` (in Finder: Go → Go to Folder) |
| Linux | `~/.local/share/OhmSweetOhm` |

**Back up:** stop the app and copy the whole folder. **Restore, or move to another PC:** stop the app and put that copy in the same place.

**Go back to before an update.** The app keeps the last five copies it made before an update, in the folder `backups`. Anything you did after the update is lost.

1. Stop the app and copy the whole data folder somewhere safe.
2. In the data folder, delete `ohm-sweet-ohm.db`, and the files `ohm-sweet-ohm.db-wal` and `ohm-sweet-ohm.db-shm` if they are there.
3. Copy the backup you want from `backups` into the data folder, and rename it `ohm-sweet-ohm.db`.
4. Start the *old* version of the app.

## Remove it

If you put [everything in one folder](#everything-in-one-folder), just delete that folder. Otherwise:

1. Stop the app and delete its folder.
2. Delete the [data folder](#your-data-and-backups), if you don't want to keep your designs. This can't be undone.
3. If you connected an AI assistant, take `ohm-sweet-ohm` out of its settings.
4. Remove uv, with the Python and packages it fetched. **Skip this if you use uv for anything else.**

**uv on Windows.** Paste these into Terminal, one at a time:

```powershell
uv cache clean
```

```powershell
Remove-Item -Recurse (uv python dir)
```

```powershell
winget uninstall --id=astral-sh.uv -e
```

**uv on Mac and Linux.** Paste this into Terminal:

```bash
rm -rf ~/.cache/uv ~/.local/share/uv ~/.config/uv ~/.local/bin/uv ~/.local/bin/uvx
```

With Homebrew, run `brew uninstall uv` as well. Otherwise, uv's installer also added a line to some of your Terminal's startup files. This shows where it is:

```bash
grep -n '.local/bin/env' ~/.zshrc ~/.zshenv ~/.profile ~/.bashrc ~/.bash_profile ~/.bash_login 2>/dev/null
```

The line does no harm if you leave it. To remove it, delete it from each file listed, and only then delete `~/.local/bin/env` and `~/.local/bin/env.fish`: without those files, a line left behind shows an error in every new Terminal window. Some other tools add the same line, so leave it if you're not sure.

## Problems

**"Ohm Sweet Ohm needs uv", but I installed it.** Close every terminal window and start the app again. If that doesn't help, restart the PC.

**"Another program is using port 8097".** Open a terminal in the app's folder and give it another port: `.\ohm.bat --port 8098` on Windows, `sh ohm.sh --port 8098` on Mac and Linux. An AI assistant you connected needs the new address too.

**"Another copy of Ohm Sweet Ohm is already running".** Close the older version's terminal window first.

**"Your data was last used by a newer version".** You started an old version. Start the newest one. Your data wasn't changed.

**"Your data couldn't be made ready".** The update failed, and your data wasn't changed. The version you had before still works. Send me the text in the window.

**Windows blocks it, with no *Run anyway*.** That's probably Smart App Control, which some Windows 11 PCs have on. Don't switch it off for this app: Windows may not let you switch it on again. Check that you did step 3 (Unblock) before unpacking, and tell me if it's still blocked.

**The page is empty, or looks wrong after an update.** Reload it with Ctrl+Shift+R (Cmd+Shift+R on a Mac).

**Check the download.** Each release also has a `.sha256` file. The code in it should match what `Get-FileHash <zip>` (Windows, in Terminal) or `shasum -a 256 <zip>` (Mac and Linux) shows.

Something else? [Open an issue](https://github.com/AndreLoisSwart/OhmSweetOhm/issues) or tell me directly, with the text from the terminal window. It can contain your user name, as part of a folder's name.
