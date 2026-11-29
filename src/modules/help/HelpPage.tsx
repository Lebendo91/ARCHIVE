import { ChevronDown, Info } from 'lucide-react';
import { ShortcutsTable } from '@/components/shortcuts/ShortcutsTable';
import { ButtonLink, Card, CardHeader } from '@/components/ui';
import { useI18n } from '@/i18n';

/** Topics of the user guide, in the order a new user meets them. */
const GUIDE_TOPICS = [
  'start',
  'library',
  'notes',
  'search',
  'memory',
  'graph',
  'assistant',
  'simulation',
  'backups',
  'privacy',
] as const;

/** The user guide: one topic per module, each opened on request (native disclosure, keyboard included). */
function UserGuide() {
  const { t, tList } = useI18n();
  return (
    <section aria-labelledby="help-guide" className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 id="help-guide" className="font-display text-2xl font-semibold text-fg">
          {t('help.guide.title')}
        </h2>
        <p className="text-sm text-fg-secondary">{t('help.guide.description')}</p>
      </header>
      <div className="flex flex-col divide-y divide-line-subtle rounded-card border border-line bg-graphite">
        {GUIDE_TOPICS.map((topic) => (
          <details key={topic} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-card px-5 py-4 text-base font-medium text-fg hover:bg-steel focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue [&::-webkit-details-marker]:hidden">
              {t(`help.guide.topics.${topic}.title`)}
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="shrink-0 text-fg-secondary transition-transform duration-150 group-open:rotate-180"
              />
            </summary>
            <div className="flex flex-col gap-3 px-5 pb-5 text-sm leading-relaxed text-fg-secondary">
              {tList(`help.guide.topics.${topic}.paragraphs`).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}

/** Help: the user guide, the keyboard shortcuts (specification §17.3) and a link to About. */
export function HelpPage() {
  const { t } = useI18n();
  return (
    <div className="flex max-w-4xl flex-col gap-10">
      <p className="text-base text-fg-secondary">{t('help.intro')}</p>

      <UserGuide />

      <section aria-labelledby="help-shortcuts" className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h2 id="help-shortcuts" className="font-display text-2xl font-semibold text-fg">
            {t('help.shortcutsTitle')}
          </h2>
          <p className="text-sm text-fg-secondary">{t('help.shortcutsDescription')}</p>
        </header>
        <ShortcutsTable />
      </section>

      <Card className="flex flex-col gap-4">
        <CardHeader
          icon={Info}
          title={t('help.aboutTitle')}
          description={t('help.aboutDescription')}
          headingLevel={2}
        />
        <div>
          <ButtonLink to="/settings/about">{t('help.aboutLink')}</ButtonLink>
        </div>
      </Card>
    </div>
  );
}
