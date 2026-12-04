import { ArrowLeft, Printer } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import { useGetDesign } from '@/api/generated/designs/designs'
import type { DesignDetail } from '@/api/generated/model'
import { DetailSkeleton } from '@/components/loading'
import { NotFound } from '@/components/not-found'
import { Block, Sheet, Tick } from '@/components/print-sheet'
import { Button } from '@/components/ui/button'
import { partsById } from '../canvas/model'
import { SchematicDiagram } from './schematic-diagram'
import { pinTable, type SheetStep, sheetSteps } from './sheet'

/** Width of the printable area: A4 less 10 mm margins. */
const PAGE_WIDTH_MM = 190

/**
 * The schematic build sheet (docs/pages.md, Design build sheet): the whole design at its
 * saved positions with a pin map per board, then each build step on its own: its parts,
 * the wires it brings to tick off, and a diagram of just its parts, arranged, with wires to
 * parts not shown as labelled stubs and supply and ground nets that lead on as ports.
 */
export function DesignPrintPage() {
  const designId = Number(useParams().id)
  const { data: design, error, isPending } = useGetDesign(designId)
  if (isPending) return <DetailSkeleton />
  if (error || !design) {
    if (!error || error.status === 404) return <NotFound />
    return <p className="p-6 text-sm text-destructive">{errorMessage(error)}</p>
  }
  return <Sheets design={design} />
}

function Sheets({ design }: { design: DesignDetail }) {
  const steps = useMemo(() => sheetSteps(design), [design])
  const parts = partsById(design)
  const boards = design.placements
    .filter((p) => parts.get(p.part_id)?.kind === 'board')
    .map((p) => p.ref)
    .sort()

  return (
    <div className="min-h-svh bg-neutral-200 print:bg-white">
      <style>{`@page { size: A4; margin: 10mm } @media print { html, body { background: white } }`}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background p-2 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to={`/designs/${design.id}`}>
            <ArrowLeft />
            Back to the design
          </Link>
        </Button>
        <Button size="sm" onClick={() => window.print()}>
          <Printer />
          Print
        </Button>
        <span className="text-xs text-muted-foreground">
          Drawings are scaled to fit the page. Steps follow the design’s build order.
        </span>
      </div>

      <Sheet>
        <header className="mb-2 flex items-baseline justify-between gap-4 border-b-2 border-black pb-1">
          <h1 className="text-[12pt] font-bold">{design.name}</h1>
          <span className="shrink-0">
            Wiring build sheet · {design.placements.length} parts, {design.wires.length} wires
          </span>
        </header>
        <section className="mb-3 break-inside-avoid">
          <h2 className="mb-1 text-[10pt] font-bold">Overview</h2>
          <SchematicDiagram design={design} maxWidthMm={PAGE_WIDTH_MM} maxHeightMm={150} />
        </section>
        <div className="columns-2 gap-[6mm] [&>section]:mb-2">
          <Block title="Parts">
            <ul>
              {[...design.placements]
                .sort(
                  (a, b) =>
                    (a.build_step ?? Infinity) - (b.build_step ?? Infinity) ||
                    a.ref.localeCompare(b.ref),
                )
                .map((p) => (
                  <li key={p.id}>
                    <Tick />
                    {p.build_step != null && (
                      <span className="font-semibold">Step {p.build_step}: </span>
                    )}
                    <span className="font-mono font-bold">{p.ref}</span>{' '}
                    {parts.get(p.part_id)?.name}
                    {parts.get(p.part_id)?.verified ? '' : ' (pinout not verified)'}
                  </li>
                ))}
            </ul>
          </Block>
          {boards.map((ref) => (
            <PinMap key={ref} design={design} board={ref} />
          ))}
        </div>
      </Sheet>

      <Sheet next>
        {steps.map((step) => (
          <StepBlock key={step.title} step={step} />
        ))}
      </Sheet>
    </div>
  )
}

function PinMap({ design, board }: { design: DesignDetail; board: string }) {
  const rows = pinTable(design, board)
  return (
    <Block title={`Pin map: ${board}`}>
      {rows.length === 0 ? (
        <p>Nothing wired to it yet.</p>
      ) : (
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-black/30">
              <th className="pr-1 font-semibold">Pin</th>
              <th className="pr-1 font-semibold">Code</th>
              <th className="pr-1 font-semibold">Net</th>
              <th className="font-semibold">Goes to</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((r) => (
              <tr key={r.pin} className="border-b border-black/10 align-top">
                <td className="pr-1 font-bold">{r.pin}</td>
                <td className="pr-1">{r.code ?? '—'}</td>
                <td className="pr-1">{r.net}</td>
                <td>{r.to.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Block>
  )
}

function StepBlock({ step }: { step: SheetStep }) {
  const parts = partsById(step.diagram)
  return (
    <section className="mb-4 break-inside-avoid border-b border-black/20 pb-3">
      <h2 className="mb-1 text-[11pt] font-bold">
        {step.title}:{' '}
        <span className="font-mono">{step.placements.map((p) => p.ref).join(', ')}</span>
      </h2>
      <SchematicDiagram
        design={step.diagram}
        stubs={step.stubs}
        ports={step.ports}
        context={step.context}
        maxWidthMm={PAGE_WIDTH_MM}
        maxHeightMm={110}
      />
      <div className="mt-2 columns-2 gap-[6mm] [&>section]:mb-2">
        <Block title="Parts">
          <ul>
            {step.placements.map((p) => (
              <li key={p.id}>
                <Tick />
                <span className="font-mono font-bold">{p.ref}</span> {parts.get(p.part_id)?.name}
              </li>
            ))}
          </ul>
        </Block>
        <Block title={`Wires (${step.wires.length})`}>
          {step.wires.length === 0 ? (
            <p>No wires in this step.</p>
          ) : (
            <ul>
              {step.wires.map(({ wire, here, there, from }) => (
                <li key={wire.id}>
                  <Tick />
                  <span
                    className="mr-1 inline-block size-[2.2mm] rounded-full border border-black align-[-0.3mm]"
                    style={{ background: wire.color }}
                  />
                  <span className="font-mono">
                    {here} → {there}
                  </span>
                  {from && <span> ({from})</span>}
                  {wire.label && <span>, “{wire.label}”</span>}
                </li>
              ))}
            </ul>
          )}
        </Block>
      </div>
    </section>
  )
}
