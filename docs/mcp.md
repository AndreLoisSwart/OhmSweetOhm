# MCP server

Any AI assistant that speaks MCP over streamable HTTP can use this server; these docs say "Claude" for short, and the app says "AI assistant". The stored author `claude` means "over MCP".

Claude reaches Ohm Sweet Ohm over MCP at `/mcp`. The setup copies Shelf-help's phase 1, which is proven:
- **Access:** the direct port serves only `/mcp`, with a bearer token kept in `/data/mcp-token`. Settings shows the token and generates the command or config for each client. Standalone needs no token (standalone.md).
- **Client formats** live in `frontend/src/features/settings/mcp-clients.ts`, checked against each client's docs on 2026-12-29: Claude Code, Claude Desktop (through `mcp-remote`, as its own connectors only reach public addresses), VS Code's Copilot, Cursor (its docs are now under Grok Build), Codex (shared with the ChatGPT desktop app) and Antigravity (replaced Gemini CLI in June 2026). They change often: check again before a release.
- **Implementation:** stateless JSON responses. Tools call the REST router functions, so rules and outputs are shared.
- **Errors:** refusals reach Claude with their reason. Anything unexpected is reported only as a failure.

Claude typically uses this server together with Shelf-help's. Linking the two apps happens in the conversation, not between the apps.

## Rules for Claude

These are the same as Shelf-help's:
- **No deletes.** No parts, pins, designs, layouts, tags or revisions are deleted through MCP. Designs and layouts can be **archived** instead (`update_design` or `update_layout` with `archived`): hidden from the lists, nothing lost, brought back with `archived` false. Claude archives only ones it made, once the user agrees.
- **Inside a design or layout, Claude may change anything:** add, move or remove placements, and add or remove wires (and on a layout, cuts, jumpers, traces and connectors). Every change saves a revision first, so the user can undo it in the app. Removals take lists, find every item before removing any, and save one revision per call.
- **Free text is append-only.** Part notes and design descriptions can only be added to.
- **Parts Claude creates start unverified.** So does any part whose pins Claude changes.
- **Search before creating,** to avoid duplicate parts.

## Tools (phase 1)

**Library**

| Tool | What it does |
|---|---|
| `search_parts(query?, kind?, tag_id?, unverified_only?)` → `{parts}` | Parts with name, kind, logic voltage, verified flag, pin count and Shelf-help item id |
| `get_part(part_id)` | The full part, with every pin (id, kind, functions, voltage, flags, side, position) in header order, and the designs it's placed in |
| `create_part(...)` | A new part with its pins. Starts unverified. From step 12 also `platform`, `platformio_board` and `libraries` |
| `set_footprint(part_id, holes? \| from_sides?, body_mm?)` | From step 14. The whole footprint in mm: either `holes` (`[{pin, x_mm, y_mm}]` by pin name; pins left out get none) or `from_sides` (`{span_mm, pitch_mm}`, laid out from the pins' sides). `body_mm` is `{x, y, w, h}`; without it, `from_sides` keeps the part's body, or makes one around the pins. Sets the part unverified. `create_part` also takes `body_mm`, and pins' `x_mm`/`y_mm` |
| `update_part(part_id, ..., pins?)` | Change fields. `pins` is the whole list, every existing pin sent with its id, plus new ones: that adds, renames and reorders pins. Leaving a pin out is refused (no deletes through MCP). Sets the part unverified if its pins, platform, PlatformIO board or libraries change (step 12); other field changes don't. `libraries` is the whole list. Notes aren't a field here (append only) |
| `append_part_notes(part_id, text)` | Add to the part's notes |
| `list_tags()`, `create_tag(name)` | Tags for parts and designs |

**Designs**

| Tool | What it does |
|---|---|
| `list_designs(query?, archived?)` | Designs with part count, Shelf-help project id and last change. Archived ones are left out; `archived: true` lists only them |
| `get_design(design_id)` | Placements (ref, part, position, build step), wires (`esp.GPIO21 → bme.SDA`, colour) and computed nets. Readable as a netlist |
| `create_design(name, description_md?, shelf_project_id?, firmware_repo?, tag_ids?)` | A new, empty design |
| `update_design(design_id, name?, shelf_project_id?, firmware_repo?, tag_ids?, archived?)` | Rename, link to Shelf-help or the firmware repo (step 13; an empty string clears it), set tags, or archive (no revision) |
| `append_design_description(design_id, text)` | Add to the description |
| `add_parts(design_id, parts: [{part_id, ref?, x?, y?, rotation?, note?}])` | Place one or more parts. Without a ref one is made from the part's name; without a position the part goes to the right of the others |
| `update_placement(design_id, ref, new_ref?, x?, y?, rotation?, note?, build_step?, near?, near_holes?)` | Move, rename, annotate, give a build step, or keep it close to another part's pin (`near: "esp.5V"`, `""` stops; 5 holes unless given). `get_design` lists `near_suggestions`; Claude also looks for them in the notes, and sets the ones the user agrees to |
| `set_build_order(design_id, steps: {ref: step})` | Set several parts' build steps at once (one revision). Parts sharing a number are one step; 0 takes a part out of the order. Parts not named keep theirs |
| `suggest_build_order(design_id)` | A proposed build order, `{steps: {ref: step}}` (rules in data-model.md). Read-only: Claude shows it and sets the agreed order with `set_build_order` |
| `remove_placements(design_id, refs: [...])` | Remove parts and their wires (one revision first) |
| `connect(design_id, wires: [{a: "esp.GPIO21", b: "bme.SDA", color?, label?}])` | Add one or more wires |
| `update_wire(design_id, a, b, color?, label?, new_a?, new_b?)` | Change a wire's colour or label, or move its ends: `new_a` replaces the end given as `a`, `new_b` the one given as `b`. Refused like a new wire (to itself, or onto a pair already wired) |
| `disconnect(design_id, wires: [{a, b}])` | Remove wires (one revision first) |
| `check_design(design_id)` | Run every check (see `checks.md`) |
| `list_revisions(design_id)`, `restore_revision(design_id, revision_id)` | History, and undo |
| `get_bringup_sketch(design_id, board?)` | From step 11. A library-free Arduino sketch that checks a built circuit against the design, as `{board, boards, files}`: `bringup.ino` and the `pins.h` it includes |
| `get_platformio_project(design_id, board?)` | From step 12. `platformio.ini` for the board, as `{board, boards, files}`: platform, board id, Arduino framework, monitor speed and `lib_deps` from the parts' libraries for that platform |
| `compare_pin_map(design_id, text, lang?, board?)` | From step 13. A firmware's `pins.h` or `pins.py` against the design as it is now: `{up_to_date, changed, added, removed, pin_map}`, the last being the current file. Read-only |
| `get_wokwi_export(design_id, board?)` | The design as Wokwi's `diagram.json`, plus `wokwi.toml` for the board's PlatformIO build, as `{board, boards, files, skipped}`. `skipped` lists parts with no Wokwi type, left out with their wires. Read-only |
| `suggest_wiring(design_id, ref, board?)` | Proposed wires for a placed part's unwired pins, as `{placement, board, wires: [{a, b, reason, warning}], unassigned: [{pin, reason}]}`. Read-only: Claude shows them and `connect`s the ones the user agrees to |
| `get_pin_map(design_id, lang?, board?)` | From step 10. The design's pins as firmware constants: `pins.h` (`lang` "c", the default) or `pins.py` ("py"), as `{lang, filename, board, boards, text}`. `board` is needed only with more than one board |

### Protoboard layout tools (step 18)

Positions are the board's labels: `C14` is strip C, hole 14; `C9-10` is a cut between holes 9 and 10. Each tool that changes a layout saves one layout revision first (`author = claude`) with a summary ("Placed nano at A1, led at P10", "Cut A4, W5-6", "Added jumpers K8→P8, L12→Q12", "Added connectors for bme", "Changed J1"). Layouts aren't deleted here, but everything on one can be removed (each removal is undoable, and a batch is one revision), so Claude fixes a layout in place rather than making a new one. The removal tools find every item before removing any.

| Tool | Notes |
|---|---|
| `list_layouts(design_id, archived?)` | Each layout with its check counts and stats. Archived ones are left out; `archived: true` lists only them |
| `create_layout(design_id, name, board_type?, strips?, holes?, pitch_mm?, double_sided?, shelf_item_id?)` | Stripboard 24 × 37 unless sized; breadboard pattern 14 × 62; perfboard 24 × 30 unless sized; pitch 2.54 unless set. `double_sided` (perfboard only, step 28): copper on both sides, plated through. `shelf_item_id` is the board on the shelf (below) |
| `update_layout(layout_id, name?, shelf_item_id?, strips?, holes?, double_sided?, archived?)` | Archive (no revision), rename, link the Shelf-help board (`0` unlinks), mark a perfboard double-sided (refused off while traces are on top), or resize (step 27). A resize keeps A1 fixed, adds or removes strips at the bottom and holes at the right, moves nothing, and saves a revision first; a shrink that would leave anything off the board is refused with what's in the way and the smallest size that fits. A rename saves no revision: a layout revision holds only the board and what's on it |
| `get_layout(layout_id)` | `{…, picture, parts, not_placed, cuts, jumpers, traces, connectors, build_steps, checks, missing, stats}`. `build_steps` is the order to build the board in, worked out from the layout (data-model.md, Build order on a board): each step's number, kind, title, what to do, and its parts, connectors and net. Each jumper, trace and connector has the number of the `step` it's soldered in (step 29). Each connector has its `housing` and, for a screw terminal, `keep_clear`, as the holes they span (`B1-D3`). Each part's pins by hole, the connections still missing ("GND: led.K (Q10) to nano.GND (N1)"), and a **text picture** (below) |
| `check_layout(layout_id)` | Only the checks, missing connections and stats: for checking after each change |
| `place_on_board(layout_id, parts: [{ref, at?, rotation?, mount?, off_board?}])` | Place, move, turn or take parts off the board; a part keeps its rotation when none is given |
| `unplace_parts(layout_id, refs: [...])` | Back to not placed: neither on the board nor off it (`off_board` means on a cable, needing a connector). Their jumpers, traces and connectors stay. One revision |
| `clear_layout(layout_id, keep_parts?)` | Empties the board to start again in place rather than in a new layout: every cut, jumper, trace and connector, and every part back to not placed unless `keep_parts`. Size and type stay. One revision; an empty board saves none |
| `cut(layout_id, at: [...])`, `uncut(layout_id, at: [...])` | `"B4"` at a hole, `"C9-10"` between holes. `uncut` is destructive (undoable) |
| `add_jumpers(layout_id, jumpers: [{a, b, side?, insulated?, color?}])`, `remove_jumpers(layout_id, jumpers: [{a, b}])`, `move_jumper(layout_id, a, b, to_a?, to_b?)` (an end not given stays; side, colour and insulation are kept) | Top jumpers by default. On a perfboard a jumper joins only its ends |
| `add_traces(layout_id, traces: [{a, b, side?}])`, `remove_traces(layout_id, traces: [{a, b}])` | Perfboard only (step 22): each trace joins every pad from a to b, along a row or down a column. `side` is `bottom` unless the board is double-sided and it's set to `top` (step 28): same pads joined, but not under a soldered body, a housing or a socketed part's header. `get_layout` lists them with their pads and nets; the text picture marks their pads (`-` along a row, `:` down a column) and lists them |
| `propose_connectors(layout_id)` | Read-only. One per off-board part whose connections reach the board: `{for_part, type, pins, why}`, pins in the part's own order, a screw terminal for a power part where it fits |
| `add_connectors(layout_id, connectors: [{pins, type?, at?, rotation?, pin_count?, ref?}])`, `update_connector(layout_id, ref, at?, rotation?, type?, pin_count?, pins?, color?)`, `remove_connectors(layout_id, refs: [...])` | Named J1, J2… unless given a ref |
| `cut_between_rows(layout_id, ref)`, `trim_dead_copper(layout_id)` | The canvas's helpers |
| `get_build_sheet(layout_id)` | From step 19. The printed sheet's lists: order of work, numbered cuts and jumpers, parts, connectors and cables, what to have ready, `errors` and `missing`, and `text`, the same as Markdown with tick boxes, to walk the user through or save next to the firmware |
| `list_layout_revisions(layout_id)`, `restore_layout_revision(layout_id, revision_id)` | History and undo |

**The text picture** (`layouts/picture.py`):
- One line per strip in the top view, two characters per hole: the hole's mark, then `|` if a cut separates it from the next hole.
- Marks, strongest first:
  - a part's pin: a capital letter per part;
  - a connector pin: a digit per connector;
  - `*` a top jumper end, `+` a bottom link end;
  - `x` a cut at the hole;
  - lower case: a hole under that part's body;
  - `=` a hole under a connector's housing, `~` room kept clear for a screw terminal's wires;
  - `.` a hole.
- A ruler of hole numbers heads it. Each line ends with the copper runs on that strip and their nets, or `SHORT`.
- A legend names the parts (and which are socketed) and connectors.

Tools that change a design take batches (`add_parts`, `connect`), so that building a circuit is a few calls rather than dozens. Each call that changes placements or wires saves one revision first (`author = claude`), summarising the change: "Added esp, BME280", "Connected esp.3V3 to bme.VIN, … and 1 more", "Moved and rotated esp", "Removed led1 and its 2 wires", "Disconnected esp.GND from bme.GND". Renaming a design, its tags and its description aren't in revisions (they aren't in a snapshot).

**After the first test with Claude Desktop (2026-11-07):**
- **Tool schemas are written out in full.** Some clients drop JSON Schema `$defs`, which left Claude guessing pin fields and allowed values; `inline_schema` puts every type in place, and `X | None` fields read as plain `X` (optional by not being required).
- **Lists come wrapped** (`{"parts": [...]}`, `{"designs": [...]}`, `{"tags": [...]}`, `{"revisions": [...]}`), so an empty list and a full one look alike.
- **Shelf-help ids:** `0` unlinks (`shelf_item_id`, `shelf_project_id`). The app still can't check ids; the instructions tell Claude to look each one up in Shelf-help first.

Every design answer is a `DesignView`: the design with its placed parts (ref, part, verified, position), wires as `ref.PIN`, computed nets and check counts. Refusals (a missing ref, a duplicate wire, a pin removal) come back as tool errors with the reason.

**Built in step 7 (2026-11-07):** all 21 tools above, in `backend/app/modules/mcp/server.py`, calling the same service functions as the REST API. Tested over `/mcp` with the token (`tests/test_mcp.py`), and end to end against a running app: parts created, placed and wired over MCP appeared on an open design page within seconds, with the "Claude changed this design" notice and Claude's revisions in History.

## Server instructions (draft)

> **Ohm Sweet Ohm** is the user's electronics workbench: a library of modules (parts with pins) and designs (wiring diagrams of placed parts and pin-to-pin wires). Shelf-help, a separate server, holds stock (have/low/out/need) and projects; parts and designs carry Shelf-help ids.
>
> - Refer to pins as `ref.PIN`, e.g. `esp.GPIO21`.
> - Use the exact pin names from `get_part`.
> - Run `check_design` after changing a design, and fix errors or explain them.
> - **Parts you create are unverified.** Take pinouts from the datasheet or the maker's page, say where they came from in the part's notes, and ask the user to check them.
> - **Search before creating a part.** When adding a part, also find or create its Shelf-help item and store the id.
> - **"Do I have what this design needs?":** look up each part's Shelf-help item. Offer to mark missing ones as `need`.
> - **Perfboard:** no strips or cuts. Join pins with `add_traces` (along a row or down a column, joining every pad on the way; bend a path with traces sharing an end), and use jumpers, which join only their ends, to hop over other nets. Keep traces and bare bottom jumpers off other nets' pads. A double-sided perfboard (`double_sided`) is plated through: a trace with `side` top joins the same pads, so use the top to keep the bottom clear, not to cross a net, and keep it out from under bodies and housings.
> - **Boards are Shelf-help items tagged `protoboard`,** one per size. Before `create_layout`, look them up, suggest one that's in stock and fits, ask the user the size of the piece they'll use, and store the item's id on the layout.
> - **Writing firmware (not ESPHome):** get the pin map, save it in the firmware as `pins.h` or `pins.py`, and use its constants rather than bare pin numbers. If a board pin has no code name, say so rather than guess.
> - **Nothing can be deleted.** Removing parts and wires within a design is fine, since every change is undoable.
