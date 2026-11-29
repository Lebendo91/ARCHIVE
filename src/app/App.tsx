import { useState } from 'react';
import { createHashRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { useSettings } from '@/services/queries';
import { AppBootstrap } from './AppBootstrap';
import { AppProviders } from './AppProviders';
import { appRoutes } from './router/routes';
import { openStartupPage } from './startup';

/**
 * Hash routing behaves identically in Vite, in the Tauri webview and in Playwright. The router is created once
 * the settings are loaded (the bootstrap waits for them), on the startup page they name.
 */
function AppRouter() {
  const settings = useSettings();
  const [router] = useState(() => {
    openStartupPage(settings.data?.startupPage ?? 'overview');
    return createHashRouter(appRoutes);
  });
  return <RouterProvider router={router} />;
}

export function App() {
  return (
    <AppProviders>
      <AppBootstrap>
        <AppRouter />
      </AppBootstrap>
    </AppProviders>
  );
}
