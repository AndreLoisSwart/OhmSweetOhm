"""Protoboard layouts (build step 15): geometry, board connectivity and the checks."""

import pytest

from app.core.db import get_session
from app.modules.layouts import service
from app.modules.layouts.board import label, parse_label, rotate, to_steps
from app.modules.layouts.schemas import CutIn, LayoutUpdate, TraceIn


@pytest.fixture
def library(api):
    assert api.post("/api/parts/starter").status_code == 200
    return {p["name"]: p for p in api.get("/api/parts").json()}


def design_with(api, library, parts: dict[str, str], wires=()) -> dict:
    design = api.post("/api/designs", json={"name": "Bench"}).json()
    placed = [{"part_id": library[name]["id"], "ref": ref} for ref, name in parts.items()]
    out = api.post(f"/api/designs/{design['id']}/placements", json={"parts": placed}).json()
    if wires:
        out = api.post(
            f"/api/designs/{design['id']}/wires",
            json={"wires": [{"a": a, "b": b} for a, b in wires]},
        ).json()
    return out


def new_layout(api, design, **fields) -> dict:
    res = api.post(f"/api/designs/{design['id']}/layouts", json={"name": "v1", **fields})
    assert res.status_code == 201, res.text
    return res.json()


def ids(design) -> dict[str, int]:
    return {p["ref"]: p["id"] for p in design["placements"]}


def ok(res) -> dict:
    assert res.status_code == 200, res.text
    return res.json()


def place(api, layout, design, **where) -> dict:
    """where: ref=(strip, hole[, rotation[, mount]]) or ref=None for off the board."""
    parts = []
    for ref, spot in where.items():
        if spot is None:
            parts.append({"placement_id": ids(design)[ref], "on_board": False})
            continue
        strip, hole, *rest = spot
        item = {"placement_id": ids(design)[ref], "strip": strip, "hole": hole}
        if rest:
            item["rotation"] = rest[0]
        if len(rest) > 1:
            item["mount"] = rest[1]
        parts.append(item)
    return ok(api.put(f"/api/layouts/{layout['id']}/parts", json={"parts": parts}))


def check_ids(layout, severity=None) -> list[str]:
    return [c["id"] for c in layout["checks"] if severity is None or c["severity"] == severity]


def pins_at(layout) -> dict[str, str]:
    return {p["key"]: p["at"] for part in layout["parts"] for p in part["pins"]}


# Geometry --------------------------------------------------------------------------------


def test_labels_and_geometry():
    assert label((3, 14)) == "C14" and label((24, 37)) == "X37" and label((27, 1)) == "AA1"
    assert parse_label(" c14 ") == (3, 14) and parse_label("AA1") == (27, 1)
    with pytest.raises(ValueError):
        parse_label("14C")
    assert rotate(2.54, 0, 90) == (-0, 2.54) and rotate(1, 2, 180) == (-1, -2)
    assert rotate(1, 2, 270) == (2, -1)
    assert to_steps(22.86) == 9 and to_steps(-5.08) == -2
    assert to_steps(6.5) is None and to_steps(2.6) == 1  # within 0.1 mm


def test_create_sizes(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano"})
    layout = new_layout(api, design)
    assert (layout["board_type"], layout["strips"], layout["holes"]) == ("stripboard", 24, 37)
    assert [p["ref"] for p in layout["not_placed"]] == ["nano"]
    assert layout["checks"] == [] and layout["stats"]["not_placed"] == 1
    bb = new_layout(api, design, board_type="breadboard")
    assert (bb["strips"], bb["holes"]) == (14, 62)
    res = api.post(
        f"/api/designs/{design['id']}/layouts",
        json={"name": "x", "board_type": "breadboard", "strips": 20},
    )
    assert res.status_code == 409
    summaries = ok(api.get(f"/api/designs/{design['id']}/layouts"))
    assert [s["name"] for s in summaries] == ["v1", "v1"]


def test_shelf_board(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano"})
    assert new_layout(api, design)["shelf_item_id"] is None
    layout = new_layout(api, design, shelf_item_id=12)
    assert layout["shelf_item_id"] == 12
    lid = layout["id"]
    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert sheet["shopping"][0] == ("Stripboard, 24 × 37 holes, 2.54 mm pitch (Shelf-help item 12)")
    # Changing other fields keeps it; null clears it.
    assert ok(api.patch(f"/api/layouts/{lid}", json={"name": "v2"}))["shelf_item_id"] == 12
    assert ok(api.patch(f"/api/layouts/{lid}", json={"shelf_item_id": 7}))["shelf_item_id"] == 7
    layout = ok(api.patch(f"/api/layouts/{lid}", json={"shelf_item_id": None}))
    assert layout["shelf_item_id"] is None
    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert sheet["shopping"][0] == "Stripboard, 24 × 37 holes, 2.54 mm pitch"


def test_placing_puts_pins_on_holes(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano", "led": "LED (5 mm)"})
    layout = new_layout(api, design)
    layout = place(api, layout, design, nano=(1, 1), led=(16, 10, 90))
    at = pins_at(layout)
    # Left header down strips A–O at hole 1; right header 15.24 mm = 6 holes along.
    assert at["nano.D13"] == "A1" and at["nano.VIN"] == "O1"
    assert at["nano.D12"] == "A7" and at["nano.D1"] == "O7"
    # Turned a quarter: the LED's legs go across two strips.
    assert at["led.A"] == "P10" and at["led.K"] == "Q10"
    nano = next(p for p in layout["parts"] if p["ref"] == "nano")
    assert nano["mount"] == "socketed" and nano["at"] == "A1"
    led = next(p for p in layout["parts"] if p["ref"] == "led")
    assert led["mount"] == "soldered"
    # Without its footprint a part can't go on the board.
    design2 = design_with(api, library, {"uno": "Arduino Uno R3"})
    layout2 = new_layout(api, design2)
    res = api.put(
        f"/api/layouts/{layout2['id']}/parts",
        json={"parts": [{"placement_id": ids(design2)["uno"], "strip": 1, "hole": 1}]},
    )
    assert res.status_code == 409 and "footprint" in res.json()["detail"]
    assert layout2["not_placed"][0]["has_footprint"] is False


# The whole flow on the user's 24 × 37 stripboard ------------------------------------------


def test_a_real_layout_from_shorts_to_clean(api, library):
    design = design_with(
        api,
        library,
        {"nano": "Arduino Nano", "led": "LED (5 mm)", "bme": "BME280 breakout (4-pin)"},
        [
            ("led.A", "nano.D2"),
            ("led.K", "nano.GND"),
            ("bme.VIN", "nano.3V3"),
            ("bme.GND", "nano.GND2"),
            ("bme.SCL", "nano.A5"),
            ("bme.SDA", "nano.A4"),
        ],
    )
    layout = new_layout(api, design)
    lid = layout["id"]
    layout = place(api, layout, design, nano=(1, 1), led=(16, 10, 90), bme=None)

    # Both headers share strips A–O: every strip joins a left pin to a right one.
    shorts = [c for c in layout["checks"] if c["id"] == "layout_short"]
    assert len(shorts) >= 10
    # The copper carrying them is marked, for drawing.
    assert sum(s["short"] for s in layout["segments"]) >= len(shorts)
    strip_b = next(c for c in shorts if "nano.3V3" in c["pins"])
    assert "cut at B4" in strip_b["message"]
    # The LED's nets aren't joined to the Nano's yet: the ratsnest says where.
    missing = {c["net"] for c in layout["checks"] if c["id"] == "layout_missing"}
    assert "GND" in missing
    assert any({link["a"], link["b"]} == {"led.A", "nano.D2"} for link in layout["links"])
    # The BME280 is off the board, so its pins need a connector.
    off = next(c for c in layout["checks"] if c["id"] == "off_board_unconnected")
    assert set(off["pins"]) == {"bme.VIN", "bme.GND", "bme.SCL", "bme.SDA"}

    # Cut every strip between the headers.
    layout = ok(
        api.post(
            f"/api/layouts/{lid}/cuts",
            json={"cuts": [{"strip": s, "hole": 4} for s in range(1, 16)]},
        )
    )
    assert "layout_short" not in check_ids(layout)
    # Jumpers: D2's strip (K) to the LED's anode strip (P); GND2's strip (L) to the
    # cathode's (Q), clear of the LED's 5.8 mm body (holes 9–11 are under it).
    for a, b in (((11, 8), (16, 8)), ((12, 12), (17, 12))):
        layout = ok(
            api.post(
                f"/api/layouts/{lid}/jumpers",
                json={"a_strip": a[0], "a_hole": a[1], "b_strip": b[0], "b_hole": b[1]},
            )
        )
    assert not any(
        link["a"].startswith("led") or link["b"].startswith("led") for link in layout["links"]
    )

    # A 4-pin header for the BME280, across strips S–V.
    layout = ok(
        api.post(
            f"/api/layouts/{lid}/connectors",
            json={
                "pin_count": 4,
                "strip": 19,
                "hole": 2,
                "rotation": 90,
                "pins": ["bme.VIN", "bme.GND", "bme.SCL", "bme.SDA"],
            },
        )
    )
    j1 = layout["connectors"][0]
    assert j1["ref"] == "J1" and [p["strip"] for p in j1["pins"]] == [19, 20, 21, 22]
    assert "off_board_unconnected" not in check_ids(layout)
    # Its pins are on the board now, but not yet joined to the Nano's.
    assert {c["net"] for c in layout["checks"] if c["id"] == "layout_missing"} >= {"3V3"}
    for a, b in (((2, 3), (19, 3)), ((14, 3), (20, 3)), ((9, 3), (21, 3)), ((8, 3), (22, 3))):
        layout = ok(
            api.post(
                f"/api/layouts/{lid}/jumpers",
                json={"a_strip": a[0], "a_hole": a[1], "b_strip": b[0], "b_hole": b[1]},
            )
        )
    assert check_ids(layout, "error") == [], layout["checks"]
    assert check_ids(layout) == [], layout["checks"]
    stats = layout["stats"]
    assert (stats["on_board"], stats["off_board"], stats["jumpers"], stats["cuts"]) == (2, 1, 6, 15)
    assert stats["missing"] == 0 and layout["links"] == []
    # Strips carry their nets, for tinting.
    tints = {(s["a_strip"], s["a_hole"]): s["nets"] for s in layout["segments"] if s["nets"]}
    assert tints[(2, 1)] == ["3V3"]

    # The build sheet for it.
    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert sheet["errors"] == 0 and sheet["missing"] == 0
    # Cuts strip by strip, numbered; one per strip here, at hole 4.
    assert [c["at"] for c in sheet["cuts"]][:3] == ["A4", "B4", "C4"]
    assert sheet["cuts"][0]["number"] == 1
    j1 = sheet["jumpers"][0]
    assert (j1["a"], j1["b"], j1["holes"], j1["mm"], j1["cut_mm"]) == ("K8", "P8", 5, 12.7, 23)
    nano = next(p for p in sheet["parts"] if p["ref"] == "nano")
    assert (nano["at"], nano["mount"]) == ("A1", "socketed")
    assert sheet["parts"][-1] == {
        "ref": "bme",
        "part": "BME280 breakout (4-pin)",
        "at": None,
        "rotation": 0,
        "mount": "soldered",
        "on_board": False,
        "fit_at": None,
    }
    con = sheet["connectors"][0]
    assert con["serves"] == ["bme"] and con["straight"] is True
    assert con["pins"] == ["bme.VIN", "bme.GND", "bme.SCL", "bme.SDA"]
    assert "2 × 15-pin female header (sockets)" in sheet["shopping"]
    assert "1 × 4-pin female header (J1)" in sheet["shopping"]
    assert sheet["steps"][0].startswith("Turn the board over and make the 15 cuts")
    assert "- [ ] J1: 4-pin female header, pin 1 at S2 → bme" in sheet["text"]
    assert tints[(16, 1)] == [next(c for c in design["nets"] if "led.A" in c["pins"])["name"]]


# Copper rules -------------------------------------------------------------------------------


def two_leds(api, library) -> tuple[dict, dict]:
    design = design_with(api, library, {"a": "LED (5 mm)", "b": "LED (5 mm)"})
    return design, new_layout(api, design)


def test_bottom_links_touch_what_they_cross(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    # Each LED across two strips: a on A–B at hole 2, b on D–E at hole 2.
    place(api, layout, design, a=(1, 2, 90), b=(4, 2, 90))
    bare = ok(
        api.post(
            f"/api/layouts/{lid}/jumpers",
            json={"a_strip": 1, "a_hole": 5, "b_strip": 4, "b_hole": 5, "side": "bottom"},
        )
    )
    # A bare link from A to D also lies across B and C: a.K (B) is joined to a.A (A).
    assert "layout_short" in check_ids(bare)
    jumper = bare["jumpers"][0]
    assert jumper["color"] == "gray" and jumper["length"] == 3
    sleeved = ok(api.patch(f"/api/layouts/{lid}/jumpers/{jumper['id']}", json={"insulated": True}))
    short = [c for c in sleeved["checks"] if c["id"] == "layout_short"]
    # Only its ends now: a.A (A) with b.A (D).
    assert len(short) == 1 and set(short[0]["pins"]) == {"a.A", "b.A"}
    gone = ok(api.delete(f"/api/layouts/{lid}/jumpers/{jumper['id']}"))
    assert gone["jumpers"] == [] and "layout_short" not in check_ids(gone)


def test_what_joins_what_for_path_tracing(api, library):
    """The API says what each jumper and trace joins, and which pins join inside parts."""
    design, layout = two_leds(api, library)
    lid = layout["id"]
    bare = ok(link(api, lid, (1, 5), (4, 5)))
    assert bare["jumpers"][0]["touches"] == ["A5", "B5", "C5", "D5"]
    sleeved = ok(link(api, lid, (6, 1), (8, 1), insulated=True))
    assert sleeved["jumpers"][1]["touches"] == ["F1", "H1"]
    # An ESP32's two grounds are joined inside it.
    design = design_with(api, library, {"esp": "ESP32 DevKit V1 (30-pin)"})
    layout = new_layout(api, design)
    layout = place(api, layout, design, esp=(2, 2))
    assert ["esp.GND", "esp.GND2"] in [sorted(j) for j in layout["joins"]]
    perf = new_layout(api, design, board_type="perfboard")
    perf = ok(trace(api, perf["id"], (1, 2), (1, 4)))
    assert perf["traces"][0]["touches"] == ["A2", "A3", "A4"]


def test_cut_between_and_at_a_pin(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    # Both LEDs along strip A: a at A2–A3, b at A6–A7: four pins on one strip.
    layout = place(api, layout, design, a=(1, 2), b=(1, 6))
    assert "layout_short" in check_ids(layout)
    layout = ok(
        api.post(
            f"/api/layouts/{lid}/cuts",
            json={"cuts": [{"strip": 1, "hole": 2, "between": True}, {"strip": 1, "hole": 4}]},
        )
    )
    # A2 | A3 split a's legs; the cut at A4 splits a.K from b. b's own legs still share A6–A7.
    short = [c for c in layout["checks"] if c["id"] == "layout_short"]
    assert [set(c["pins"]) for c in short] == [{"b.A", "b.K"}]
    under = ok(api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 1, "hole": 6}]}))
    assert "cut_under_pin" in check_ids(under)
    assert (
        api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 1, "hole": 6}]}).status_code
        == 409
    )
    cut_id = under["cuts"][-1]["id"]
    assert "cut_under_pin" not in check_ids(ok(api.delete(f"/api/layouts/{lid}/cuts/{cut_id}")))
    off = api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 30, "hole": 1}]})
    assert off.status_code == 409


def test_overlaps_edges_and_bodies(api, library):
    design = design_with(
        api,
        library,
        {"nano": "Arduino Nano", "led": "LED (5 mm)", "led2": "LED (5 mm)"},
    )
    layout = new_layout(api, design)
    lid = layout["id"]
    # led2 shares a hole with led; the Nano runs off the bottom edge.
    layout = place(api, layout, design, led=(20, 20), led2=(20, 21), nano=(15, 1))
    ids_ = check_ids(layout)
    assert "layout_overlap" in ids_ and "layout_off_edge" in ids_
    # An LED under the socketed Nano is fine; soldered flat, it's blocked.
    layout = place(api, layout, design, nano=(1, 1), led=(5, 3), led2=(20, 30))
    assert "under_body" not in check_ids(layout)
    layout = place(api, layout, design, nano=(1, 1, 0, "soldered"))
    assert "under_body" in check_ids(layout)
    # A top jumper end in a pin's hole.
    layout = ok(
        api.post(
            f"/api/layouts/{lid}/jumpers",
            json={"a_strip": 20, "a_hole": 30, "b_strip": 22, "b_hole": 32},
        )
    )
    assert "jumper_hole_taken" in check_ids(layout) and "diagonal_jumper" in check_ids(layout)
    same = api.post(
        f"/api/layouts/{lid}/jumpers",
        json={"a_strip": 1, "a_hole": 1, "b_strip": 1, "b_hole": 1},
    )
    assert same.status_code == 409


def test_footprint_change_is_noticed(api, library):
    design, layout = two_leds(api, library)
    layout = place(api, layout, design, a=(1, 2))
    led = library["LED (5 mm)"]
    part = ok(api.get(f"/api/parts/{led['id']}"))
    holes = [
        {
            "pin_id": p["id"],
            "x_mm": p["x_mm"],
            "y_mm": p["y_mm"] + (2.54 if p["name"] == "K" else 0),
        }
        for p in part["pins"]
    ]
    ok(
        api.put(
            f"/api/parts/{led['id']}/footprint", json={"body_mm": part["body_mm"], "holes": holes}
        )
    )
    layout = ok(api.get(f"/api/layouts/{layout['id']}"))
    assert "layout_out_of_date" in check_ids(layout)
    # Moving it (even in place) confirms the new footprint.
    layout = place(api, layout, design, a=(1, 2))
    assert "layout_out_of_date" not in check_ids(layout)


def test_breadboard_pattern(api, library):
    design, layout = two_leds(api, library)
    layout = new_layout(api, design, board_type="breadboard")
    lid = layout["id"]
    # Across rows 3–4: both in the same block of five, same column: shorted.
    layout = place(api, layout, design, a=(3, 5, 90), b=(10, 8, 90))
    short = [c for c in layout["checks"] if c["id"] == "layout_short"]
    assert {frozenset(c["pins"]) for c in short} == {
        frozenset({"a.A", "a.K"}),
        frozenset({"b.A", "b.K"}),
    }
    # Along a row instead: each leg in its own column.
    layout = place(api, layout, design, a=(3, 5, 0), b=(10, 8, 0))
    assert "layout_short" not in check_ids(layout)
    # Rails run the whole length.
    layout = place(api, layout, design, a=(1, 2, 0), b=(1, 20, 0))
    rail = [c for c in layout["checks"] if c["id"] == "layout_short"]
    assert len(rail) == 1 and set(rail[0]["pins"]) == {"a.A", "a.K", "b.A", "b.K"}
    cut = api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 3, "hole": 4}]})
    assert cut.status_code == 409


# Connectors -------------------------------------------------------------------------------


def test_connector_rules(api, library):
    design = design_with(
        api,
        library,
        {"nano": "Arduino Nano", "bme": "BME280 breakout (4-pin)"},
        [("bme.SDA", "nano.A4")],
    )
    layout = new_layout(api, design)
    lid = layout["id"]
    url = f"/api/layouts/{lid}/connectors"
    layout = ok(api.post(url, json={"pin_count": 2, "pins": ["bme.SDA"]}))
    j1 = layout["connectors"][0]
    assert j1["at"] is None and [p["pin"] for p in j1["pins"]] == ["bme.SDA", None]
    assert {"connector_not_placed", "unassigned_connector_pin"} <= set(check_ids(layout))
    again = api.post(url, json={"pin_count": 1, "pins": ["bme.SDA"]})
    assert again.status_code == 409 and "J1" in again.json()["detail"]
    assert api.post(url, json={"pin_count": 1, "pins": ["bme.NOPE"]}).status_code == 404
    assert api.post(url, json={"pin_count": 1, "pins": ["a.B", "c.D"]}).status_code == 409
    j2 = ok(api.post(url, json={"pin_count": 2, "type": "screw_508", "strip": 5, "hole": 5}))
    screw = j2["connectors"][1]
    assert screw["ref"] == "J2" and [p["hole"] for p in screw["pins"]] == [5, 7]
    moved = ok(api.patch(f"{url}/{j1['id']}", json={"strip": 10, "hole": 10, "pin_count": 1}))
    j1 = moved["connectors"][0]
    assert j1["at"] == "J10" and [p["pin"] for p in j1["pins"]] == ["bme.SDA"]
    assert "unassigned_connector_pin" not in [
        c["id"] for c in moved["checks"] if "J1 " in c["message"]
    ]
    assert api.patch(f"{url}/{j1['id']}", json={"ref": "J2"}).status_code == 409
    gone = ok(api.delete(f"{url}/{screw['id']}"))
    assert [c["ref"] for c in gone["connectors"]] == ["J1"]


def test_connector_types(api):
    types = {t["type"]: t for t in ok(api.get("/api/connector-types"))}
    assert set(types) == {"header_male", "header_female", "jst_xh", "screw_508"}
    assert types["jst_xh"]["pitch_mm"] == 2.5 and types["screw_508"]["clear_mm"] > 0


def test_connector_housings(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    url = f"/api/layouts/{lid}/connectors"

    def xh(strip, hole, rotation=0, **fields):
        body = {"pin_count": 2, "type": "jst_xh", "strip": strip, "hole": hole}
        return ok(api.post(url, json={**body, "rotation": rotation, **fields}))

    def clash(layout) -> list[str]:
        return [c["message"] for c in layout["checks"] if c["id"] == "layout_overlap"]

    # In one row, two JST-XH need a free hole between them: side by side they overlap.
    layout = xh(1, 1)
    j1 = layout["connectors"][0]
    assert j1["body"]["hole0"] < 1 < j1["body"]["hole1"]
    assert j1["keep_clear"] is None
    layout = xh(1, 3)
    assert any("J1 and J2" in m for m in clash(layout))
    j2 = layout["connectors"][1]
    layout = ok(api.patch(f"{url}/{j2['id']}", json={"hole": 4}))
    assert clash(layout) == []
    # Facing the same way, parallel rows need two free rows between them.
    layout = ok(api.patch(f"{url}/{j2['id']}", json={"strip": 3, "hole": 1}))
    assert clash(layout)
    layout = ok(api.patch(f"{url}/{j2['id']}", json={"strip": 4}))
    assert clash(layout) == []
    # Back to back (J1 turned to face up), one free row is enough: the pins sit nearer
    # the back of the housing.
    layout = ok(api.patch(f"{url}/{j1['id']}", json={"rotation": 180, "hole": 2}))
    layout = ok(api.patch(f"{url}/{j2['id']}", json={"strip": 3}))
    assert clash(layout) == []

    # Nothing may go through a hole under a housing.
    layout = place(api, layout, design, a=(2, 10), b=(10, 10))
    layout = xh(1, 9)
    assert "under_connector" in check_ids(layout, "error")

    # A screw terminal wants room in front for its wires.
    for c in layout["connectors"]:
        api.delete(f"{url}/{c['id']}")
    layout = place(api, layout, design, a=(6, 5), b=(20, 20))
    layout = ok(api.post(url, json={"pin_count": 2, "type": "screw_508", "strip": 3, "hole": 4}))
    screw = layout["connectors"][0]
    assert screw["keep_clear"]["strip0"] > screw["body"]["strip0"]
    assert "connector_keep_clear" in check_ids(layout, "warning")
    # Facing the board's edge instead, nothing is in the way.
    layout = ok(api.patch(f"{url}/{screw['id']}", json={"rotation": 180}))
    assert "connector_keep_clear" not in check_ids(layout)


# Undo, revisions and the design changing ----------------------------------------------------


def test_snapshot_undo_and_revisions(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    place(api, layout, design, a=(1, 2))
    before = ok(api.get(f"/api/layouts/{lid}"))
    after = ok(api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 1, "hole": 9}]}))
    assert len(after["cuts"]) == 1
    # The canvas's undo sends the layout as it was.
    snapshot = {
        "parts": [
            {
                "placement_id": p["placement_id"],
                "ref": p["ref"],
                "on_board": p["on_board"],
                "strip": p["strip"],
                "hole": p["hole"],
                "rotation": p["rotation"],
                "mount": p["mount"],
            }
            for p in before["parts"]
        ],
    }
    undone = ok(api.put(f"/api/layouts/{lid}/snapshot", json=snapshot))
    assert undone["cuts"] == [] and pins_at(undone) == pins_at(before)
    # Claude's changes each save a revision first; restoring one saves the current state.
    session = next(api.app.dependency_overrides[get_session]())
    service.add_cuts(session, lid, [CutIn(strip=2, hole=9)], claude="Cut B9")
    revs = ok(api.get(f"/api/layouts/{lid}/revisions"))
    assert revs[0]["summary"] == "Cut B9" and revs[0]["author"] == "claude"
    assert len(ok(api.get(f"/api/layouts/{lid}"))["cuts"]) == 1
    restored = ok(api.post(f"/api/layouts/{lid}/revisions/{revs[0]['id']}/restore"))
    assert restored["cuts"] == [] and pins_at(restored) == pins_at(before)
    assert ok(api.get(f"/api/layouts/{lid}/revisions"))[0]["summary"].startswith("Before restoring")


def test_design_changes_flow_through(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    place(api, layout, design, a=(1, 2, 90), b=(5, 2, 90))
    # A new wire in the schematic: missing on the board.
    api.post(f"/api/designs/{design['id']}/wires", json={"wires": [{"a": "a.K", "b": "b.A"}]})
    layout = ok(api.get(f"/api/layouts/{lid}"))
    assert "layout_missing" in check_ids(layout)
    link = layout["links"][0]
    assert {link["a"], link["b"]} == {"a.K", "b.A"}
    # Removing a placement takes it off its layouts.
    api.delete(f"/api/designs/{design['id']}/placements/{ids(design)['b']}")
    layout = ok(api.get(f"/api/layouts/{lid}"))
    assert [p["ref"] for p in layout["parts"]] == ["a"]
    assert ok(api.delete(f"/api/layouts/{lid}/parts/{ids(design)['a']}"))["parts"] == []
    # Deleting the design deletes its layouts.
    api.delete(f"/api/designs/{design['id']}")
    assert api.get(f"/api/layouts/{lid}").status_code == 404


def test_update_and_delete(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    out = ok(api.patch(f"/api/layouts/{lid}", json={"name": "Stripboard v2", "notes": "Lid"}))
    assert (out["name"], out["notes"]) == ("Stripboard v2", "Lid")
    assert api.patch(f"/api/layouts/{lid}", json={"name": None}).status_code == 422
    assert api.delete(f"/api/layouts/{lid}").status_code == 204
    assert api.get(f"/api/layouts/{lid}").status_code == 404


# Helpers (step 17) --------------------------------------------------------------------------


def test_cut_between_rows_and_trim(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano", "led": "LED (5 mm)"})
    layout = new_layout(api, design)
    lid = layout["id"]
    nano = ids(design)["nano"]
    # Rows at holes 1 and 7 share strips A–O. The LED stands across strips T and U.
    layout = place(api, layout, design, nano=(1, 1), led=(20, 5, 90))
    cut = ok(api.post(f"/api/layouts/{lid}/parts/{nano}/cut-between-rows"))
    assert "layout_short" not in check_ids(cut)
    holes = {(c["strip"], c["hole"], c["between"]) for c in cut["cuts"]}
    assert (1, 4, False) in holes  # midway between holes 1 and 7
    # RST and RST2 (strip M) are joined inside the Nano: no cut needed there.
    assert not any(s == 13 for s, _, _ in holes)
    again = api.post(f"/api/layouts/{lid}/parts/{nano}/cut-between-rows")
    assert again.status_code == 409
    # Trim: each used strip is cut just past its outer connections, between holes.
    trimmed = ok(api.post(f"/api/layouts/{lid}/trim"))
    new = {(c["strip"], c["hole"], c["between"]) for c in trimmed["cuts"]} - holes
    assert (1, 7, True) in new  # strip A past the Nano's right row
    assert (20, 4, True) in new and (20, 5, True) in new  # the LED's leg, both sides
    assert not any(s == 22 for s, _, _ in new)  # an empty strip stays whole
    assert api.post(f"/api/layouts/{lid}/trim").status_code == 409
    bb = new_layout(api, design, board_type="breadboard")
    assert api.post(f"/api/layouts/{bb['id']}/trim").status_code == 409


# Hole pitch ---------------------------------------------------------------------------------


def test_other_pitches(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano", "led": "LED (5 mm)"})
    assert new_layout(api, design)["pitch_mm"] == 2.54
    fine = new_layout(api, design, pitch_mm=2.0)
    lid = fine["id"]
    # The Nano's 2.54 mm headers don't land on 2.0 mm holes.
    layout = place(api, fine, design, nano=(1, 1))
    off = next(c for c in layout["checks"] if c["id"] == "off_grid")
    assert "2 mm grid" in off["message"]
    # Only pins that happen to fall within 0.1 mm of a hole land: D13 at 0, 5V at 27.94.
    assert {p["key"] for p in layout["parts"][0]["pins"]} == {"nano.D13", "nano.5V"}
    # A header doesn't fit either; a part made for this pitch does.
    layout = ok(
        api.post(f"/api/layouts/{lid}/connectors", json={"pin_count": 2, "strip": 5, "hole": 5})
    )
    assert "connector_off_grid" in check_ids(layout)
    assert layout["connectors"][0]["pins"][0]["strip"] is None
    part = api.post(
        "/api/parts",
        json={
            "name": "Fine pitch",
            "kind": "module",
            "pins": [
                {"name": "A", "kind": "gpio", "side": "left", "x_mm": 0, "y_mm": 0},
                {"name": "B", "kind": "gpio", "side": "left", "x_mm": 0, "y_mm": 4.0},
            ],
        },
    ).json()
    d2 = design_with(api, {"Fine pitch": part}, {"m": "Fine pitch"})
    l2 = new_layout(api, d2, pitch_mm=2.0)
    l2 = place(api, l2, d2, m=(1, 1))
    assert pins_at(l2) == {"m.A": "A1", "m.B": "C1"}
    # Changing a board's pitch re-reads its parts: on 2.54 the 4 mm spacing is off grid.
    l2 = ok(api.patch(f"/api/layouts/{l2['id']}", json={"pitch_mm": 2.54}))
    assert "off_grid" in check_ids(l2)
    # Screw terminals are two holes apart on a standard board.
    std = new_layout(api, design)
    std = ok(
        api.post(
            f"/api/layouts/{std['id']}/connectors",
            json={"pin_count": 2, "type": "screw_508", "strip": 3, "hole": 3},
        )
    )
    assert [p["hole"] for p in std["connectors"][0]["pins"]] == [3, 5]
    # A breadboard pattern is always 2.54 mm.
    bad = api.post(
        f"/api/designs/{design['id']}/layouts",
        json={"name": "x", "board_type": "breadboard", "pitch_mm": 2.0},
    )
    assert bad.status_code == 409
    bb = new_layout(api, design, board_type="breadboard")
    assert api.patch(f"/api/layouts/{bb['id']}", json={"pitch_mm": 2.0}).status_code == 409
    assert api.patch(f"/api/layouts/{lid}", json={"pitch_mm": 0.5}).status_code == 422


# Perfboard -------------------------------------------------------------------------------


def link(api, lid, a, b, **fields):
    (a_strip, a_hole), (b_strip, b_hole) = a, b
    return api.post(
        f"/api/layouts/{lid}/jumpers",
        json={
            "a_strip": a_strip,
            "a_hole": a_hole,
            "b_strip": b_strip,
            "b_hole": b_hole,
            "side": "bottom",
            **fields,
        },
    )


def trace(api, lid, a, b):
    (a_strip, a_hole), (b_strip, b_hole) = a, b
    return api.post(
        f"/api/layouts/{lid}/traces",
        json={"a_strip": a_strip, "a_hole": a_hole, "b_strip": b_strip, "b_hole": b_hole},
    )


def perfboard_leds(api, library) -> tuple[dict, dict]:
    design = design_with(
        api,
        library,
        {"a": "LED (5 mm)", "b": "LED (5 mm)"},
        wires=[("a.A", "b.A"), ("a.K", "b.K")],
    )
    return design, new_layout(api, design, board_type="perfboard")


def test_perfboard_pads_and_traces(api, library):
    design, layout = perfboard_leds(api, library)
    lid = layout["id"]
    assert (layout["strips"], layout["holes"], layout["pitch_mm"]) == (24, 30, 2.54)
    # A pad per hole, nothing joined.
    assert len(layout["segments"]) == 24 * 30
    assert all(
        s["a_strip"] == s["b_strip"] and s["a_hole"] == s["b_hole"] for s in layout["segments"]
    )
    cut = api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 1, "hole": 4}]})
    assert cut.status_code == 409

    # a at A2–A3 and b at D2–D3: on separate pads, so nothing joins them yet.
    layout = place(api, layout, design, a=(1, 2), b=(4, 2))
    assert "layout_short" not in check_ids(layout)
    assert layout["stats"]["missing"] == 2

    # Traces down columns 2 and 3 join them, and every pad on the way.
    ok(trace(api, lid, (1, 2), (4, 2)))
    layout = ok(trace(api, lid, (1, 3), (4, 3)))
    assert layout["stats"]["missing"] == 0 and check_ids(layout, "error") == []
    assert layout["stats"]["traces"] == 2
    pads = {(s["a_strip"], s["a_hole"]): s["nets"] for s in layout["segments"]}
    assert pads[(2, 2)] == pads[(1, 2)] != []
    first = layout["traces"][0]
    assert (first["a"], first["b"], first["pads"], first["short"]) == ("A2", "D2", 4, False)
    assert first["nets"] == pads[(1, 2)]

    # Diagonal traces, traces off the board and a trace of one hole are refused.
    assert trace(api, lid, (1, 5), (3, 7)).status_code == 409
    assert trace(api, lid, (1, 30), (1, 31)).status_code == 409
    assert trace(api, lid, (1, 5), (1, 5)).status_code == 409

    # A solder bridge from A2 to A3 shorts the LED's legs; the hint names the traces.
    layout = ok(trace(api, lid, (1, 2), (1, 3)))
    short = [c for c in layout["checks"] if c["id"] == "layout_short"]
    assert len(short) == 1 and "trace A2 → A3" in short[0]["message"]
    assert all(t["short"] for t in layout["traces"])

    # Moving an end keeps it straight; removing it clears the short.
    bridge = layout["traces"][2]["id"]
    moved = api.patch(f"/api/layouts/{lid}/traces/{bridge}", json={"b_strip": 2})
    assert moved.status_code == 409
    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert sheet["shopping"][0] == "Perfboard, 24 × 30 holes, 2.54 mm pitch"
    assert [t["kind"] for t in sheet["traces"]] == ["tinned wire", "tinned wire", "solder bridge"]
    assert sheet["steps"][-2].startswith("Turn the board over and lay the bottom traces")
    assert sheet["steps"][-1].startswith("Check each trace")
    assert "## Traces (copper side)" in sheet["text"]
    assert "T1. A2 → D2, 4 pads, tinned wire (7.6 mm)" in sheet["text"]
    assert "T3. A2 → A3, 2 pads, solder bridge" in sheet["text"]
    layout = ok(api.delete(f"/api/layouts/{lid}/traces/{bridge}"))
    assert "layout_short" not in check_ids(layout) and len(layout["traces"]) == 2


def test_traces_only_on_a_perfboard(api, library):
    design, layout = two_leds(api, library)
    assert trace(api, layout["id"], (1, 2), (1, 5)).status_code == 409


def test_perfboard_jumpers_join_only_their_ends(api, library):
    design, layout = perfboard_leds(api, library)
    lid = layout["id"]
    layout = place(api, layout, design, a=(1, 2), b=(4, 2))
    # A bare bottom link A3 → D3 joins its ends (the K legs), not B3 and C3 under it,
    # and says so.
    layout = ok(link(api, lid, (1, 3), (4, 3)))
    pads = {(s["a_strip"], s["a_hole"]): s["nets"] for s in layout["segments"]}
    assert pads[(1, 3)] != [] and pads[(2, 3)] == []
    over = [c for c in layout["checks"] if c["id"] == "bare_link_over_pad"]
    assert len(over) == 1 and "passes over B3, C3" in over[0]["message"]
    # A 45° link passes over the pad in its middle; a knight's move misses both pads.
    layout = ok(link(api, lid, (10, 1), (12, 3)))
    over = [c["message"] for c in layout["checks"] if c["id"] == "bare_link_over_pad"]
    assert any("passes over K2" in m for m in over)
    layout = ok(link(api, lid, (15, 1), (16, 3)))
    assert len([c for c in layout["checks"] if c["id"] == "bare_link_over_pad"]) == 2
    # Insulated, it lies over nothing.
    layout = ok(link(api, lid, (20, 1), (20, 9), insulated=True))
    assert len([c for c in layout["checks"] if c["id"] == "bare_link_over_pad"]) == 2


def test_stripboard_diagonal_bare_link_warns(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    layout = ok(link(api, lid, (1, 1), (4, 3)))
    over = [c["message"] for c in layout["checks"] if c["id"] == "bare_link_over_pad"]
    assert over and "crosses strips B, C" in over[0]
    # Straight across the strips it's counted as joining them: no warning.
    layout = ok(link(api, lid, (6, 1), (9, 1)))
    assert len([c for c in layout["checks"] if c["id"] == "bare_link_over_pad"]) == 1


def test_old_perfboard_snapshot_becomes_traces(api, library):
    """A snapshot from before traces: straight bare bottom links were the traces."""
    design, layout = perfboard_leds(api, library)
    lid = layout["id"]
    jumper = {"side": "bottom", "insulated": False, "color": "gray"}
    snapshot = {
        "jumpers": [
            {"a_strip": 1, "a_hole": 2, "b_strip": 4, "b_hole": 2, **jumper},
            {"a_strip": 1, "a_hole": 5, "b_strip": 3, "b_hole": 7, **jumper},
            {**jumper, "a_strip": 6, "a_hole": 1, "b_strip": 6, "b_hole": 4, "insulated": True},
        ]
    }
    layout = ok(api.put(f"/api/layouts/{lid}/snapshot", json=snapshot))
    assert [(t["a"], t["b"]) for t in layout["traces"]] == [("A2", "D2")]
    assert [(j["a"], j["b"]) for j in layout["jumpers"]] == [("A5", "C7"), ("F1", "F4")]
    # A new snapshot carries traces, so it's taken as it is.
    snapshot["traces"] = [{"a_strip": 2, "a_hole": 1, "b_strip": 2, "b_hole": 3}]
    layout = ok(api.put(f"/api/layouts/{lid}/snapshot", json=snapshot))
    assert [(t["a"], t["b"]) for t in layout["traces"]] == [("B1", "B3")]
    assert len(layout["jumpers"]) == 3
    # Revisions keep traces.
    session = next(api.app.dependency_overrides[get_session]())
    service.add_traces(
        session, lid, [TraceIn(a_strip=9, a_hole=1, b_strip=9, b_hole=2)], claude="Added trace"
    )
    revs = ok(api.get(f"/api/layouts/{lid}/revisions"))
    restored = ok(api.post(f"/api/layouts/{lid}/revisions/{revs[0]['id']}/restore"))
    assert [(t["a"], t["b"]) for t in restored["traces"]] == [("B1", "B3")]


# Build order on the board (step 24) ------------------------------------------------------


def ordered_leds(api, library, steps: dict[str, int | None], **layout_fields):
    """LEDs a, b, c with their anodes and cathodes wired together, in build steps."""
    design = design_with(
        api,
        library,
        {"a": "LED (5 mm)", "b": "LED (5 mm)", "c": "LED (5 mm)"},
        wires=[("a.A", "b.A"), ("a.K", "b.K"), ("b.A", "c.A")],
    )
    for ref, step in steps.items():
        ok(
            api.patch(
                f"/api/designs/{design['id']}/placements/{ids(design)[ref]}",
                json={"build_step": step},
            )
        )
    return design, new_layout(api, design, **layout_fields)


def steps_of(layout, kind: str) -> list:
    return [item["step"] for item in layout[kind]]


def titles(layout) -> list[str]:
    return [s["title"] for s in layout["build_steps"]]


def test_an_empty_board_has_no_steps(api, library):
    _, layout = ordered_leds(api, library, {"a": 1})
    assert layout["build_steps"] == []


def test_stripboard_is_prepared_first(api, library):
    design, layout = ordered_leds(api, library, {})
    lid = layout["id"]
    place(api, layout, design, a=(1, 2, 90), b=(4, 2, 90), c=(7, 2, 90))
    ok(link(api, lid, (1, 8), (4, 8), side="top"))
    ok(api.post(f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 2, "hole": 12}]}))
    layout = ok(link(api, lid, (2, 11), (5, 11), insulated=True))
    assert titles(layout) == ["Prepare the board", "Top jumpers", "Parts", "Check the copper"]
    assert layout["build_steps"][0]["items"] == ["1 cut", "1 bottom link"]
    assert steps_of(layout, "jumpers") == [2, 1]
    assert steps_of(layout, "parts") == [3, 3, 3]


def test_perfboard_is_soldered_holes_first_then_net_by_net(api, library):
    design, layout = ordered_leds(
        api, library, {"a": 1, "b": 2, "c": 3}, board_type="perfboard", double_sided=True
    )
    lid = layout["id"]
    layout = place(api, layout, design, a=(1, 2), b=(4, 2, 0, "socketed"), c=None)
    # Two traces side by side for one net: neither is needed alone, both are laid with it.
    ok(trace(api, lid, (1, 2), (4, 2)))
    ok(trace(api, lid, (1, 3), (4, 3)))
    ok(trace(api, lid, (1, 1), (4, 1)))
    ok(trace(api, lid, (1, 1), (1, 2)))
    ok(trace(api, lid, (4, 1), (4, 2)))
    ok(trace(api, lid, (20, 1), (20, 4)))
    ok(link(api, lid, (18, 1), (18, 9), insulated=True))
    res = api.post(
        f"/api/layouts/{lid}/connectors",
        json={"pin_count": 2, "strip": 10, "hole": 2, "pins": ["c.A", "c.K"]},
    )
    layout = ok(res)
    nets = {t["nets"][0]: t["step"] for t in layout["traces"] if t["nets"]}
    assert len(nets) == 2
    first, second = sorted(nets, key=nets.get)
    assert titles(layout) == [
        "Female headers",
        "Connectors",
        "Parts",
        f"Traces: {first}",
        f"Traces: {second}",
        "Traces: other",
        "Bottom jumpers",
        "Check the copper",
        "Plug in and test",
        "Plug in and test",
    ]
    one, other = layout["traces"][0]["step"], layout["traces"][1]["step"]
    assert {one, other} == {4, 5}
    assert steps_of(layout, "traces") == [one, other, one, one, one, 6]
    assert steps_of(layout, "jumpers") == [7] and steps_of(layout, "connectors") == [2]
    where = {p["ref"]: (p["step"], p["plugged_step"]) for p in layout["parts"]}
    assert where == {"a": (3, None), "b": (1, 9), "c": (None, 10)}
    # Design step 1 has nothing to plug in, so it isn't here.
    plug = [(s["parts"], s["connectors"]) for s in layout["build_steps"][-2:]]
    assert plug == [(["b"], []), (["c"], ["J1"])]

    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert sheet["steps"][-1].endswith("before the next: b; c (J1)")
    assert [p["ref"] for p in sheet["parts"]] == ["b", "a", "c"]
    assert [t["net"] for t in sheet["traces"]][-1] is None
    assert f"{first}, {second}, the others" in sheet["steps"][3]


def test_ground_traces_come_first(api, library):
    design = design_with(
        api,
        library,
        {"nano": "Arduino Nano", "bme": "BME280 breakout (4-pin)"},
        wires=[("bme.SDA", "nano.A4"), ("bme.VIN", "nano.3V3"), ("bme.GND", "nano.GND")],
    )
    layout = new_layout(api, design, board_type="perfboard")
    lid = layout["id"]
    layout = place(api, layout, design, nano=(1, 10, 0, "socketed"))
    at = {p["key"]: (p["strip"], p["hole"]) for p in layout["parts"][0]["pins"]}
    for key in ("nano.A4", "nano.3V3", "nano.GND"):
        strip, hole = at[key]
        ok(trace(api, lid, (strip, hole), (strip, hole + 1)))
    layout = ok(api.get(f"/api/layouts/{lid}"))
    kinds = [s["net"] for s in layout["build_steps"] if s["kind"] == "traces"]
    assert kinds[:2] == ["GND", "3V3"] and len(kinds) == 3


def test_a_test_point_for_a_pin_on_the_board_needs_copper(api, library):
    """A connector pin carrying a pin of a part on the board is no cable: copper must
    reach it, and until it does the connection is missing."""
    design = design_with(
        api, library, {"a": "LED (5 mm)", "b": "LED (5 mm)"}, wires=[("a.A", "b.A")]
    )
    layout = new_layout(api, design)
    lid = layout["id"]
    # a across A–B and b across D–E at hole 2, anodes joined by a top jumper A5 → D5.
    place(api, layout, design, a=(1, 2, 90), b=(4, 2, 90))
    layout = ok(link(api, lid, (1, 5), (4, 5), side="top"))
    assert layout["stats"]["missing"] == 0
    # A test point on strip G "carrying" a's anode: G isn't joined to anything.
    tp = {"type": "header_male", "pin_count": 1, "ref": "TP_A", "strip": 7, "hole": 9}
    layout = ok(api.post(f"/api/layouts/{lid}/connectors", json={**tp, "pins": ["a.A"]}))
    missing = [c for c in layout["checks"] if c["id"] == "layout_missing"]
    assert len(missing) == 1 and "TP_A.1 (G9)" in missing[0]["message"]
    assert "off_board_unconnected" not in check_ids(layout)
    # A jumper from strip G to strip D brings it onto the net.
    layout = ok(link(api, lid, (7, 12), (4, 12), side="top"))
    assert layout["stats"]["missing"] == 0 and check_ids(layout, "error") == []


def test_connector_colour(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    body = {"pin_count": 2, "strip": 3, "hole": 3, "color": "red"}
    layout = ok(api.post(f"/api/layouts/{lid}/connectors", json=body))
    cid = layout["connectors"][0]["id"]
    assert layout["connectors"][0]["color"] == "red"
    layout = ok(api.patch(f"/api/layouts/{lid}/connectors/{cid}", json={"color": "blue"}))
    assert layout["connectors"][0]["color"] == "blue"
    layout = ok(api.patch(f"/api/layouts/{lid}/connectors/{cid}", json={"color": None}))
    assert layout["connectors"][0]["color"] is None


def test_rails_force_jumper_colours_and_mark_connector_pins(api, library):
    design = design_with(
        api,
        library,
        {"nano": "Arduino Nano", "bme": "BME280 breakout (4-pin)"},
        [("bme.VIN", "nano.3V3"), ("bme.GND", "nano.GND"), ("bme.SDA", "nano.A4")],
    )
    layout = new_layout(api, design)
    lid = layout["id"]
    # A header carrying the sensor's power, ground and data, down strips E, F and G.
    url = f"/api/layouts/{lid}/connectors"
    body = {"pin_count": 4, "pins": ["bme.VIN", "bme.GND", "bme.SDA"], "strip": 5, "hole": 5}
    layout = ok(api.post(url, json={**body, "rotation": 90}))
    pins = layout["connectors"][0]["pins"]
    assert len({p["strip"] for p in pins}) == 4
    assert [p["role"] for p in pins] == ["supply", "ground", "signal", None]
    # A top jumper on each strip, all asked to be green.
    for p in pins[:3]:
        res = link(api, lid, (p["strip"], 10), (p["strip"], 20), side="top", color="green")
        layout = ok(res)
    colours = {j["a"]: (j["color"], j["color_forced"]) for j in layout["jumpers"]}
    vin, gnd, sda = (f"{chr(64 + p['strip'])}10" for p in pins[:3])
    assert colours[vin] == ("red", True)
    assert colours[gnd] == ("black", True)
    assert colours[sda] == ("green", False)
    # A second strip joined to the 3V3 strip by a jumper is a rail too: its jumpers red.
    ok(link(api, lid, (pins[0]["strip"], 25), (1, 25), side="top", color="blue"))
    layout = ok(link(api, lid, (1, 30), (1, 35), side="top", color="yellow"))
    colours = {j["a"]: j["color"] for j in layout["jumpers"]}
    assert colours["A30"] == "red"
    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert {j["a"]: j["color"] for j in sheet["jumpers"]}["A30"] == "red"


# Resizing (step 27) -------------------------------------------------------------------------


def test_resize_keeps_a1_and_refuses_stranding(api, library):
    design, layout = two_leds(api, library)
    lid = layout["id"]
    # a stands across strips A–B at hole 2; b across J–K at hole 20.
    place(api, layout, design, a=(1, 2, 90), b=(10, 20, 90))
    ok(
        api.post(
            f"/api/layouts/{lid}/jumpers",
            json={"a_strip": 2, "a_hole": 2, "b_strip": 2, "b_hole": 25},
        )
    )
    ok(
        api.post(
            f"/api/layouts/{lid}/cuts", json={"cuts": [{"strip": 5, "hole": 28, "between": True}]}
        )
    )
    before = pins_at(ok(api.get(f"/api/layouts/{lid}")))

    grown = ok(api.patch(f"/api/layouts/{lid}", json={"strips": 30, "holes": 50}))
    assert (grown["strips"], grown["holes"]) == (30, 50)
    assert pins_at(grown) == before  # nothing moves

    res = api.patch(f"/api/layouts/{lid}", json={"strips": 8, "holes": 20})
    assert res.status_code == 409
    msg = res.json()["detail"]
    assert "b reaches strip K" in msg
    assert "jumper B2 → B25 reaches hole 25" in msg
    assert "cut E28-29 reaches hole 29" in msg
    assert "at least 11 × 29" in msg
    assert ok(api.get(f"/api/layouts/{lid}"))["strips"] == 30  # unchanged

    fits = ok(api.patch(f"/api/layouts/{lid}", json={"strips": 11, "holes": 29}))
    assert (fits["strips"], fits["holes"]) == (11, 29)
    assert "layout_off_edge" not in check_ids(fits)

    # Claude's resize saves a revision, and restoring it brings the old size back.
    session = next(api.app.dependency_overrides[get_session]())
    service.update_layout(session, lid, LayoutUpdate(holes=40), claude="Resize")
    revs = ok(api.get(f"/api/layouts/{lid}/revisions"))
    assert revs[0]["summary"] == "Resize"
    restored = ok(api.post(f"/api/layouts/{lid}/revisions/{revs[0]['id']}/restore"))
    assert (restored["strips"], restored["holes"]) == (11, 29)


def test_resize_breadboard_only_holes(api, library):
    design, _ = two_leds(api, library)
    bb = new_layout(api, design, board_type="breadboard")
    assert api.patch(f"/api/layouts/{bb['id']}", json={"strips": 20}).status_code == 409
    out = ok(api.patch(f"/api/layouts/{bb['id']}", json={"holes": 40}))
    assert (out["strips"], out["holes"]) == (14, 40)


# Double-sided perfboard (step 28) -----------------------------------------------------------


def top_trace(api, lid, a, b, side="top"):
    (a_strip, a_hole), (b_strip, b_hole) = a, b
    return api.post(
        f"/api/layouts/{lid}/traces",
        json={
            "a_strip": a_strip,
            "a_hole": a_hole,
            "b_strip": b_strip,
            "b_hole": b_hole,
            "side": side,
        },
    )


def test_double_sided_only_on_perfboard(api, library):
    design, layout = perfboard_leds(api, library)
    lid = layout["id"]
    assert layout["double_sided"] is False
    # Single-sided: no copper on top.
    assert top_trace(api, lid, (1, 5), (1, 8)).status_code == 409
    res = api.post(
        f"/api/designs/{design['id']}/layouts",
        json={"name": "s", "board_type": "stripboard", "double_sided": True},
    )
    assert res.status_code == 409
    both = new_layout(api, design, board_type="perfboard", double_sided=True)
    assert both["double_sided"] is True
    # Turned on later, and off again while nothing is on top.
    assert ok(api.patch(f"/api/layouts/{lid}", json={"double_sided": True}))["double_sided"]
    assert not ok(api.patch(f"/api/layouts/{lid}", json={"double_sided": False}))["double_sided"]


def test_top_traces_join_like_bottom_ones(api, library):
    design, _ = perfboard_leds(api, library)
    layout = new_layout(api, design, board_type="perfboard", double_sided=True)
    lid = layout["id"]
    layout = place(api, layout, design, a=(1, 2), b=(4, 2))
    missing = layout["stats"]["missing"]
    assert missing == 2
    # Plated through: a top trace joins the same pads a bottom one would.
    layout = ok(top_trace(api, lid, (1, 2), (4, 2)))
    layout = ok(top_trace(api, lid, (1, 3), (4, 3), side="bottom"))
    assert layout["stats"]["missing"] == 0
    assert [t["side"] for t in layout["traces"]] == ["top", "bottom"]
    # Between the LEDs the top trace runs under their bodies; their own pins are fine.
    blocked = next(c for c in layout["checks"] if c["id"] == "top_trace_blocked")
    assert blocked["holes"] == ["B2", "C2"] and "a and b" in blocked["message"]
    # Can't turn it single-sided while a trace is on top.
    res = api.patch(f"/api/layouts/{lid}", json={"double_sided": False})
    assert res.status_code == 409 and "A2 → D2" in res.json()["detail"]

    sheet = ok(api.get(f"/api/layouts/{lid}/build-sheet"))
    assert [t["side"] for t in sheet["traces"]] == ["top", "bottom"]
    assert any(s.startswith("Lay the top traces first") for s in sheet["steps"])
    assert any(
        s.startswith("Turn the board over and lay the bottom traces") for s in sheet["steps"]
    )

    # A revision keeps each trace's side.
    session = next(api.app.dependency_overrides[get_session]())
    service.add_traces(
        session, lid, [TraceIn(a_strip=10, a_hole=1, b_strip=10, b_hole=3)], claude="T"
    )
    revs = ok(api.get(f"/api/layouts/{lid}/revisions"))
    restored = ok(api.post(f"/api/layouts/{lid}/revisions/{revs[0]['id']}/restore"))
    assert [t["side"] for t in restored["traces"]] == ["top", "bottom"]


def test_top_trace_under_a_housing(api, library):
    design, _ = perfboard_leds(api, library)
    layout = new_layout(api, design, board_type="perfboard", double_sided=True)
    lid = layout["id"]
    ok(api.post(f"/api/layouts/{lid}/connectors", json={"pin_count": 2, "strip": 10, "hole": 5}))
    # Along the connector's row, under its housing: blocked on top, fine underneath.
    layout = ok(top_trace(api, lid, (10, 3), (10, 8)))
    blocked = next(c for c in layout["checks"] if c["id"] == "top_trace_blocked")
    assert "J1" in blocked["message"] and "J5" in blocked["holes"]
    tid = layout["traces"][0]["id"]
    moved = ok(api.patch(f"/api/layouts/{lid}/traces/{tid}", json={"side": "bottom"}))
    assert "top_trace_blocked" not in check_ids(moved)


def test_top_jumper_through_a_socket(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano"})
    layout = new_layout(api, design, board_type="perfboard")
    lid = layout["id"]
    # Header rows down holes 5 and 11, strips C to Q.
    place(api, layout, design, nano=(3, 5))

    def blocked(a, b, **fields):
        body = {"a_strip": a[0], "a_hole": a[1], "b_strip": b[0], "b_hole": b[1], **fields}
        out = ok(api.post(f"/api/layouts/{lid}/jumpers", json=body))
        jid = out["jumpers"][-1]["id"]
        found = [c for c in out["checks"] if c["id"] == "top_jumper_blocked"]
        assert api.delete(f"/api/layouts/{lid}/jumpers/{jid}").status_code in (200, 204)
        return found

    # In under the body through one row, and right across both.
    (one,) = blocked((5, 2), (5, 8))
    assert one["severity"] == "error" and one["holes"] == ["E5"]
    assert "nano's socket at E5" in one["message"]
    assert blocked((5, 2), (5, 14))[0]["holes"] == ["E5", "E11"]
    # Diagonally, between two pins.
    assert blocked((5, 4), (6, 6))
    # The same wire on the bottom is fine.
    assert not blocked((5, 2), (5, 8), side="bottom", insulated=True)
    # So is one between the rows, out through the open end, or alongside a row.
    assert not blocked((5, 6), (5, 10))
    assert not blocked((5, 8), (20, 8))
    assert not blocked((2, 4), (20, 4))
    # Soldered flat there are no headers to run into.
    place(api, layout, design, nano=(3, 5, 0, "soldered"))
    assert not blocked((5, 2), (5, 14))


def test_top_jumper_through_a_housing(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano"})
    layout = new_layout(api, design, board_type="perfboard")
    lid = layout["id"]
    ok(api.post(f"/api/layouts/{lid}/connectors", json={"pin_count": 2, "strip": 10, "hole": 5}))

    def jumper(a, b):
        body = {"a_strip": a[0], "a_hole": a[1], "b_strip": b[0], "b_hole": b[1]}
        return ok(api.post(f"/api/layouts/{lid}/jumpers", json=body))

    layout = jumper((10, 2), (10, 9))
    found = next(c for c in layout["checks"] if c["id"] == "top_jumper_blocked")
    assert "J1's housing" in found["message"] and "J5" in found["holes"]


def test_top_jumper_end_in_a_socket_hole_is_reported_once(api, library):
    design = design_with(api, library, {"nano": "Arduino Nano"})
    layout = new_layout(api, design, board_type="perfboard")
    place(api, layout, design, nano=(3, 5))
    body = {"a_strip": 5, "a_hole": 2, "b_strip": 5, "b_hole": 5}
    layout = ok(api.post(f"/api/layouts/{layout['id']}/jumpers", json=body))
    assert "jumper_hole_taken" in check_ids(layout)
    assert "top_jumper_blocked" not in check_ids(layout)


# Mains -----------------------------------------------------------------------------------


def _ac_part(api, name, voltage):
    pins = [
        {"name": n, "kind": "ac", "side": "left", "voltage": voltage, "x_mm": 0, "y_mm": y}
        for n, y in (("L", 0), ("N", 10.16))
    ]
    res = api.post("/api/parts", json={"name": name, "kind": "power", "pins": pins})
    assert res.status_code == 201, res.text
    return res.json()


@pytest.mark.parametrize(("voltage", "fires"), [(230, True), (None, True), (12, False)])
def test_mains_on_board(api, voltage, fires):
    library = {"tr": _ac_part(api, "tr", voltage)}
    design = design_with(api, library, {"tr": "tr"})
    layout = new_layout(api, design)
    assert "mains_on_board" not in check_ids(layout)  # not on the board yet
    layout = place(api, layout, design, tr=(3, 5))
    assert ("mains_on_board" in check_ids(layout, "error")) == fires
    layout = place(api, layout, design, tr=None)
    assert "mains_on_board" not in check_ids(layout)


def test_mains_reaching_a_relay_on_the_board(api, library):
    library["plug"] = _ac_part(api, "plug", 230)
    relay = next(name for name in library if "relay" in name.lower())
    pins = [
        {**{k: v for k, v in pin.items() if k != "default_code_name"}, "x_mm": 0, "y_mm": i * 5.08}
        for i, pin in enumerate(api.get(f"/api/parts/{library[relay]['id']}").json()["pins"])
    ]
    ok(api.put(f"/api/parts/{library[relay]['id']}/pins", json={"pins": pins}))
    design = design_with(api, library, {"plug": "plug", "rel": relay}, [("plug.L", "rel.COM")])
    layout = place(api, new_layout(api, design), design, plug=None, rel=(3, 5))
    [found] = [c for c in layout["checks"] if c["id"] == "mains_on_board"]
    assert found["pins"] == ["rel.COM"]
