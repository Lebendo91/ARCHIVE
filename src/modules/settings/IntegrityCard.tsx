import { useState, type ReactNode } from 'react';
import {
  CircleAlert,
  CircleCheck,
  FileSearch,
  FolderInput,
  RefreshCw,
  ShieldCheck,
  SquareArrowOutUpRight,
} from 'lucide-react';
import { Button, ButtonLink, Card } from '@/components/ui';
import { formatDateTime, formatFileSize, formatNumber, useI18n } from '@/i18n';
import { relinkDocumentFile } from '@/services/documents';
import { errorMessageKey } from '@/services/errors';
import { useIntegrityCheck } from '@/services/queries';
import {
  rebuildSearchIndex,
  setAsideUnreferencedFiles,
  type IntegrityProblem,
} from '@/services/storage';
import { toast } from '@/stores/toasts';

type Repair = (key: string, action: () => Promise<void>) => void;

function ProblemItem({
  problem,
  busy,
  repair,
}: {
  problem: IntegrityProblem;
  busy: string | null;
  repair: Repair;
}) {
  const { t, tCount, locale } = useI18n();
  const actions = (children: ReactNode) => (
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  );

  switch (problem.kind) {
    case 'database_damaged':
      return (
        <>
          <p>{t('settings.storage.integrity.databaseDamaged')}</p>
          <details className="text-xs text-fg-secondary">
            <summary className="cursor-pointer">
              {t('settings.storage.integrity.technicalDetail')}
            </summary>
            <pre className="mt-1 font-mono break-all whitespace-pre-wrap">{problem.detail}</pre>
          </details>
        </>
      );
    case 'broken_references':
      return (
        <p>
          {tCount('settings.storage.integrity.brokenReferences', problem.count, {
            table: problem.table,
          })}
        </p>
      );
    case 'missing_file':
    case 'altered_file': {
      const key = `relink:${problem.documentId}`;
      return (
        <>
          <p>
            {t(
              problem.kind === 'missing_file'
                ? 'settings.storage.integrity.missingFile'
                : 'settings.storage.integrity.alteredFile',
              { title: problem.title },
            )}
            {problem.inTrash ? ` ${t('settings.storage.integrity.inTrash')}` : null}
          </p>
          {actions(
            <>
              <Button
                size="sm"
                icon={FileSearch}
                loading={busy === key}
                disabled={busy !== null && busy !== key}
                onClick={() => {
                  repair(key, async () => {
                    const restored = await relinkDocumentFile(problem.documentId);
                    if (restored === true) {
                      toast.success(
                        t('settings.storage.integrity.relinked', { title: problem.title }),
                      );
                    } else if (restored === false) {
                      toast.error(t('settings.storage.integrity.notTheSameFile'));
                    }
                  });
                }}
              >
                {t('settings.storage.integrity.relink')}
              </Button>
              {problem.inTrash ? null : (
                <ButtonLink
                  to={`/library/${problem.documentId}`}
                  size="sm"
                  variant="ghost"
                  icon={SquareArrowOutUpRight}
                >
                  {t('settings.storage.integrity.openDocument')}
                </ButtonLink>
              )}
            </>,
          )}
        </>
      );
    }
    case 'more_files':
      return <p>{tCount('settings.storage.integrity.moreFiles', problem.count)}</p>;
    case 'unreferenced_files':
      return (
        <>
          <p>
            {tCount('settings.storage.integrity.unreferencedFiles', problem.count, {
              size: formatFileSize(problem.bytes, locale),
            })}
          </p>
          {actions(
            <Button
              size="sm"
              icon={FolderInput}
              loading={busy === 'set-aside'}
              disabled={busy !== null && busy !== 'set-aside'}
              onClick={() => {
                repair('set-aside', async () => {
                  const moved = await setAsideUnreferencedFiles();
                  if (moved.folder !== null) {
                    // Where the files went is told nowhere else.
                    toast.success(
                      tCount('settings.storage.integrity.setAsideDone', moved.count, {
                        folder: moved.folder,
                      }),
                      { essential: true },
                    );
                  }
                });
              }}
            >
              {t('settings.storage.integrity.setAside')}
            </Button>,
          )}
        </>
      );
    case 'search_index':
      return (
        <>
          <p>
            {t('settings.storage.integrity.searchIndex', {
              missing: formatNumber(problem.missing, locale),
              stale: formatNumber(problem.stale, locale),
            })}
          </p>
          {actions(
            <Button
              size="sm"
              icon={RefreshCw}
              loading={busy === 'rebuild'}
              disabled={busy !== null && busy !== 'rebuild'}
              onClick={() => {
                repair('rebuild', async () => {
                  const indexed = await rebuildSearchIndex();
                  toast.success(tCount('settings.storage.integrity.rebuilt', indexed));
                });
              }}
            >
              {t('settings.storage.integrity.rebuild')}
            </Button>,
          )}
        </>
      );
  }
}

function problemKey(problem: IntegrityProblem, index: number): string {
  return 'documentId' in problem
    ? `${problem.kind}:${problem.documentId}`
    : `${problem.kind}:${index}`;
}

/**
 * Integrity of the data (specification §5.2 and §18.4): the database, the copy of each document and the search
 * index, in words the user understands, each problem with the safe repair it allows. The check only reads; a
 * repair runs on request, deletes nothing, and the check runs again after it.
 */
export function IntegrityCard() {
  const { t, tCount, locale } = useI18n();
  const check = useIntegrityCheck();
  const report = check.data;
  const [busy, setBusy] = useState<string | null>(null);

  const runCheck = () => {
    check.mutate(undefined, {
      onError: (error) => {
        toast.error(t(errorMessageKey(error)));
      },
    });
  };

  const repair: Repair = (key, action) => {
    setBusy(key);
    action()
      .then(runCheck)
      .catch((error: unknown) => {
        toast.error(t(errorMessageKey(error)));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-1">
          <h3 className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
            {t('settings.storage.integrityTitle')}
          </h3>
          <p className="max-w-2xl text-sm text-fg-secondary">
            {t('settings.storage.integrityDescription')}
          </p>
        </div>
        <Button icon={ShieldCheck} loading={check.isPending} onClick={runCheck}>
          {t('settings.storage.integrityRun')}
        </Button>
      </div>
      {report ? (
        <div role="status" className="flex flex-col gap-3">
          {report.ok ? (
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 text-sm text-success">
                <CircleCheck size={16} />
                {t('settings.storage.integrityOk')}
              </p>
              <p className="text-sm text-fg-secondary">
                {tCount('settings.storage.integrityChecked', report.documents)}
              </p>
            </div>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm text-warning">
                <CircleAlert size={16} />
                {t('settings.storage.integrityProblems', { count: report.problems.length })}
              </p>
              <ul className="flex flex-col divide-y divide-line-subtle rounded-control border border-line">
                {report.problems.map((problem, index) => (
                  <li
                    key={problemKey(problem, index)}
                    className="flex flex-col gap-2 p-3 text-sm text-fg"
                  >
                    <ProblemItem problem={problem} busy={busy} repair={repair} />
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="text-xs text-fg-secondary">
            {t('settings.storage.integrityCheckedAt', {
              date: formatDateTime(new Date(report.checkedAt), locale),
            })}
          </p>
        </div>
      ) : null}
    </Card>
  );
}
