"""Starts the standalone version (docs/standalone.md): no Home Assistant, this PC only.

ohm.bat, ohm.command and ohm.sh run it with uv. It picks the data folder, brings the
database up to date, serves the app on 127.0.0.1 and opens the browser.

Settings are read from the environment when app.core.config is first imported, so
app modules are imported only after configure().
"""

import argparse
import json
import logging
import os
import socket
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from contextlib import contextmanager
from pathlib import Path

HOST = "127.0.0.1"
DEFAULT_PORT = 8097
# How long to wait for a copy that has taken the port but doesn't answer yet: it may be
# starting, and upgrading its database.
STARTING_SECONDS = 20


class StartError(Exception):
    """Something the user can act on, shown without a traceback."""


def data_folder() -> Path:
    """Where the user's data lives, away from the app so that updates leave it alone."""
    chosen = os.environ.get("OHM_DATA_DIR")
    if chosen:
        path = Path(chosen).expanduser()
        if not path.is_absolute():
            raise StartError(f"OHM_DATA_DIR must be a full path, not {chosen}")
        return path
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA")
        base = Path(local) if local else Path.home() / "AppData" / "Local"
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        xdg = os.environ.get("XDG_DATA_HOME", "")
        # The XDG spec says to ignore a relative path.
        base = Path(xdg) if os.path.isabs(xdg) else Path.home() / ".local" / "share"
    return base / "OhmSweetOhm"


def configure() -> None:
    """The environment app.core.config reads. Call before importing anything from app."""
    os.environ["OHM_DATA_DIR"] = str(data_folder())
    os.environ["OHM_STANDALONE"] = "true"
    os.environ.setdefault("OHM_SHELF_HELP", "false")


def open_port(port: int) -> socket.socket | None:
    """A socket holding the port, or None when another program has it. Taken before the
    database is touched, so a second start finds this one instead of starting as well.
    It listens at once (two programs may hold a port until one does), so early visitors
    wait until the app is ready."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if sys.platform == "win32":
        # Windows otherwise lets two programs share a port.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    else:
        # Lets the app restart right after it was closed.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind((HOST, port))
        sock.listen(100)
    except OSError:
        sock.close()
        return None
    return sock


def who_answers(port: int, wait: float = STARTING_SECONDS) -> dict | None:
    """The app info of the Ohm Sweet Ohm on this port, or None if it's another program."""
    # No proxy: a company proxy would look for 127.0.0.1 on its own machine.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + wait
    while True:
        try:
            with opener.open(f"http://{HOST}:{port}/api/app-info", timeout=3) as res:
                info = json.loads(res.read(10_000))
            is_ohm = isinstance(info, dict) and info.get("name") == "ohm-sweet-ohm"
            return info if is_ohm else None
        except TimeoutError:  # accepted but not answered: starting, or not a web server
            if time.monotonic() > deadline:
                return None
        except (OSError, ValueError):  # not HTTP, or not JSON
            return None


def explain_taken_port(port: int, info: dict | None, version: str) -> None:
    """Returns if this same version is running, so the browser can be opened on it."""
    if info is None:
        script = {"win32": "ohm.bat", "darwin": "./ohm.command"}.get(sys.platform, "./ohm.sh")
        other = port + 1 if port < 65535 else port - 1
        raise StartError(
            f"Another program is using port {port}, which Ohm Sweet Ohm needs.\n"
            "Close that program, or start Ohm Sweet Ohm on another port: open a terminal\n"
            f"in this folder and run  {script} --port {other}"
        )
    if info.get("version") != version or not info.get("standalone"):
        raise StartError(
            f"Another copy of Ohm Sweet Ohm (version {info.get('version')}) is already running.\n"
            f"Close its window first, then start this one (version {version}) again."
        )


@contextmanager
def only_user_of(folder: Path):
    """Holds the data folder, so a copy on another port can't use the same database.
    The system lets go of the lock when the app stops, however it stops."""
    with open(folder / "in-use.lock", "a+b") as file:
        try:
            if sys.platform == "win32":
                import msvcrt

                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise StartError(
                "Ohm Sweet Ohm is already running with this data, on another port.\n"
                f"Close its window first. The data is in {folder}"
            ) from None
        yield


def serve(sock: socket.socket, url: str, browser: bool) -> bool:
    """Runs until the window is closed or Ctrl+C. False if the app couldn't start."""
    import uvicorn

    from app.main import create_app

    class Server(uvicorn.Server):
        async def startup(self, sockets=None) -> None:
            await super().startup(sockets)
            if self.started:
                print(f"Ohm Sweet Ohm is running at {url}")
                print("Keep this window open while you use it. Close it to stop.")
                if browser:
                    show(url)

    app = create_app()
    # The MCP library reports every session; the window is for what the user needs.
    logging.getLogger("mcp").setLevel(logging.WARNING)
    server = Server(
        uvicorn.Config(
            app,
            log_level="warning",
            proxy_headers=False,  # trust the real address only (app/core/access.py)
            timeout_graceful_shutdown=3,
        )
    )
    try:
        server.run(sockets=[sock])
    except KeyboardInterrupt:
        pass
    return server.started


def show(url: str) -> None:
    # In a thread: some browsers keep the call waiting until they're closed.
    threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()


def start(port: int, browser: bool) -> int:
    configure()
    from app.core.app_info import app_version
    from app.core.config import settings
    from app.core.upgrade import UpgradeError, upgrade

    version = app_version()
    url = f"http://{HOST}:{port}"
    print(f"Ohm Sweet Ohm {version}")
    if not (settings.frontend_dist / "index.html").is_file():
        raise StartError(
            "The app's pages are missing. Download the release zip and unpack all of it,\n"
            "or, in a copy of the source code, build them: cd frontend && npm run build"
        )

    sock = open_port(port)
    if sock is None:
        explain_taken_port(port, who_answers(port), version)
        print(f"It's already running, at {url}")
        if browser:
            webbrowser.open(url)
        return 0

    with sock:
        try:
            settings.ensure_data_dirs()
        except OSError as e:
            raise StartError(f"Can't write to the data folder {settings.data_dir}\n{e}") from None
        with only_user_of(settings.data_dir):
            print(f"Your data is in {settings.data_dir}")
            try:
                backup = upgrade(version)
            except UpgradeError as e:
                if e.__cause__:  # for whoever is asked for help
                    traceback.print_exception(e.__cause__)
                raise StartError(str(e)) from None
            if backup:
                print(f"Your data was updated for this version. A copy from before is in {backup}")
            return 0 if serve(sock, url, browser) else 1


def port_number(text: str) -> int:
    port = int(text)
    if not 1 <= port <= 65535:
        raise ValueError
    return port


def main(args: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        # Line by line, and never fail on a folder name the console can't show.
        stream.reconfigure(line_buffering=True, errors="replace")
    parser = argparse.ArgumentParser(prog="ohm", description="Starts Ohm Sweet Ohm on this PC.")
    parser.add_argument(
        "--port", type=port_number, default=DEFAULT_PORT, help=f"default {DEFAULT_PORT}"
    )
    parser.add_argument("--no-browser", action="store_true", help="don't open the browser")
    options = parser.parse_args(args)
    try:
        return start(options.port, browser=not options.no_browser)
    except StartError as e:
        print(f"\n{e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
