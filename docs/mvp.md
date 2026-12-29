# MVP (phase 1)

Details live in `data-model.md`, `checks.md`, `mcp.md` and `pages.md`. This file defines scope and build order.

## In scope

**Part library**
- [ ] Parts CRUD with kind, voltages, I2C addresses, datasheet link, notes, tags, attachments
- [ ] Pin editor with header order and sides, and a live card preview
- [ ] Verified / unverified, with a filter
- [ ] Shelf-help item id on a part
- [ ] Starter set of common modules (see below)

**Designs**
- [ ] Designs CRUD, with tags and an optional Shelf-help project id
- [ ] Canvas: drag parts from the library, wire pin to pin, move, rotate, remove, wire colours
- [ ] Net highlighting on hover
- [ ] Undo/redo while editing; revisions with restore
- [ ] Read-only view on phones

**Checks**
- [ ] Every rule in `checks.md`, run on the server, shown in the checks bar and on the design list

**Claude (MCP)**
- [ ] Token-protected `/mcp` on the direct port, as in Shelf-help
- [ ] Every tool in `mcp.md`
- [ ] Settings page with the token and the Claude Code / Claude Desktop setup

**Platform**
- [x] HA add-on packaging, Ingress-compatible, data in `/data`, cold backups
- [x] Ports separate from Shelf-help, so both run side by side

## Starter parts

These are entered and verified by hand (or by Claude, then checked), from the maker's pinouts:
- **Boards:** ESP32 DevKit V1 (30-pin), ESP32-C3 SuperMini, Arduino Uno R3, Arduino Nano, Arduino Pro Micro (added in step 10), Wemos D1 Mini
- **Sensors:** BME280, DHT22, DS18B20, HC-SR04, PIR (HC-SR501), BH1750, INA219
- **Displays:** SSD1306 128×64 I2C
- **Actuators:** relay module (1-channel), SG90 servo, LED, push button, WS2812B strip
- **Power:** USB 5 V supply, AMS1117 3.3 V regulator, 18650 holder

**As built in step 8:** the set is data in `backend/app/modules/parts/starter.py`, typed by Claude from the makers' pinouts (no outside library copied). **Starter parts** on the Parts page adds the ones not yet in the library (matched by name), as Claude's and unverified; each part's notes say what to check (silkscreen labels, pin order that varies between makers, pull-ups, level shifting). Verifying them against the real boards, and marking each verified, is the user's half of this step. Tests load the whole set and wire a few of them up to check the checks read them right.

Before copying pin data from an outside library (Fritzing parts are CC-BY-SA; check Wokwi's element definitions' licence), confirm the licence allows it. Typing pinouts from datasheets is always fine.

## Build order

Packaging and the canvas are the riskiest parts, so they come first.

1. **Skeleton and deployment.** Copy Shelf-help's skeleton (backend factory, Ingress base path, access layer, frontend serving, add-on files), rename, change the ports and confirm it runs on HAOS next to Shelf-help.
2. **Canvas spike.** A throwaway React Flow page with two hard-coded parts and wiring between pins, to settle node and handle layout, pin density (a 30-pin ESP32 must stay readable) and touch behaviour, before the data model is built around it.
3. **Parts and pins.** Models, API, parts list, part page with the pin editor and preview.
4. **Designs.** Placements, wires, the real canvas, saving, nets.
5. **Checks.** The rules engine and the checks bar.
6. **Revisions.** History, restore, canvas undo.
7. **MCP.** Token, tools, Settings page. Test end to end with Claude building a small design from scratch.
8. **Starter parts.** Enter and verify the set above.
9. **Polish.** Phone read-only view, empty states, errors, icon.

**After phase 1: firmware support** (details in `future-enhancements.md`, Firmware from a design). Each step is built only when started:

10. **Pin map.** `Pin.code_name`, a Pro Micro starter part, and a design's pins as a C++ `pins.h` or MicroPython `pins.py`, through the API, the inspector and MCP.
11. **Bring-up sketch.** A library-free Arduino sketch that checks the built circuit against the design.
12. **Library hints.** `Part.libraries`, a board's `platform` and `platformio_board`, and a design's `platformio.ini` (board, platform and `lib_deps`).
13. **Firmware link and drift check.** `Design.firmware_repo`, and Claude comparing the repo's `pins.h` with the design.

**Then: protoboard layouts** (details in `future-enhancements.md`, Protoboard layouts; decided 2026-11-08). Stripboard and breadboard-pattern boards. Each step is built only when started:

14. **Footprints.**
    - `Pin.x_mm`/`y_mm` and `Part.body_mm` (all in mm), with a migration.
    - The footprint editor on the part page: generate from sides, edit by hand, preview.
    - Starter parts' footprints.
15. **Layout model and checks.**
    - Layouts, layout parts, cuts, jumpers and connectors, with migrations.
    - Layout revisions.
    - Board connectivity and every layout check, through the API only, heavily tested.
16. **Board canvas: viewing and placing.**
    - The design header's view switcher and the layout page.
    - The board drawn with net-tinted strips, top and bottom views, and the ratsnest.
    - The parts tray: place, move, rotate, mount, off board.
    - The layout checks bar, undo/redo and History.
    - Badges and Show on board on the schematic.
17. **Cut, jumper and connector tools** on the canvas, with the cut-between-rows and trim helpers.
18. **MCP.**
    - Layout tools with the text picture, `propose_connectors` and the Claude instructions.
    - Tested end to end by Claude laying out a real design on the 24 × 37 board.
19. **Export:** the 1:1 copper side, cut, jumper and cable lists, and the layout parts list.

**Then: board stock and perfboard** (decided 2026-11-21; details in `future-enhancements.md`, Board stock and perfboard). Each step is built only when started:

20. **A layout's Shelf-help board.** `Layout.shelf_item_id` with a migration; in the new-layout dialog, the layout Inspector, the build sheet's shopping line, and MCP (`create_layout`, a new `update_layout`, and the instructions).
21. **Perfboard.** A third board type with a pad per hole: no copper joins holes, so bottom jumpers are its traces. The canvas, checks, text picture and build sheet learn it.

**Then: traces, path tracing and board build order** (decided 2026-11-21; details in `future-enhancements.md`, Traces, path tracing and board build order). Each step is built only when started:

22. **Solder traces.**
    - `Trace` (perfboard only, along a row or down a column, joins every pad), with a migration that turns perfboard straight bare bottom links and solder bridges into traces.
    - Perfboard jumpers join only their ends; the `bare_link_over_pad` check.
    - Revisions, text picture, build sheet, MCP `add_traces`/`remove_trace`, and the canvas's Trace tool (T).
23. **Path between two pins.** Shift-click two pins or holes to light the copper path between them, red when it's a short; `touches` on jumpers and traces from the API, and a tested `board/path.ts`.
24. **Board build order.** The design's build order stepped through on the board: a derived step for jumpers, traces and connectors, step 0 for cuts and stripboard links, and the schematic's bar. Stepping only.

**Then: Arrange and the wiring build sheet** (decided 2026-12-01; details in `pages.md`, Design page). Frontend only: no API or schema change.

25. **Arrange.** Lay the parts out round the board: our own layout (not ELK), supply and ground left out, the board anchored, parts turned to face it, power-only parts beside a host, build step as tie-break; the whole design or the selection, as one undo step.
26. **Wiring build sheet.** An overview at the saved positions with a pin map per board, then each build step with its parts, a wire checklist and its own arranged diagram, wires to other steps and supply/ground as labelled stubs.
    - After first use (2026-12-01): set clearances round every card (wider round boards), a crowded side wrapping round the board's corners, and the earlier parts a step is wired to shown in its diagram (greyed unless boards), with the step's supply and ground wires between parts shown drawn, and stubs only where a net leads to a part not shown. Later (2026-12-04): each step arranged on all its own wires (supply and ground too) with stub room only on sides with stubs, and a supply or ground net that reaches parts not shown teed off its wire, cut and labelled with where it goes (a port), so a step doesn't look like a closed loop.
    - Later, to review after use: an arranged overview instead of the saved positions; stubs on a pin that also has a drawn wire still sit over that wire (the pin now gets room for the wire's label beside the stub's).

**Then: board size and double-sided perfboard** (decided 2026-12-19).

27. **Resize a layout.** `strips` and `holes` on `PATCH /api/layouts/{id}` and MCP `update_layout`. A1 stays fixed: strips come and go at the bottom, holes at the right, nothing moves. A shrink that would leave anything on the board off it is refused, naming what's in the way and the smallest size that fits, so Claude can adjust and retry. The size is part of a layout revision and of the board's undo. A Resize… button in the layout inspector.
28. **Double-sided perfboard** (plated-through: one pad per hole, both sides joined). `Layout.double_sided` (perfboard only) and `Trace.side`; nets don't change, the side only matters to checks (a top trace can't run under a body or housing), the build sheet and the picture. A checkbox in New layout.
29. **The board's own build order** (2026-12-29, replaces step 24's use of the design's order). A soldering order worked out from the layout, then plugging in by the design's order; the stepper, build sheet and MCP share it. Details in `data-model.md`. No manual reordering until it's missed.

## Out of scope for phase 1

- Simulation, Wokwi export and firmware generation (see `future-enhancements.md`; firmware support is planned as steps 10–13 above)
- Breadboard view, PCB layout, schematic symbols (protoboard layouts are planned as steps 14–19 above)
- Passive components as values (resistor ohms, capacitor farads) beyond simple parts
- Stock tracking (that's Shelf-help)
- Calls between this app and Shelf-help

## Decisions

Decided (2026-11-07):
- **No board library** (2026-11-21). Each board size the user owns is a Shelf-help item tagged `protoboard`, holding its stock; a layout links one by id and keeps its own size, type and pitch. A library would have held only a few rows repeating the board types, and a new board type needs code anyway.
- **Separate app, separate add-on.** Ohm Sweet Ohm is its own add-on rather than part of Shelf-help; the two are linked by stored ids, with Claude doing the cross-referencing.
- **Off-the-shelf modules only.** Boards and breakouts, not custom PCBs.
- **The canvas is a wiring diagram** of module cards, not a realistic breadboard.
- **The connection list is the data.** The canvas is one view of it.
- **Claude's permissions:** no deletes through MCP, but Claude may add, change and remove anything inside a design or layout. Every change saves a revision first. Designs and layouts can be archived instead of deleted (2026-12-20): hidden from the lists, brought back at any time.
- **Simulation is phase 2,** through Wokwi's `diagram.json` format rather than a simulator of our own.
- **Name:** Ohm Sweet Ohm, by coin toss over Current Affairs.

Decided after the canvas spike (2026-11-07, details in `pages.md`, Canvas spike findings):
- **React Flow (`@xyflow/react` 12)** for the canvas, with custom part cards and wires.
- **Cards are laid out from pin data,** on a 10 px grid with a 20 px pin pitch. `Part.width/height` is dropped; the size is computed.
- **Rotation is logical:** pins move to other sides and labels stay upright, rather than turning the card with CSS. Stored as degrees.
- **Phones get the read-only canvas** by media query, with tap to highlight a net; tablets wire by tap-pin-tap-pin or dragging.

Decided in step 4 (2026-11-07):
- **Wires are routed automatically** around cards and apart from each other, from the saved positions; routes aren't stored. Hand-placed bend points wait for phase 2. (Later: wires on the same net share tracks, with junction dots; see pages.md.)
- **The API speaks `ref.PIN`** for wire ends, and every change to a design answers with the whole design, nets included.

Decided for firmware support (2026-11-07):
- **The app generates the pin map, bring-up sketch and library list; Claude writes the firmware.** Generated files are deterministic, so they can be regenerated and compared.
- **Target boards:** ESP32 variants, Arduino Uno, Nano and Pro Micro. No Raspberry Pi or Pico for now.
- **No REST access from outside Ingress for this either.** Files come from the app's download buttons, or reach a firmware repo through Claude over MCP.

Decided after step 13 (2026-11-08): the **Wokwi export** and the **pin assignment helper** are built (future-enhancements.md). No schema change: `wokwi_type` and `wokwi_name` were there from the start. The starter parts carry their Wokwi types and pin names, and Starter parts fills them into parts already in the library when empty.
