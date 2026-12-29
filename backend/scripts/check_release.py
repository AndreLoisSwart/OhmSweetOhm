"""Checks a version tag before its release is built (docs/standalone.md, Making a release).

uv run --no-project scripts/check_release.py v1.2.3
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build_zip import app_version  # noqa: E402

DATABASES = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "databases"


def problems(tag: str, databases: list[str]) -> list[str]:
    found = []
    version = app_version()
    if tag != f"v{version}":
        found.append(f"The tag is {tag}, but config.yaml says {version}.")
    if f"{tag}.db" not in databases:
        found.append(
            f"No sample database for {tag}: run scripts/make_release_database.py and commit it."
        )
    return found


if __name__ == "__main__":
    found = problems(sys.argv[1], [path.name for path in DATABASES.glob("*.db")])
    print("\n".join(found) or f"{sys.argv[1]} is ready to build")
    sys.exit(1 if found else 0)
