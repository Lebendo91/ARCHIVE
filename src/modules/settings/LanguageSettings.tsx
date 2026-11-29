import { translateFor, useI18n, type Locale } from '@/i18n';
import { errorMessageKey } from '@/services/errors';
import { useUpdateSettings } from '@/services/queries';
import { isNativeRuntime } from '@/services/tauri';
import { toast } from '@/stores/toasts';
import { ChoiceCard } from './SettingsPanels';

const LANGUAGES: readonly Locale[] = ['fr', 'en'];

/** Interface language, stored in the settings and applied immediately (specification §15.1). */
export function LanguageSettings() {
  const { t, locale } = useI18n();
  const update = useUpdateSettings();
  const available = isNativeRuntime();

  return (
    <ChoiceCard
      title={t('settings.general.languageTitle')}
      description={
        available
          ? t('settings.general.languageDescription')
          : t('errors.codes.native_runtime_unavailable')
      }
      name="interface-language"
      choices={LANGUAGES.map((language) => ({
        value: language,
        label: t(`settings.general.languages.${language}`),
        lang: language,
      }))}
      value={locale}
      disabled={!available}
      className="max-w-md grid-cols-2"
      onChange={(language) =>
        update.mutateAsync({ language }).then(
          () => {
            toast.success(translateFor(language, 'settings.general.languageSaved'));
            return true;
          },
          (error: unknown) => {
            toast.error(t(errorMessageKey(error)));
            return false;
          },
        )
      }
    />
  );
}
