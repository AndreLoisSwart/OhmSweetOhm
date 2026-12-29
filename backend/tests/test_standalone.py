"""Standalone mode (docs/standalone.md): this PC only, and closed to other websites."""

import re

import pytest
from fastapi.testclient import TestClient

from app.core.config import REPO_DIR, settings
from app.core.db import get_session
from app.main import create_app
from app.modules.mcp.server import instructions

PC = ("127.0.0.1", 50000)
APP = "http://127.0.0.1:8097"
MCP_HEADERS = {"accept": "application/json, text/event-stream", "content-type": "application/json"}
TOOLS_LIST = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}


@pytest.fixture
def standalone(api, monkeypatch):
    """The app in standalone mode, on the api fixture's empty database."""
    monkeypatch.setattr(settings, "standalone", True)
    monkeypatch.setattr(settings, "shelf_help", False)
    # As the add-on would set it: standalone must not trust it.
    monkeypatch.setattr(settings, "trusted_clients", ["192.168.1.0/24"])
    app = create_app()
    app.dependency_overrides[get_session] = api.app.dependency_overrides[get_session]
    with TestClient(app, base_url=APP, client=PC) as client:
        yield client


def test_app_info(api, standalone):
    version = re.search(r'version: "(.+)"', (REPO_DIR / "config.yaml").read_text("utf-8"))[1]
    assert standalone.get("/api/app-info").json() == {
        "name": "ohm-sweet-ohm",
        "version": version,
        "standalone": True,
        "shelf_help": False,
    }


def test_app_info_in_the_add_on(api):
    info = api.get("/api/app-info").json()
    assert (info["standalone"], info["shelf_help"]) == (False, True)


@pytest.mark.parametrize("host", ["127.0.0.1:8097", "localhost:8097", "LOCALHOST:8097"])
def test_own_addresses_work(standalone, host):
    assert standalone.get("/api/health", headers={"host": host}).status_code == 200


@pytest.mark.parametrize(
    "host", ["evil.example:8097", "evil.example", "127.0.0.1", "127.0.0.1:80", "localhost.evil", ""]
)
@pytest.mark.parametrize("path", ["/api/health", "/api/mcp/token", "/mcp", "/"])
def test_foreign_host_is_refused(standalone, host, path):
    """DNS rebinding: a website's own name pointed at this PC."""
    assert standalone.get(path, headers={"host": host}).status_code == 403


@pytest.mark.parametrize("origin", [APP, "http://localhost:8097"])
def test_own_pages_can_change_things(standalone, origin):
    res = standalone.post("/api/designs", json={"name": "Lamp"}, headers={"origin": origin})
    assert res.status_code in (200, 201), res.text


@pytest.mark.parametrize(
    "origin",
    ["https://evil.example", "null", "http://127.0.0.1:5000", "https://127.0.0.1:8097", ""],
)
def test_foreign_origin_is_refused(standalone, origin):
    headers = {"origin": origin}
    assert standalone.post("/api/designs", json={"name": "X"}, headers=headers).status_code == 403
    res = standalone.post("/mcp", json=TOOLS_LIST, headers={**MCP_HEADERS, **headers})
    assert res.status_code == 403
    assert standalone.get("/api/designs").json() == []


def test_upload_from_another_site_is_refused(standalone):
    """Browsers send plain form uploads across sites without asking the app first."""
    design = standalone.post("/api/designs", json={"name": "Lamp"}).json()

    def upload(**headers):
        return standalone.post(
            "/api/attachments",
            data={"owner_type": "design", "owner_id": design["id"]},
            files={"file": ("a.txt", b"hi", "text/plain")},
            headers=headers,
        )

    assert upload(origin="https://evil.example").status_code == 403
    assert upload(origin=APP).status_code in (200, 201)


def test_mcp_needs_no_token(standalone):
    res = standalone.post("/mcp", json=TOOLS_LIST, headers=MCP_HEADERS)
    assert res.status_code == 200, res.text
    assert res.json()["result"]["tools"]


def test_other_machines_are_not_trusted(standalone):
    lan = TestClient(standalone.app, base_url=APP, client=("192.168.1.50", 50000))
    assert lan.get("/api/health").status_code == 403


def test_the_add_on_checks_neither(api):
    """HA proxies under its own names, so these checks would break it."""
    headers = {"host": "homeassistant.local:8123", "origin": "http://homeassistant.local:8123"}
    assert api.post("/api/designs", json={"name": "X"}, headers=headers).status_code in (200, 201)


def test_instructions_with_shelf_help_are_unchanged():
    text = instructions(shelf_help=True)
    assert not re.search(r"\{\{|\}\}|\[\[|\]\]", text)
    assert "also find or create its Shelf-help\n  item and store the id.\n" in text
    assert "look them up, suggest one that's in stock and fits, ask the user the size" in text
    assert "ask the user\n  which types" not in text and "doesn't have" not in text


def test_instructions_without_shelf_help():
    text = instructions(shelf_help=False)
    assert not re.search(r"\{\{|\}\}|\[\[|\]\]", text)
    assert text.count("Shelf-help") == 1  # only to say it isn't there
    assert "- Search before creating a part.\n- Ground pins" in text
    assert "ask the user\n  which types they have and propose those.\n- On a perfboard" in text
    assert all(line.startswith(("- ", "  ")) for line in text.split("\n\n", 1)[1].splitlines())


def test_mcp_gives_the_instructions_without_shelf_help(standalone):
    params = {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "1"},
    }
    body = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": params}
    res = standalone.post("/mcp", json=body, headers=MCP_HEADERS)
    assert res.json()["result"]["instructions"] == instructions(shelf_help=False)


def test_build_sheet_leaves_shelf_help_out(standalone):
    """Even when a linked design came from a database that had it."""
    design = standalone.post("/api/designs", json={"name": "Lamp"}).json()
    layout = standalone.post(
        f"/api/designs/{design['id']}/layouts",
        json={"name": "v1", "board_type": "stripboard", "shelf_item_id": 12},
    ).json()
    sheet = standalone.get(f"/api/layouts/{layout['id']}/build-sheet").json()
    assert sheet["shopping"][0] == "Stripboard, 24 × 37 holes, 2.54 mm pitch"


def test_nothing_sent_over_mcp_names_one_assistant(standalone):
    """Any AI assistant may be reading (docs/standalone.md, step 4)."""
    tools = standalone.post("/mcp", json=TOOLS_LIST, headers=MCP_HEADERS).json()["result"]
    for text in (instructions(True), instructions(False), str(tools)):
        assert not re.search(r"\bclaude\b(?!['\"])", text, re.IGNORECASE)
