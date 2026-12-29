"""Safe database upgrades in the standalone version (docs/standalone.md, step 6)."""

import shutil
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from alembic import command
from alembic.script import ScriptDirectory

from app.core import upgrade as upgrades
from app.core.config import BACKEND_DIR, settings
from app.core.upgrade import UpgradeError, current_revision, upgrade

OLDER = "27b9bb66dcda"  # before "keep close", which rebuilds the placements table
HEAD = ScriptDirectory(str(BACKEND_DIR / "migrations")).get_current_head()


@pytest.fixture
def database(tmp_path, monkeypatch) -> Path:
    folder = tmp_path / "Zoë's 100% data"
    folder.mkdir()
    monkeypatch.setattr(settings, "data_dir", folder)
    return settings.database_path


def insert(conn: sqlite3.Connection, table: str, **values) -> None:
    """A row with something in every column that must have a value."""
    for _, name, kind, required, default, _ in conn.execute(f"PRAGMA table_info({table})"):
        if required and default is None and name not in values:
            text = kind.startswith(("VARCHAR", "TEXT"))
            values[name] = "" if text else "2026-01-01 00:00:00" if kind == "DATETIME" else 0
    marks = ", ".join("?" for _ in values)
    conn.execute(f"INSERT INTO {table} ({', '.join(values)}) VALUES ({marks})", [*values.values()])


def make_older(database: Path) -> None:
    """A database from an earlier version, with a design in it."""
    config = upgrades.alembic_config()
    config.attributes["database_url"] = f"sqlite:///{database}"
    command.upgrade(config, OLDER)
    with closing(sqlite3.connect(database)) as conn, conn:
        insert(
            conn, "parts", id=1, name="ESP32", kind="board", logic_voltage="3v3", created_by="user"
        )
        insert(conn, "designs", id=1, name="Lamp")
        insert(conn, "placements", id=1, design_id=1, part_id=1, ref="esp", x=40)


def placements(database: Path) -> list[tuple]:
    with closing(sqlite3.connect(database)) as conn:
        return conn.execute("SELECT ref, x FROM placements").fetchall()


def backups(database: Path) -> list[Path]:
    return sorted((database.parent / "backups").glob("*"))


@pytest.fixture
def add_migration(tmp_path, monkeypatch):
    """Pretends a later version of the app has one more migration."""

    def add(body: str) -> None:
        folder = tmp_path / "migrations"
        shutil.copytree(BACKEND_DIR / "migrations", folder)
        (folder / "versions" / "next.py").write_text(
            "from alembic import op\n"
            f'revision = "ffff00000000"\ndown_revision = "{HEAD}"\n'
            "branch_labels = None\ndepends_on = None\n\n\n"
            f"def upgrade():\n    {body}\n",
            encoding="utf-8",
        )
        config = upgrades.alembic_config()
        config.set_main_option("script_location", str(folder))
        monkeypatch.setattr(upgrades, "alembic_config", lambda: config)

    return add


def test_new_database(database):
    assert upgrade("1.0.0") is None
    assert current_revision(database) == HEAD
    assert {p.name for p in database.parent.iterdir()} == {database.name, "attachments"}


def test_upgrade_keeps_data_and_the_state_before(database):
    make_older(database)
    backup = upgrade("1.0.0")
    assert current_revision(database) == HEAD
    assert placements(database) == [("esp", 40)]
    assert backup.name.endswith("-before-v1.0.0.db")
    assert (current_revision(backup), placements(backup)) == (OLDER, [("esp", 40)])
    assert backups(database) == [backup]
    assert not list(database.parent.glob("upgrading*"))
    assert upgrade("1.0.0") is None  # nothing left to do
    assert backups(database) == [backup]


def test_changes_not_yet_in_the_main_file_are_kept(database):
    """As after a crash: the last changes are only in the -wal file."""
    make_older(database)
    crashed = database.with_name("crashed.db")
    with closing(sqlite3.connect(database)) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("UPDATE placements SET x = 99")
        conn.commit()
        for suffix in ("", "-wal"):
            shutil.copy(f"{database}{suffix}", f"{crashed}{suffix}")
    for suffix in ("", "-wal"):
        shutil.move(f"{crashed}{suffix}", f"{database}{suffix}")
    backup = upgrade("1.0.0")
    assert placements(database) == placements(backup) == [("esp", 99)]


def test_failed_migration_changes_nothing(database, add_migration):
    make_older(database)
    before = database.read_bytes()
    add_migration('op.drop_table("placements"); raise ValueError("oops")')
    with pytest.raises(UpgradeError, match="was not changed(.|\n)*A copy is in(.|\n)*oops"):
        upgrade("1.0.0")
    assert current_revision(database) == OLDER
    assert placements(database) == [("esp", 40)]
    assert database.read_bytes() == before
    assert len(backups(database)) == 1
    assert not list(database.parent.glob("upgrading*"))


def test_interrupted_upgrade_is_done_again(database):
    make_older(database)
    for suffix in ("", "-wal", "-shm"):
        database.with_name(f"upgrading.db{suffix}").write_bytes(b"half done")
    upgrade("1.0.0")
    assert placements(database) == [("esp", 40)]


def test_newer_database_is_refused(database, add_migration, monkeypatch):
    make_older(database)
    with monkeypatch.context() as later:
        config = upgrades.alembic_config
        add_migration("pass")
        upgrade("2.0.0")
        later.undo()
        monkeypatch.setattr(upgrades, "alembic_config", config)
    before = database.read_bytes()
    with pytest.raises(UpgradeError, match="newer version"):
        upgrade("1.0.0")
    assert database.read_bytes() == before
    assert len(backups(database)) == 1


def test_database_open_elsewhere(database, monkeypatch):
    make_older(database)
    connect = sqlite3.connect
    monkeypatch.setattr(sqlite3, "connect", lambda *a, **k: connect(*a, **{"timeout": 0.1, **k}))
    with closing(connect(database)) as other:
        other.execute("PRAGMA journal_mode = WAL")
        other.execute("BEGIN")
        other.execute("SELECT * FROM designs").fetchall()
        with pytest.raises(UpgradeError, match="was not changed"):
            upgrade("1.0.0")
    assert current_revision(database) == OLDER


def test_not_a_database(database):
    database.write_bytes(b"this is not a database" * 100)
    with pytest.raises(UpgradeError, match="was not changed"):
        upgrade("1.0.0")


def test_only_the_last_backups_are_kept(database):
    make_older(database)
    folder = database.parent / "backups"
    folder.mkdir()
    for year in range(2010, 2017):
        (folder / f"ohm-{year}-01-01-000000-before-v0.{year}.0.db").touch()
    (folder / "my own copy.db").touch()
    backup = upgrade("1.0.0")
    names = [p.name for p in backups(database)]
    assert len(names) == upgrades.KEEP_BACKUPS + 1
    assert "my own copy.db" in names and backup.name in names
    assert not any(name.startswith("ohm-2012") for name in names)
    assert any(name.startswith("ohm-2013") for name in names)
