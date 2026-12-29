"""Keep close: the link, what suggests it, undo, and the board check."""

import pytest

from tests.test_mcp import mcp  # noqa: F401


def pin(name, kind, hole=0, **fields):
    return {"name": name, "kind": kind, "side": "left", "x_mm": 0, "y_mm": hole * 2.54, **fields}


@pytest.fixture
def bench(api):
    """An ESP and a capacitor across its 5V and GND."""

    def part(name, kind, *pins):
        return api.post("/api/parts", json={"name": name, "kind": kind, "pins": pins}).json()["id"]

    esp = part("ESP32", "board", pin("5V", "power_in"), pin("GND", "ground", 1))
    cap = part("Capacitor", "passive", pin("A", "other"), pin("B", "other", 2))
    base = f"/api/designs/{api.post('/api/designs', json={'name': 'Bench'}).json()['id']}"
    parts = [{"part_id": esp, "ref": "esp"}, {"part_id": cap, "ref": "c1"}]
    api.post(f"{base}/placements", json={"parts": parts})
    return api, base


def wire(bench, *pairs):
    api, base = bench
    res = api.post(f"{base}/wires", json={"wires": [{"a": a, "b": b} for a, b in pairs]})
    assert res.status_code in (200, 201), res.text
    return res.json()


def placed(design, ref):
    return next(p for p in design["placements"] if p["ref"] == ref)


def keep(bench, ref="c1", near="esp.5V", holes=5):
    api, base = bench
    where = placed(api.get(base).json(), ref)["id"]
    return api.patch(
        f"{base}/placements/{where}", json={"near": near and {"pin": near, "holes": holes}}
    )


def test_five_holes_unless_given(bench):
    api, base = bench
    where = placed(api.get(base).json(), "c1")["id"]
    out = api.patch(f"{base}/placements/{where}", json={"near": {"pin": "esp.5V"}})
    assert placed(out.json(), "c1")["near"]["holes"] == 5


def test_suggested_once_both_pins_go_to_one_part(bench):
    assert wire(bench, ("c1.B", "esp.GND"))["near_suggestions"] == []
    out = wire(bench, ("esp.5V", "c1.A"))
    assert [(s["ref"], s["pin"]) for s in out["near_suggestions"]] == [("c1", "esp.5V")]
    out = keep(bench).json()
    assert placed(out, "c1")["near"]["pin"] == "esp.5V"
    assert out["near_suggestions"] == []


def test_refusals_and_clearing(bench):
    api, base = bench
    assert keep(bench, near="c1.A").status_code == 409
    assert keep(bench, near="esp.NOPE").status_code == 404
    assert keep(bench, holes=0).status_code == 422
    assert keep(bench).status_code == 200
    assert keep(bench, ref="esp", near="c1.A").status_code == 409
    assert placed(keep(bench, near=None).json(), "c1")["near"] is None


def test_follows_renames_and_goes_with_the_host(bench):
    api, base = bench
    design = keep(bench).json()
    esp = placed(design, "esp")["id"]
    out = api.patch(f"{base}/placements/{esp}", json={"ref": "brain"}).json()
    assert placed(out, "c1")["near"]["pin"] == "brain.5V"
    out = api.delete(f"{base}/placements/{esp}").json()
    assert placed(out, "c1")["near"] is None


def test_undo_brings_it_back(bench):
    api, base = bench
    design = keep(bench, holes=3).json()
    parts = [
        {**{k: p[k] for k in ("ref", "part_id", "x", "y")}, "near": p["near"]}
        for p in design["placements"]
    ]
    keep(bench, near=None)
    out = api.put(f"{base}/layout", json={"placements": parts, "wires": []})
    assert out.status_code == 200, out.text
    near = placed(out.json(), "c1")["near"]
    assert (near["pin"], near["holes"]) == ("esp.5V", 3)


def test_removing_the_pin_clears_it(bench):
    api, base = bench
    esp = placed(keep(bench).json(), "esp")["part_id"]
    pins = [p for p in api.get(f"/api/parts/{esp}").json()["pins"] if p["name"] == "GND"]
    assert api.put(f"/api/parts/{esp}/pins", json={"pins": pins}).status_code == 200
    assert placed(api.get(base).json(), "c1")["near"] is None


def test_the_board_warns_when_too_far(bench):
    api, base = bench
    wire(bench, ("c1.B", "esp.GND"), ("esp.5V", "c1.A"))
    design = keep(bench).json()
    layout = api.post(f"{base}/layouts", json={"name": "v1"}).json()["id"]

    def warned(**spots):
        parts = [
            {"placement_id": placed(design, ref)["id"], "on_board": False}
            if at is None
            else {"placement_id": placed(design, ref)["id"], "strip": at[0], "hole": at[1]}
            for ref, at in spots.items()
        ]
        out = api.put(f"/api/layouts/{layout}/parts", json={"parts": parts}).json()
        return [r["message"] for r in out["checks"] if r["id"] == "too_far"]

    assert warned(esp=(3, 3), c1=(3, 8)) == []
    assert "c1.A is 6.0 holes from esp.5V" in warned(c1=(3, 9))[0]
    # A circle, not a square: 4 across and 4 down is 5.7 holes away.
    assert "5.7 holes" in warned(c1=(7, 7))[0]
    assert "off the board" in warned(c1=None)[0]
    # Both off the board: nothing to measure, and the build sheet says where it goes.
    assert warned(esp=None) == []
    sheet = api.get(f"/api/layouts/{layout}/build-sheet").json()
    assert [p["fit_at"] for p in sheet["parts"] if p["ref"] == "c1"] == ["esp.5V"]


def test_claude_can_read_and_set_it(bench, mcp):  # noqa: F811
    api, base = bench
    d = int(base.rsplit("/", 1)[1])
    wire(bench, ("c1.B", "esp.GND"), ("esp.5V", "c1.A"))
    assert mcp("get_design", design_id=d)["near_suggestions"][0]["pin"] == "esp.5V"

    def cap(**fields):
        view = mcp("update_placement", design_id=d, ref="c1", **fields)
        part = next(p for p in view["parts"] if p["ref"] == "c1")
        return part["near"], part["near_holes"]

    assert cap(near="esp.5V") == ("esp.5V", 5)
    assert cap(near_holes=3) == ("esp.5V", 3)
    assert cap(near="") == (None, None)
    assert api.get(f"{base}/revisions").json()[0]["author"] == "claude"


def test_parts_move_together_or_not_at_all(bench):
    api, base = bench
    design = api.get(base).json()
    esp, c1 = placed(design, "esp")["id"], placed(design, "c1")["id"]
    moves = [{"placement_id": esp, "x": 100, "y": 50}, {"placement_id": c1, "x": 300, "y": 52}]
    out = api.put(f"{base}/positions", json={"moves": moves}).json()
    assert [(p["x"], p["y"]) for p in out["placements"]] == [(100, 50), (300, 50)]
    moves = [{"placement_id": esp, "x": 0, "y": 0}, {"placement_id": 999, "x": 0, "y": 0}]
    assert api.put(f"{base}/positions", json={"moves": moves}).status_code == 404
    assert placed(api.get(base).json(), "esp")["x"] == 100
