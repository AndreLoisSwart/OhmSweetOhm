// Pieces shared by the printed build sheets (protoboard and schematic): A4 sheets, titled
// blocks and tick boxes.
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Tick = () => (
  <span className="mr-1 inline-block size-[2.6mm] border border-black align-[-0.4mm]" />
)

export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <h2 className="mb-0.5 border-b border-black/30 text-[9pt] font-bold">{title}</h2>
      {children}
    </section>
  )
}

/** One A4 sheet: on screen a white page, in print a page of its own. */
export function Sheet({ children, next }: { children: ReactNode; next?: boolean }) {
  return (
    <article
      className={cn(
        'mx-auto my-4 box-border w-[210mm] bg-white p-[10mm] text-[8pt] leading-snug text-black shadow-lg print:m-0 print:w-auto print:p-0 print:shadow-none',
        next && 'print:break-before-page',
      )}
      style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
    >
      {children}
    </article>
  )
}
