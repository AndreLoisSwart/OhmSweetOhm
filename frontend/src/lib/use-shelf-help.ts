import { useGetAppInfo } from '@/api/generated/app-info/app-info'

/** Whether to show the Shelf-help ids. Off until known, so they never flash up in a
 *  standalone app without Shelf-help (docs/standalone.md). */
export function useShelfHelp(): boolean {
  return useGetAppInfo().data?.shelf_help ?? false
}
