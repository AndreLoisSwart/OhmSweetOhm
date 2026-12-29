"""Starting the standalone version (docs/standalone.md, step 5), as real processes."""

import json
import os
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest

from app import launcher
from app.core.config import BACKEND_DIR, REPO_DIR

WINDOWS = sys.platform == "win32"
PYTHON = [sys.executable, "-m", "app.launcher"]
WRAPPER = {"win32": "ohm.bat", "darwin": "ohm.command"}.get(sys.platform, "ohm.sh")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def get(port: int, path: str) -> str:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(f"http://127.0.0.1:{port}{path}", timeout=5) as res:
        return res.read().decode("utf-8")


class Running:
    def __init__(self, command: list[str], env: dict[str, str], log: Path, cwd: Path) -> None:
        self.log = log
        with log.open("wb") as out:
            self.process = subprocess.Popen(
                command,
                env=env,
                cwd=cwd,
                stdin=subprocess.DEVNULL,
                stdout=out,
                stderr=subprocess.STDOUT,
                start_new_session=not WINDOWS,
            )

    def output(self) -> str:
        return self.log.read_text(encoding="utf-8", errors="replace")

    def wait_for_page(self, port: int) -> str:
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            assert self.process.poll() is None, self.output()
            if "is running at" in self.output():
                return get(port, "/")
            time.sleep(0.2)
        raise AssertionError(f"No page in time:\n{self.output()}")

    def finish(self) -> int:
        """Waits for a start that should end by itself."""
        return self.process.wait(timeout=60)

    def stop(self) -> None:
        if self.process.poll() is not None:
            return
        if WINDOWS:  # the whole tree: ohm.bat, uv and Python
            kill = ["taskkill", "/T", "/F", "/PID", str(self.process.pid)]
            subprocess.run(kill, capture_output=True, check=False)
        else:
            os.killpg(self.process.pid, signal.SIGINT)
        self.process.wait(timeout=30)


@pytest.fixture
def launch(tmp_path):
    """Starts the launcher with its own data folder and a tiny frontend."""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<head></head>Workbench", encoding="utf-8")
    started = []

    def start(port: int, *, command=PYTHON, cwd=BACKEND_DIR, **env) -> Running:
        run = Running(
            [*command, "--no-browser", "--port", str(port)],
            {
                **os.environ,
                "OHM_DATA_DIR": str(tmp_path / "my data"),
                "OHM_FRONTEND_DIST": str(dist),
                **env,
            },
            tmp_path / f"log-{len(started)}.txt",
            cwd,
        )
        started.append(run)
        return run

    yield start
    for run in started:
        run.stop()


def test_starts_serves_and_starts_again(launch, tmp_path):
    port = free_port()
    first = launch(port)
    assert "Workbench" in first.wait_for_page(port)
    info = json.loads(get(port, "/api/app-info"))
    assert (info["standalone"], info["shelf_help"]) == (True, False)
    assert get(port, "/api/designs") == "[]"
    assert (tmp_path / "my data" / "ohm-sweet-ohm.db").is_file()

    # A second start finds the first and leaves it running.
    second = launch(port)
    assert second.finish() == 0
    assert "already running" in second.output()
    # The same data on another port is refused.
    third = launch(free_port())
    assert third.finish() == 1
    assert "already running with this data" in third.output()

    assert first.process.poll() is None
    first.stop()
    if not WINDOWS:  # there it's killed, not asked to stop
        assert first.process.returncode == 0, first.output()
    assert "Traceback" not in first.output()

    again = launch(port)
    again.wait_for_page(port)


@pytest.mark.skipif(not shutil.which("uv"), reason="needs uv on the PATH")
def test_wrapper_starts_the_app(launch, tmp_path):
    """The file people double-click, from another folder."""
    port = free_port()
    run = launch(port, command=[str(REPO_DIR / WRAPPER)], cwd=tmp_path)
    assert "Workbench" in run.wait_for_page(port)


@pytest.mark.skipif(WINDOWS, reason="a shell script")
def test_wrapper_explains_missing_uv(tmp_path):
    if any(Path(p).exists() for p in ("/opt/homebrew/bin/uv", "/usr/local/bin/uv")):
        pytest.skip("uv is in a system folder")
    tools = tmp_path / "bin"
    tools.mkdir()
    (tools / "dirname").symlink_to(shutil.which("dirname"))
    res = subprocess.run(
        ["/bin/sh", str(REPO_DIR / "ohm.sh")],
        env={"PATH": str(tools), "HOME": str(tmp_path)},
        stdin=subprocess.DEVNULL,
        capture_output=True,
        encoding="utf-8",
    )
    assert res.returncode == 1
    assert "needs uv" in res.stdout


class SomethingElse(BaseHTTPRequestHandler):
    reply = b"<html>Another program</html>"

    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(self.reply)

    def log_message(self, *args):
        pass


class OtherVersion(SomethingElse):
    reply = b'{"name": "ohm-sweet-ohm", "version": "0.0.1", "standalone": true}'


@pytest.fixture
def occupied(request):
    server = HTTPServer(("127.0.0.1", 0), request.param)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server.server_port
    server.shutdown()
    server.server_close()


@pytest.mark.parametrize(
    ("occupied", "message"),
    [(SomethingElse, "--port"), (OtherVersion, "(version 0.0.1) is already running")],
    indirect=["occupied"],
)
def test_taken_port(launch, tmp_path, occupied, message):
    run = launch(occupied)
    assert run.finish() == 1
    assert message in run.output() and "Traceback" not in run.output()
    assert not (tmp_path / "my data").exists()


def test_waits_for_a_copy_that_is_still_starting():
    """The port is held but nobody answers yet, as while a database is upgraded."""
    sock = launcher.open_port(0)
    port = sock.getsockname()[1]
    assert launcher.open_port(port) is None
    server = HTTPServer(("127.0.0.1", port), OtherVersion, bind_and_activate=False)
    server.socket.close()
    server.socket = sock

    def answer_later():
        time.sleep(4)  # longer than one try waits
        server.serve_forever()

    threading.Thread(target=answer_later, daemon=True).start()
    assert launcher.who_answers(port)["version"] == "0.0.1"
    server.shutdown()
    server.server_close()


def test_a_port_that_never_answers():
    with launcher.open_port(0) as sock:
        assert launcher.who_answers(sock.getsockname()[1], wait=0) is None


def test_data_from_a_newer_version(launch, tmp_path):
    data = tmp_path / "my data"
    data.mkdir()
    with closing(sqlite3.connect(data / "ohm-sweet-ohm.db")) as conn, conn:
        conn.execute("CREATE TABLE alembic_version (version_num VARCHAR(32))")
        conn.execute("INSERT INTO alembic_version VALUES ('ffff00000000')")
    run = launch(free_port())
    assert run.finish() == 1
    assert "newer version" in run.output() and "Traceback" not in run.output()


def test_missing_pages(launch, tmp_path):
    run = launch(free_port(), OHM_FRONTEND_DIST=str(tmp_path / "nothing"))
    assert run.finish() == 1
    assert "pages are missing" in run.output()


@pytest.mark.parametrize(
    ("platform", "env", "expected"),
    [
        ("win32", {"LOCALAPPDATA": "/local"}, "/local/OhmSweetOhm"),
        ("darwin", {}, "/me/Library/Application Support/OhmSweetOhm"),
        ("linux", {}, "/me/.local/share/OhmSweetOhm"),
        ("linux", {"XDG_DATA_HOME": "relative"}, "/me/.local/share/OhmSweetOhm"),
    ],
)
def test_data_folder(monkeypatch, platform, env, expected):
    for name in ("OHM_DATA_DIR", "LOCALAPPDATA", "XDG_DATA_HOME"):
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(Path, "home", lambda: Path("/me"))
    assert launcher.data_folder() == Path(expected)


def test_chosen_data_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("OHM_DATA_DIR", str(tmp_path))
    assert launcher.data_folder() == tmp_path
    monkeypatch.setenv("OHM_DATA_DIR", "some/folder")
    with pytest.raises(launcher.StartError, match="full path"):
        launcher.data_folder()
