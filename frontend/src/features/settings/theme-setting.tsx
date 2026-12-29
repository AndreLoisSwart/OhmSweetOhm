import { cn } from 'cn'
import { setTheme, type Theme, THEMES, useTheme } from '@/lib/theme'

/** A little designer in a theme's own colours: a bar, a panel, a tile and its wire. */
function Swatch({ theme, light }: { theme: Theme; light?: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-theme={theme}
      className={cn(
        light ? 'light' : 'dark',
        'flex h-20 min-w-0 flex-1 flex-col gap-1.5 bg-background p-1.5',
      )}
    >
      <div className="flex h-3.5 items-center gap-1 rounded-sm border bg-card px-1">
        <span className="h-1.5 w-5 rounded-full bg-primary" />
        <span className="h-1 w-6 max-w-full rounded-full bg-muted-foreground" />
      </div>
      <div className="flex min-h-0 flex-1 gap-1.5">
        <div className="grid w-1/4 content-start gap-1 rounded-sm border bg-card p-1">
          <span className="h-1 rounded-full bg-foreground" />
          <span className="h-1 rounded-full bg-muted-foreground" />
          <span className="h-1 rounded-full bg-muted-foreground" />
        </div>
        <div className="flex flex-1 items-center">
          <span className="h-6 w-2/5 rounded-sm border border-primary bg-card" />
          <span className="h-0.5 flex-1 bg-(--wire-red)" />
          <span className="h-6 w-2/5 rounded-sm border bg-muted" />
        </div>
      </div>
    </div>
  )
}

export function ThemeSetting() {
  const current = useTheme()
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold">Appearance</h2>
        <p className="text-sm text-muted-foreground">
          For this browser only. Wires and nets keep their colours in every theme.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3"
      >
        {THEMES.map(({ theme, label, hint }) => (
          <label
            key={theme}
            className="cursor-pointer overflow-hidden rounded-lg border bg-card has-checked:border-primary has-checked:ring-1 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="theme"
              value={theme}
              checked={current === theme}
              onChange={() => setTheme(theme)}
              className="sr-only"
            />
            <div className="flex border-b">
              {theme === 'auto' && <Swatch theme="auto" light />}
              <Swatch theme={theme} />
            </div>
            <div className="p-2.5">
              <div className="text-sm font-medium">{label}</div>
              <div className="text-xs text-muted-foreground">{hint}</div>
            </div>
          </label>
        ))}
      </div>
    </section>
  )
}
