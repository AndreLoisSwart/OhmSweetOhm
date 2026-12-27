# Handoff — MCP safe deletes (2026-12-20)

## Goal
Give the agent safe, undoable ways to fix mistakes over MCP instead of making new designs/layouts. Rule: a removal is safe if it's undoable (revision or archive) or loses almost nothing.

## Done (all committed and pushed to main, version 0.4.32)
- af7c74b: layout tools `unplace_parts`, `clear_layout(keep_parts?)`; `remove_jumpers/remove_traces/remove_connectors` take lists (replaced the single-item tools). One revision per call; nothing removed unless every item is found.
- c553137: `remove_placements(refs)` and `disconnect(wires: [{a,b}])` take lists (replaced the single-item forms). `archived` flag on designs and layouts (migration 27b9bb66dcda): hidden from lists, `?archived=true` / MCP `archived` lists only archived; set via `update_design` / `update_layout` or the Archive/Unarchive button in the details panels. Designs page has an Archived toggle; layout view switcher has an Archived (n) submenu.
- Tests: backend 270, frontend 212 pass; archive flow checked in browser. Docs updated (mcp.md, data-model.md, pages.md, mvp.md).

## In progress
- Nothing mid-flight. Not yet deployed to HAOS (pull + rebuild; migration runs on start).

## Decisions
- Never expose to MCP: delete part/design/layout/tag/attachment/revision (no undo; design/layout delete cascades its revisions). Archive is the alternative.
- Archiving saves no revision and doesn't touch `updated_at` (like a rename).
- Batch tools replaced singular ones to keep the tool list small.
- Server instructions tell Claude to fix layouts in place, and to archive only what it made, with the user's OK.

## Key files
- `backend/app/modules/mcp/server.py` — design tools, server instructions; `update_part` (~line 480) refuses leaving a pin out.
- `backend/app/modules/mcp/layout_tools.py` — layout tools.
- `backend/app/modules/parts/service.py` — `update_part` (pin list handling).
- `backend/tests/test_mcp.py` — tool list assertion and MCP tests.
- `docs/mcp.md` — rules for Claude; update with any new tool.

## Gotchas
- zsh: quote globs in `grep --include='*.py'`.
- Orval `useListLayouts(designId, params, options)`: params now come before options.
- Migrations live in `backend/migrations/versions/`.

## Next step
Discuss #3 with the user: let MCP remove a pin only when the part is unverified and no wire, connector or layout footprint uses that pin (parts have no revisions, so it isn't undoable). Ask whether it's worth it before building; if yes, change the refusal in MCP `update_part` and the parts service, add tests, and update docs/mcp.md.
