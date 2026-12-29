import { Panel, ReactFlowProvider, useEdgesState, useNodesState } from '@xyflow/react'
import {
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
  Waypoints,
  Workflow,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import { listRevisions, useDeleteDesign, useGetDesign } from '@/api/generated/designs/designs'
import { useListLayouts } from '@/api/generated/layouts/layouts'
import type { DesignDetail } from '@/api/generated/model'
import { EditableText } from '@/components/editable-text'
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
import { QuickLook } from '@/features/parts/quick-look'
import { useQuickLook } from '@/features/parts/use-quick-look'
import { plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import { PHONE_QUERY, useMediaQuery } from '@/lib/use-media-query'
import { ThemeMenu } from '@/components/theme-menu'
import { useBuildOrder } from './use-build-order'
import { BoardsContext, type OnBoard } from './canvas/context'
import { DesignCanvas } from './canvas/design-canvas'
import { ChecksBar } from './checks-bar'
import {
  CanvasPanel,
  ChangedNotice,
  DesignerFrame,
  DesignerHeader,
  HeaderGroup,
  HeaderToggle,
  SidePanel,
  UndoRedo,
} from './designer-frame'
import { HistoryDialog } from './history-dialog'
import { FirmwareFilesDialog, type FirmwareFilesKind } from './firmware-files-dialog'
import { PinMapDialog } from './pin-map-dialog'
import { HighlightContext, HighlightStore, usePinnedNet, useTracing } from './canvas/highlight'
import { buildEdges, buildNodes, type PartNodeType, type WireEdgeType } from './canvas/model'
import { Inspector } from './inspector'
import { NearPrompt } from './near-prompt'
import { LibraryPanel } from './library-panel'
import { type DesignActions, quietly, useDesignActions } from './use-design-actions'
import { usePanels } from './use-panels'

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

  const quickLook = useQuickLook(placement?.part_id)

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
      onQuickLook={quickLook.open}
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
        <DesignerFrame phone={readOnly}>
          <DesignerHeader
            back={{ to: '/', label: 'All designs' }}
            designId={design.id}
            layoutId={null}
            phone={readOnly}
            what="Designs"
            name={
              readOnly ? (
                <h1 className="truncate font-semibold">{design.name}</h1>
              ) : (
                <EditableText
                  value={design.name}
                  onSave={(name) => quietly(actions.updateDesign({ name }))}
                  aria-label="Design name"
                  className="font-semibold"
                />
              )
            }
          >
            <span className="hidden shrink-0 text-xs text-muted-foreground lg:inline">
              {plural(design.part_count, 'part')}
            </span>
            {!readOnly && (
              <HeaderGroup>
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
              </HeaderGroup>
            )}
            <HeaderGroup>
              <TraceToggle />
              <HeaderToggle
                icon={ListOrdered}
                label="Build order"
                text="Build order"
                title="Build order (B)"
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
                <ThemeMenu />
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
            <QuickLook look={quickLook.look} designId={design.id} onClose={quickLook.close} />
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
          </DesignerHeader>
          <ChangedNotice
            who={changedBy.who}
            what="design"
            phone={readOnly}
            onHistory={() => setHistoryOpen(true)}
            onDismiss={changedBy.dismiss}
          />
          <div className={cn('flex min-h-0 flex-1', !readOnly && 'gap-2')}>
            {wide && !readOnly && panels.library.open && (
              <SidePanel side="left" size={panels.library.size} label="the parts library">
                <LibraryPanel design={design} actions={actions} />
              </SidePanel>
            )}
            <CanvasPanel phone={readOnly}>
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
                  paused={quickLook.isOpen}
                >
                  {!readOnly && (
                    // Below the Focus pill; the minimap takes the bottom.
                    <Panel position="top-center" className="!top-11">
                      <NearPrompt design={design} actions={actions} />
                    </Panel>
                  )}
                </DesignCanvas>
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
                    onClick={panels.library.toggle}
                    aria-pressed={panels.library.open}
                    aria-label={
                      panels.library.open ? 'Hide the parts library' : 'Show the parts library'
                    }
                    title={
                      panels.library.open ? 'Hide the parts library' : 'Show the parts library'
                    }
                  >
                    {panels.library.open ? <PanelLeftClose /> : <PanelLeftOpen />}
                  </Button>
                )}
                {wide && (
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
    <HeaderToggle
      icon={Waypoints}
      label="Trace through series parts"
      title="Trace through series parts (resistors): highlight the nets beyond them too"
      pressed={on}
      onClick={() => setOn(!on)}
    />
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
