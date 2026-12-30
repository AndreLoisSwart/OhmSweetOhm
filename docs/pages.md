# Pages and components

## Navigation

- **Desktop:** a sidebar with Designs, Parts and Settings. A button beside the name collapses it to its icons (the app's mark and each item's, named in a tooltip) and back; remembered in the browser (2026-11-24).
- **Mobile:** a bottom bar with Designs, Parts and Settings.
- **Inside the HA app:** it runs as an Ingress panel, like Shelf-help, and must work inside the companion app's frame.

**Building is desktop- and tablet-first.** On a phone, designs open read-only: you can pan, zoom, tap a part or wire to see its details, and see check results. Wiring on a phone screen isn't worth the effort in phase 1.

## Pages

| Route | Page | Contents |
|---|---|---|
| `/` | Designs | List of designs, most recently changed first: name, part count, check summary (error/warning counts), Shelf-help project link marker. New design button. Filter by tag, and an **Archived** toggle that lists only archived designs |
| `/designs/:id` | Design | The canvas (below), with the name editable in the header |
| `/designs/:id/print` | Wiring build sheet | The design's overview and pin map, then a block per build step, for A4, outside the app's frame (step 26; see Design page) |
| `/designs/:id/layouts/:layoutId` | Board layout | The design's parts on a protoboard (step 16; see Layout page below) |
| `/designs/:id/layouts/:layoutId/print` | Build sheet | Two A4 pages to print (copper side, then component side), outside the app's frame (step 19; see Layout page below) |
| `/parts` | Parts | The library: search, filter by kind and tag, an "Unverified" filter. Rows show name, kind, logic voltage, pin count and the unverified badge. **New part** opens a dialog (name, kind, logic voltage) and goes to the new part's page, as Shelf-help's New item does. **Starter parts** lists the 21 starter modules, ticks the ones already in the library, and adds the rest (unverified), then shows the Unverified filter |
| `/parts/:id` | Part | Fields (kind, voltages, I2C addresses, datasheet, Shelf-help item id, Wokwi type; for boards also platform and PlatformIO board), libraries (under the description: each spec, for all boards or one platform, added and removed in place), the pin editor (each pin's roles, flags, tie, code name and Wokwi name behind its details button), the footprint editor (step 14: holes and outline in mm, Generate from sides, a preview on a 2.54 mm grid), notes (markdown), attachments (datasheets, pinout images), "Used in" designs, and "Mark verified" |
| `/settings` | Settings | **Appearance:** the theme, each shown as a small designer in its own colours (this browser only). **Updates** (standalone only): the version, and the switch for the daily look for a newer release. AI assistant (MCP): pick a client to get its command or config (`settings/mcp-clients.ts`). In the add-on, also the token (hidden until shown; copy; make a new one) and the add-on's address and host port; standalone needs neither. Tag management |

## Design page

The design page has four areas around the canvas:

```
┌──────────┬──────────────────────────────┬────────────┐
│ Library  │                              │ Inspector  │
│ search   │          Canvas              │ (selected  │
│ ───────  │                              │  part/wire)│
│ ESP32 …  │  ┌─────┐       ┌──────┐      │            │
│ BME280   │  │ esp │───────│ bme  │      │            │
│ SSD1306  │  └─────┘       └──────┘      │            │
│ …        │                              │            │
├──────────┴──────────────────────────────┴────────────┤
│ Checks: 1 error, 2 warnings                     ▲     │
└───────────────────────────────────────────────────────┘
```

- **Library panel:** search the parts and drag one onto the canvas. It is placed with an automatic `ref` (`bme`, then `bme2`), which can be renamed.
- **Canvas** (React Flow):
  - **Parts:** each placed part is a card showing its `ref`, part name and pin headers on the sides given by the pin data, in header order. The part's kind colours its top edge and header (the same colour as its dot in the library and its box on the minimap). Its name wraps to two lines, so a long name doesn't make a wide card. Pins are coloured by kind (power, ground, I2C, SPI…), labelled with their name, and show a small mark for flags (input-only, strapping, flash).
  - **Wiring:** drag from one pin to another to make a wire. It gets the default colour for its pin kinds, which you can change in the Inspector. A pin always starts a new wire, even one that already has wires.
  - **Moving a wire's end** (`canvas/grab.ts`): the stretch of a wire next to each pin (30 px, starting 8 px out so the pin stays free) is a grab zone. Hovering it lights it and shows a grab cursor; dragging it moves that end to the pin it's dropped on (within 16 px), keeping the wire's id, colour and label, as one undo step. Dropped on empty canvas, back on its own pin, on its other end's pin, or onto a pair already wired, it snaps back; Esc cancels. Pressing without dragging selects the wire, so a wire can be selected and deleted from next to its pin. Where wires share a pin they run together at first: each wire's zone starts where it leaves the others, so you pick a wire by its branch. If they only part more than 40 px out, the latest of them gets the zone by the pin and the others are grabbed at their other end. A zone never passes the wire's middle.
  - **Highlighting:** hovering a pin highlights its whole net. While dragging a wire, pins that would trigger an error check are dimmed.
  - **Editing:** select and press Delete to remove a part or wire. Undo/redo (Ctrl+Z / Ctrl+Shift+Z) covers the editing session.
  - **Moving around:** pan, zoom, snap to grid and fit to view. Parts can be rotated in 90° steps.
- **Inspector:**
  - **A selected part:** its ref (editable), the part name (opening the part), its note, its pins with the net each is on, and the Shelf-help item id if set.
  - **A selected wire:** its two ends, colour and label.
  - **Nothing selected:** the design's description and Shelf-help project id.
- **Checks bar:** collapsed to a summary line. When opened, it lists results; clicking one selects and highlights the pins and net involved. It reruns after every change.
- **History:** in the header's ⋯ menu. Revisions with author (you or "AI assistant"), time and summary, and Restore on each.
- **Changes from Claude while the page is open:** the page refetches the design every few seconds while visible and shows "An AI assistant changed this design" with a link to History.

**As built in steps 4 to 7:**
- **Saving:** every change is sent straight away and the server answers with the whole design (placements, wires as `ref.PIN`, the parts used, computed nets); the canvas redraws from that answer. React Flow keeps only what is in flight: positions while dragging and the selection. A refused change shows a toast and the canvas stays as the server has it.
- **Library:** on a desktop, a column on the left; drag a part onto the canvas to place it where it's dropped. On a tablet, a **Parts** button opens it over the canvas, and **+** on a part adds it near the middle of the view, beside (not on top of) the parts already there.
- **Shared frame** (2026-12-29, `designs/designer-frame.tsx`): the schematic and the board layouts use the same top bar, side panels and canvas panel, drawn as rounded panels with a gap between them (edge to edge on a phone).
  - **Top bar:** back, the view switcher at a fixed width, then the design's name; on the right the tools in groups, ending in Trace through and Build order, Undo and Redo, and ⋯. What both views have is at the same place in both, so changing view moves nothing.
  - **Side panels:** a button at the canvas's top left hides and shows the library (or tray), and one at its top right the Inspector. Drag a panel's inner edge (or focus it and use the arrow keys) to resize it: 200–440 px on the left, 240–560 px on the right, and never more than 28% and 38% of the row, so the canvas keeps some room. What's open and how wide is remembered in the browser, for the schematic and the layouts separately.
  - **Text wraps** to the panel's width: nothing in a panel is cut off or scrolls sideways. A pin's row has its name and net, with "feeds …" or "from …" on the line below.
- **Inspector:** on a desktop, a column on the right. Below desktop width it is a sheet over the bottom of the canvas that opens when a part or wire is selected or a pin is tapped (and from the ⓘ button for the design itself). A part shows its ref (editable), part, Rotate and Remove, a note and its pins with the net each is on. A wire shows its two ends, colour swatches, a label and Remove wire. Nothing selected: description, tags, Shelf-help project id, firmware repo (step 13: a path or URL, with a link for a URL), the nets, files, **Archive design** (or Unarchive, with a note that it's hidden from the list) and Delete design.
- **Quick look** (2026-12-29, `parts/quick-look.tsx`), on the schematic and the board: the eye beside a part's name in the Inspector, or **Space** with a part selected, opens the part's settings in a window over the page. It has the part page's own sections on tabs (Details, Pins, Footprint, Notes and files), so both edit the same way.
  - It changes the library's part, and says so at the top, naming the other designs that use it. The design's undo doesn't cover it. Fields save themselves; pins and footprint have their Save button, a dot on the tab while unsaved, and closing with unsaved changes asks first.
  - Esc in a field reverts the field; Esc again closes the window. The canvas's own keys are off while it's open.
  - **Part page** in its corner opens the full page (which also has Used in, Copy and Delete).
- **The app sidebar** is hidden on the design page below desktop width, to give the canvas the room; the header's back arrow goes to Designs.
- **Trace through** (toolbar toggle, remembered per browser): a highlighted net carries on through series parts (data-model.md) to the nets beyond, the whole chain (`canvas/trace.ts`). The net itself stays at full strength; the nets beyond get a fainter pin highlight and dashed wire halo, and each series part passed through a soft ring. The trace stops on reaching a supply or ground net (any ground, power out or power in pin), which only gets a "→ GND" tag on the series part's pin rather than lighting the whole rail, and at any part that isn't series. The Inspector lists the pinned net's path, one hop per line ("→ through r_top → esp.GPIO1 (…)"). Display only: nets and checks are unchanged.
- **Highlighting:** hovering a pin or wire highlights its net on the canvas; tapping a pin pins the highlight and shows the net in the Inspector. The Inspector shows only pinned nets, never hovered ones: content appearing on hover moved the Remove button out from under the pointer mid-click.
- **Editing keys:** Delete or Backspace removes the selection (through the server); R turns the selected parts a quarter turn about their centre.
- **Unverified parts** are drawn with a dashed edge.
- **Phone and tablet polish** (step 9): on a phone the design fits no smaller than 0.75×, so labels stay readable, and you pan to the rest. Below desktop width the details sheet and the checks list take turns at the bottom of the screen: opening the checks closes the sheet, and picking a result closes the list to show its pins highlighted (and the net in the sheet). On a desktop both stay open side by side.
- **Error messages** (step 9): validation errors name the field and say what's allowed in plain words ("Pin names can't have spaces or dots", "A ref starts with a letter…") instead of the API's patterns; the API's own rule messages pass through as they are.
- **Undo and redo** (step 6): Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y (Cmd on a Mac), or the arrows in the header, which tablets need. They cover changes to placements and wires while the page is open, up to 50 steps; moving, rotating or deleting a selection is one step. Each step records the design as it was and undo sends it back as a layout, so undo is as reliable as any other save. Name, description and tags aren't part of undo.
- **History** (step 6): in the header's ⋯ menu. Newest first, each with who (you or "AI assistant"), when, the summary of the change that followed, its part and wire counts, and Restore. Restoring closes the dialog; it can be undone with Ctrl+Z or from History.
- **Changes from elsewhere** (step 7): the design is refetched every 5 seconds while the page is visible (paused in the background). A version this page didn't save shows a notice, "An AI assistant changed this design" when the newest revision is Claude's, else "changed elsewhere", with a link to History; the undo steps are dropped, since they were recorded against the old design.
- **Simulate in Wokwi** (2026-11-08): in the header's ⋯ menu, under PlatformIO project. `diagram.json` and `wokwi.toml` as tabs in the same dialog, with the parts left out (no Wokwi type) listed above the file. See future-enhancements.md, Simulation through Wokwi.
- **Suggest wiring** (2026-11-08): in a part's Inspector, when it has unwired pins and the design has a board. A dialog lists a wire for each pin it can place, with the reason and any warning (a 5 V signal into a 3.3 V pin), all ticked; pins it leaves alone are listed with why. Add N wires adds the ticked ones as one undo step. Rules in `backend/app/modules/designs/suggest.py`; see future-enhancements.md, Pin assignment helper.
- **PlatformIO project** (step 12): in the header's ⋯ menu, under Bring-up sketch. The design's `platformio.ini`, in the same dialog as the bring-up sketch.
- **Bring-up sketch** (step 11): in the header's ⋯ menu, under Pin map. `bringup.ino` and `pins.h` as two tabs, each with Copy and Download, and the same board picker.
- **Pin map** (step 10): in the header's ⋯ menu. The design's `pins.h` (Arduino) or `pins.py` (MicroPython), with a board picker when the design has more than one, Copy and Download. It's fetched fresh each time it opens. A design with no board, or MicroPython for a board with named pins (the Uno's `A0`), shows the reason instead.
- **Focus** (2026-11-08): select parts (click, Ctrl/Cmd-click or drag a box) and press **F** or the **Focus on …** pill at the top of the canvas. The focused parts and the wires between them stay as they are; parts wired to them, and those wires, are greyed; everything else fades right back (faded wires can't be clicked). While focusing, Ctrl/Cmd-click adds a part or takes it out. Esc, F again, the pill's Exit or a click on the empty canvas ends it. Nothing moves or re-routes, and it's a view only: nothing is saved. Logic in `canvas/focus.ts`.
- **Build order** (2026-11-16; rules in data-model.md): a part with a build step shows its number in a small chip in the card's corner, and the Inspector has a **Build step** field (blank: not ordered).
  - **Stepping:** the header's **Build order** button, or **B**, opens a bar at the top of the canvas: ⏮ *Step 3 · 2 of 5* ⏭ with the step's refs. ← and → (or the round skip buttons) move between steps. The label and refs have fixed widths, so the bar keeps its width and the skip buttons stay under the cursor from step to step (at either end they fade rather than vanish). The bar fits the canvas (a container query): on a narrow one the refs go first, then button labels, then the step label shortens to *Step 3*, and below about 380 px it wraps into two rows with the skip buttons on top; Esc, B or Exit closes it. The current step's parts and the wires they bring are drawn as they are; earlier steps are greyed. Later steps are **hidden**, and the wires are routed as if they weren't there, so a busy design stays readable; the bar's **Ghost later steps** switch fades them back in instead (remembered in this browser). Editing still works on what's shown. Opening it ends any focus, and F does nothing while it's open.
  - **Numbering:** the bar's **Number parts** shows every part and lets you click them in build order: each click starts the next step, Shift-click adds the part to the step just made. **Suggest** sets the suggested order, **Clear** takes every part out of the order, **Done** goes back to stepping. Each change is saved, and is one undo step.
  - With no part ordered yet, the bar says so and offers Number parts and Suggest.
  - Logic in `canvas/build-order.ts`; the state is `use-build-order.ts` and the bar `build-order-bar.tsx`.
- **Keep close** (2026-12-29, rules in data-model.md; `canvas/near.ts`): for a capacitor that must sit by a supply pin.
  - **Prompt:** when a wire you add makes a capacitor's two pins go to the same part, a small bar at the top of the canvas asks "Keep c1 close to esp.5V?", with **Keep close** and **Not now**. It asks once; the Inspector goes on offering it.
  - **Inspector:** any part's **Keep close to** picks a pin (the ones it's wired to first) and how many holes away at most.
  - **On the canvas:** a dotted tether runs from the part to a ring on the pin. Dragging the other part takes it along, saved in one request (`PUT /positions`) as one undo step, and Arrange puts it beside that part, on that pin's side.
- **Arrange** (step 25, 2026-12-01): the header's Arrange button lays the parts out round the board, as one undo step (one `PUT /layout`). With two or more parts selected it arranges only those, round their own anchor, keeping clear of the rest. Rules (`canvas/arrange.ts`, pure and tested):
  - The **anchor** (the board with the most signal wires; else the busiest part) stays where it is, as it is.
  - **Supply and ground wires don't shape the layout**; only signal wires do (unless a design has nothing else).
  - A part wired to the anchor goes on the **side** where most of its wires land on it, **turned** so its wired pins face the anchor (a tie keeps its rotation), and parts on a side are ordered by the anchor pins they use.
  - **Spacing** (2026-12-01): every card keeps a clearance on all sides, 80 px for parts and 160 px for boards (room for their wires to fan out); between two cards the larger counts (`SPACING`).
  - **A crowded side wraps round the corners** (2026-12-01): a side of the anchor whose parts don't fit within its length plus its clearance at each end passes its outermost parts (the one sticking out furthest first) onto the neighbouring side (left and right wrap onto top and bottom, and the other way), turned to face the anchor from there and kept in order round the corner, so their wires don't cross. Never onto the opposite side; if the neighbouring sides fill too, they simply grow.
  - A part wired only to other parts goes **beyond the part it hangs off** (the neighbour one step nearer the anchor it shares most wires with).
  - A part with **only supply and ground wires** (a decoupling capacitor) hangs off a **host**: a part in the same build step first, then the one it's wired to most, then the one sharing most of its nets.
  - Groups not joined to the anchor's are laid out on their own and set to its right; parts with nothing to hang off go in **rows below**. Build step breaks ties throughout. Everything lands on the grid.
- **Print build sheet** (step 26, 2026-12-01; ⋯ menu, `/designs/:id/print`): a wiring sheet for A4, in fixed print colours (never the dark theme), drawn as SVG and scaled to fit (`print/`).
  - **Overview:** the whole design at its saved positions, the parts list in build order (unverified pinouts marked), and a **pin map** per board: each wired pin, its code name, net and where it goes.
  - **A block per build step** (or one "All parts" block with no build order; parts with no step last): its parts, its **wires to tick off** (a wire belongs to the later of its parts' steps, as when stepping; this step's end first, "(step 1)" for the other end's step), and a **diagram**, laid out by Arrange on the step's own wires, supply and ground included (2026-12-04: they're the step's real wires, so a chain like USB → charger → switch → fuse hangs together instead of trailing off the board in one row), with the usual clearances plus room for stub labels only on the card sides that carry stubs (and for the wire's own label when the pin also has a drawn wire). It shows the step's parts and, as **context** (2026-12-01), the earlier parts its signal wires reach, labelled "(built)" and brought in by a wire rather than by their step (step 3's accelerometer brings the ESP32, not the rest of step 1). Context parts are greyed, except boards (the step's wires land on them). **Every wire of the step between two parts shown is drawn, supply and ground included** (a capacitor's wires to its display and the board). A wire whose far end isn't shown is a short **stub** on the step's own part: for supply and ground it's labelled with the net and where it goes, as a port's label is (rounded, bold); a signal wire's is labelled with the far pin and its step (none, while every part a signal wire reaches is brought in). **A supply or ground net drawn in the step that also reaches parts not shown gets a port** (2026-12-04), so the step doesn't look like a closed loop: a short branch tees off one of the net's drawn wires (a junction dot), is cut (two slashes), and its label says where the net goes: what feeds it first if that's elsewhere (`POS ← charger (step 4)`, then `also amp, radar (steps 7, 9)` below), else what it reaches (`GND → accel, knob, mic +4 (steps 3–5, 7–9)`); three parts are named, runs of three or more steps joined. The branch goes where it keeps off cards and other labels and crosses fewest wires, preferring the middle of a wire's stretch. A net that already has a stub in the step gets no port; its stub carries that label. Supply and ground wires alone don't bring a part in, so a regulator from step 1 doesn't appear in every step. The context parts' own earlier wires aren't drawn.
  - Logic in `print/sheet.ts` (tested); the drawing is `print/schematic-diagram.tsx`.
- **Who supplies what:** a highlighted rail is described in the Inspector by its supply and loads ("3V3 (3.3 V) — Supplied by esp.3V3 · feeds bme.VIN, oled.VCC"; a rail with loads and no supply says so). In a part's pin list, power pins add "feeds …" or "from …".
- **Checks bar** (step 5): under the canvas, a line with the error, warning and note counts (or "No problems found"); it opens into the results, errors first. Selecting one highlights the pins it's about and the rest of their net, and shows the net in the Inspector. The designs list shows each design's counts.
- **Tried on a real tablet (2026-11-07):** placing parts, wiring, removing wires, pan and zoom all work.

**Wire routing** (`features/designs/canvas/routing.ts`)
- Each wire leaves its pin straight out for 20 px, then an A* search on the 10 px grid finds the cheapest square path to the other pin: a step costs 1, a turn 4, running on another wire's track 8 and on the track next to it 3, crossing one 1. Cards plus a 20 px margin are walls, and so is every other pin's stub end, so no wire seems to touch a pin it passes.
- Wires are routed from the saved positions on every change, smallest group first (see trees below). Two cards and four wires took about 4 ms in the browser. A card being dragged isn't saved yet, so its wires to parts that stay put fall back to plain square paths until it's dropped. A wire whose two ends move together (two pins of one part, or parts kept close) keeps its route and goes along, and a junction dot stays only where wires still branch (`liveJunctions`, 2026-12-29). Before, a wire between facing pins of one part went straight behind the card, leaving its dot floating.
- **Tight gaps** (2026-12-29): a pin hemmed in by a card close by had no route, so its wire ran under the cards as a plain path. With no clear way, the search now goes again allowing steps close by a card or over another pin's stub, at a high cost, but never through a card.
- Routes aren't stored: they follow from positions, so adding a wire can re-route others. Bend points chosen by hand (Wokwi stores them) remain a phase 2 idea.
- Fit-to-view counts cards, not the wires looping round them, so it pads by 20%.
- **Wires on the same net share tracks** (2026-11-08): a step along a track the wire's own net already uses costs half a fresh one, and the net's own wires don't count as parallel, neighbouring or crossing traffic. So a rail's wires gather into one trunk instead of running side by side. Where three or more ways of one net meet, a **junction dot** is drawn in the net's colour (its first wire's), as on a schematic. Each wire is still its own record, selected, recoloured and removed on its own.
- **Wires that share pins are routed as a tree** (2026-11-12): the group's shortest wire first, pin to pin, then each further pin (nearest first) to the nearest point of what's drawn, so a branch meets the trunk in a T instead of running beside it to the far pin. Each wire is drawn as its path through the tree between its own two pins, so selecting one still shows its whole run. Groups are joined by wires, not by nets: pins joined only inside a part (a board's GND and GND2) are separate trees, which may still share tracks. On Desktop Pet V2 this took same-net wires running side by side from 170 px to none, at about the same total length.
- **Wire labels are placed together after routing** (2026-11-12, `canvas/labels.ts`): each on its own wire, at the middle of the stretch it doesn't share with other wires, slid along the wire to keep clear of other labels and cards, and of other wires and bends (2026-12-29), and at least 24 px from either pin. Wires with the fewest clear places are placed first. A label with no clear place at all (it would cover another wire, a bend, a card or a label) is hidden, and shows on top of everything while its wire is hovered or selected (tapped, on a phone); hidden labels take no room from the others. Sizes are estimated (10 px monospace: 6 px a character, plus 10 px; 17 px tall). On Desktop Pet V2 this took overlapping labels from 2 pairs to none, and labels on cards from 2 to none; keeping off wires took labels that hide nothing from 12 of 47 to 35 of 48. While a card is dragged, the labels of wires that lose their route fall back to the plain path's middle.
- **A wire is drawn exactly on its route,** pin centre to pin centre. React Flow's measured handle positions only tell whether the route is stale (a card mid-drag); joining the route to them drew slanted end stretches whenever a measurement came out a few pixels off (seen on a busy design after moving a card, 2026-11-08). Cards ask React Flow to re-measure their pins only when the pins' names, sides, order or the rotation change, not on every answer from the server.

## Layout page (step 16)

A board layout of a design, from the view switcher in the design header: `Schematic | Stripboard v1 ▾ | New layout…`.

**The view switcher:**
- Each layout shows its state ("2 to join · 1 error", "Matches the design", "Empty").
- On the schematic, an amber dot marks that some layout needs attention.
- New layout asks for the board (stripboard, breadboard pattern or perfboard), its size (strips × holes, blank for the usual 24 × 37, 14 × 62 or 24 × 30; a breadboard pattern always has 14 rows), the hole spacing of a stripboard or perfboard (2.54 mm standard, 2.0, 1.27, or another 1–10 mm, with a note that 2.54 mm modules won't fit a finer board), for a perfboard **Copper on both sides** (plated through, step 28), a name and, optionally, the Shelf-help item of the board it's built on, then opens it.

**The page uses the design page's frame** (Shared frame, above)**:**
- left: the parts tray;
- centre: the board;
- right: the Inspector;
- bottom: the layout checks bar.

Below 1280 px wide (the board needs the room) the tray and Inspector become overlays, as on tablets. A phone gets a read-only view.

**The board** (`features/layouts/board/`) is drawn as SVG with its own pan and zoom, not React Flow, which is built for nodes and edges rather than a grid of holes:
- **Labels:** strips lettered down the side, holes numbered along the top.
- **Copper:** tinted by the net it carries (ground dark, supplies red, other nets from a palette). Copper that joins pins the design keeps apart, unwired pins included, is hatched red. On the component side the copper is faint; turned over (the button, or F) it's solid and mirrored left to right, with labels staying on their holes.
- **Cuts:** a ring at a hole, or a bar between holes.
- **The board itself** is in the theme's board colour (dark brown, solder mask green, blue or black) with its cut edge below; a perfboard's pads are round.
- **Bottom links:** grey, or their colour if insulated.
- **Jumpers and bottom links** (2026-12-29, `board/jumper-line.ts`) show where they join: a solder dot at each hole they join, and a gap round any pin, other jumper's end or soldered trace they only pass (not a trace they are soldered to) (a row of connector pins too close to break between is crossed by a thin dotted line). A bare bottom link on a stripboard or breadboard pattern joins every hole along it, so it has a dot at each. Their light edge keeps black ones readable. In a traced path the halo carries on through the gaps. The printed drawings still have plain lines.
- **Traces** (perfboard): wide copper bands from pad to pad, tinted by net like the pads and hatched red when they short; solid on the side they're on (turned over for bottom traces), faint from the other. A double-sided board's top traces have a dashed centre line.
- **Parts:**
  - each pin a dot in its net's colour (a tooltip gives the pin, hole and net);
  - the outline dashed when socketed, solid when soldered;
  - grey leads from the body to any pin outside it (a resistor's bent legs), faint on the copper side; not copper, so never in a net's colour;
  - the ref in the corner.
- **Connectors and top jumpers:** drawn over the parts. A connector shows its housing, with a thick line on the side it faces, and a screw terminal a dashed box for the room its wires need; one with a colour has its housing outlined in it.
  - **Pins** are filled in their net's colour, like part pins (grey when not wired, blank when carrying nothing), and numbered as in the Inspector. Pin 1 is square, the others round.
  - **Pin names** (`board/connector-labels.ts`) show beside the selected or hovered connector: the pin alone (`GPIO21`) when the whole connector goes to one part, else with its part (`esp.GPIO21`). They sit in front of the housing, or behind it when the board's edge leaves no room, and are turned when the pins run along a strip. The header's tag button keeps them on for every connector (remembered in this browser).
  - **Inspector and board together:** pointing at a row in a connector's pin list rings that pin on the board; clicking its number, or its picker, keeps it ringed. Clicking a pin on the board marks its row.
- **The ratsnest:** dashed lines in the net's colour, from the API's `links`.
- **Keep close** (`board/near.ts`): while a part with a link is dragged, about to be put down or selected, a dashed ring shows how far from the pin it may be, with the distance now ("c1 → esp.5V: 3.2 of 5 holes"); amber when outside. Dragging the part with the pin shows the rings round its pins. The checks bar warns while a part is too far.
- **Build order** (step 29): the header's **Build order** button, or **B**, opens a bar over the bottom of the board: ⏮ *4/12 Traces: GND* ⏭, a menu to jump to any step, what the step brings (refs, or "22 traces"), ← and → (or the skip buttons) to move, the **Ghost later steps** switch (shared with the schematic and remembered in this browser), and Exit (or Esc, or B). Above it, a line says what to do. The order is the board's own, for soldering and then plugging in (data-model.md); there's nothing to number.
  - Everything soldered so far shows as it is in **Check the copper**; a module, or an off-board part's connector, lights up again in the step that plugs it in.
  - The current step's parts, jumpers, traces and connectors are drawn as they are; earlier steps are greyed; later ones are hidden, or ghosted with the switch. Cuts and copper are always drawn.
  - The copper's tints and shorts are worked out from what's on the board by that step (in the browser, from the same joins as path tracing), so a short shows from the step that makes it. A module joins its own grounds only once it's plugged in. The ratsnest shows only links between parts that are in.
  - Path tracing goes through what's shown: with later steps hidden, not through them.
- **Path tracing** (step 23): with Select, **Shift-click** (or Cmd/Ctrl-click) a pin or hole, then another; another Shift-click replaces the second end, Shift-clicking the first again, Esc, a click on the empty board or the grey around it, picking a check or another tool stops it. On a tablet, **Trace from here** beside a pin in the part's Inspector starts it (closing the Inspector below 1280 px), and the next tap picks the other end.
  - **Joined:** everything else dims; the path's copper (only the stretch between where it enters and leaves a run), traces, jumpers and pins keep their own colours over one amber halo, with a moving dashed line along it. A top jumper seen from the copper side is dashed. Pins joined inside a part (its two grounds) show as a dashed arc. Ends are ringed A and B.
  - **Joined across two design nets:** the same, with a red halo: where the short runs.
  - **Through series parts** (the toolbar's trace through toggle, shared with the schematic's): when copper alone doesn't join the ends, the route may cross series parts (a resistor, data-model.md), each crossing a fainter dashed arc between its legs with the part's ref. The chip adds "through r_top". Copper always comes first, so a real short still shows red; a stretch between crossings that joins two design nets is still a short; and two ends the design joins stay "Not connected yet", never bridged by a resistor.
  - **Not joined:** each end's copper is tinted (A blue, B green), with a dashed line between them when the design joins them.
  - A chip under the toolbar says what was found: "a.A (A2) → b.A (D2) · 2 strips, 1 jumper", "Short: SDA and GND meet through 1 strip, 1 trace", or "Not connected yet (net SDA)". Its × stops tracing.
  - The route is found in the browser (`board/path.ts`, fewest hops) from what the API says joins what: copper runs (`segments`), each jumper's and trace's `touches`, and `joins` (pins joined inside parts). The server stays the judge of connectivity.

The board stays fitted to its space until you pan (drag empty board) or zoom (wheel); the fit button fits it again.

**Placing and moving:**
- Drag a part from the tray onto the board, or press Place and click the hole for its first pin (the way to do it on touch). The pins show where it will land while pointing, and R turns it before it's put down.
- Drag a part on the board to move it by whole holes.
- R turns the selected part a quarter clockwise.
- Delete or Backspace sets it back to not placed.
- Esc clears the selection.
- Ctrl+Z and Ctrl+Shift+Z (or Ctrl+Y) undo and redo, as on the design page. Every change is saved straight away and undone through the layout snapshot (`PUT /layouts/{id}/snapshot`).

**Tools** (step 17), in a toolbar over the board:

| Tool | Key | What it does |
|---|---|---|
| Select | V | Click a part, jumper or connector to select it; drag parts and connectors to move them by whole holes. A selected jumper shows a handle on each end: drag one to move just that end; grabbing any jumper or trace close to an end does the same, selected or not. Drag a jumper by its middle to move the whole of it, and press R while dragging to turn it a quarter clockwise about the hole you grabbed. Each move is one undo step, refused like a new jumper (e.g. a top jumper's end on a pin) |
| Cut | C | Click a hole to cut the strip there, or near the gap between two holes to cut between them; click a cut to remove it. A dashed ring or bar shows where it would cut. Cutting a hole with a leg, connector pin or jumper end in it is refused, with the reason. Stripboard only |
| Jumper | J | Click one end, then the other; a line follows the pointer. It goes on the side you're looking at: component side for a top jumper, copper side (turned over) for a bottom link. A top jumper's end in a taken hole is refused. Esc drops the first end. New jumpers aren't selected, so on a tablet the Inspector doesn't cover the board between jumpers |
| Trace | T | Perfboard only; on a double-sided board it goes on the side being looked at (component side: top). Click where it starts, then along the row or column: the run snaps to whichever the pointer is further along and is laid, and the next run starts from its end, so a bent path is click, click, click. Click the same spot again, or press Esc, to finish. Each run is one undo step. Select picks a trace; drag an end (it stays on the other end's row or column) or its middle, R turns it, Delete removes it |
| Connector | K | Pick the type (female or male header, JST-XH, 5.08 mm screw terminal; a type whose pins don't fit the board's hole spacing is marked and can't be put down) and pin count in the toolbar, then click where pin 1 goes; ghost pins show where it lands, pin 1 darker, inside its housing with the side it faces (and a screw terminal's room for wires), from `GET /api/connector-types`. R (or the toolbar's rotate button) turns it before it's put down. The new connector is selected, to assign its pins |

- **Keys:** R turns the selected part or connector, or the selected jumper a quarter clockwise about its middle hole (also **Rotate** in its Inspector, for tablets). Delete removes the selected jumper or connector, or unplaces a part. B opens or closes the build order, and ← → step through it. Esc steps back: it stops path tracing, closes the build order, drops a jumper's first end, then goes back to Select, then clears the selection. Each tool shows a one-line hint under the toolbar.
- **The middle button** pans with any tool; the left button pans the empty board with Select.

**The parts tray:**
- **Not placed yet:** each part has Place and Off board. A part without a footprint has **add one** instead, which opens quick look on its footprint, or can be kept off the board.
- **On the board:** each part with its first pin's hole.
- **Off the board:** each part with the pins that still need a connector, in the part's own pin order, and **Add a N-pin connector**. That opens the connector tool with those pins assigned in that order (a straight cable), ready to click where pin 1 goes.

**The Inspector:**
- **A selected part:** its first pin's hole and rotation, Rotate, Off board, Unplace, **Cut between rows** (stripboard), Socketed / Soldered, its pins (hole and net, with **Trace from here**), and Show in schematic.
- **A selected jumper:** its ends and length, component or copper side, insulated (bottom links), colour, and Remove.
- **A selected trace:** its ends, pads (a solder bridge or tinned wire), its side on a double-sided board, the nets it carries (or that it shorts), Rotate, **To top / To bottom** (double-sided) and Remove.
- **A selected connector:** its type, pin count and pin 1's hole; Rotate and Remove; a picker per pin for what it carries (the off-board parts' pins, or nothing); Add a pin and Remove the last pin; its colour (or none).
- **Nothing selected:** the layout's name (editable), board and size with **Resize…** (step 27: strips × holes, A1 fixed, growing and shrinking at the bottom and right; a breadboard pattern only in length; a refused shrink stays open with the reason as a toast; undoable), its Shelf-help item id (editable, blank clears it), hole spacing (editable on a stripboard or perfboard; changing it re-reads every footprint, so parts may come off the grid), part counts, connections still to join, cuts, jumpers, traces (perfboard), **Copper** (perfboard: both sides, plated through, a checkbox), area used, notes, **Trim dead copper** (stripboard), **Archive layout** (or Unarchive) and Delete layout. Archived layouts leave the view switcher's list for an **Archived (n)** submenu, from which they still open.

**The checks bar:**
- It shows the counts and "N to join", "Nothing on the board yet", or "The board matches the design".
- Picking a result lights up its holes and pins on the board.

**Print build sheet** (⋯ menu, step 19; split into two pages 2026-11-24) opens a sheet laid out for A4 (10 mm margins), printed from the browser's own dialog at "Actual size". Every drawing is at true size, in mm, with strip letters, hole numbers and a triangle at A1, and sits with its list beside it (below it when the board is too wide):
- **Page 1, copper side** (mirrored: turned over, left and right swap), with a 50 mm scale bar to check the print with a ruler, a warning box while the layout has errors or missing connections, and the order of work (the board's build order, data-model.md, with the nets' traces on one line and the plugging in on another; traces are numbered in the order they're laid):
  1. **Cuts** (a perfboard's **traces**): solid strips, faint dashed part and connector outlines, bold cut marks with a white edge so a cut on a part's outline stands out from it, traces as grey bands tagged T1, T2…. The cut list (strip by strip, as seen from the copper side) or trace list is always there, saying "No cuts" when there are none. Cuts are numbered on the drawing when there are at most 24; beyond that the marks alone are clearer, and the list's positions find them.
  2. **Bottom links** (a perfboard's bottom jumpers), only when there are some: each in its colour (red on a supply rail, black on ground; bare wire dashed), numbered, with cuts faint and a ring at every joint to solder, and their list.
- **Page 2, component side:** part outlines (dashed when socketed), leads to the legs outside them, legs with pin 1 square, connectors with their housing, pin 1 filled and − on a ground pin, + on a supply pin, and top jumpers in their colour, numbered, with the top jumper list. Part and connector names sit beside their outline where they cover the least (other bodies, pins, jumpers, other names), with a white edge. Then the parts in the order they're soldered, off-board ones after them in the order they're plugged in (pin 1's hole, rotation, mount); connectors and their cables (straight or crossed); and what to have ready (board, socket headers by size, connectors, wire). Every list has tick boxes.
- **Cuts SVG** (Traces SVG), **Bottom jumpers SVG** and **Component side SVG** download each drawing.

**History** (⋯ menu) lists the layout's revisions with Restore. Changes made elsewhere (Claude, another tab) show a "An AI assistant changed this layout" notice with a link to History, and drop the undo steps, as on the design page.

**On the schematic:**
- A part that's on a layout gets a small board mark in its card's corner, with a tooltip naming the layout and hole.
- Its Inspector lists the layouts it's on, each with Show on board, which opens the layout with the part selected (`?select=`). Show in schematic does the reverse.

## Canvas spike findings

Build step 2 (2026-11-07): a throwaway page at `/spike` (`frontend/src/features/spike/`, not in the nav, no backend) with `@xyflow/react` 12, a hard-coded ESP32 DevKit V1 (30 pins) and a BME280. It is removed when the real canvas lands in step 4; its pure logic (`layout.ts`: card layout, rotation, nets, wire colours) and its CSS tokens are meant to be lifted.

**Recommended approach**
- **Cards lay out from the pin data alone.** `layoutCard(part, rotation)` gives the card's size and each handle's position. Cards and handles are absolutely positioned in px, so nothing depends on the browser's text measurement and the server can compute the same layout (for Claude's automatic positions, phase 2 export). The stored `Part.width/height` is dropped as a result (see `data-model.md`).
- **Card width** (2026-12-29): set by the pins, and at least 140 px (less for a short name). A name too long for two lines widens it to 200 px at most, then ends in an ellipsis; the tooltip has it whole. Two lines still fit the 40 px header, so no pin moved up or down.
- **Grid and pitch:** 10 px grid, 20 px pin pitch (two grid steps), 40 px header. Placements snap to the grid, and every handle and card edge lands on it at every rotation (tested), so straight wires between facing pins are truly straight.
- **Pin density:** 11 px monospace labels at 20 px pitch keep the 30-pin ESP32 readable at 1× (a 200 × 360 px card). Fit-to-view is capped at 1.25×. Marks only for input-only (I), strapping (S) and flash (F), as small amber letters after the name; kind, functions, voltage and all flags are in the pin's tooltip.
- **Handles:** one per pin, `type="source"` with `ConnectionMode.Loose`, since any pin can wire to any other. Handle id = pin (use the pin id in the real canvas, not the name, since pins can be renamed). Colour = pin kind group; a lit pin gets an accent ring.
- **Rotation is logical, not a CSS transform.** Rotating 90° clockwise moves each pin to the next side (left → top → right → bottom → left), reversing the order where the reading direction flips (left → top, right → bottom), and re-lays out the card with labels upright (vertical text on top and bottom sides). Rotation keeps the card's centre, snapped to the grid. After a rotation, `useUpdateNodeInternals(id)` must be called or wires keep pointing at the old handle positions. A CSS rotate of the card would turn the text and confuse React Flow's handle sides (the edge curve direction comes from the handle's `Position`). `Placement.rotation` stores degrees (0/90/180/270), like Wokwi's `rotate`.
- **Wires:** custom `WireEdge`: a 5 px outline path (`--wire-outline`: dark in light mode, light in dark mode) under the 3 px wire in its real colour, plus an accent halo when selected or in the highlighted net. Readable for black wires in dark mode and white in light mode. Square routing (`smoothstep`) reads most like a wiring diagram and is the default; curved and straight were tried. Square wires don't avoid cards, and parallel wires leaving neighbouring pins share a vertical run; fine for small designs. Wokwi stores per-wire waypoints; adding them later is a phase 2 idea, not needed now.
- **Net highlighting:** nets by union-find over the wires (`computeNets`), recomputed on every wire change. The highlighted net lives in a small external store, not React state; each card subscribes only to its own pins (`useSyncExternalStore` with a string snapshot) and each wire to one boolean, so a hover re-renders only what changes. Hover a pin or wire to highlight; click or tap a pin to pin the highlight (touch has no hover); click the pane to clear. Pin events are delegated, one listener per card.
- **Refused wires:** `isValidConnection` blocks a pin to itself and a duplicate pair in either direction, matching the data rules; the target pin shows a red ring while dragging.
- **Default wire colours** by pin kind work as specified (red for power, black for ground, else rotation).
- **Fit on load:** use `useNodesInitialized()` and call `fitView` once. The `fitView` prop fires before a card with 30 handles is measured and fits only the first card.
- **Theme:** React Flow's `colorMode="system"` plus its `--xy-*` variables mapped to our tokens; cards draw their own selected border (copper accent).

**Touch**
- **Tablet (editing):** pan with one finger on the empty canvas, pinch to zoom, drag a card to move it, and wire either by dragging from a pin or by tapping one pin then another (React Flow's `connectOnClick`). Tap-tap is the more reliable pattern on touch and is the one to teach. On a coarse pointer each handle gets a 20 px hit area (one pitch, so neighbours don't overlap) and `connectionRadius` is 14 px. Rotate and delete need buttons (the Inspector), since a tablet often has no keyboard.
- **Tried on a real tablet (2026-11-07), both orientations:** loading, dragging cards, wiring, tap to highlight a net, changing wire colour, rotation, fit, pan and pinch zoom all work and feel responsive. Three problems are listed under Open issues.
- **Phone (read-only):** `(max-width: 639px), (pointer: coarse) and (max-height: 480px)` selects read-only: no dragging, no wiring, no Delete key, and **`connectOnClick` off as well**, or a tap on a pin still starts a wire. Tapping a pin highlights its net and selects the card; the Inspector moves to the bottom and the legend is hidden. A fitted 30-pin board is about 0.6× on a 375 px screen, too small to read without pinching; the real view should fit to at least ~0.75× and let the user pan. (Done in step 9: phones fit no smaller than 0.75×.)
- **Phone header:** two rows, so it never scrolls sideways: the name and a lock, then the view switcher and the tools (trace, build order, the ⋯ menu, details). The full-width page is clipped sideways, so nothing too wide can scroll the whole page and leave the canvas behind.
- **Tried on a real phone (2026-11-07):** opens read-only, tapping highlights nets and wires, and nothing can be changed.

**Tablet issues, resolved in step 4**
- **Wires ran through cards, and overlapping wires hid each other.** Wires are now routed (see Wire routing below): around cards, never through them, and on separate tracks where they run side by side.
- **A wire couldn't be removed on a tablet.** The wire Inspector has Remove wire. Dragging a wire's end to another pin (React Flow's reconnectable edges) isn't done; removing and redrawing covers it.

**Performance** (Chromium, desktop, dev build)
- Two parts: nothing measurable.
- 52 boards (1,534 handles, 154 wires): hovering a pin re-renders in about 1 ms; adding 10 boards at once costs about 400 ms of main-thread work (mount and handle measurement). Real designs are a handful of parts, so `onlyRenderVisibleElements` and similar aren't needed.
- Bundle: React Flow plus the spike is about 65 kB gzipped, in its own lazily loaded chunk. The design page should load lazily too, so the designs list doesn't pay for it.

**Pin data notes for step 3**
- Boards repeat silkscreen names (the DevKit has two GND pins), but pin names must be unique within a part. Number the repeats: `GND`, `GND2`.
- Name pins by the chip's GPIO (`GPIO21`), not the board's silkscreen (`D21`, `TX0`, `VP`); `wokwi_name` carries Wokwi's name for the export. The spike's ESP32 pin data (sides, order, kinds, functions and flags) can seed the starter part.
- The 30-pin DevKit doesn't break out the flash pins (GPIO6–11), so its card shows no F marks.

## Components

| Component | Used for |
|---|---|
| `PartNode` | A placed part on the canvas: a `PartCard` with React Flow handles as its pins |
| `PinHandle` | One pin: colour by kind, name, flag marks, net highlight |
| `WireEdge` | A wire, coloured, with an optional label, drawn along its route (Wire routing, above) |
| `PartCard` | The card itself (header, pins on their sides, flag marks), drawn from `layoutCard`. The canvas passes React Flow handles in through `renderPin`; elsewhere pins are plain dots |
| `FootprintEditor` | The part page's footprint (step 14). "Generate from sides" takes the distance between the header rows and the pitch in mm (2.54 by default) and fills in every pin's hole, keeping an outline already entered. Each pin's x and y and the outline's x, y, w, h are edited as text in mm, as a working copy saved together. The preview shows the holes in their pin colours over a 2.54 mm grid lined up with the first pin, with the outline dashed. Holes off the grid are amber and listed, since such a part won't sit on a protoboard as it is. Half-entered holes, two pins in one hole and an outline without a size are marked and block saving In the preview every hole has its pin kind's colour and the first pin is square; a hole off the 2.54 mm grid has an orange ring, one outside the outline a red ring (2026-12-30). The holes are listed by the side their pin is on, as in the pin editor; where a hole goes is set by x and y alone |
| `PinEditor` | The part page's pins, one list per side in header order: name, kind, voltage, a popover for alternate roles, flags and the Wokwi name, side, and drag to reorder (a short hold on touch). Edited as a working copy and saved together, with Paste pin names for a whole header at once (kinds guessed from the names). Invalid or repeated names are marked and block saving |
| `PartPreview` | A `PartCard` of the working copy, live while editing pins, with a rotate button to check the turned card |
| `ChecksPanel` | Check results, used on the design page and the design list summary |
| `UnverifiedBadge` | Parts that need checking |
| `KindBadge` | Part kinds and pin kinds |

Shared components (PageHeader, EmptyState, ConfirmDialog, EditableText, MarkdownEditor, TagEditor, AttachmentList, LoadError, loading placeholders) are copied from Shelf-help and adapted.

## Visual style

- **Theme:** as Shelf-help: shadcn components, Geist font, lucide icons and one accent colour.
  - **Themes** (2026-12-29, `lib/theme.ts`; colours in `index.css`): **Automatic** (default: light, or Graphite when the device is dark), **Graphite and copper**, **Solder mask**, **Blueprint** and **Black and gold**. A named theme is dark whatever the device is set to. Chosen in Settings → Appearance or under **Theme** in either designer's ⋯ menu, for the whole app, and remembered in this browser. `index.html` sets it before the first paint.
  - A theme sets only the surfaces, text, borders and accent (ten colours). Pins, wires and checks are the same in all of them, except that Black and gold's warnings lean orange, to stand apart from its accent.
  - **Accent:** a different hue from Shelf-help's muted blue (e.g. copper/amber), so the two panels are easy to tell apart.
  - **Icon:** a circuit-board or house-with-a-plug mark; `mdi:home-lightning-bolt` in the HA sidebar.
- **Pin kinds** have fixed colours: power red, AC teal, ground black or gray, I2C blue, SPI purple, UART green, analog orange, GPIO neutral.
  - Power pins also show their direction: a supply's output (`power_out`) is a filled red dot with a ring round it, a load's input (`power_in`) a hollow red ring. The same marks are used on the canvas, in the part preview, the pin editor and the Inspector.
  - **Part kinds** have one colour each (`--kind-*`), on cards, in the library and on the minimap.
  - These, the wire colours, the board's own and the check severities are the only other colours.
  - Wire colours are drawn as real wire colours. They stay readable in dark mode because of an outline.
