"""The standalone zip, and databases from released versions (docs/standalone.md, step 7)."""

import re
import shutil
import sqlite3
import stat
import zipfile
from contextlib import closing
from pathlib import Path

import pytest

from app.core.app_info import app_version
from app.core.config import settings
from app.core.upgrade import upgrade
from scripts import build_zip, check_release

DATABASES = sorted((Path(__file__).parent / "fixtures" / "databases").glob("v*.db"))
TOP = f"OhmSweetOhm-v{app_version()}/"


@pytest.fixture(scope="module")
def archive(tmp_path_factory):
    folder = tmp_path_factory.mktemp("zip")
    (folder / "dist" / "assets").mkdir(parents=True)
    for name in ("index.html", "assets/app.js", "third-party-licenses.md"):
        (folder / "dist" / name).write_text("page", encoding="utf-8")
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(build_zip, "DIST", folder / "dist")
        path = build_zip.build(folder / "out")
    with zipfile.ZipFile(path) as file:
        yield file


def test_zip_has_what_the_app_needs_and_no_more(archive):
    names = {name.removeprefix(TOP) for name in archive.namelist()}
    assert all(name.startswith(TOP) for name in archive.namelist())
    assert {
        "LICENSE",
        "README.txt",
        "ohm.bat",
        "ohm.command",
        "ohm.sh",
        "config.yaml",
        "backend/uv.lock",
        "backend/.python-version",
        "backend/app/launcher.py",
        "backend/migrations/env.py",
        "frontend/dist/index.html",
        "frontend/dist/assets/app.js",
        "frontend/dist/third-party-licenses.md",
    } <= names
    extra = [n for n in names if re.search(r"tests/|scripts/|\.data|\.db$|__pycache__|\.venv", n)]
    assert extra == []


def test_zip_files_can_run(archive):
    def mode(name: str) -> int:
        return archive.getinfo(TOP + name).external_attr >> 16

    assert mode("ohm.sh") & stat.S_IXUSR and mode("ohm.command") & stat.S_IXUSR
    assert not mode("config.yaml") & stat.S_IXUSR
    assert b"\r" not in archive.read(TOP + "ohm.sh") + archive.read(TOP + "ohm.command")
    bat = archive.read(TOP + "ohm.bat")
    assert bat.count(b"\r\n") == bat.count(b"\n") > 10


def test_zip_readme_names_the_version(archive):
    assert archive.read(TOP + "README.txt").decode().startswith(f"Ohm Sweet Ohm {app_version()}")


def test_release_check():
    version = app_version()
    assert check_release.problems(f"v{version}", [f"v{version}.db"]) == []
    (wrong,) = check_release.problems("v0.0.1", ["v0.0.1.db"])
    assert "config.yaml" in wrong
    (missing,) = check_release.problems(f"v{version}", [])
    assert "make_release_database" in missing


def counts(database: Path) -> dict[str, int]:
    with closing(sqlite3.connect(database)) as conn:
        tables = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
        return {t: conn.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for (t,) in tables}


@pytest.mark.parametrize("released", DATABASES, ids=lambda path: path.stem)
def test_databases_of_released_versions_still_upgrade(released, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path / "data")
    settings.data_dir.mkdir()
    shutil.copy(released, settings.database_path)
    before = counts(released)
    upgrade("999.0.0")
    after = counts(settings.database_path)
    # A migration that drops or empties a table on purpose needs an exception here.
    assert {table: after.get(table) for table in before} == before
    with closing(sqlite3.connect(settings.database_path)) as conn:
        assert conn.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


@pytest.mark.parametrize("released", DATABASES, ids=lambda path: path.stem)
def test_app_reads_databases_of_released_versions(released, tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from sqlalchemy.orm import sessionmaker

    from app.core.db import create_db_engine, get_session
    from app.main import create_app

    monkeypatch.setattr(settings, "data_dir", tmp_path)
    shutil.copy(released, settings.database_path)
    upgrade("999.0.0")
    engine = create_db_engine(settings.database_url)

    def session():
        with sessionmaker(engine, expire_on_commit=False)() as opened:
            yield opened

    app = create_app()
    app.dependency_overrides[get_session] = session
    client = TestClient(app, client=("127.0.0.1", 50000))
    design = next(d for d in client.get("/api/designs").json() if d["name"] == "Weather station")
    for path in ("", "/checks", "/revisions", "/layouts"):
        res = client.get(f"/api/designs/{design['id']}{path}")
        assert res.status_code == 200 and res.json(), (path, res.text)
    for layout in client.get(f"/api/designs/{design['id']}/layouts").json():
        assert client.get(f"/api/layouts/{layout['id']}/build-sheet").status_code == 200
    engine.dispose()


def test_there_is_a_released_database():
    assert DATABASES
