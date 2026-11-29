import type { AppSettings } from '@/types/bindings/AppSettings';
import type { SettingsPatch } from '@/types/bindings/SettingsPatch';
import { callCommand } from './tauri';

export type { AppSettings, SettingsPatch };

/** Settings of a new installation, as the native core defines them (`repo/settings.rs`). */
export const DEFAULT_SETTINGS: AppSettings = {
  language: 'fr',
  startupPage: 'overview',
  defaultWorkspace: null,
  notificationDuration: 'standard',
  notificationConfirmations: true,
  textSize: 'standard',
  motion: 'system',
  assistantContext: 'standard',
  assistantHistory: true,
};

/** Every setting, the defaults standing in for those a core of an earlier version did not send. */
export function withDefaults(settings: Partial<AppSettings>): AppSettings {
  return { ...DEFAULT_SETTINGS, ...settings };
}

export function getSettings(): Promise<AppSettings> {
  return callCommand('settings_get');
}

let lastUpdate: Promise<unknown> = Promise.resolve();

/**
 * Updates run one after the other, in the order of the changes: quick successive choices (arrow keys in a
 * group of options) always end on the last one, in the database as on screen.
 */
export function updateSettings(patch: SettingsPatch): Promise<AppSettings> {
  const update = lastUpdate.then(() => callCommand('settings_update', { patch }));
  lastUpdate = update.catch(() => undefined);
  return update;
}
