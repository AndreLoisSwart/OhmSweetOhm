#!/bin/sh
# Starts Ohm Sweet Ohm without Home Assistant (docs/standalone.md). Needs uv.
here=$(cd "$(dirname "$0")" && pwd)

finish() {
  # Started by a double click, the window would close before the message can be read.
  if [ "$1" -ne 0 ] && [ -t 0 ]; then
    printf '\nPress Enter to close. '
    read -r _
  fi
  exit "$1"
}

if [ ! -f "$here/backend/app/launcher.py" ]; then
  echo "Some of Ohm Sweet Ohm's files are missing. Unpack the whole zip, then start it from there."
  finish 1
fi

# A double click may not have the PATH a terminal has, so look where uv installs itself.
uv=$(command -v uv) || uv=
for candidate in "$HOME/.local/bin/uv" "$HOME/.cargo/bin/uv" /opt/homebrew/bin/uv /usr/local/bin/uv; do
  if [ -z "$uv" ] && [ -x "$candidate" ]; then uv=$candidate; fi
done
if [ -z "$uv" ]; then
  echo "Ohm Sweet Ohm needs uv, a small free tool that fetches Python for it."
  echo "Install it by pasting this into a terminal, then start Ohm Sweet Ohm again:"
  echo
  echo "  curl -LsSf https://astral.sh/uv/install.sh | sh"
  echo
  echo "Other ways: https://docs.astral.sh/uv/getting-started/installation/"
  finish 1
fi

[ -d "$here/backend/.venv" ] || echo "First start: fetching what the app needs. This can take a few minutes."
cd "$here/backend" || finish 1
"$uv" run --frozen --no-dev python -m app.launcher "$@"
finish $?
