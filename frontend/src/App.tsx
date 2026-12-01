import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { AppShell } from '@/components/layout/app-shell'
import { NotFound } from '@/components/not-found'
import { DesignsPage } from '@/features/designs/designs-page'

// Designs loads with the app; other pages load when first opened, so the first visit
// downloads less (it matters on mobile data over the VPN).
const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((module) => ({ default: module[name] })))

const PartsPage = page(() => import('@/features/parts/parts-page'), 'PartsPage')
const PartDetailPage = page(() => import('@/features/parts/part-detail-page'), 'PartDetailPage')
const DesignPage = page(() => import('@/features/designs/design-page'), 'DesignPage')
const LayoutPage = page(() => import('@/features/layouts/layout-page'), 'LayoutPage')
const PrintPage = page(() => import('@/features/layouts/print/print-page'), 'PrintPage')
const DesignPrintPage = page(() => import('@/features/designs/print/print-page'), 'DesignPrintPage')
const SettingsPage = page(() => import('@/features/settings/settings-page'), 'SettingsPage')

export default function App() {
  return (
    <Routes>
      {/* The build sheet prints on its own, without the app around it. */}
      <Route
        path="designs/:id/layouts/:layoutId/print"
        element={
          <Suspense>
            <PrintPage />
          </Suspense>
        }
      />
      <Route
        path="designs/:id/print"
        element={
          <Suspense>
            <DesignPrintPage />
          </Suspense>
        }
      />
      <Route element={<AppShell />}>
        <Route index element={<DesignsPage />} />
        <Route path="designs/:id" element={<DesignPage />} />
        <Route path="designs/:id/layouts/:layoutId" element={<LayoutPage />} />
        <Route path="parts" element={<PartsPage />} />
        <Route path="parts/:id" element={<PartDetailPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
