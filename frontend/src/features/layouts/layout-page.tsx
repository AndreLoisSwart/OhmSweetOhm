import {
  CircuitBoard,
  FlipHorizontal2,
  History,
  Info,
  Library,
  ListOrdered,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Printer,
  Tag,
  Waypoints,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import { useGetDesign } from '@/api/generated/designs/designs'
import {
  listLayoutRevisions,
  useDeleteLayout,
  useGetLayout,
  useListConnectorTypes,
} from '@/api/generated/layouts/layouts'
import type { DesignDetail, LayoutCheck, LayoutDetail } from '@/api/generated/model'
import { EmptyState } from '@/components/empty-state'
import { usePageWidth } from '@/components/layout/page-width'
import { DetailSkeleton } from '@/components/loading'
import { NotFound } from '@/components/not-found'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ThemeMenu } from '@/components/theme-menu'
import { savedTracing, saveTracing } from '@/features/designs/canvas/highlight'
import {
  CanvasPanel,
  ChangedNotice,
  DesignerFrame,
  DesignerHeader,
  HeaderGroup,
  HeaderToggle,
  SidePanel,
  UndoRedo,
} from '@/features/designs/designer-frame'
import { QuickLook } from '@/features/parts/quick-look'
import { useQuickLook } from '@/features/parts/use-quick-look'
import { quietly } from '@/features/designs/use-design-actions'
import { usePanels } from '@/features/designs/use-panels'
import { PHONE_QUERY, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { BoardCanvas } from './board/board-canvas'
import { savedPinNames, savePinNames } from './board/connector-labels'
import { type BoardHighlight, NO_HIGHLIGHT } from './board/highlight'
import { type Cell, cellLabel, nextRotation, type Turn } from './board/geometry'
import { middleOf, turnJumper } from './board/jumper-move'
import { tracePath } from './board/path'
import {
  type ConnectorDraft,
  connectorStep,
  type CutTarget,
  inside,
  type Selection,
  straightEnd,
  takenHoles,
  type Tool,
} from './board/tools'
import { BoardToolbar } from './board-toolbar'
import { LayoutChecksBar } from './layout-checks-bar'
import { LayoutHistoryDialog } from './layout-history-dialog'
import { LayoutInspector } from './layout-inspector'
import { PathChip } from './path-chip'
import { BoardBuildBar } from './board-build-bar'
import { useBoardBuild } from './use-board-build'
import { PartsTray } from './parts-tray'
import { type LayoutActions, useLayoutActions } from './use-layout-actions'

/** Notices changes this page didn't make (Claude, another tab), as the design page does. */
function useOutsideChanges(layout: LayoutDetail, actions: LayoutActions) {
  const seen = useRef(layout.updated_at)
  const [who, setWho] = useState<'claude' | 'elsewhere' | null>(null)
  useEffect(() => {
    if (layout.updated_at === seen.current) return
    seen.current = layout.updated_at
    if (actions.isOwn(layout.updated_at)) return
    actions.forgetUndo()
    void listLayoutRevisions(layout.id)
      .then((revisions) => setWho(revisions[0]?.author === 'claude' ? 'claude' : 'elsewhere'))
      .catch(() => setWho('elsewhere'))
  }, [layout.updated_at, layout.id, actions])
  return { who, dismiss: () => setWho(null) }
}

function LayoutEditor({ layout, design }: { layout: LayoutDetail; design: DesignDetail }) {
  const navigate = useNavigate()
  const actions = useLayoutActions(layout.id)
  const deleteLayout = useDeleteLayout()
  const readOnly = useMediaQuery(PHONE_QUERY)
  // The board needs room: side panels only on a large screen, overlays below that.
  const wide = useMediaQuery('(min-width: 1280px)')
  // On a large screen either side panel can be hidden, to give the board the room.
  const panels = usePanels('layout')
  const [params, setParams] = useSearchParams()
  const [selected, setSelected] = useState<Selection>(() => {
    const id = Number(params.get('select'))
    return id ? { kind: 'part', id } : null
  })
  // The connector pin pointed at in the Inspector, ringed on the board.
  const [hoveredPin, setHoveredPin] = useState<number | null>(null)
  const [pinNames, setPinNames] = useState(savedPinNames)
  const [tool, setTool] = useState<Tool>('select')
  const [jumperStart, setJumperStart] = useState<Cell | null>(null)
  const [connector, setConnector] = useState<ConnectorDraft>({
    type: 'header_female',
    pinCount: 4,
    pins: [],
    rotation: 0,
  })
  // A part armed from the tray is put down turned this much (R while it's armed).
  const [armedRotation, setArmedRotation] = useState<Turn>(0)
  const [armed, setArmed] = useState<number | null>(null)
  const [flipped, setFlipped] = useState(false)
  const [checksOpen, setChecksOpen] = useState(false)
  const [picked, setPicked] = useState<LayoutCheck | null>(null)
  // Path tracing: Shift-click a pin or hole, then another. waiting: the first end came
  // from the Inspector, so the next plain click picks the other.
  const [pathEnds, setPathEnds] = useState<{ a: Cell; b: Cell | null; waiting: boolean } | null>(
    null,
  )
  // Stepping through the build order: the board as it is by the current step.
  const build = useBoardBuild(layout, design)
  const shown = build.shown
  // Trace through: a path may cross series parts (a resistor). Shared with the schematic.
  const [throughSeries, setThroughSeries] = useState(savedTracing)
  const path = useMemo(
    () => (pathEnds?.b ? tracePath(shown, design, pathEnds.a, pathEnds.b, throughSeries) : null),
    [pathEnds, shown, design, throughSeries],
  )
  const pathPoint = (cell: Cell) => {
    if (!inside(cell, layout)) return
    setPicked(null)
    if (!pathEnds) return setPathEnds({ a: cell, b: null, waiting: false })
    if (pathEnds.a.strip === cell.strip && pathEnds.a.hole === cell.hole) return setPathEnds(null)
    setPathEnds({ a: pathEnds.a, b: cell, waiting: false })
  }
  const [historyOpen, setHistoryOpen] = useState(false)
  const [trayOpen, setTrayOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const changedBy = useOutsideChanges(layout, actions)

  // ?select= from "Show on board" selects that part once.
  useEffect(() => {
    if (params.has('select')) setParams({}, { replace: true })
  }, [params, setParams])

  const highlight: BoardHighlight = useMemo(
    () => (picked ? { pins: new Set(picked.pins), holes: new Set(picked.holes) } : NO_HIGHLIGHT),
    [picked],
  )

  const chooseTool = (next: Tool) => {
    if (next === 'cut' && layout.board_type !== 'stripboard') return
    if (next === 'trace' && layout.board_type !== 'perfboard') return
    setTool(next)
    setJumperStart(null)
    setArmed(null)
    // Tracing is a Select thing: another tool ends it.
    if (next !== 'select') setPathEnds(null)
  }

  const taken = useMemo(() => takenHoles(layout), [layout])
  // Holes between the connector tool's pins on this board; null when they don't fit it.
  const connectorFits = connectorStep(connector.type, layout.pitch_mm)
  const connectorTypes = useListConnectorTypes({ query: { staleTime: Infinity } })
  const connectorOutline = connectorTypes.data?.find((t) => t.type === connector.type)

  const cut = (target: CutTarget) => {
    const existing = layout.cuts.find(
      (c) => c.strip === target.strip && c.hole === target.hole && c.between === target.between,
    )
    if (existing) return quietly(actions.removeCut(existing.id))
    if (!inside(target, layout) || (target.between && target.hole >= layout.holes)) return
    const where = cellLabel(target)
    const who = taken.get(where)
    if (!target.between && who) {
      toast.error(`${who} is in ${where}: cutting there would leave it unconnected. Cut beside it`)
      return
    }
    quietly(actions.addCuts([target]))
  }

  /**
   * A trace is laid run by run: each click lays one and starts the next from its end.
   * Clicking the same hole again ends it, judged by where you clicked rather than where
   * the run snapped to, so a second click on the same spot never adds a stub.
   */
  const lastTraceClick = useRef<Cell | null>(null)
  const tracePoint = (cell: Cell) => {
    if (!inside(cell, layout)) return
    const last = lastTraceClick.current
    lastTraceClick.current = cell
    if (!jumperStart) return setJumperStart(cell)
    const end = straightEnd(jumperStart, cell)
    const again = last && last.strip === cell.strip && last.hole === cell.hole
    if (again || (end.strip === jumperStart.strip && end.hole === jumperStart.hole)) {
      lastTraceClick.current = null
      return setJumperStart(null)
    }
    const a = jumperStart
    setJumperStart(end)
    actions
      .addTrace({
        a_strip: a.strip,
        a_hole: a.hole,
        b_strip: end.strip,
        b_hole: end.hole,
        side: layout.double_sided && !flipped ? 'top' : 'bottom',
      })
      // Refused (shown by the mutation): carry on from where the run started.
      .catch(() => setJumperStart(a))
  }

  const jumperPoint = (cell: Cell) => {
    if (tool === 'trace') return tracePoint(cell)
    if (!inside(cell, layout)) return
    const side = flipped ? 'bottom' : 'top'
    const who = taken.get(cellLabel(cell))
    if (side === 'top' && who) {
      toast.error(`${cellLabel(cell)} is taken by ${who}`)
      return
    }
    if (!jumperStart) return setJumperStart(cell)
    if (jumperStart.strip === cell.strip && jumperStart.hole === cell.hole)
      return setJumperStart(null)
    const a = jumperStart
    setJumperStart(null)
    // Not selected afterwards: on a tablet the Inspector would cover the board while
    // you go on to the next jumper. Click it to edit it.
    quietly(
      actions.addJumper({
        a_strip: a.strip,
        a_hole: a.hole,
        b_strip: cell.strip,
        b_hole: cell.hole,
        side,
      }),
    )
  }

  const placeConnector = (cell: Cell) => {
    if (!inside(cell, layout)) return
    if (!connectorFits) {
      toast.error(`Its pins don't fit this board's ${layout.pitch_mm} mm holes: pick another type`)
      return
    }
    quietly(
      actions
        .addConnector({
          type: connector.type,
          pin_count: Math.max(connector.pinCount, connector.pins.length),
          strip: cell.strip,
          hole: cell.hole,
          rotation: connector.rotation,
          pins: connector.pins,
        })
        .then((out) => {
          const added = out.connectors.at(-1)
          if (added) setSelected({ kind: 'connector', id: added.id })
          setTool('select')
          setConnector((c) => ({ ...c, pins: [] }))
        }),
    )
  }

  const place = (placementId: number, at: Cell) => {
    setArmed(null)
    setTrayOpen(false)
    setSelected({ kind: 'part', id: placementId })
    quietly(
      actions.place([
        { placement_id: placementId, strip: at.strip, hole: at.hole, rotation: armedRotation },
      ]),
    )
    setArmedRotation(0)
  }

  const quickLook = useQuickLook(
    selected?.kind === 'part'
      ? layout.parts.find((p) => p.placement_id === selected.id)?.part_id
      : undefined,
  )

  // Keys: V C J K pick a tool, R turns the selection, Delete removes it, F flips,
  // Esc steps back, Ctrl+Z undo.
  useEffect(() => {
    if (readOnly || quickLook.isOpen) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')
      )
        return
      const mod = event.ctrlKey || event.metaKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        quietly(event.shiftKey ? actions.redo() : actions.undo())
        return
      }
      if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        quietly(actions.redo())
        return
      }
      if (mod || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'b') return build.toggle()
      if (build.open && event.key === 'ArrowLeft') return build.prev()
      if (build.open && event.key === 'ArrowRight') return build.next()
      const tools: Record<string, Tool> = {
        v: 'select',
        c: 'cut',
        j: 'jumper',
        t: 'trace',
        k: 'connector',
      }
      if (tools[key]) return chooseTool(tools[key])
      const part =
        selected?.kind === 'part'
          ? layout.parts.find((p) => p.placement_id === selected.id)
          : undefined
      const conn =
        selected?.kind === 'connector'
          ? layout.connectors.find((c) => c.id === selected.id)
          : undefined
      const jumper =
        selected?.kind === 'jumper' ? layout.jumpers.find((j) => j.id === selected.id) : undefined
      const trace =
        selected?.kind === 'trace' ? layout.traces.find((t) => t.id === selected.id) : undefined
      if (event.key === 'Escape') {
        if (pathEnds) setPathEnds(null)
        else if (build.open) build.close()
        else if (jumperStart) setJumperStart(null)
        else if (tool !== 'select' || armed !== null) chooseTool('select')
        else {
          setSelected(null)
          setPicked(null)
        }
      } else if (key === 'r' && armed !== null) {
        setArmedRotation(nextRotation(armedRotation))
      } else if (key === 'r' && tool === 'connector') {
        setConnector((c) => ({ ...c, rotation: nextRotation(c.rotation) }))
      } else if (key === 'r' && part?.on_board) {
        quietly(
          actions.place([
            {
              placement_id: part.placement_id,
              strip: part.strip,
              hole: part.hole,
              rotation: nextRotation(part.rotation),
            },
          ]),
        )
      } else if (key === 'r' && conn) {
        quietly(actions.updateConnector(conn.id, { rotation: nextRotation(conn.rotation) }))
      } else if (key === 'r' && jumper) {
        quietly(actions.updateJumper(jumper.id, turnJumper(jumper, middleOf(jumper), 1, flipped)))
      } else if (key === 'r' && trace) {
        quietly(actions.updateTrace(trace.id, turnJumper(trace, middleOf(trace), 1, flipped)))
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selected) return
        setSelected(null)
        if (selected.kind === 'part') quietly(actions.unplace(selected.id))
        if (selected.kind === 'jumper') quietly(actions.removeJumper(selected.id))
        if (selected.kind === 'trace') quietly(actions.removeTrace(selected.id))
        if (selected.kind === 'connector') quietly(actions.removeConnector(selected.id))
      } else if (key === 'f') {
        setFlipped((f) => !f)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const inspector = (
    <LayoutInspector
      layout={layout}
      design={design}
      selected={selected}
      actions={actions}
      readOnly={readOnly}
      onQuickLook={quickLook.open}
      onHoverPin={setHoveredPin}
      onPickPin={(id, pin) => setSelected({ kind: 'connector', id, pin })}
      onTraceFrom={(cell) => {
        setPicked(null)
        setPathEnds({ a: cell, b: null, waiting: true })
        // Below 1280 px the Inspector covers the board: close it, so the other end can be
        // tapped.
        if (!wide) {
          setDetailsOpen(false)
          setSelected(null)
        }
      }}
      onDelete={() =>
        deleteLayout.mutate(
          { layoutId: layout.id },
          { onSuccess: () => navigate(`/designs/${design.id}`, { replace: true }) },
        )
      }
    />
  )
  const tray = (
    <PartsTray
      layout={layout}
      actions={actions}
      armed={armed}
      onArm={(id) => {
        setArmed(id)
        setArmedRotation(0)
      }}
      selected={selected?.kind === 'part' ? selected.id : null}
      onSelect={(id) => {
        setSelected({ kind: 'part', id })
        setTrayOpen(false)
      }}
      onAddConnector={(pins) => {
        setConnector((c) => ({ ...c, type: 'header_female', pinCount: pins.length, pins }))
        setTool('connector')
        setArmed(null)
        setTrayOpen(false)
      }}
      onAddFootprint={(partId) => quickLook.open(partId, 'footprint')}
      readOnly={readOnly}
    />
  )

  return (
    <DesignerFrame phone={readOnly}>
      <DesignerHeader
        back={{ to: `/designs/${design.id}`, label: 'Back to the schematic' }}
        designId={design.id}
        layoutId={layout.id}
        phone={readOnly}
        what="Layouts"
        name={
          <h1
            className={cn(
              'truncate font-semibold',
              // Lines up with the schematic's name, which is a field.
              !readOnly && 'border border-transparent px-2 py-1',
            )}
          >
            {design.name}
          </h1>
        }
      >
        <HeaderGroup>
          <HeaderToggle
            icon={FlipHorizontal2}
            label={flipped ? 'Copper side' : 'Component side'}
            text={flipped ? 'Copper side' : 'Component side'}
            title="Turn the board over (F): the copper side, mirrored"
            pressed={flipped}
            onClick={() => setFlipped((f) => !f)}
          />
          <HeaderToggle
            icon={Tag}
            label="Connector pin names"
            title="Show every connector's pin names, not just the selected one's"
            pressed={pinNames}
            onClick={() => {
              savePinNames(!pinNames)
              setPinNames(!pinNames)
            }}
          />
        </HeaderGroup>
        <HeaderGroup>
          <HeaderToggle
            icon={Waypoints}
            label="Trace through series parts"
            title="Trace through series parts: a traced path may cross a resistor"
            pressed={throughSeries}
            onClick={() => {
              saveTracing(!throughSeries)
              setThroughSeries(!throughSeries)
            }}
          />
          <HeaderToggle
            icon={ListOrdered}
            label="Build order"
            text="Build order"
            title="Step through building the board: what to solder when, then what to plug in (B)"
            pressed={build.open}
            onClick={build.toggle}
          />
        </HeaderGroup>
        {!readOnly && <UndoRedo actions={actions} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setHistoryOpen(true)}>
              <History />
              History
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to={`/designs/${design.id}/layouts/${layout.id}/print`}>
                <Printer />
                Print build sheet
              </Link>
            </DropdownMenuItem>
            <ThemeMenu />
          </DropdownMenuContent>
        </DropdownMenu>
        {!wide && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Layout details"
            aria-pressed={detailsOpen}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            <Info />
          </Button>
        )}
        <QuickLook look={quickLook.look} designId={design.id} onClose={quickLook.close} />
        <LayoutHistoryDialog
          layoutId={layout.id}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          actions={actions}
          readOnly={readOnly}
        />
      </DesignerHeader>
      <ChangedNotice
        who={changedBy.who}
        what="layout"
        phone={readOnly}
        onHistory={() => setHistoryOpen(true)}
        onDismiss={changedBy.dismiss}
      />
      <div className={cn('flex min-h-0 flex-1', !readOnly && 'gap-2')}>
        {wide && panels.library.open && (
          <SidePanel side="left" size={panels.library.size} label="the parts tray">
            {tray}
          </SidePanel>
        )}
        <CanvasPanel phone={readOnly}>
          <div className="@container relative min-h-0 flex-1">
            <BoardCanvas
              layout={shown}
              shading={build.shading}
              design={design}
              flipped={flipped}
              tool={tool}
              selected={selected}
              onSelect={(next) => {
                setSelected(next)
                setHoveredPin(null)
                // A click on the empty board, or the grey around it, also stops tracing.
                if (next === null) setPathEnds(null)
              }}
              highlight={highlight}
              hoveredPin={hoveredPin}
              pinNames={pinNames}
              armed={armed}
              onPlace={place}
              onMove={(part, at) =>
                quietly(
                  actions.place([
                    { placement_id: part.placement_id, strip: at.strip, hole: at.hole },
                  ]),
                )
              }
              onMoveConnector={(c, at) =>
                quietly(actions.updateConnector(c.id, { strip: at.strip, hole: at.hole }))
              }
              onMoveJumper={(id, ends) => actions.updateJumper(id, ends)}
              onMoveTrace={(id, ends) => actions.updateTrace(id, ends)}
              onCut={cut}
              jumperStart={jumperStart}
              onJumperPoint={jumperPoint}
              connectorPreview={
                tool === 'connector' && connectorFits
                  ? {
                      pins: Math.max(connector.pinCount, connector.pins.length),
                      step: connectorFits,
                      rotation: connector.rotation,
                      outline: connectorOutline,
                    }
                  : null
              }
              onConnectorAt={placeConnector}
              path={path}
              pathStart={pathEnds && !pathEnds.b ? pathEnds.a : null}
              pathWaiting={pathEnds?.waiting ?? false}
              onPathPoint={pathPoint}
              armedRotation={armedRotation}
              readOnly={readOnly}
            />
            {!readOnly && (
              <BoardToolbar
                tool={tool}
                onTool={chooseTool}
                canCut={layout.board_type === 'stripboard'}
                canTrace={layout.board_type === 'perfboard'}
                doubleSided={layout.double_sided}
                flipped={flipped}
                jumperStarted={jumperStart !== null}
                connector={connector}
                onConnector={setConnector}
                pitch={layout.pitch_mm}
              />
            )}
            {build.open && (
              <div className="pointer-events-none absolute inset-x-2 bottom-12 z-10 flex justify-center">
                <BoardBuildBar build={build} />
              </div>
            )}
            <div
              className={`pointer-events-none absolute inset-x-2 z-10 flex justify-center ${readOnly ? 'top-2' : 'top-12'}`}
            >
              <PathChip
                layout={shown}
                start={pathEnds && !pathEnds.b ? pathEnds.a : null}
                waiting={pathEnds?.waiting ?? false}
                path={path}
                onClear={() => setPathEnds(null)}
              />
            </div>
            {wide && (
              <>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="absolute top-2 left-2 z-10 bg-card"
                  onClick={panels.library.toggle}
                  aria-pressed={panels.library.open}
                  aria-label={panels.library.open ? 'Hide the parts tray' : 'Show the parts tray'}
                  title={panels.library.open ? 'Hide the parts tray' : 'Show the parts tray'}
                >
                  {panels.library.open ? <PanelLeftClose /> : <PanelLeftOpen />}
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="absolute top-2 right-2 z-10 bg-card"
                  onClick={panels.inspector.toggle}
                  aria-pressed={panels.inspector.open}
                  aria-label={
                    panels.inspector.open ? 'Hide the details panel' : 'Show the details panel'
                  }
                  title={
                    panels.inspector.open ? 'Hide the details panel' : 'Show the details panel'
                  }
                >
                  {panels.inspector.open ? <PanelRightClose /> : <PanelRightOpen />}
                </Button>
              </>
            )}
            {!wide && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="absolute top-2 left-2 z-10 bg-card"
                  onClick={() => setTrayOpen((open) => !open)}
                  aria-pressed={trayOpen}
                >
                  <Library />
                  Parts
                </Button>
                {trayOpen && (
                  <aside className="absolute top-12 bottom-2 left-2 z-10 flex w-64 flex-col rounded-lg border bg-card shadow-lg">
                    {tray}
                  </aside>
                )}
                {(detailsOpen || selected !== null) && (
                  <div className="absolute inset-x-0 bottom-0 z-10 max-h-[45%] overflow-y-auto rounded-t-xl border-t bg-card p-4 pt-2 shadow-[0_-4px_16px_rgb(0_0_0/0.15)]">
                    <div className="mb-1 flex justify-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Close"
                        onClick={() => {
                          setDetailsOpen(false)
                          setSelected(null)
                        }}
                      >
                        <X />
                      </Button>
                    </div>
                    {inspector}
                  </div>
                )}
              </>
            )}
          </div>
          <LayoutChecksBar
            layout={layout}
            open={checksOpen}
            onOpenChange={(open) => {
              if (open && !wide) {
                setDetailsOpen(false)
                setSelected(null)
              }
              setChecksOpen(open)
            }}
            picked={picked}
            onPick={(check) => {
              setPicked(check)
              setPathEnds(null)
              if (!wide) setChecksOpen(false)
            }}
          />
        </CanvasPanel>
        {wide && panels.inspector.open && (
          <SidePanel
            side="right"
            size={panels.inspector.size}
            label="the details panel"
            className="p-4"
          >
            {inspector}
          </SidePanel>
        )}
      </div>
    </DesignerFrame>
  )
}

export function LayoutPage() {
  const params = useParams()
  const designId = Number(params.id)
  const layoutId = Number(params.layoutId)
  usePageWidth('full')
  const design = useGetDesign(designId, { query: { refetchInterval: 5000 } })
  const layout = useGetLayout(layoutId, { query: { refetchInterval: 5000 } })

  if (design.isPending || layout.isPending) return <DetailSkeleton />
  const error = design.error ?? layout.error
  if (error || !design.data || !layout.data) {
    if (!error || error.status === 404 || error.status === 422) return <NotFound />
    return (
      <EmptyState
        icon={CircuitBoard}
        title="Couldn't load this layout"
        description={errorMessage(error)}
      />
    )
  }
  if (layout.data.design_id !== designId) return <NotFound />
  return <LayoutEditor layout={layout.data} design={design.data} />
}
