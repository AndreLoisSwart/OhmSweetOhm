"""Starts and stops the app as a user would. Shared by the launcher's tests and
try_zip.py, which runs without the app's packages: standard library only."""

import os
import signal
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

WINDOWS = sys.platform == "win32"
# The file people double-click.
WRAPPER = {"win32": "ohm.bat", "darwin": "ohm.command"}.get(sys.platform, "ohm.sh")


def annotate(title: str, text: str) -> None:
    """On GitHub, shows a failure on the run's page, readable without signing in."""
    if os.environ.get("GITHUB_ACTIONS") != "true":
        return
    end = text[-3000:].replace("%", "%25").replace("\r", "").replace("\n", "%0A")
    print(f"\n::error title={title.replace(':', ' ').replace(',', ' ')}::{end}", flush=True)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def request(port: int, path: str, body: bytes | None = None, **headers: str) -> str:
    """GET, or POST when there's a body."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    url = f"http://127.0.0.1:{port}{path}"
    with opener.open(urllib.request.Request(url, body, headers), timeout=30) as res:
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

    def wait_for_page(self, port: int, seconds: float = 90) -> str:
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise AssertionError(f"It stopped by itself:\n{self.output()}")
            if "is running at" in self.output():
                return request(port, "/")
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
