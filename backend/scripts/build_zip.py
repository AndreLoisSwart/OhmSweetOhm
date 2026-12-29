"""Builds the standalone version's zip and its SHA-256 (docs/standalone.md, step 7).

    uv run python scripts/build_zip.py [folder to put it in, default ../dist]

Needs a built frontend. Holds only what's needed to run, and of the backend only files
that git knows, so nothing private or left over on this PC gets in.
"""

import argparse
import hashlib
import re
import subprocess
import time
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
DIST = REPO / "frontend" / "dist"
RUNNABLE = {"ohm.sh", "ohm.command"}
SINGLE_FILES = [
    "LICENSE",
    "ohm.bat",
    "ohm.command",
    "ohm.sh",
    "config.yaml",  # the app reads its version from it
    "backend/pyproject.toml",
    "backend/uv.lock",
    "backend/.python-version",
]
TRACKED_FOLDERS = ["backend/app", "backend/migrations"]


def app_version() -> str:
    text = (REPO / "config.yaml").read_text(encoding="utf-8")
    return re.search(r'^version:\s*"?([^"\s]+)', text, re.MULTILINE).group(1)


def git(*args: str) -> str:
    done = subprocess.run(
        ["git", *args], cwd=REPO, check=True, capture_output=True, encoding="utf-8"
    )
    return done.stdout


def contents(version: str) -> dict[str, bytes]:
    """Every file in the zip, by its path there."""
    # The second holds the licences of other people's code in the pages, which must go along.
    if not all((DIST / name).is_file() for name in ("index.html", "third-party-licenses.md")):
        raise SystemExit("Build the frontend first: cd frontend && npm run build")
    tracked = git("ls-files", "-z", "--", *TRACKED_FOLDERS).split("\0")
    names = [*SINGLE_FILES, *filter(None, tracked)]
    files = {name: (REPO / name).read_bytes() for name in names}
    for page in DIST.rglob("*"):
        if page.is_file():
            files[f"frontend/dist/{page.relative_to(DIST).as_posix()}"] = page.read_bytes()

    readme = (REPO / "backend/scripts/zip-readme.txt").read_text(encoding="utf-8")
    files["README.txt"] = readme.replace("{version}", version).encode()
    # Line endings each system can run, whatever this copy of the repo was given.
    for name in ("ohm.bat", "ohm.sh", "ohm.command"):
        files[name] = files[name].replace(b"\r\n", b"\n")
    for name in ("ohm.bat", "README.txt", "LICENSE"):
        files[name] = files[name].replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
    return files


def build(out: Path) -> Path:
    version = app_version()
    top = f"OhmSweetOhm-v{version}"
    # The commit's time, so the same commit always gives the same zip.
    when = time.gmtime(int(git("log", "-1", "--format=%ct")))[:6]
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{top}.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(contents(version).items()):
            info = zipfile.ZipInfo(f"{top}/{name}", when)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3  # Unix, so the permissions below count
            info.external_attr = (0o100755 if name in RUNNABLE else 0o100644) << 16
            archive.writestr(info, data)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    (out / f"{path.name}.sha256").write_text(
        f"{digest}  {path.name}\n", encoding="utf-8", newline="\n"
    )
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("out", nargs="?", type=Path, default=REPO / "dist")
    built = build(parser.parse_args().out)
    print(f"{built} ({built.stat().st_size / 1e6:.1f} MB)")
