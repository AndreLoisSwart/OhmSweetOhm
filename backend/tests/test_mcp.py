"""Claude's tools (docs/mcp.md), called the way Claude does: over /mcp with the token."""

import pytest
from fastapi.testclient import TestClient

from app.modules.mcp import token

LAN = ("192.168.1.50", 50000)
HEADERS = {"accept": "application/json, text/event-stream", "content-type": "application/json"}


class ToolError(Exception):
    pass


@pytest.fixture
def mcp(api):
    """Calls an MCP tool; returns its result, or raises ToolError with the refusal."""
    with TestClient(api.app, client=LAN) as lan:
        auth = {**HEADERS, "authorization": f"Bearer {token.get_token()}"}

        def rpc(method, params=None):
            body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
            res = lan.post("/mcp", headers=auth, json=body)
            assert res.status_code == 200, res.text
            return res.json()["result"]

        def call(tool, /, **arguments):
            result = rpc("tools/call", {"name": tool, "arguments": arguments})
            text = result["content"][0]["text"] if result["content"] else ""
            if result.get("isError"):
                raise ToolError(text)
            content = result.get("structuredContent", text)
            return (
                content["result"]
                if isinstance(content, dict) and set(content) == {"result"}
                else content
            )

        call.rpc = rpc
        yield call


def pin(name, kind="gpio", side="left", **fields):
    return {"name": name, "kind": kind, "side": side, **fields}


BME_PINS = [
    pin("VIN", "power_in"),
    pin("GND", "ground"),
    pin("SCL", "i2c_scl"),
    pin("SDA", "i2c_sda"),
]
ESP_PINS = [
    pin("3V3", "power_out", voltage=3.3),
    pin("GND", "ground"),
    pin("GPIO21", functions=["i2c_sda"], side="right"),
    pin("GPIO22", functions=["i2c_scl"], side="right"),
]


def test_tool_list(mcp):
    tools = {t["name"]: t for t in mcp.rpc("tools/list")["tools"]}
    assert set(tools) == {
        "search_parts",
        "get_part",
        "create_part",
        "update_part",
        "append_part_notes",
        "set_footprint",
        "list_tags",
        "create_tag",
        "list_designs",
        "get_design",
        "create_design",
        "update_design",
        "append_design_description",
        "add_parts",
        "update_placement",
        "remove_placements",
        "connect",
        "update_wire",
        "disconnect",
        "check_design",
        "get_pin_map",
        "get_bringup_sketch",
        "get_platformio_project",
        "compare_pin_map",
        "get_wokwi_export",
        "suggest_wiring",
        "set_build_order",
        "suggest_build_order",
        "list_revisions",
        "restore_revision",
        "list_layouts",
        "create_layout",
        "update_layout",
        "get_layout",
        "check_layout",
        "place_on_board",
        "cut",
        "uncut",
        "add_jumpers",
        "remove_jumpers",
        "move_jumper",
        "add_traces",
        "remove_traces",
        "propose_connectors",
        "add_connectors",
        "update_connector",
        "remove_connectors",
        "unplace_parts",
        "clear_layout",
        "cut_between_rows",
        "trim_dead_copper",
        "list_layout_revisions",
        "restore_layout_revision",
        "get_build_sheet",
    }
    # Nothing in the library can be deleted.
    assert not [name for name in tools if name.startswith("delete")]
    assert tools["get_design"]["annotations"]["readOnlyHint"] is True
    assert tools["remove_placements"]["annotations"]["destructiveHint"] is True
    assert "\n    " not in tools["create_part"]["description"]


def test_claudes_parts_start_unverified(mcp, api):
    part = mcp(
        "create_part", name="BME280", kind="sensor", pins=BME_PINS, notes_md="From the datasheet"
    )
    assert part["verified"] is False
    assert part["created_by"] == "claude"
    assert [p["name"] for p in part["pins"]] == ["VIN", "GND", "SCL", "SDA"]
    assert [p["name"] for p in mcp("search_parts", query="bme")["parts"]] == ["BME280"]
    assert mcp("search_parts", unverified_only=True)["parts"][0]["id"] == part["id"]


def test_pin_changes_unverify_and_cant_remove_pins(mcp, api):
    part = api.post(
        "/api/parts", json={"name": "BME280", "kind": "sensor", "pins": BME_PINS}
    ).json()
    assert part["verified"] is True
    # A field change leaves it verified.
    assert mcp("update_part", part_id=part["id"], description="Pressure")["verified"] is True
    # series is a display hint, not the pinout: it saves and keeps the part verified.
    marked = mcp("update_part", part_id=part["id"], series=True)
    assert marked["series"] is True and marked["verified"] is True
    pins = part["pins"]
    with pytest.raises(ToolError, match="can't be removed through MCP"):
        mcp("update_part", part_id=part["id"], pins=pins[:3])
    renamed = [{**p, "name": "VCC"} if p["name"] == "VIN" else p for p in pins]
    updated = mcp("update_part", part_id=part["id"], pins=[*renamed, pin("CSB")])
    assert updated["verified"] is False
    assert [p["name"] for p in updated["pins"]] == ["VCC", "GND", "SCL", "SDA", "CSB"]
    assert updated["pins"][0]["id"] == pins[0]["id"]


def test_notes_and_descriptions_are_only_added_to(mcp, api):
    part = api.post(
        "/api/parts", json={"name": "LED", "kind": "actuator", "notes_md": "Red."}
    ).json()
    noted = mcp("append_part_notes", part_id=part["id"], text="Use a 220 Ω resistor.")
    assert noted["notes_md"] == "Red.\n\nUse a 220 Ω resistor."
    design = mcp("create_design", name="Lamp")
    assert (
        mcp("append_design_description", design_id=design["id"], text="Desk lamp")["description_md"]
        == "Desk lamp"
    )
    tools = mcp.rpc("tools/list")["tools"]
    update_part = next(t for t in tools if t["name"] == "update_part")
    assert "notes_md" not in update_part["inputSchema"]["properties"]


def test_building_a_design_from_scratch(mcp, api):
    esp = mcp("create_part", name="ESP32", kind="board", pins=ESP_PINS)
    bme = mcp("create_part", name="BME280", kind="sensor", pins=BME_PINS, i2c_addresses=[0x76])
    design = mcp("create_design", name="Weather station")
    design = mcp(
        "add_parts",
        design_id=design["id"],
        parts=[{"part_id": esp["id"], "ref": "esp"}, {"part_id": bme["id"]}],
    )
    assert [p["ref"] for p in design["parts"]] == ["esp", "bme"]
    design = mcp(
        "connect",
        design_id=design["id"],
        wires=[
            {"a": "esp.3V3", "b": "bme.VIN"},
            {"a": "esp.GND", "b": "bme.GND"},
            {"a": "esp.GPIO21", "b": "bme.SDA"},
            {"a": "esp.GPIO22", "b": "bme.SCL"},
        ],
    )
    assert {n["name"] for n in design["nets"]} == {"3V3", "GND", "bme.SCL", "bme.SDA"}
    checks = mcp("check_design", design_id=design["id"])
    assert checks["summary"]["error"] == 0
    # Claude's parts are unverified: a warning each.
    assert [r["id"] for r in checks["results"] if r["severity"] == "warning"] == [
        "unverified_part",
        "unverified_part",
    ]
    # Every change saved a revision first, by Claude, saying what it did.
    history = mcp("list_revisions", design_id=design["id"])["revisions"]
    assert [r["summary"] for r in history] == [
        "Connected esp.3V3 to bme.VIN, esp.GND to bme.GND, esp.GPIO21 to bme.SDA and 1 more",
        "Added esp, BME280",
    ]
    assert {r["author"] for r in history} == {"claude"}
    # The app shows the same design.
    assert len(api.get(f"/api/designs/{design['id']}").json()["wires"]) == 4


def test_changing_and_undoing(mcp, api):
    esp = mcp("create_part", name="ESP32", kind="board", pins=ESP_PINS)
    bme = mcp("create_part", name="BME280", kind="sensor", pins=BME_PINS)
    d = mcp("create_design", name="Station")["id"]
    mcp(
        "add_parts",
        design_id=d,
        parts=[{"part_id": esp["id"], "ref": "esp"}, {"part_id": bme["id"], "ref": "bme"}],
    )
    mcp(
        "connect",
        design_id=d,
        wires=[{"a": "esp.GND", "b": "bme.GND"}, {"a": "esp.3V3", "b": "bme.VIN"}],
    )

    moved = mcp("update_placement", design_id=d, ref="bme", x=400, rotation=90, new_ref="sensor")
    sensor = next(p for p in moved["parts"] if p["ref"] == "sensor")
    assert (sensor["x"], sensor["rotation"]) == (400, 90)
    colored = mcp(
        "update_wire", design_id=d, a="sensor.GND", b="esp.GND", color="green", label="0 V"
    )
    assert ("green", "0 V") in [(w["color"], w["label"]) for w in colored["wires"]]
    # Moving an end: new_b replaces the b end as given (esp.GND), whichever way the wire
    # was drawn. Then back again.
    moved_wire = mcp("update_wire", design_id=d, a="sensor.GND", b="esp.GND", new_b="esp.3V3")
    assert ("esp.3V3", "sensor.GND", "green") in [
        (w["a"], w["b"], w["color"]) for w in moved_wire["wires"]
    ]
    mcp("update_wire", design_id=d, a="sensor.GND", b="esp.3V3", new_b="esp.GND")
    assert (
        len(mcp("disconnect", design_id=d, wires=[{"a": "sensor.GND", "b": "esp.GND"}])["wires"])
        == 1
    )
    with pytest.raises(ToolError, match="aren't wired together"):
        mcp("disconnect", design_id=d, wires=[{"a": "sensor.GND", "b": "esp.GND"}])
    removed = mcp("remove_placements", design_id=d, refs=["sensor"])
    assert [p["ref"] for p in removed["parts"]] == ["esp"] and removed["wires"] == []

    history = mcp("list_revisions", design_id=d)["revisions"]
    assert history[0]["summary"] == "Removed sensor and its 1 wire"
    assert history[1]["summary"] == "Disconnected sensor.GND from esp.GND"
    assert history[2]["summary"] == "Changed the wire sensor.GND to esp.3V3"
    assert history[5]["summary"] == "Moved and rotated bme (now sensor)"
    # Undo the removal.
    restored = mcp("restore_revision", design_id=d, revision_id=history[0]["id"])
    assert sorted(p["ref"] for p in restored["parts"]) == ["esp", "sensor"]
    assert mcp("list_revisions", design_id=d)["revisions"][0]["author"] == "claude"


def test_refusals_explain_themselves(mcp):
    d = mcp("create_design", name="Empty")["id"]
    with pytest.raises(ToolError, match='No part "esp"'):
        mcp("remove_placements", design_id=d, refs=["esp"])
    with pytest.raises(ToolError, match="Design 999 not found"):
        mcp("get_design", design_id=999)
    with pytest.raises(ToolError):
        mcp("create_part", name="X", kind="sensor", pins=[pin("A B")])


def test_removing_in_batches(mcp):
    """Parts and wires go in lists, one revision each; a missing one removes nothing."""
    esp = mcp("create_part", name="ESP32", kind="board", pins=ESP_PINS)
    bme = mcp("create_part", name="BME280", kind="sensor", pins=BME_PINS)
    d = mcp("create_design", name="Station")["id"]
    mcp(
        "add_parts",
        design_id=d,
        parts=[
            {"part_id": esp["id"], "ref": "esp"},
            {"part_id": bme["id"], "ref": "a"},
            {"part_id": bme["id"], "ref": "b"},
        ],
    )
    mcp(
        "connect",
        design_id=d,
        wires=[
            {"a": "esp.GND", "b": "a.GND"},
            {"a": "esp.3V3", "b": "a.VIN"},
            {"a": "esp.GND", "b": "b.GND"},
        ],
    )
    with pytest.raises(ToolError, match="aren't wired together"):
        mcp(
            "disconnect",
            design_id=d,
            wires=[{"a": "a.GND", "b": "esp.GND"}, {"a": "b.VIN", "b": "esp.3V3"}],
        )
    assert len(mcp("get_design", design_id=d)["wires"]) == 3
    design = mcp(
        "disconnect",
        design_id=d,
        wires=[{"a": "a.GND", "b": "esp.GND"}, {"a": "esp.3V3", "b": "a.VIN"}],
    )
    assert [(w["a"], w["b"]) for w in design["wires"]] == [("esp.GND", "b.GND")]
    with pytest.raises(ToolError, match='No part "c"'):
        mcp("remove_placements", design_id=d, refs=["a", "c"])
    design = mcp("remove_placements", design_id=d, refs=["a", "b"])
    assert [p["ref"] for p in design["parts"]] == ["esp"] and design["wires"] == []
    history = mcp("list_revisions", design_id=d)["revisions"]
    assert history[0]["summary"] == "Removed a, b and their 1 wire"
    assert history[1]["summary"] == "Disconnected a.GND from esp.GND, esp.3V3 from a.VIN"
    restored = mcp("restore_revision", design_id=d, revision_id=history[0]["id"])
    assert len(restored["parts"]) == 3 and len(restored["wires"]) == 1


def test_archiving_hides_and_brings_back(mcp):
    keep = mcp("create_design", name="Keep")["id"]
    spare = mcp("create_design", name="Spare")["id"]
    first = mcp("create_layout", design_id=keep, name="v1")["id"]
    mcp("create_layout", design_id=keep, name="v2")
    before = mcp("get_design", design_id=spare)["updated_at"]

    archived = mcp("update_design", design_id=spare, archived=True)
    assert archived["archived"] is True and archived["updated_at"] == before
    assert [d["name"] for d in mcp("list_designs")["designs"]] == ["Keep"]
    assert [d["name"] for d in mcp("list_designs", archived=True)["designs"]] == ["Spare"]
    # Still readable and changeable while archived.
    assert mcp("get_design", design_id=spare)["name"] == "Spare"

    layout = mcp("update_layout", layout_id=first, archived=True)
    assert layout["archived"] is True
    assert mcp("list_layout_revisions", layout_id=first)["revisions"] == []
    assert [x["name"] for x in mcp("list_layouts", design_id=keep)["layouts"]] == ["v2"]
    hidden = mcp("list_layouts", design_id=keep, archived=True)["layouts"]
    assert [(x["name"], x["archived"]) for x in hidden] == [("v1", True)]

    mcp("update_design", design_id=spare, archived=False)
    mcp("update_layout", layout_id=first, archived=False)
    assert len(mcp("list_designs")["designs"]) == 2
    assert len(mcp("list_layouts", design_id=keep)["layouts"]) == 2


def test_tags_and_listing(mcp):
    tag = mcp("create_tag", name="Garden")
    d = mcp("create_design", name="Waterer", tag_ids=[tag["id"]], shelf_project_id=12)
    assert d["tags"] == [{"id": tag["id"], "name": "Garden"}]
    listed = mcp("list_designs")["designs"]
    assert listed[0]["shelf_project_id"] == 12
    assert mcp("list_tags")["tags"][0]["design_count"] == 1


def test_placement_summaries():
    from app.modules.mcp.server import _placement_summary as summary

    assert summary("bme", "sensor", False, False, False) == "Renamed bme to sensor"
    assert summary("esp", None, True, False, False) == "Moved esp"
    assert summary("esp", None, True, True, True) == "Moved, rotated and changed the note of esp"


def test_schemas_are_written_out_in_full(mcp):
    """Some clients drop $defs: every type and allowed value is inline instead."""
    tools = {t["name"]: t for t in mcp.rpc("tools/list")["tools"]}
    for tool in tools.values():
        assert "$ref" not in str(tool["inputSchema"]), tool["name"]
    kind = tools["search_parts"]["inputSchema"]["properties"]["kind"]
    assert kind["type"] == "string" and "board" in kind["enum"]
    wire = tools["connect"]["inputSchema"]["properties"]["wires"]["items"]
    assert set(wire["properties"]) == {"a", "b", "color", "label"}
    assert "red" in wire["properties"]["color"]["enum"]
    pin = tools["create_part"]["inputSchema"]["properties"]["pins"]["items"]["properties"]
    assert {"name", "kind", "side", "functions", "flags", "voltage"} <= set(pin)
    assert "input_only" in pin["flags"]["items"]["enum"]


def test_lists_look_the_same_empty_or_full(mcp):
    assert mcp("list_designs") == {"designs": []}
    mcp("create_design", name="One")
    assert len(mcp("list_designs")["designs"]) == 1


def test_zero_unlinks_shelf_help(mcp, api):
    d = mcp("create_design", name="Waterer", shelf_project_id=12)["id"]
    assert mcp("update_design", design_id=d, shelf_project_id=0)["shelf_project_id"] is None
    part = api.post(
        "/api/parts", json={"name": "LED", "kind": "actuator", "shelf_item_id": 4}
    ).json()
    assert mcp("update_part", part_id=part["id"], shelf_item_id=0)["shelf_item_id"] is None


def test_get_pin_map(mcp, api):
    esp = api.post("/api/parts", json={"name": "ESP", "kind": "board", "pins": ESP_PINS}).json()
    bme = api.post(
        "/api/parts",
        json={"name": "BME", "kind": "sensor", "i2c_addresses": [0x76], "pins": BME_PINS},
    ).json()
    design = api.post("/api/designs", json={"name": "Weather"}).json()
    api.post(
        f"/api/designs/{design['id']}/placements",
        json={
            "parts": [{"part_id": esp["id"], "ref": "esp"}, {"part_id": bme["id"], "ref": "bme"}]
        },
    )
    api.post(
        f"/api/designs/{design['id']}/wires",
        json={"wires": [{"a": "esp.GPIO21", "b": "bme.SDA"}, {"a": "esp.GPIO22", "b": "bme.SCL"}]},
    )
    out = mcp("get_pin_map", design_id=design["id"])
    assert out["filename"] == "pins.h"
    assert "constexpr uint8_t BME_SDA = 21;  // esp.GPIO21" in out["text"]
    assert "BME_I2C_ADDR = 0x76" in out["text"]
    py = mcp("get_pin_map", design_id=design["id"], lang="py")
    assert "BME_SCL = 22" in py["text"]
    with pytest.raises(ToolError, match="no board"):
        empty = api.post("/api/designs", json={"name": "Empty"}).json()
        mcp("get_pin_map", design_id=empty["id"])


def test_get_bringup_sketch(mcp, api):
    esp = api.post("/api/parts", json={"name": "ESP", "kind": "board", "pins": ESP_PINS}).json()
    bme = api.post(
        "/api/parts",
        json={"name": "BME", "kind": "sensor", "i2c_addresses": [0x76], "pins": BME_PINS},
    ).json()
    design = api.post("/api/designs", json={"name": "Weather"}).json()
    api.post(
        f"/api/designs/{design['id']}/placements",
        json={
            "parts": [{"part_id": esp["id"], "ref": "esp"}, {"part_id": bme["id"], "ref": "bme"}]
        },
    )
    api.post(
        f"/api/designs/{design['id']}/wires",
        json={"wires": [{"a": "esp.GPIO21", "b": "bme.SDA"}, {"a": "esp.GPIO22", "b": "bme.SCL"}]},
    )
    out = mcp("get_bringup_sketch", design_id=design["id"])
    assert [f["filename"] for f in out["files"]] == ["bringup.ino", "pins.h"]
    assert "Wire.begin(BME_SDA, BME_SCL);" in out["files"][0]["text"]


def test_firmware_fields_from_claude_unverify(mcp, api):
    part = api.post("/api/parts", json={"name": "BME", "kind": "sensor"}).json()
    assert part["verified"] is True
    # Other fields leave it verified.
    assert mcp("update_part", part_id=part["id"], description="Weather")["verified"] is True
    libs = [{"spec": "adafruit/Adafruit BME280 Library@^2.2"}]
    out = mcp("update_part", part_id=part["id"], libraries=libs)
    assert out["verified"] is False
    assert out["libraries"] == [{"spec": "adafruit/Adafruit BME280 Library@^2.2", "platforms": []}]
    project = mcp("get_platformio_project", design_id=_one_board_design(api, part["id"]))
    assert "adafruit/Adafruit BME280 Library@^2.2" in project["files"][0]["text"]


def _one_board_design(api, part_id: int) -> int:
    esp = api.post(
        "/api/parts",
        json={
            "name": "ESP",
            "kind": "board",
            "platform": "espressif32",
            "platformio_board": "esp32dev",
            "pins": ESP_PINS,
        },
    ).json()
    design = api.post("/api/designs", json={"name": "W"}).json()
    api.post(
        f"/api/designs/{design['id']}/placements",
        json={"parts": [{"part_id": esp["id"], "ref": "esp"}, {"part_id": part_id, "ref": "bme"}]},
    )
    return design["id"]


def test_compare_pin_map_and_firmware_repo(mcp, api):
    part = api.post(
        "/api/parts",
        json={"name": "BME", "kind": "sensor", "i2c_addresses": [0x76], "pins": BME_PINS},
    ).json()
    design_id = _one_board_design(api, part["id"])
    api.post(
        f"/api/designs/{design_id}/wires", json={"wires": [{"a": "esp.GPIO21", "b": "bme.SDA"}]}
    )
    view = mcp("update_design", design_id=design_id, firmware_repo="~/code/weather")
    assert view["firmware_repo"] == "~/code/weather"
    drift = mcp("compare_pin_map", design_id=design_id, text="constexpr uint8_t BME_SDA = 22;")
    assert drift["up_to_date"] is False
    assert drift["changed"][0] == {
        "name": "BME_SDA",
        "in_file": "22",
        "in_design": "21",
        "comment": "esp.GPIO21",
    }
    assert mcp("update_design", design_id=design_id, firmware_repo="")["firmware_repo"] is None


def test_claude_sets_a_footprint(api, mcp):
    pins = [
        {"name": "VCC", "kind": "power_in", "side": "left"},
        {"name": "GND", "kind": "ground", "side": "left"},
        {"name": "SDA", "kind": "i2c_sda", "side": "right"},
        {"name": "SCL", "kind": "i2c_scl", "side": "right"},
    ]
    part = api.post("/api/parts", json={"name": "Mod", "kind": "sensor", "pins": pins}).json()
    out = mcp("set_footprint", part_id=part["id"], from_sides={"span_mm": 10.16})
    assert holes(out)["SDA"] == (10.16, 0) and out["verified"] is False
    out = mcp(
        "set_footprint",
        part_id=part["id"],
        holes=[{"pin": "vcc", "x_mm": 0, "y_mm": 0}, {"pin": "GND", "x_mm": 2.54, "y_mm": 0}],
        body_mm={"x": -1, "y": -1, "w": 5, "h": 2},
    )
    assert holes(out)["GND"] == (2.54, 0) and holes(out)["SDA"] == (None, None)
    with pytest.raises(ToolError, match="either"):
        mcp("set_footprint", part_id=part["id"])
    with pytest.raises(ToolError, match="no pin"):
        mcp("set_footprint", part_id=part["id"], holes=[{"pin": "X", "x_mm": 0, "y_mm": 0}])


def holes(part) -> dict:
    return {p["name"]: (p["x_mm"], p["y_mm"]) for p in part["pins"]}


def test_claude_lays_out_a_board(api, mcp):
    """Step 18 end to end: the Nano + LED + BME280 build on the user's stripboard."""
    assert api.post("/api/parts/starter").status_code == 200
    lib = {p["name"]: p["id"] for p in api.get("/api/parts").json()}
    design = api.post("/api/designs", json={"name": "Bench"}).json()
    did = design["id"]
    api.post(
        f"/api/designs/{did}/placements",
        json={
            "parts": [
                {"part_id": lib["Arduino Nano"], "ref": "nano"},
                {"part_id": lib["LED (5 mm)"], "ref": "led"},
                {"part_id": lib["BME280 breakout (4-pin)"], "ref": "bme"},
            ]
        },
    )
    wires = [
        ("led.A", "nano.D2"),
        ("led.K", "nano.GND"),
        ("bme.VIN", "nano.3V3"),
        ("bme.GND", "nano.GND2"),
        ("bme.SCL", "nano.A5"),
        ("bme.SDA", "nano.A4"),
    ]
    api.post(f"/api/designs/{did}/wires", json={"wires": [{"a": a, "b": b} for a, b in wires]})

    layout = mcp("create_layout", design_id=did, name="Stripboard v1")
    lid = layout["id"]
    assert (layout["strips"], layout["holes"], layout["pitch_mm"]) == (24, 37, 2.54)
    assert layout["shelf_item_id"] is None
    linked = mcp("update_layout", layout_id=lid, shelf_item_id=12)
    assert (linked["name"], linked["shelf_item_id"]) == ("Stripboard v1", 12)
    assert mcp("update_layout", layout_id=lid, name="v1b")["shelf_item_id"] == 12
    assert mcp("update_layout", layout_id=lid, shelf_item_id=0)["shelf_item_id"] is None
    assert mcp("list_layout_revisions", layout_id=lid)["revisions"] == []
    mcp("update_layout", layout_id=lid, name="Stripboard v1")
    assert [p["ref"] for p in layout["not_placed"]] == ["bme", "led", "nano"]

    layout = mcp(
        "place_on_board",
        layout_id=lid,
        parts=[
            {"ref": "nano", "at": "A1"},
            {"ref": "led", "at": "P10", "rotation": 90},
            {"ref": "bme", "off_board": True},
        ],
    )
    nano = next(p for p in layout["parts"] if p["ref"] == "nano")
    assert nano["pins"]["D13"] == "A1" and nano["mount"] == "socketed"
    assert any(c["id"] == "layout_short" for c in layout["checks"])
    # The picture: a ruler, a line per strip with its marks, and the legend.
    lines = layout["picture"].splitlines()
    assert lines[0].split()[:3] == ["1", "5", "10"]
    assert lines[1].startswith("A N n n") and "SHORT" in lines[1]
    assert "N = nano (socketed)" in layout["picture"]

    layout = mcp("cut_between_rows", layout_id=lid, ref="nano")
    assert not any(c["id"] == "layout_short" for c in layout["checks"])
    assert "x" in lines_of(layout)[1]

    layout = mcp(
        "add_jumpers",
        layout_id=lid,
        jumpers=[{"a": "K8", "b": "P8"}, {"a": "L12", "b": "Q12"}],
    )
    assert not any("led" in m for m in layout["missing"])

    proposals = mcp("propose_connectors", layout_id=lid)["connectors"]
    assert proposals == [
        {
            "for_part": "bme",
            "type": "header_female",
            "pins": ["bme.VIN", "bme.GND", "bme.SCL", "bme.SDA"],
            "why": "a header for a cable, in the part's own pin order",
        }
    ]
    layout = mcp(
        "add_connectors",
        layout_id=lid,
        connectors=[{"pins": proposals[0]["pins"], "at": "S2", "rotation": 90}],
    )
    assert layout["connectors"][0]["ref"] == "J1" and "1 = J1 at S2" in layout["picture"]
    layout = mcp(
        "add_jumpers",
        layout_id=lid,
        jumpers=[
            {"a": "B3", "b": "S3"},
            {"a": "N3", "b": "T3"},
            {"a": "I3", "b": "U3"},
            {"a": "H3", "b": "V3"},
        ],
    )
    check = mcp("check_layout", layout_id=lid)
    assert check["checks"] == [] and check["missing"] == []
    assert check["stats"]["jumpers"] == 6

    # Undoing and changing through the tools.
    layout = mcp("uncut", layout_id=lid, at=["A4"])
    assert "A4" not in layout["cuts"]
    layout = mcp("cut", layout_id=lid, at=["A4", "W5-6"])
    assert {"A4", "W5-6"} <= set(layout["cuts"])
    layout = mcp("remove_jumpers", layout_id=lid, jumpers=[{"a": "V3", "b": "H3"}])
    assert len(layout["jumpers"]) == 5
    layout = mcp("update_connector", layout_id=lid, ref="j1", at="S4")
    assert layout["connectors"][0]["at"] == "S4"
    revisions = mcp("list_layout_revisions", layout_id=lid)["revisions"]
    assert revisions[0]["summary"] == "Changed J1" and revisions[0]["author"] == "claude"
    assert any(r["summary"].startswith("Placed nano at A1") for r in revisions)
    restored = mcp("restore_layout_revision", layout_id=lid, revision_id=revisions[0]["id"])
    assert restored["connectors"][0]["at"] == "S2"

    with pytest.raises(ToolError, match="isn't a hole"):
        mcp("cut", layout_id=lid, at=["14C"])
    with pytest.raises(ToolError, match="neighbouring"):
        mcp("cut", layout_id=lid, at=["C9-12"])
    with pytest.raises(ToolError, match="Say where"):
        mcp("place_on_board", layout_id=lid, parts=[{"ref": "led"}])
    assert mcp("list_layouts", design_id=did)["layouts"][0]["name"] == "Stripboard v1"
    sheet = mcp("get_build_sheet", layout_id=lid)
    assert sheet["text"].startswith("# Build sheet: Bench: Stripboard v1")
    assert "- [ ] 1. A4" in sheet["text"]


def test_claude_fixes_a_layout_in_place(api, mcp):
    """Removals take lists, save one revision each, and clear_layout starts over."""
    assert api.post("/api/parts/starter").status_code == 200
    lib = {p["name"]: p["id"] for p in api.get("/api/parts").json()}
    did = api.post("/api/designs", json={"name": "Bench"}).json()["id"]
    led = lib["LED (5 mm)"]
    api.post(
        f"/api/designs/{did}/placements",
        json={"parts": [{"part_id": led, "ref": r} for r in ("a", "b", "c")]},
    )
    api.post(f"/api/designs/{did}/wires", json={"wires": [{"a": "a.A", "b": "b.A"}]})
    lid = mcp("create_layout", design_id=did, name="Perf", board_type="perfboard")["id"]
    mcp(
        "place_on_board",
        layout_id=lid,
        parts=[{"ref": "a", "at": "A2"}, {"ref": "b", "at": "D2"}, {"ref": "c", "off_board": True}],
    )
    mcp("add_traces", layout_id=lid, traces=[{"a": "A2", "b": "D2"}, {"a": "A3", "b": "D3"}])
    mcp("add_jumpers", layout_id=lid, jumpers=[{"a": "F1", "b": "F5"}, {"a": "G1", "b": "G5"}])
    mcp("add_connectors", layout_id=lid, connectors=[{"pins": ["c.A", "c.K"], "at": "J2"}])
    mcp("add_connectors", layout_id=lid, connectors=[{"pins": [None, None], "at": "L2"}])

    def revisions():
        return mcp("list_layout_revisions", layout_id=lid)["revisions"]

    before = len(revisions())
    layout = mcp(
        "remove_jumpers",
        layout_id=lid,
        jumpers=[{"a": "F5", "b": "F1"}, {"a": "G1", "b": "G5"}],
    )
    assert layout["jumpers"] == []
    assert revisions()[0]["summary"] == "Removed the jumpers F5→F1, G1→G5"
    layout = mcp("remove_traces", layout_id=lid, traces=[{"a": "A3", "b": "D3"}])
    assert [t["a"] for t in layout["traces"]] == ["A2"]
    layout = mcp("remove_connectors", layout_id=lid, refs=["j1", "J2"])
    assert layout["connectors"] == [] and revisions()[0]["summary"] == "Removed J1, J2"
    assert len(revisions()) == before + 3

    # A missing item removes nothing.
    with pytest.raises(ToolError, match="no trace between B1 and B4"):
        mcp("remove_traces", layout_id=lid, traces=[{"a": "A2", "b": "D2"}, {"a": "B1", "b": "B4"}])
    assert len(mcp("get_layout", layout_id=lid)["traces"]) == 1
    with pytest.raises(ToolError, match="no connector J9"):
        mcp("remove_connectors", layout_id=lid, refs=["J9"])

    # Not placed is neither on the board nor off it.
    layout = mcp("unplace_parts", layout_id=lid, refs=["b", "c"])
    assert [p["ref"] for p in layout["parts"]] == ["a"]
    assert {p["ref"] for p in layout["not_placed"]} == {"b", "c"}
    assert revisions()[0]["summary"] == "Took b, c back to not placed"
    with pytest.raises(ToolError, match="b isn't placed"):
        mcp("unplace_parts", layout_id=lid, refs=["b"])

    layout = mcp("clear_layout", layout_id=lid, keep_parts=True)
    assert layout["traces"] == [] and [p["ref"] for p in layout["parts"]] == ["a"]
    layout = mcp("clear_layout", layout_id=lid)
    assert layout["parts"] == [] and len(layout["not_placed"]) == 3
    assert revisions()[0]["summary"] == "Cleared the board"
    count = len(revisions())
    mcp("clear_layout", layout_id=lid)  # already empty: no revision
    assert len(revisions()) == count

    # Undo brings the board back.
    target = next(r for r in revisions() if r["summary"] == "Cleared the board, keeping the parts")
    layout = mcp("restore_layout_revision", layout_id=lid, revision_id=target["id"])
    assert len(layout["traces"]) == 1 and [p["ref"] for p in layout["parts"]] == ["a"]


def lines_of(layout) -> list[str]:
    return layout["picture"].splitlines()


def test_claude_traces_a_perfboard(api, mcp):
    """On a perfboard, traces join pads; the picture shows them."""
    assert api.post("/api/parts/starter").status_code == 200
    lib = {p["name"]: p["id"] for p in api.get("/api/parts").json()}
    did = api.post("/api/designs", json={"name": "Bench"}).json()["id"]
    led = lib["LED (5 mm)"]
    api.post(
        f"/api/designs/{did}/placements",
        json={"parts": [{"part_id": led, "ref": "a"}, {"part_id": led, "ref": "b"}]},
    )
    api.post(
        f"/api/designs/{did}/wires",
        json={"wires": [{"a": "a.A", "b": "b.A"}, {"a": "a.K", "b": "b.K"}]},
    )
    layout = mcp("create_layout", design_id=did, name="Perf", board_type="perfboard")
    lid = layout["id"]
    assert (layout["strips"], layout["holes"]) == (24, 30)
    mcp("place_on_board", layout_id=lid, parts=[{"ref": "a", "at": "A2"}, {"ref": "b", "at": "D2"}])
    with pytest.raises(ToolError):
        mcp("cut", layout_id=lid, at=["B4"])
    # A bottom jumper joins only its ends now, so A2 and D2 join but nothing between.
    layout = mcp(
        "add_traces",
        layout_id=lid,
        traces=[{"a": "A2", "b": "D2"}, {"a": "A3", "b": "D3"}],
    )
    assert layout["missing"] == []
    assert [(t["a"], t["b"], t["pads"]) for t in layout["traces"]] == [
        ("A2", "D2", 4),
        ("A3", "D3", 4),
    ]
    lines = layout["picture"].splitlines()
    # The traces' pads are marked down their columns; no per-row copper runs.
    assert lines[2][2:8] == ". : : "
    assert "Perfboard: every hole is its own pad" in layout["picture"]
    assert "Traces (ends, nets): A2-D2 " in layout["picture"]
    revisions = mcp("list_layout_revisions", layout_id=lid)["revisions"]
    assert revisions[0]["summary"] == "Added traces A2→D2, A3→D3"
    with pytest.raises(ToolError):
        mcp("add_traces", layout_id=lid, traces=[{"a": "A5", "b": "C7"}])
    layout = mcp("remove_traces", layout_id=lid, traces=[{"a": "D3", "b": "A3"}])
    assert len(layout["traces"]) == 1 and layout["missing"] != []
    with pytest.raises(ToolError):
        mcp("remove_traces", layout_id=lid, traces=[{"a": "D3", "b": "A3"}])
