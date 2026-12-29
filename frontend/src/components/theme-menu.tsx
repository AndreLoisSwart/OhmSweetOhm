import { Palette } from 'lucide-react'
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu'
import { parseTheme, setTheme, THEMES, useTheme } from '@/lib/theme'

/** The theme picker as a submenu, for the designers' ⋯ menus. It stays open on a pick, so
 * themes can be compared on the design. */
export function ThemeMenu() {
  const current = useTheme()
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Palette />
        Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-52">
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) => setTheme(parseTheme(value))}
        >
          {THEMES.map(({ theme, label }) => (
            <DropdownMenuRadioItem
              key={theme}
              value={theme}
              onSelect={(event) => event.preventDefault()}
            >
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
