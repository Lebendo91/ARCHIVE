import { CircleAlert, FolderOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Card, Skeleton } from '@/components/ui';
import { formatFileSize, useI18n, type MessageKey } from '@/i18n';
import { MemoryOverviewCard } from '@/modules/memory/MemoryOverviewCard';
import { errorMessageKey } from '@/services/errors';
import { useOpenStorageFolder, useStorageOverview } from '@/services/queries';
import type { StorageFolder, StorageOverview } from '@/services/storage';
import { toast } from '@/stores/toasts';
import { BackupsCard } from './BackupsCard';
import { ExportCard } from './ExportCard';
import { IntegrityCard } from './IntegrityCard';
import { SettingsSection } from './SettingsPanels';

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h3 className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
      {children}
    </h3>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line-subtle py-3 last:border-b-0">
      <dt className="shrink-0 text-sm text-fg-secondary">{label}</dt>
      <dd className="flex min-w-0 items-center gap-3 text-right text-sm text-fg">{children}</dd>
    </div>
  );
}

const LOCATIONS: readonly {
  labelKey: MessageKey;
  path: (overview: StorageOverview) => string;
  folder?: StorageFolder;
}[] = [
  { labelKey: 'settings.storage.locations.data', path: (o) => o.dataDir, folder: 'data' },
  { labelKey: 'settings.storage.locations.database', path: (o) => o.databaseFile },
  { labelKey: 'settings.storage.locations.files', path: (o) => o.filesDir, folder: 'files' },
  { labelKey: 'settings.storage.locations.backups', path: (o) => o.backupsDir, folder: 'backups' },
  { labelKey: 'settings.storage.locations.logs', path: (o) => o.logsDir, folder: 'logs' },
];

function Locations({ overview }: { overview: StorageOverview }) {
  const { t } = useI18n();
  const openFolder = useOpenStorageFolder();
  return (
    <Card>
      <SectionTitle>{t('settings.storage.locationsTitle')}</SectionTitle>
      <dl className="mt-2">
        {LOCATIONS.map(({ labelKey, path, folder }) => (
          <Row key={labelKey} label={t(labelKey)}>
            <code className="min-w-0 font-mono text-xs break-all text-fg">{path(overview)}</code>
            {folder ? (
              <Button
                size="sm"
                icon={FolderOpen}
                aria-label={t('settings.storage.openLabel', { folder: t(labelKey) })}
                onClick={() => {
                  openFolder.mutate(folder, {
                    onError: (error) => {
                      toast.error(t(errorMessageKey(error)));
                    },
                  });
                }}
              >
                {t('settings.storage.open')}
              </Button>
            ) : null}
          </Row>
        ))}
      </dl>
    </Card>
  );
}

function Usage({ overview }: { overview: StorageOverview }) {
  const { t, tCount, locale } = useI18n();
  const size = (bytes: number) => formatFileSize(bytes, locale);
  const disk =
    overview.diskAvailableBytes !== null && overview.diskTotalBytes !== null
      ? t('settings.storage.usage.diskFreeValue', {
          free: size(overview.diskAvailableBytes),
          total: size(overview.diskTotalBytes),
        })
      : t('settings.storage.usage.unknown');
  return (
    <Card>
      <SectionTitle>{t('settings.storage.usageTitle')}</SectionTitle>
      <dl className="mt-2">
        <Row label={t('settings.storage.usage.database')}>{size(overview.databaseBytes)}</Row>
        <Row label={t('settings.storage.usage.files')}>
          <span className="text-fg-secondary">
            {tCount('settings.storage.usage.filesCount', overview.filesCount)}
          </span>
          <span>{size(overview.filesBytes)}</span>
        </Row>
        <Row label={t('settings.storage.usage.backups')}>{size(overview.backupsBytes)}</Row>
        <Row label={t('settings.storage.usage.logs')}>{size(overview.logsBytes)}</Row>
        <Row label={t('settings.storage.usage.total')}>
          <span className="font-semibold">{size(overview.totalBytes)}</span>
        </Row>
        <Row label={t('settings.storage.usage.diskFree')}>{disk}</Row>
      </dl>
    </Card>
  );
}

/**
 * Storage section (specification §15.3): real locations and sizes, folder access, integrity check, and the
 * processing of the memory engine.
 */
export function StorageSettings() {
  const { t } = useI18n();
  const overview = useStorageOverview();

  return (
    <SettingsSection
      titleKey="settings.sections.storage"
      descriptionKey="settings.storage.description"
    >
      {overview.isPending ? (
        <Card className="flex flex-col gap-3" aria-busy="true">
          <Skeleton surface="raised" className="h-4 w-1/3" />
          <Skeleton surface="raised" className="h-4 w-2/3" />
          <Skeleton surface="raised" className="h-4 w-1/2" />
        </Card>
      ) : overview.isError ? (
        <Card>
          <p className="flex items-start gap-2 text-sm text-fg-secondary">
            <span className="flex h-5 shrink-0 items-center text-warning">
              <CircleAlert size={16} />
            </span>
            {t(errorMessageKey(overview.error))}
          </p>
        </Card>
      ) : (
        <>
          <Locations overview={overview.data} />
          <Usage overview={overview.data} />
          <IntegrityCard />
          <MemoryOverviewCard />
        </>
      )}
      <BackupsCard />
      <ExportCard />
    </SettingsSection>
  );
}
