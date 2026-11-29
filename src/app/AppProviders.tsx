import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary';
import { TooltipProvider } from '@/components/ui';
import { I18nProvider } from '@/i18n';
import { createQueryClient, useSettings } from '@/services/queries';
import { applyPreferences } from './preferences';

/**
 * Applies the settings to the interface: its language (French until they are loaded), the text size, the
 * animations and the notification preferences, before the first paint that shows them.
 */
function AppliedSettings({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const data = settings.data;
  useLayoutEffect(() => {
    if (data) {
      applyPreferences(data);
    }
  }, [data]);
  return <I18nProvider locale={data?.language ?? 'fr'}>{children}</I18nProvider>;
}

/** Application-wide providers, shared by the real application and the tests. */
export function AppProviders({
  children,
  queryClient,
}: {
  children: ReactNode;
  queryClient?: QueryClient;
}) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <QueryClientProvider client={client}>
      <AppliedSettings>
        <ErrorBoundary>
          <TooltipProvider delayDuration={400} skipDelayDuration={200}>
            {children}
          </TooltipProvider>
        </ErrorBoundary>
      </AppliedSettings>
    </QueryClientProvider>
  );
}
