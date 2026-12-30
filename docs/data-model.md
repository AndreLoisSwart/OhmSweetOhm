# Data model

## Tables

```
Part         id, name (unique, ignoring case), kind, description,
             logic_voltage, supply_min_v, supply_max_v,
             i2c_addresses (JSON list of ints, first is the default),
             datasheet_url, notes_md,
             verified, series (bool, default false), created_by,
             shelf_item_id (nullable, Shelf-help Item id),
             wokwi_type (nullable, e.g. "board-esp32-devkit-c-v4"),
             platform (nullable: espressif32, espressif8266, atmelavr),
             platformio_board (nullable, e.g. "esp32dev"),
             libraries (JSON list of {spec, platforms}),
             body_mm (nullable JSON {x, y, w, h}: the outline on a board, step 14),
             created_at, updated_at

Pin          id, part_id → Part, name (unique within the part),
             kind, functions (JSON list), voltage (nullable),
             flags (JSON list), side, position, wokwi_name (nullable),
             tie (nullable), code_name (nullable, from step 10),
             x_mm, y_mm (nullable, both or neither: the pin's hole, step 14)

Design       id, name, description_md,
             shelf_project_id (nullable, Shelf-help Project id),
             firmware_repo (nullable: a local path or repository URL),
             archived (default false: hidden from the list),
             created_at, updated_at

Placement    id, design_id → Design, part_id → Part,
             ref (unique within the design), x, y, rotation, note,
             build_step (nullable, 1–999)
             near_placement_id, near_pin_id, near_holes (nullable: keep close, 1–50 holes)

Wire         id, design_id → Design,
             a_placement_id, a_pin_id, b_placement_id, b_pin_id,
             color, label

Revision     id, design_id → Design, created_at, author, summary,
             snapshot (JSON: placements and wires)

Tag          id, name (unique, ignoring case)
PartTag      part_id, tag_id
DesignTag    design_id, tag_id

Attachment   id, original_filename, mime_type, size, stored_path, created_at,
             part_id | design_id   (exactly one set)
```

- **Archiving** (2026-12-20): a design or layout with `archived` set is left out of its list (`GET /api/designs`, `GET /api/designs/{id}/layouts`, `list_designs`, `list_layouts`); `?archived=true` lists only the archived ones. Nothing else changes: it opens, checks and edits as before, and setting `archived` false brings it back. It's the undoable way to put one away, and the only one Claude has, since nothing is deleted through MCP. Archiving doesn't change `updated_at` and isn't in revisions (like a rename).

## Enums

| Enum | Values |
|---|---|
| `Part.kind` | `board`, `sensor`, `display`, `actuator`, `module`, `power`, `passive`, `other` |
| `Part.logic_voltage` | `3v3`, `5v`, `both` (works at either), `none` (e.g. a buzzer, a battery) |
| `Part.created_by` / `Revision.author` | `user`, `claude` |
| `Pin.kind` | `power_out`, `power_in`, `ac`, `ground`, `gpio`, `analog`, `i2c_sda`, `i2c_scl`, `spi_mosi`, `spi_miso`, `spi_sck`, `spi_cs`, `uart_tx`, `uart_rx`, `enable`, `reset`, `nc`, `other` |
| `Pin.flags` | `input_only`, `strapping`, `flash` (wired to on-board flash, don't use), `adc2` (no analog while WiFi is on), `five_v_tolerant`, `open_drain`, `boot_high`, `boot_low` |
| `Pin.side` | `left`, `right`, `top`, `bottom` |
| `Wire.color` | `red`, `black`, `orange`, `yellow`, `green`, `blue`, `purple`, `gray`, `white`, `brown` |

## Rules

**Parts and pins**
- **Pin `kind` is the pin's main role; `functions` lists the alternates.** For example, ESP32 GPIO21 is `gpio` with functions `["i2c_sda"]`. The checks use both.
- **Pin `voltage`** means what a power pin supplies (`power_out`) or needs (`power_in`). For a signal pin it is the highest voltage the pin accepts. When empty, a signal pin takes the part's `logic_voltage`. At most 60 V, except on `ac` pins.
- **AC pins** (2026-12-30): kind `ac` is alternating current, in or out: a transformer's windings, or a supply module's live and neutral. `voltage` is RMS, up to 250 V (single-phase mains). Above 50 V, or with no voltage given, the pin counts as **mains** (`Pin.is_mains`). AC is never a supply or a signal: suggest wiring, the pin map and the bring-up sketch leave it alone. A relay's contacts stay `other`, which may carry AC.
- **Pin order:** `side` and `position` place the pin on the canvas card, in the order of the real header. The card then reads like the physical board. The card's size is computed from its pins, never stored (see `pages.md`, Canvas spike findings).
- **Pin names** are unique within a part. Repeated silkscreen names are numbered (`GND`, `GND2`); board pins are named by the chip's GPIO (`GPIO21`), with Wokwi's name in `wokwi_name` where it differs.
- **Part `kind` `actuator`** means the board drives it: LEDs, relays, buzzers, servos. Buttons and switches are inputs (`other` or `sensor`), never actuators: the bring-up sketch drives actuator and display pins.
- **Pin `code_name`** (from step 10) is what firmware calls a board pin. When empty it comes from the name: `GPIO<n>` → `<n>`, `D<n>` → `<n>`, `A<n>` stays `A<n>`; any other name has no code name and can't appear in a pin map. Set it only where the rule is wrong for a board.
- **Part `platform` and `platformio_board`** (step 12) are for boards: PlatformIO's platform and board id, which a design's `platformio.ini` uses.
- **Part `libraries`** (step 12) are what firmware for the part needs: each a PlatformIO spec (`owner/Name@^major.minor`, one line, no commas) and the platforms it's for, empty meaning all (the SG90 lists `Servo` for `atmelavr` and `ESP32Servo` for `espressif32`). Repeats, ignoring case, are dropped. The list is saved whole.
- **Firmware fields and verification:** Claude changing a part's platform, PlatformIO board or libraries sets it unverified, as changing its pins does. Other field changes don't.
- **Unverified parts:**
  - A part Claude creates starts with `verified = false`; a part the user creates starts verified.
  - The user marks a part verified from its page, and any later change Claude makes to its pins sets it back to unverified.
  - Unverified parts show a badge everywhere and add a warning to every design check they appear in.
- **Pins are saved as a whole list** (`PUT /api/parts/{id}/pins`), each side in header order; positions come from the order. Pins sent with their id are updated in place, so wires to them survive a rename; pins left out are removed, the rest added.
- **Deleting a pin** is blocked while it is wired in any design (checked from build step 4). Renaming one is fine.
- **Deleting a part** is blocked while it is placed in any design (from build step 4). Its pins, tag links and attachments go with it.
- **Copying a part** makes a new, verified part named "… (copy)" with the same fields, pins and tags, but no attachments and no Shelf-help item id.
- **Shelf-help ids** (`shelf_item_id`, `shelf_project_id`) are plain integers with no foreign key, since they point into another database. The app never checks them; Claude does, through both MCP servers.

**Designs**
- **Placement position and rotation:** `x`, `y` are the card's top-left corner in canvas px, on the 10 px grid. `rotation` is 0, 90, 180 or 270 degrees clockwise (as Wokwi's `rotate`); rotating moves pins to other sides and keeps labels upright.
- **Placement `ref`** is short, unique within the design and safe as an identifier (`[a-z][a-z0-9_]*`, up to 20 characters), e.g. `esp`, `bme`, `led1`. Wires and MCP tools refer to pins as `ref.PIN` (e.g. `esp.GPIO21`).
- **Wires:**
  - A wire joins two pins of placements in the same design.
  - A wire from a pin to itself is refused, and so is a second wire between the same two pins (in either direction).
  - A pin can have many wires.
- **Wire colour:** when none is given, it defaults by pin kind: red for power, black for ground, brown for AC, otherwise the next colour in a fixed rotation (blue, green, yellow, orange, purple, white, brown), counting only the design's signal wires.
- **Series parts:** `series` marks a two-terminal part a signal passes through (resistor, inductor, ferrite). It never joins nets: the two ends stay separate nets, so checks and net names stay electrically true. It only lets the canvas trace a highlight on through the part (pages.md, trace through). A part that is just a wire (removable link, fuse, switch) ties its two pins instead, so the net really does run through it. Capacitors are neither.
- **Pins joined inside a part:** all of a part's ground pins are one node, and so are its pins with the same `tie` (two 3V3 pins both tied `3V3`). Nets include them once any of them is wired, so a board's GND and GND2 are one net, and a short to either is caught.
- **Nets** are computed from wires and those joins (union-find) whenever they are read, and never stored. A net is named after its power or ground pin when it has one (`3V3`, `GND`; a `power_out` pin first, then ground, then `power_in`), otherwise after its lowest `ref.PIN`. Two separate nets that would share a name are numbered (`GND`, `GND_2`).
- **Net roles** (2026-11-24): a net with a ground pin is *ground*, else one with a `power_out` or `power_in` pin is a *supply* (3V3, 5V, VIN, battery +), else a *signal*. Computed with the net, never stored.
- **Removing a placement** removes its wires. This is allowed for Claude too (see Revisions).
- **Positions when Claude adds a part:** a placement added without a position goes to the right of the existing parts, on the grid. Positions are snapped to the grid on save.
- **Automatic refs:** a placement added without a ref gets the first letters of its part's name (`bme` from "BME280 breakout", `esp` from "ESP32 DevKit"), then `bme2`, `bme3`. Refs are stored in lower case.
- **Wire ends in the API** are `ref.PIN`; pin names match ignoring case.
- **Keep close** (2026-12-29, `designs/near.py`): a placement can belong close to one pin of another placement (`near_pin_id` of `near_placement_id`), within `near_holes` holes on a board (5 by default). Meant for decoupling capacitors, but any part can have it.
  - Not to itself, nor round in a circle. The link goes when that part or pin goes, and is part of revisions and undo.
  - **Suggested** (`near_suggestions`, computed) for a passive with two pins, no signal passing through it (`series` off), each wired straight to the same part. The pin is that part's supply or signal pin, never its ground.
  - **On a board** (check `too_far`, a warning that blocks nothing): the straight-line distance from the pin to the part's own pin on the same net (else its nearest pin), in that board's holes. A part off the board counts from where its connector brings the pin. With the near part off the board and the other on it, it warns too. With both off, nothing is measured and the build sheet says to fit it at the module.
- **Build order** (2026-11-16): `build_step` numbers the parts in the order they're built and wired. Parts sharing a number are one step (a display and the capacitor it needs). Numbers may have gaps and are shown as stored; stepping goes through the numbers in use. A part with no number is "not ordered": once any part is ordered, those parts form one last step. A wire isn't numbered: it belongs to the later of its two parts' steps, so each step shows exactly the wires to add then. Revisions and undo carry `build_step`; the Wokwi export ignores it.
- **Build order on a board** (step 29, `layouts/build_order.py`; replaces step 24's): a soldering order of the board's own, worked out from the layout and never stored. The design's order is for testing (power first, then a module at a time); the board's follows which holes are still open. Stages with nothing to do are left out, and steps are numbered from 1:
  1. **Prepare the board:** cuts, and a stripboard's or breadboard pattern's bottom links.
  2. **Top traces**, then **top jumpers**: what other things would cover.
  3. **Female headers** for socketed modules, then **connectors**, then the other **parts**, smallest outline first: every hole is still open.
  4. A perfboard's **bottom traces**, a step per net: ground, supplies, then signals, and last those carrying no net or shorting several. Then its **bottom jumpers**, over them.
  5. **Check the copper**, with nothing plugged in.
  6. **Plug in and test:** a step for each of the design's build steps (parts not ordered last) that has a socketed module, or an off-board part on a connector here. Its steps with nothing for this board are skipped.
- **Suggested build order** (`designs/build_order.py`): boards first (step 1), then power parts (one step), then each other part in its own step, top to bottom and left to right on the canvas, wired parts before unwired ones. A passive part (kind `passive`) joins the step of the non-board, non-passive part it has the most wires to (ties: the lower ref); with none, it gets its own step. Steps are numbered 1, 2, 3…, and nothing is saved until the order is set.

**Revisions**
- **Changes from Claude:** before each MCP tool call that changes a design, the server saves a revision (`author = claude`) with a one-line summary, e.g. "Removed led1 and its 2 wires".
- **Changes on the canvas:** saved as you go. A revision is taken at most once per editing session (the first change to placements or wires after 10 minutes of quiet, judged by the design's `updated_at` and its latest revision), so history stays readable. A new design's first edits are one session with no revision before them. The canvas also has its own in-memory undo while you edit.
- **What a revision holds:** the snapshot of placements (ref, part, position, rotation, note, build step, keep close) and wires (ends as `ref.PIN` plus pin ids, colour, label), as the design was before the change in its summary. Not the name, description, tags or links.
- **Restoring, and the canvas's undo,** set placements and wires to a snapshot (`PUT /api/designs/{id}/layout`). Placements are matched by ref, so unchanged ones keep their ids. Pins are found by id, then by name, so a renamed pin still matches. Anything that no longer exists (a deleted part, a removed pin) is left out, so an old revision always restores.
- **Restoring a revision** first saves the current state as a revision, so a restore can be undone too.
- **Retention:** keep the latest 50 revisions per design.

**Deletes**
- **Through MCP:** nothing can be deleted: no parts, pins, designs, tags or revisions.
- **Within a design, Claude can:** add, move and remove placements, add and remove wires, and edit labels and colours. Revisions make all of it undoable.
- **Free text:** Claude can only append to `notes_md` and `description_md`, never rewrite them.
- **In the app:** the user can delete anything, with a confirmation.

## Footprints (step 14)

- **Millimetres throughout.** A pin's hole (`x_mm`, `y_mm`) and the part's outline (`body_mm`) are measured from the part's origin, usually its first pin, in the top view with x to the right and y down, to 0.01 mm.
- **Protoboard holes are 2.54 mm apart.** A part sits on a protoboard as it is only when its holes are multiples of 2.54 mm from its first hole; the footprint editor marks any that aren't.
- **A hole is part of the pin:** renaming or reordering pins keeps their holes. Changing a footprint through MCP sets the part unverified, as changing its pins does.

## Protoboard layouts (step 15)

```
Layout         id, design_id → Design, name, board_type (stripboard | breadboard |
               perfboard),
               strips, holes, pitch_mm (hole spacing, 2.54 unless set),
               double_sided (perfboard only, default false),
               shelf_item_id (nullable: the board on the shelf),
               archived (default false: hidden from the list),
               notes, created_at, updated_at
LayoutPart     id, layout_id → Layout, placement_id → Placement (unique per layout),
               on_board, strip, hole (the footprint's origin; null off board),
               rotation, mount (socketed | soldered), footprint_sig
Cut            id, layout_id, strip, hole, between
Jumper         id, layout_id, a_strip, a_hole, b_strip, b_hole, side (top | bottom),
               insulated, color
Trace          id, layout_id, a_strip, a_hole, b_strip, b_hole (perfboard only; along a
               row or down a column), side (top | bottom; top only when double-sided)
Connector      id, layout_id, ref (unique per layout), type (header_male |
               header_female | jst_xh | screw_508), pin_count, strip, hole, rotation,
               color (nullable)
ConnectorPin   id, connector_id, index (from 1), placement_id, pin_id (the pin it
               carries; set to null when that placement or pin goes)
LayoutRevision id, layout_id, created_at, author, summary, snapshot (JSON)
```

- **Rail colours** (2026-11-24): a jumper whose copper carries only supply nets (besides signals) is drawn red and one on ground black, on screen, on the build sheet and through MCP, whatever its stored `color`, which is kept for when it leaves the rail. Jumpers joining rails take the rail's role, so every jumper on a joined 3V3 or 5V rail is red. A jumper on both ground and a supply (a short) keeps its own colour. Connector pins get the same role (their own pin's kind first, else their hole's copper) for the build sheet's − and + marks.
- **A layout holds only physical facts.** Nets come from its design; board connectivity and layout checks are computed, never stored.
- **A connector pin carrying an off-board part's pin is the cable to it,** and joins that pin. **One carrying a pin of a part that's on the board** (a test point, or a header for the ESP's own I2C pins) joins nothing (2026-11-22): it stands in on that pin's net as `TP_3V3.1`, so copper has to reach its hole, and until it does the connection is missing. Before, it counted as a wire to the pin, which could hide a gap in the copper and sent path tracing through the test point.
- **A connector's housing** (2026-11-24) comes from its type, not from the connector or Shelf-help: `CONNECTOR_OUTLINE` in `layouts/board.py` gives each type's reach past the end pins and its depth behind and in front of the pin row (the pins are seldom in the middle), measured on the board's holes so a JST-XH's 2.5 mm pins count as 2.54. Front faces down the board at rotation 0, turned clockwise with it: a JST-XH's latch wall, a screw terminal's wire entry, which also keeps room clear in front for the wires. Housings may touch but not overlap, so two JST-XH in a row need a free hole between them, and parallel ones facing the same way two free rows. The types stay fixed in code until a board needs another; then they become a `ConnectorType` table with an outline and a Shelf-help item, edited on a Connectors tab of the Parts page. Shelf-help only says which ones are in stock.
- **A connector's `color`** (nullable, a wire colour) only tells neighbouring connectors apart on the board (2026-11-22).
- **Positions are 1-based** and read as the board's labels: strip 3, hole 14 is C14.
- **A layout's `pitch_mm` sets its grid:** footprints (in mm) land on holes that far apart, within 0.1 mm. A breadboard pattern is always 2.54.
- **Board types** (step 21 added perfboard): a stripboard's copper runs along each strip and can be cut; a breadboard pattern has fixed rails and columns of five, 14 rows at 2.54 mm; a perfboard has a pad per hole and nothing joined: its **traces** join every pad from end to end (solder bridges between neighbouring pads, tinned wire along longer runs), and its jumpers, top or bottom, join only their ends. On a stripboard or breadboard pattern a bare bottom link still joins every strip it lies across. Only a stripboard can be cut; only a perfboard has traces (step 22, 2026-11-21: its straight bare bottom links and solder bridges became traces, and older revisions convert the same way when restored). New layouts default to 24 × 37, 14 × 62 and 24 × 30.
- **Resizing** (step 27, 2026-12-19): `strips` and `holes` can change after creation. A1 stays put: strips are added or removed at the bottom and holes at the right, and nothing moves, so the same hole keeps its label. A shrink is refused if anything on the board now would end up off it (a placed part's pin, a cut, or the hole after a between cut, either end of a jumper or trace, a connector's pin), naming each and the smallest size that fits; anything already off the edge is left to the off-edge check. A breadboard pattern keeps its 14 rows. The size is in a layout revision (older snapshots without it keep the current size), so restoring and the board's undo bring it back.
- **Double-sided perfboard** (step 28, 2026-12-19): copper on both sides, **plated through**: one pad per hole, joined top to bottom. So a trace joins the same pads whichever side it's on, nets and board connectivity don't change, and a top and a bottom trace through one pad are joined (the top can't be used to cross another net). The side only matters physically: a top trace can't run under a soldered part's body (its own pin holes are fine), a connector's housing, or a socketed part's pin holes, which its header covers (`top_trace_blocked`); the build sheet lays top traces first, before the parts, and the copper-side print shows only bottom traces. Only a perfboard can be double-sided; a top trace on a single-sided one is refused, and so is making a board single-sided while it has top traces. `double_sided` and each trace's side are in a layout revision; restoring onto a single-sided board puts top traces on the bottom. An unplated double-sided board (each side its own copper, a pin joining only the side it's soldered on) would need two pads per hole and isn't modelled.
- **A layout's `shelf_item_id` is the board it's built on:** a Shelf-help item, tagged `protoboard` there, as on parts never checked here. There's no board library; each board size the user owns is its own Shelf-help item, which holds its stock. The size, type and pitch stay on the layout. It's not part of a layout revision, like the name and notes (the size is).
- **A placement with no `LayoutPart` isn't placed yet.** Removing a placement from the design removes it from its layouts, and deleting a design deletes its layouts.

