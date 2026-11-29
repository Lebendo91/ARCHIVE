import { useId } from 'react';
import { Plus } from 'lucide-react';
import { Button, Card, Select } from '@/components/ui';
import { useI18n, type MessageKey } from '@/i18n';
import { errorMessageKey } from '@/services/errors';
import { useSettings, useUpdateSettings, useWorkspaces } from '@/services/queries';
import { applyPreferences } from '@/app/preferences';
import { DEFAULT_SETTINGS, withDefaults, type SettingsPatch } from '@/services/settings';
import { isNativeRuntime } from '@/services/tauri';
import { useDefaultWorkspace } from '@/modules/workspaces/useDefaultWorkspace';
import { toast } from '@/stores/toasts';
import { workspaceDialogs } from '@/stores/workspaceDialogs';
import type { Motion } from '@/types/bindings/Motion';
import type { NotificationDuration } from '@/types/bindings/NotificationDuration';
import type { StartupPage } from '@/types/bindings/StartupPage';
import type { TextSize } from '@/types/bindings/TextSize';
import { ChoiceCard, ChoiceOptions, usePendingChoice } from './SettingsPanels';

const STARTUP_PAGES: readonly StartupPage[] = ['overview', 'library', 'notes', 'last_page'];
const DURATIONS: readonly NotificationDuration[] = ['standard', 'long', 'until_closed'];
const TEXT_SIZES: readonly TextSize[] = ['standard', 'large', 'larger'];
const MOTIONS: readonly Motion[] = ['system', 'reduced'];

/** The settings in force, and a function that saves a change with its confirmation or its error. */
function useSetting() {
  const { t } = useI18n();
  const settings = useSettings();
  const update = useUpdateSettings();
  const available = isNativeRuntime();
  /** Saves a change, confirmed or explained; resolves to whether it was saved. */
  const save = (patch: SettingsPatch): Promise<boolean> =>
    update.mutateAsync(patch).then(
      (saved) => {
        // The interface follows the cache a moment later: the confirmation must already follow the
        // notification preferences just saved.
        applyPreferences(withDefaults(saved));
        toast.success(t('settings.saved'));
        return true;
      },
      (error: unknown) => {
        toast.error(t(errorMessageKey(error)));
        return false;
      },
    );
  return { current: settings.data ?? DEFAULT_SETTINGS, save, available };
}

/** The explanation of a card, or why it cannot be changed outside the desktop application. */
function useDescription(available: boolean, key: MessageKey): string {
  const { t } = useI18n();
  return available ? t(key) : t('errors.codes.native_runtime_unavailable');
}

/** The page shown when ARCHIVE opens (specification §15.1). */
export function StartupSettings() {
  const { t } = useI18n();
  const { current, save, available } = useSetting();
  return (
    <ChoiceCard
      title={t('settings.general.startup.title')}
      description={useDescription(available, 'settings.general.startup.description')}
      name="startup-page"
      choices={STARTUP_PAGES.map((page) => ({
        value: page,
        label: t(`settings.general.startup.pages.${page}.label`),
        description: t(`settings.general.startup.pages.${page}.description`),
      }))}
      value={current.startupPage}
      disabled={!available}
      className="max-w-2xl sm:grid-cols-2"
      onChange={(startupPage) => save({ startupPage })}
    />
  );
}

/** Where documents imported and notes created outside a workspace go (specification §15.1). */
export function DefaultWorkspaceSettings() {
  const { t } = useI18n();
  const { save, available } = useSetting();
  const workspaces = useWorkspaces();
  const chosen = useDefaultWorkspace();
  const [shown, choose] = usePendingChoice(chosen?.id ?? '');
  const active = (workspaces.data ?? []).filter(({ workspace }) => !workspace.isArchived);
  const title = t('settings.general.defaultWorkspace.title');

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
          {title}
        </h3>
        <p className="text-sm text-fg-secondary">
          {useDescription(available, 'settings.general.defaultWorkspace.description')}
        </p>
      </div>
      <Select
        label={title}
        hideLabel
        className="max-w-md"
        value={shown}
        disabled={!available || workspaces.isPending}
        onChange={(event) => {
          const id = event.target.value;
          choose(id, () => save({ defaultWorkspace: id === '' ? null : id }));
        }}
      >
        <option value="">{t('settings.general.defaultWorkspace.none')}</option>
        {active.map(({ workspace }) => (
          <option key={workspace.id} value={workspace.id}>
            {workspace.name}
          </option>
        ))}
      </Select>
      {available && workspaces.isSuccess && active.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-fg-secondary">
            {t('settings.general.defaultWorkspace.empty')}
          </p>
          <Button
            size="sm"
            icon={Plus}
            onClick={() => {
              workspaceDialogs.create();
            }}
          >
            {t('settings.general.defaultWorkspace.create')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** How long notifications stay, and whether confirmations are shown (specification §15.1). */
export function NotificationSettings() {
  const { t } = useI18n();
  const { current, save, available } = useSetting();
  const confirmationsId = useId();
  const [confirmations, chooseConfirmations] = usePendingChoice(current.notificationConfirmations);

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
          {t('settings.general.notifications.title')}
        </h3>
        <p className="text-sm text-fg-secondary">
          {useDescription(available, 'settings.general.notifications.description')}
        </p>
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm text-fg">
          {t('settings.general.notifications.durationLabel')}
        </legend>
        <ChoiceOptions
          name="notification-duration"
          choices={DURATIONS.map((duration) => ({
            value: duration,
            label: t(`settings.general.notifications.durations.${duration}.label`),
            description: t(`settings.general.notifications.durations.${duration}.description`),
          }))}
          value={current.notificationDuration}
          disabled={!available}
          className="xl:grid-cols-3"
          onChange={(notificationDuration) => save({ notificationDuration })}
        />
      </fieldset>
      <div className="flex items-start gap-3">
        <input
          id={confirmationsId}
          type="checkbox"
          className="mt-1 accent-blue"
          checked={confirmations}
          disabled={!available}
          aria-describedby={`${confirmationsId}-description`}
          onChange={(event) => {
            const notificationConfirmations = event.target.checked;
            chooseConfirmations(notificationConfirmations, () =>
              save({ notificationConfirmations }),
            );
          }}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor={confirmationsId} className="text-sm text-fg">
            {t('settings.general.notifications.confirmations')}
          </label>
          <p id={`${confirmationsId}-description`} className="text-sm text-fg-secondary">
            {t('settings.general.notifications.confirmationsDescription')}
          </p>
        </div>
      </div>
    </Card>
  );
}

/** Size of the whole interface, in the proportions of the design (specification §15.2). */
export function TextSizeSettings() {
  const { t } = useI18n();
  const { current, save, available } = useSetting();
  return (
    <ChoiceCard
      title={t('settings.appearance.textSize.title')}
      description={useDescription(available, 'settings.appearance.textSize.description')}
      name="text-size"
      choices={TEXT_SIZES.map((size) => ({
        value: size,
        label: t(`settings.appearance.textSize.sizes.${size}`),
      }))}
      value={current.textSize}
      disabled={!available}
      className="max-w-2xl sm:grid-cols-3"
      onChange={(textSize) => save({ textSize })}
    />
  );
}

/** Animations as the operating system asks, or always reduced (specification §3.6 and §15.2). */
export function MotionSettings() {
  const { t } = useI18n();
  const { current, save, available } = useSetting();
  return (
    <ChoiceCard
      title={t('settings.appearance.motion.title')}
      description={useDescription(available, 'settings.appearance.motion.description')}
      name="motion"
      choices={MOTIONS.map((motion) => ({
        value: motion,
        label: t(`settings.appearance.motion.choices.${motion}.label`),
        description: t(`settings.appearance.motion.choices.${motion}.description`),
      }))}
      value={current.motion}
      disabled={!available}
      className="max-w-2xl sm:grid-cols-2"
      onChange={(motion) => save({ motion })}
    />
  );
}
