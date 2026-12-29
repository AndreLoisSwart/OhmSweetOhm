"""Brings the database up to date when the standalone version starts (docs/standalone.md).

The migrations run on a copy, which takes the database's place only once they have all
worked. Whatever goes wrong before that (a failing migration, a closed window, a power
cut) leaves the user's database as it was. The state before each upgrade is also kept in
backups/, to go back to the version before.

The add-on doesn't use this: it migrates in addon/run.sh, and Home Assistant makes the
backups. Nothing else may have the database open meanwhile; the launcher sees to that.
"""

import os
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from alembic.util import CommandError

from app.core.config import BACKEND_DIR, settings

KEEP_BACKUPS = 5


class UpgradeError(Exception):
    """The database can't be used by this version. It has not been changed."""


def alembic_config() -> Config:
    # Without alembic.ini, whose logging setup would fill the window. "%" is special in
    # Alembic's config, and may be in a folder's name.
    config = Config()
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations").replace("%", "%%"))
    return config


def current_revision(database: Path) -> str | None:
    """The migration the database is at. None if it's new or was never migrated."""
    if not database.exists():
        return None
    with closing(sqlite3.connect(database)) as conn:
        tables = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'alembic_version'")
        if tables.fetchone() is None:
            return None
        row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
        return row[0] if row else None


def upgrade(version: str) -> Path | None:
    """Migrates the database if it needs it. Returns the backup, if one was made."""
    database = settings.database_path
    backup = None
    config = alembic_config()
    scripts = ScriptDirectory.from_config(config)
    try:
        revision = current_revision(database)
        if revision == scripts.get_current_head():
            return None
        if revision is not None and not _known(scripts, revision):
            raise UpgradeError(
                "Your data was last used by a newer version of Ohm Sweet Ohm than this one"
                f" ({version}).\nStart the newer version instead. Nothing was changed."
            )
        if database.exists():
            backup = _back_up(database, version)
        _migrate_copy(config, database)
    except UpgradeError:
        raise
    except Exception as e:
        kept = f"\nA copy is in {backup}" if backup else ""
        raise UpgradeError(
            f"Your data couldn't be made ready for version {version}, so the app didn't start.\n"
            f"Your data was not changed, and the version you used before still works.{kept}\n"
            f"What went wrong: {e}"
        ) from e
    _prune(database.parent / "backups")
    return backup


def _known(scripts: ScriptDirectory, revision: str) -> bool:
    try:
        return scripts.get_revision(revision) is not None
    except CommandError:
        return False


def _back_up(database: Path, version: str) -> Path:
    folder = database.parent / "backups"
    folder.mkdir(exist_ok=True)
    # Date first, so the names sort by age.
    backup = folder / f"ohm-{datetime.now():%Y-%m-%d-%H%M%S}-before-v{version}.db"
    # Under its real name only once complete.
    unfinished = folder / "unfinished.tmp"
    unfinished.unlink(missing_ok=True)
    _copy(database, unfinished)
    os.replace(unfinished, backup)
    return backup


def _migrate_copy(config: Config, database: Path) -> None:
    work = database.with_name("upgrading.db")
    _delete(work)  # left by an upgrade that was cut off
    try:
        if database.exists():
            _copy(database, work)
        config.attributes["database_url"] = f"sqlite:///{work}"
        command.upgrade(config, "head")
        # Recent changes may still be in the -wal file beside a database. Fold them in, or
        # they'd be left behind, or the old database's would be applied to the new one.
        _fold_in_wal(work)
        if database.exists():
            _fold_in_wal(database)
        os.replace(work, database)
    except BaseException:
        try:
            _delete(work)
        except OSError:
            pass  # the next start does it; don't hide what went wrong
        raise


def _copy(source: Path, target: Path) -> None:
    """With SQLite's own backup, which includes changes still in the -wal file."""
    with closing(sqlite3.connect(source)) as old, closing(sqlite3.connect(target)) as new:
        old.backup(new)


def _fold_in_wal(database: Path) -> None:
    with closing(sqlite3.connect(database)) as conn:
        # Fails if another program has the database open. The app turns WAL on again.
        mode = conn.execute("PRAGMA journal_mode = DELETE").fetchone()[0]
    if mode != "delete":
        raise RuntimeError(f"{database} is in use by another program")


def _delete(database: Path) -> None:
    for suffix in ("", "-wal", "-shm", "-journal"):
        database.with_name(database.name + suffix).unlink(missing_ok=True)


def _prune(folder: Path) -> None:
    for old in sorted(folder.glob("ohm-*-before-v*.db"))[:-KEEP_BACKUPS]:
        try:
            old.unlink()
        except OSError:
            pass  # open in another program: next time
