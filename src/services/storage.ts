import type { IntegrityProblem } from '@/types/bindings/IntegrityProblem';
import type { IntegrityReport } from '@/types/bindings/IntegrityReport';
import type { SetAside } from '@/types/bindings/SetAside';
import type { StorageFolder } from '@/types/bindings/StorageFolder';
import type { StorageOverview } from '@/types/bindings/StorageOverview';
import { callCommand } from './tauri';

export type { IntegrityProblem, IntegrityReport, SetAside, StorageFolder, StorageOverview };

export function getStorageOverview(): Promise<StorageOverview> {
  return callCommand('storage_overview');
}

/** Opens a data folder in the file explorer; the native core resolves the path. */
export function openStorageFolder(folder: StorageFolder): Promise<null> {
  return callCommand('storage_open_folder', { folder });
}

/** Checks the database, the copy of each document and the search index; reads only. */
export function checkDatabaseIntegrity(): Promise<IntegrityReport> {
  return callCommand('database_check_integrity');
}

/** Builds the search index again (derived data); returns the number of items indexed. */
export function rebuildSearchIndex(): Promise<number> {
  return callCommand('integrity_rebuild_search_index');
}

/** Moves the files no document refers to into the backups folder; nothing is deleted. */
export function setAsideUnreferencedFiles(): Promise<SetAside> {
  return callCommand('integrity_set_aside_files');
}
