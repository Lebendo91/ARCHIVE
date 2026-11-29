import { useSettings, useWorkspaces } from '@/services/queries';
import type { Workspace } from '@/services/workspaces';

/**
 * The workspace of the settings where documents imported and notes created outside a workspace go
 * (specification §15.1), or `null`. A workspace archived or deleted since no longer counts.
 */
export function useDefaultWorkspace(): Workspace | null {
  const settings = useSettings();
  const workspaces = useWorkspaces();
  const id = settings.data?.defaultWorkspace ?? null;
  if (id === null) {
    return null;
  }
  return (
    workspaces.data?.find(({ workspace }) => workspace.id === id && !workspace.isArchived)
      ?.workspace ?? null
  );
}
