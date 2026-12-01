import { ReactFlowProvider, useEdgesState, useNodesState } from '@xyflow/react'
import {
  ArrowLeft,
  Bot,
  FileCode,
  History,
  ListChecks,
  Package,
  Play,
  Printer,
  Info,
  LayoutGrid,
  Library,
  ListOrdered,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Undo2,
  Waypoints,
  Workflow,
  X,
} from 'lucide-react'
import { type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import { listRevisions, useDeleteDesign, useGetDesign } from '@/api/generated/designs/designs'
import { useListLayouts } from '@/api/generated/layouts/layouts'
import type { DesignDetail } from '@/api/generated/model'
import { EditableText } from '@/components/editable-text'
import { EmptyState } from '@/components/empty-state'
import { usePageWidth } from '@/components/layout/page-width'
import { DetailSkeleton } from '@/components/loading'
import { NotFound } from '@/components/not-found'
import { ReadOnlyBadge } from '@/components/read-only-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PHONE_QUERY, useMediaQuery } from '@/lib/use-media-query'
import { ViewSwitcher } from '@/features/layouts/view-switcher'
import { useBuildOrder } from './use-build-order'
import { BoardsContext, type OnBoard } from './canvas/context'
import { DesignCanvas } from './canvas/design-canvas'
import { ChecksBar } from './checks-bar'
import { HistoryDialog } from './history-dialog'
import { FirmwareFilesDialog, type FirmwareFilesKind } from './firmware-files-dialog'
import { PinMapDialog } from './pin-map-dialog'
import { HighlightContext, HighlightStore, usePinnedNet, useTracing } from './canvas/highlight'
import { buildEdges, buildNodes, type PartNodeType, type WireEdgeType } from './canvas/model'
import { Inspector } from './inspector'
import { LibraryPanel } from './library-panel'
import { type DesignActions, quietly, useDesignActions } from './use-design-actions'
import { INSPECTOR_MAX, INSPECTOR_MIN, usePanels } from './use-panels'

function DesignEditor({ design }: { design: DesignDetail }) {
  const navigate = useNavigate()
  const actions = useDesignActions(design.id)
  const deleteDesign = useDeleteDesign()
  const [store] = useState(() => new HighlightStore())
  const readOnly = useMediaQuery(PHONE_QUERY)
  const wide = useMediaQuery('(min-width: 1024px)')
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [pinMapOpen, setPinMapOpen] = useState(false)
  const [filesOpen, setFilesOpen] = useState<FirmwareFilesKind | null>(null)
  const [checksOpen, setChecksOpen] = useState(false)
  // On desktop: the library and inspector beside the canvas, each closable.
  const panels = usePanels()
  const changedBy = useOutsideChanges(design, actions)
  // While stepping through the build order, later steps can be left out of the canvas.
  const build = useBuildOrder(design, actions)
  const shown = build.shown

  // React Flow keeps its own copy (positions while dragging, selection); it is rebuilt
  // from every answer the server gives.
  const [nodes, setNodes, onNodesChange] = useNodesState<PartNodeType>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<WireEdgeType>([])
  useEffect(() => {
    setNodes((previous) => buildNodes(shown, previous))
    setEdges((previous) => buildEdges(shown, previous))
  }, [shown, setNodes, setEdges])

  // Where each part is on the design's board layouts: a badge on its card.
  const { data: layouts } = useListLayouts(design.id)
  const boards = useMemo(() => {
    const map = new Map<number, OnBoard[]>()
    for (const layout of layouts ?? [])
      for (const p of layout.placed)
        map.set(p.placement_id, [
          ...(map.get(p.placement_id) ?? []),
          { layoutId: layout.id, layout: layout.name, at: p.at },
        ])
    return map
  }, [layouts])

  // ?select= (from a layout's "Show in schematic") selects that part once its card exists.
  const [params, setParams] = useSearchParams()
  const pendingSelect = params.get('select')
  useEffect(() => {
    if (!pendingSelect || !nodes.length) return
    setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === pendingSelect })))
    setParams({}, { replace: true })
  }, [pendingSelect, nodes.length, setNodes, setParams])

  const selectedNode = nodes.find((n) => n.selected)
  const selectedNodes = nodes.filter((n) => n.selected)
  // Two or more parts selected: Arrange works on just those.
  const arrangeSelected = selectedNodes.length >= 2
  const placement = design.placements.find((p) => String(p.id) === selectedNode?.id)
  const selectedEdge = edges.find((e) => e.selected)
  const wire = design.wires.find((w) => String(w.id) === selectedEdge?.id)

  const closeSheet = () => {
    setDetailsOpen(false)
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)))
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)))
    store.clear()
  }

  const inspector = (
    <Inspector
      design={design}
      placement={placement}
      wire={wire}
      actions={actions}
      readOnly={readOnly}
      onDeleteDesign={() =>
        deleteDesign.mutate(
          { designId: design.id },
          { onSuccess: () => navigate('/', { replace: true }) },
        )
      }
    />
  )

  return (
    <HighlightContext.Provider value={store}>
      <BoardsContext.Provider value={boards}>
        <div className="flex min-h-0 flex-1 flex-col">
          <header
            className={cn(
              'flex shrink-0 items-center gap-1 border-b px-2',
              // On a phone, two rows: the name, then the views and tools, so nothing scrolls.
              readOnly ? 'flex-wrap py-1' : 'h-12',
            )}
          >
            <Button asChild variant="ghost" size="icon-sm">
              <Link to="/" aria-label="All designs">
                <ArrowLeft />
              </Link>
            </Button>
            <div className="min-w-0 flex-1">
              {readOnly ? (
                <h1 className="truncate font-semibold">{design.name}</h1>
              ) : (
                <EditableText
                  value={design.name}
                  onSave={(name) => quietly(actions.updateDesign({ name }))}
                  aria-label="Design name"
                  className="font-semibold"
                />
              )}
            </div>
            {readOnly && (
              <>
                <ReadOnlyBadge what="Designs" />
                <div className="basis-full" />
              </>
            )}
            <ViewSwitcher designId={design.id} current={null} readOnly={readOnly} />
            {readOnly && <div className="flex-1" />}
            <span className="hidden text-xs text-muted-foreground sm:inline">
              {plural(design.part_count, 'part')}
            </span>
            <TraceToggle />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Build order"
              title="Build order (B)"
              aria-pressed={build.open}
              className={build.open ? 'bg-muted' : undefined}
              onClick={build.toggle}
            >
              <ListOrdered />
            </Button>
            {!readOnly && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={arrangeSelected ? 'Arrange selected parts' : 'Arrange'}
                  title={
                    arrangeSelected
                      ? 'Arrange the selected parts round their board'
                      : 'Arrange: lay the parts out round the board'
                  }
                  disabled={design.placements.length < 2}
                  onClick={() =>
                    quietly(
                      actions.arrange(
                        arrangeSelected
                          ? new Set(selectedNodes.map((n) => Number(n.id)))
                          : undefined,
                      ),
                    )
                  }
                >
                  <LayoutGrid />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Undo"
                  title="Undo (Ctrl+Z)"
                  disabled={!actions.canUndo}
                  onClick={() => quietly(actions.undo())}
                >
                  <Undo2 />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!actions.canRedo}
                  onClick={() => quietly(actions.redo())}
                >
                  <Redo2 />
                </Button>
              </>
            )}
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
                <DropdownMenuItem onSelect={() => navigate(`/designs/${design.id}/print`)}>
                  <Printer />
                  Print build sheet
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setPinMapOpen(true)}>
                  <FileCode />
                  Pin map
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setFilesOpen('bringup')}>
                  <ListChecks />
                  Bring-up sketch
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setFilesOpen('platformio')}>
                  <Package />
                  PlatformIO project
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setFilesOpen('wokwi')}>
                  <Play />
                  Simulate in Wokwi
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <PinMapDialog design={design} open={pinMapOpen} onOpenChange={setPinMapOpen} />
            {(['bringup', 'platformio', 'wokwi'] as const).map((kind) => (
              <FirmwareFilesDialog
                key={kind}
                kind={kind}
                design={design}
                open={filesOpen === kind}
                onOpenChange={(open) => setFilesOpen(open ? kind : null)}
              />
            ))}
            <HistoryDialog
              designId={design.id}
              open={historyOpen}
              onOpenChange={setHistoryOpen}
              actions={actions}
              readOnly={readOnly}
            />
            {!wide && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Design details"
                aria-pressed={detailsOpen}
                onClick={() => setDetailsOpen((open) => !open)}
              >
                <Info />
              </Button>
            )}
          </header>
          {changedBy.who && (
            <div className="flex shrink-0 items-center gap-2 border-b bg-primary/10 px-3 py-1.5 text-sm">
              <Bot className="size-4 shrink-0" />
              <span className="flex-1">
                {changedBy.who === 'claude'
                  ? 'Claude changed this design.'
                  : 'This design was changed elsewhere.'}
              </span>
              <Button
                variant="link"
                size="sm"
                className="h-auto px-0"
                onClick={() => setHistoryOpen(true)}
              >
                History
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss"
                onClick={changedBy.dismiss}
              >
                <X />
              </Button>
            </div>
          )}
          <div className="flex min-h-0 flex-1">
            {wide && !readOnly && panels.library && (
              <aside className="w-60 shrink-0 border-r">
                <LibraryPanel design={design} actions={actions} />
              </aside>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              {/* @container: the build order bar sizes itself to the canvas. */}
              <div className="@container relative min-h-0 flex-1">
                <DesignCanvas
                  design={shown}
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  actions={actions}
                  readOnly={readOnly}
                  build={build}
                />
                {design.placements.length === 0 && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                    <EmptyState
                      icon={Workflow}
                      title="An empty design"
                      description={
                        readOnly
                          ? 'Parts are placed on a tablet or computer.'
                          : wide
                            ? 'Drag parts from the library, then wire pin to pin.'
                            : 'Add parts from the library, then wire pin to pin.'
                      }
                    />
                  </div>
                )}
                {wide && !readOnly && (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="absolute top-2 left-2 z-10 bg-card"
                    onClick={panels.toggleLibrary}
                    aria-pressed={panels.library}
                    aria-label={
                      panels.library ? 'Hide the parts library' : 'Show the parts library'
                    }
                    title={panels.library ? 'Hide the parts library' : 'Show the parts library'}
                  >
                    {panels.library ? <PanelLeftClose /> : <PanelLeftOpen />}
                  </Button>
                )}
                {wide && (
                  <Button
                    variant="outline"
                    size="icon-sm"
                    className="absolute top-2 right-2 z-10 bg-card"
                    onClick={panels.toggleInspector}
                    aria-pressed={panels.inspector}
                    aria-label={
                      panels.inspector ? 'Hide the details panel' : 'Show the details panel'
                    }
                    title={panels.inspector ? 'Hide the details panel' : 'Show the details panel'}
                  >
                    {panels.inspector ? <PanelRightClose /> : <PanelRightOpen />}
                  </Button>
                )}
                {!wide && !readOnly && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="absolute top-2 left-2 z-10 bg-card"
                      onClick={() => setLibraryOpen((open) => !open)}
                      aria-pressed={libraryOpen}
                    >
                      <Library />
                      Parts
                    </Button>
                    {libraryOpen && (
                      <aside className="absolute top-12 bottom-2 left-2 z-10 w-64 rounded-lg border bg-card shadow-lg">
                        <LibraryPanel
                          design={design}
                          actions={actions}
                          onAdded={() => setLibraryOpen(false)}
                        />
                      </aside>
                    )}
                  </>
                )}
                {!wide && (
                  <BottomSheet
                    open={Boolean(placement || wire || detailsOpen)}
                    onClose={closeSheet}
                  >
                    {inspector}
                  </BottomSheet>
                )}
              </div>
              <ChecksBar
                design={design}
                open={checksOpen}
                onOpenChange={(open) => {
                  // Below desktop width the sheet and the list share the bottom of the
                  // screen: they take turns, so the canvas stays in view.
                  if (open && !wide) closeSheet()
                  setChecksOpen(open)
                }}
                onPick={() => !wide && setChecksOpen(false)}
              />
            </div>
            {wide && panels.inspector && (
              <aside className="relative shrink-0 border-l" style={{ width: panels.width }}>
                <ResizeHandle width={panels.width} onResize={panels.resize} />
                <div className="h-full overflow-y-auto p-4">{inspector}</div>
              </aside>
            )}
          </div>
        </div>
      </BoardsContext.Provider>
    </HighlightContext.Provider>
  )
}

/**
 * Notices changes this page didn't make (Claude over MCP, or another tab): says who,
 * and drops the undo steps, which were recorded against the old design.
 */
function useOutsideChanges(design: DesignDetail, actions: DesignActions) {
  const seen = useRef(design.updated_at)
  const [who, setWho] = useState<'claude' | 'elsewhere' | null>(null)
  useEffect(() => {
    if (design.updated_at === seen.current) return
    seen.current = design.updated_at
    if (actions.isOwn(design.updated_at)) return
    actions.forgetUndo()
    // Claude's changes each save a revision; the newest says who.
    void listRevisions(design.id)
      .then((revisions) => setWho(revisions[0]?.author === 'claude' ? 'claude' : 'elsewhere'))
      .catch(() => setWho('elsewhere'))
  }, [design.updated_at, design.id, actions])
  return { who, dismiss: () => setWho(null) }
}

/**
 * The inspector's left edge: drag it (or use the arrow keys) to make the panel wider or
 * narrower. The width is saved when the drag ends.
 */
function ResizeHandle({
  width,
  onResize,
}: {
  width: number
  onResize: (px: number, save?: boolean) => void
}) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current) onResize(start.current.width + start.current.x - e.clientX)
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    onResize(start.current.width + start.current.x - e.clientX, true)
    start.current = null
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the details panel"
      aria-valuenow={width}
      aria-valuemin={INSPECTOR_MIN}
      aria-valuemax={INSPECTOR_MAX}
      tabIndex={0}
      className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize outline-none hover:bg-primary/30 focus-visible:bg-primary/40"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, width }
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0
        if (!by) return
        e.preventDefault()
        onResize(width + by, true)
      }}
    />
  )
}

/** Below the canvas on tablets and phones: the inspector, when there is something to show. */
function BottomSheet({
  open,
  onClose,
  children,
}: {
  open: boolean
  onClose: () => void
  children: React.ReactNode
}) {
  // A highlighted net (a tapped pin) opens it too, to show what's on the net.
  const net = usePinnedNet()
  if (!open && net.length === 0) return null
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 max-h-[45%] overflow-y-auto rounded-t-xl border-t bg-card p-4 pt-2 shadow-[0_-4px_16px_rgb(0_0_0/0.15)]">
      <div className="mb-1 flex justify-end">
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close">
          <X />
        </Button>
      </div>
      {children}
    </div>
  )
}

/** Trace through (canvas/trace.ts): highlights carry on through series parts. */
function TraceToggle() {
  const [on, setOn] = useTracing()
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Trace through series parts"
      title="Trace through series parts (resistors): highlight the nets beyond them too"
      aria-pressed={on}
      className={on ? 'bg-muted' : undefined}
      onClick={() => setOn(!on)}
    >
      <Waypoints />
    </Button>
  )
}

export function DesignPage() {
  const designId = Number(useParams().id)
  usePageWidth('full')
  // Every few seconds while the page is visible (paused in the background), so changes
  // Claude makes over MCP show up.
  const {
    data: design,
    error,
    isPending,
  } = useGetDesign(designId, {
    query: { refetchInterval: 5000 },
  })

  if (isPending) return <DetailSkeleton />
  if (error) {
    if (error.status === 404 || error.status === 422) return <NotFound />
    return (
      <EmptyState
        icon={Workflow}
        title="Couldn't load this design"
        description={errorMessage(error)}
      />
    )
  }
  return (
    <ReactFlowProvider>
      <DesignEditor design={design} />
    </ReactFlowProvider>
  )
}
