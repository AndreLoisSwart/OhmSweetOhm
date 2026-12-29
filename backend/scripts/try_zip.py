"""Unpacks a built zip and uses it as a new user would (docs/standalone.md, step 7).

    uv run --no-project scripts/try_zip.py OhmSweetOhm-v1.2.3.zip [--usual-data-folder]

Starts it from a folder with a space and brackets in its name, makes a design, stops it,
starts it again and looks for the design. Standard library only: it must not lean on
anything the zip should have brought itself.
"""

import argparse
import json
import os
import re
import sys
import tempfile
import traceback
import zipfile
from pathlib import Path

from running import WINDOWS, WRAPPER, Running, annotate, free_port, request

FIRST_START_SECONDS = 400  # uv fetches Python and the packages
JSON = {"Content-Type": "application/json"}


def unpack(archive: Path, folder: Path) -> Path:
    with zipfile.ZipFile(archive) as file:
        file.extractall(folder)
        for info in file.infolist():  # Python leaves out the permissions
            if not WINDOWS:
                (folder / info.filename).chmod(info.external_attr >> 16)
    (top,) = folder.iterdir()
    return top


def try_out(archive: Path, folder: Path, usual_data_folder: bool) -> None:
    app = unpack(archive, folder / "My apps (1)")
    # Without this script's own Python environment, which uv would otherwise notice.
    env = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV" and k[:4] != "OHM_"}
    if not usual_data_folder:
        env["OHM_DATA_DIR"] = str(folder / "data")
    port = free_port()
    command = [str(app / WRAPPER), "--no-browser", "--port", str(port)]

    first = Running(command, env, folder / "first.txt", folder)
    try:
        page = first.wait_for_page(port, FIRST_START_SECONDS)
        script = re.search(r'src="\./(assets/[^"]+\.js)"', page).group(1)
        assert len(request(port, f"/{script}")) > 100_000, "the page's script is too small"
        info = json.loads(request(port, "/api/app-info"))
        assert f"-v{info['version']}" in app.name and info["standalone"], info
        parts = json.loads(request(port, "/api/parts/starter", b""))
        assert parts, "no starter parts"
        request(port, "/api/designs", b'{"name": "Trial"}', **JSON)
        call = b'{"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}'
        accept = "application/json, text/event-stream"
        tools = json.loads(request(port, "/mcp", call, Accept=accept, **JSON))["result"]["tools"]
        assert len(tools) > 10
    finally:
        first.stop()
        print(first.output())

    again = Running(command, env, folder / "again.txt", folder)
    try:
        again.wait_for_page(port)
        designs = json.loads(request(port, "/api/designs"))
        assert [d["name"] for d in designs] == ["Trial"], designs
    finally:
        again.stop()
        print(again.output())
    print(f"{archive.name} works on {sys.platform}: {len(tools)} assistant tools, data kept")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("zip", type=Path)
    parser.add_argument(
        "--usual-data-folder",
        action="store_true",
        help="use the real one, on a machine where nobody uses the app",
    )
    options = parser.parse_args()
    # Windows may hold on to a file for a moment after the app stopped.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        try:
            try_out(options.zip.resolve(), Path(temp), options.usual_data_folder)
        except Exception:
            annotate(f"The zip on {sys.platform}", traceback.format_exc())
            raise
