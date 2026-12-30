"""Saves a filled database made by this version, for tests/test_release.py to upgrade in
every later one. Run it before tagging a release (docs/standalone.md, Making a release).

    uv run python scripts/make_release_database.py

Everything in it is made up here; nothing comes from a real database.
"""

import os
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
FOLDER = BACKEND / "tests" / "fixtures" / "databases"


def fill(client) -> None:
    def send(method: str, path: str, body: dict | None = None) -> dict:
        res = client.request(method, f"/api{path}", json=body)
        assert res.is_success, f"{method} {path}: {res.text}"
        return res.json()

    def change(tool: str, **arguments) -> None:
        params = {"name": tool, "arguments": arguments}
        call = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": params}
        res = client.post("/mcp", json=call, headers={"accept": "application/json"})
        assert res.is_success and not res.json()["result"].get("isError"), res.text

    send("POST", "/parts/starter")
    parts = send("GET", "/parts")
    board = next(p for p in parts if p["name"].startswith("ESP32 DevKit"))
    sensor = next(p for p in parts if p["name"].startswith("BME280"))
    tag = send("POST", "/tags", {"name": "garden"})
    send("PATCH", f"/parts/{sensor['id']}", {"notes_md": "Bought in 2026", "tag_ids": [tag["id"]]})

    windings = [("L", "left", 230), ("N", "left", 230), ("S1", "right", 12), ("S2", "right", 12)]
    pins = [{"name": n, "kind": "ac", "side": side, "voltage": v} for n, side, v in windings]
    send("POST", "/parts", {"name": "Transformer", "kind": "power", "pins": pins})

    body = {"name": "Weather station", "description_md": "Zoë's 5 °C test", "tag_ids": [tag["id"]]}
    design = f"/designs/{send('POST', '/designs', body)['id']}"
    placed = [
        {"part_id": board["id"], "ref": "esp", "build_step": 1},
        {"part_id": sensor["id"], "ref": "bme", "note": "outside", "build_step": 2},
    ]
    detail = send("POST", f"{design}/placements", {"parts": placed})
    ids = {p["ref"]: p["id"] for p in detail["placements"]}
    wires = send("GET", f"{design}/suggest-wiring?ref=bme")["wires"]
    wires = [{"a": w["a"], "b": w["b"], "label": "bus"} for w in wires]
    assert wires
    send("POST", f"{design}/wires", {"wires": wires})
    near = {"near": {"pin": wires[0]["b"]}}
    send("PATCH", f"{design}/placements/{ids['bme']}", near)

    strip = f"/layouts/{send('POST', f'{design}/layouts', {'name': 'Stripboard'})['id']}"
    spot = {"placement_id": ids["bme"], "strip": 3, "hole": 3}
    send("PUT", f"{strip}/parts", {"parts": [spot]})
    send("POST", f"{strip}/cuts", {"cuts": [{"strip": 12, "hole": 12}]})
    line = {"a_strip": 14, "a_hole": 5, "b_strip": 17, "b_hole": 5}
    send("POST", f"{strip}/jumpers", line)
    pins = [wires[0]["b"], None]
    connector = {"pin_count": 2, "strip": 19, "hole": 8, "pins": pins}
    send("POST", f"{strip}/connectors", connector)
    body = {"name": "Perfboard", "board_type": "perfboard", "double_sided": True}
    perf = f"/layouts/{send('POST', f'{design}/layouts', body)['id']}"
    send("POST", f"{perf}/traces", {**line, "side": "top"})

    send("PATCH", f"/designs/{send('POST', '/designs', {'name': 'Old'})['id']}", {"archived": True})
    # An assistant's changes save revisions.
    design_id = int(design.rsplit("/", 1)[1])
    wire = {"a": wires[-1]["a"], "b": wires[-1]["b"]}
    change("disconnect", design_id=design_id, wires=[wire])
    change("trim_dead_copper", layout_id=int(strip.rsplit("/", 1)[1]))

    owner = {"owner_type": "design", "owner_id": design_id}
    file = {"file": ("note.txt", b"hello", "text/plain")}
    res = client.post("/api/attachments", data=owner, files=file)
    assert res.is_success, res.text


def main() -> None:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        os.environ["OHM_DATA_DIR"] = temp
        sys.path.insert(0, str(BACKEND))
        from fastapi.testclient import TestClient

        from app.core.app_info import app_version
        from app.core.config import settings
        from app.core.db import get_engine
        from app.core.upgrade import upgrade
        from app.main import create_app

        upgrade(app_version())
        with TestClient(create_app(), client=("127.0.0.1", 50000)) as client:
            fill(client)
        get_engine().dispose()

        FOLDER.mkdir(parents=True, exist_ok=True)
        target = FOLDER / f"v{app_version()}.db"
        target.unlink(missing_ok=True)
        with closing(sqlite3.connect(settings.database_path)) as conn:
            conn.execute("VACUUM INTO ?", (str(target),))
            rows = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
            tables = [name for (name,) in rows]
            empty = [t for t in tables if not conn.execute(f"SELECT 1 FROM {t} LIMIT 1").fetchone()]
    print(f"Saved {target.relative_to(BACKEND)} ({target.stat().st_size // 1024} kB)")
    print(f"Tables with nothing in them: {', '.join(empty) or 'none'}")


if __name__ == "__main__":
    main()
