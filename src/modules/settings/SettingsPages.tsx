import { ShortcutsTable } from '@/components/shortcuts/ShortcutsTable';
import { LanguageSettings } from './LanguageSettings';
import {
  DefaultWorkspaceSettings,
  MotionSettings,
  NotificationSettings,
  StartupSettings,
  TextSizeSettings,
} from './PreferenceCards';
import { CurrentValues, SettingsSection } from './SettingsPanels';

/** Language, startup page, default workspace and notifications (specification §15.1). */
export function GeneralSettings() {
  return (
    <SettingsSection
      titleKey="settings.sections.general"
      descriptionKey="settings.general.description"
    >
      <LanguageSettings />
      <StartupSettings />
      <DefaultWorkspaceSettings />
      <NotificationSettings />
    </SettingsSection>
  );
}

/**
 * The Obsidian theme, and the customization it allows without changing the brand: text size and animations
 * (specification §15.2).
 */
export function AppearanceSettings() {
  return (
    <SettingsSection
      titleKey="settings.sections.appearance"
      descriptionKey="settings.appearance.description"
    >
      <CurrentValues
        rows={[
          {
            labelKey: 'settings.appearance.current.theme',
            valueKey: 'settings.appearance.current.themeValue',
          },
        ]}
      />
      <TextSizeSettings />
      <MotionSettings />
    </SettingsSection>
  );
}

export function ShortcutsSettings() {
  return (
    <SettingsSection
      titleKey="settings.sections.shortcuts"
      descriptionKey="help.shortcutsDescription"
    >
      <ShortcutsTable />
    </SettingsSection>
  );
}
