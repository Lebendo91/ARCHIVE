import { useState, type ReactNode } from 'react';
import { Card } from '@/components/ui';
import { useI18n, type MessageKey } from '@/i18n';
import { cn } from '@/utils/cn';

export function SettingsSection({
  titleKey,
  descriptionKey,
  children,
}: {
  titleKey: MessageKey;
  descriptionKey?: MessageKey;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h2 className="font-display text-2xl font-semibold text-fg">{t(titleKey)}</h2>
        {descriptionKey ? <p className="text-sm text-fg-secondary">{t(descriptionKey)}</p> : null}
      </header>
      {children}
    </section>
  );
}

/** Read-only view of the configuration in force: only facts, never values pretending to be editable. */
export function CurrentValues({
  rows,
}: {
  rows: readonly { labelKey: MessageKey; valueKey: MessageKey }[];
}) {
  const { t } = useI18n();
  return (
    <Card padding="none">
      <h3 className="px-5 pt-5 text-2xs font-semibold tracking-label text-fg-secondary uppercase">
        {t('settings.currentTitle')}
      </h3>
      <dl className="flex flex-col py-2">
        {rows.map(({ labelKey, valueKey }) => (
          <div
            key={labelKey}
            className="flex items-baseline justify-between gap-6 border-b border-line-subtle px-5 py-3 last:border-b-0"
          >
            <dt className="text-sm text-fg-secondary">{t(labelKey)}</dt>
            <dd className="text-right text-sm font-medium text-fg">{t(valueKey)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/**
 * What a control of the settings shows while its change is saved: the choice made, at once, until the setting
 * itself moves (the cache of the settings reaches the interface a moment later), or until the core refuses it.
 * `save` resolves to whether the change was saved.
 */
export function usePendingChoice<T>(
  value: T,
): [T, (next: T, save: () => Promise<boolean>) => void] {
  // `from`: the setting when the choice was made. Once the setting differs from it, the control follows it again.
  const [pending, setPending] = useState<{ value: T; from: T } | null>(null);
  const choose = (next: T, save: () => Promise<boolean>) => {
    setPending({ value: next, from: value });
    void save().then((saved) => {
      if (!saved) {
        setPending(null);
      }
    });
  };
  return [pending && Object.is(pending.from, value) ? pending.value : value, choose];
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  description?: string;
  /** Language of the label, when it is not that of the interface (the name of each language). */
  lang?: string;
}

/**
 * The options of a setting: native radio buttons (arrow keys move the choice, screen readers announce a group),
 * each in a bordered box that shows the choice made.
 */
export function ChoiceOptions<T extends string>({
  name,
  choices,
  value,
  onChange,
  disabled = false,
  className,
}: {
  name: string;
  choices: readonly Choice<T>[];
  value: T;
  /** Saves the choice; resolves to whether it was saved. */
  onChange: (value: T) => Promise<boolean>;
  disabled?: boolean;
  className?: string;
}) {
  const [shown, choose] = usePendingChoice(value);
  return (
    <div className={cn('grid gap-3', className)}>
      {choices.map((choice) => {
        const checked = shown === choice.value;
        return (
          <label
            key={choice.value}
            className={cn(
              'flex cursor-default items-start gap-3 rounded-control border px-4 py-2.5 text-sm transition-colors duration-150 ease-standard',
              checked
                ? 'border-blue bg-blue/10 text-fg'
                : 'border-line text-fg-secondary hover:border-fg-disabled',
              disabled && 'opacity-60',
            )}
          >
            <input
              type="radio"
              name={name}
              value={choice.value}
              checked={checked}
              disabled={disabled}
              className="mt-0.5 accent-blue"
              onChange={() => {
                choose(choice.value, () => onChange(choice.value));
              }}
            />
            <span className="flex flex-col gap-0.5">
              <span lang={choice.lang} className={cn(checked && 'font-medium')}>
                {choice.label}
              </span>
              {choice.description ? (
                <span className="text-xs text-fg-secondary">{choice.description}</span>
              ) : null}
            </span>
          </label>
        );
      })}
    </div>
  );
}

/** A setting chosen among a few options, in its own card: title, explanation, options. */
export function ChoiceCard<T extends string>({
  title,
  description,
  className,
  ...options
}: {
  title: string;
  description: string;
  name: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => Promise<boolean>;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Card>
      <fieldset className="flex flex-col gap-4">
        <legend className="contents">
          <span className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
            {title}
          </span>
        </legend>
        <p className="text-sm text-fg-secondary">{description}</p>
        <ChoiceOptions {...options} className={className} />
      </fieldset>
    </Card>
  );
}
