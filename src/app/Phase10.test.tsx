import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { seedDocument, seedNote, seedWorkspace, type CoreDoubleState } from '@/test/coreDouble';
import { useToastStore } from '@/stores/toasts';
import { MOCK_READY_STATUS, mockNativeRuntime, renderApp } from '@/test/render';
import type { BackupCheck } from '@/types/bindings/BackupCheck';
import type { BackupRecord } from '@/types/bindings/BackupRecord';

/** Noon UTC: the same day in every time zone the tests may run in. */
const CREATED_AT = Date.UTC(2026, 10, 20, 12, 0);

function record(overrides: Partial<BackupRecord> = {}): BackupRecord {
  return {
    id: crypto.randomUUID(),
    path: 'C:\\Users\\Alice\\Documents\\ARCHIVE-sauvegarde-2026-11-20-1200.zip',
    createdAt: CREATED_AT,
    sizeBytes: 3_145_728,
    schemaVersion: 5,
    appVersion: '0.1.0',
    contents: {
      documents: 12,
      notes: 1,
      workspaces: 2,
      tags: 3,
      relations: 0,
      conversations: 1,
      files: 12,
    },
    verifiedAt: null,
    valid: null,
    available: true,
    ...overrides,
  };
}

function checkOf(backup: BackupRecord, problems: BackupCheck['problems'] = []): BackupCheck {
  return {
    summary: {
      appVersion: backup.appVersion,
      schemaVersion: backup.schemaVersion,
      createdAt: backup.createdAt,
      contents: backup.contents,
      sizeBytes: backup.sizeBytes,
    },
    problems,
  };
}

function itemOf(text: string | RegExp): HTMLElement {
  const history = screen.getByRole('list', { name: 'Historique' });
  const item = within(history)
    .getAllByRole('listitem')
    .find((candidate) =>
      typeof text === 'string'
        ? candidate.textContent.includes(text)
        : text.test(candidate.textContent),
    );
  if (!item) {
    throw new Error(`No backup with ${String(text)}`);
  }
  return item;
}

describe('backups', () => {
  it('creates a backup with its progress and lists what it holds', async () => {
    const electronics = seedWorkspace('Électronique');
    const course = seedDocument('cours-ne555.pdf', { workspaceId: electronics.workspace.id });
    const note = seedNote('Montage astable');
    let finish: (() => void) | undefined;
    const { calls, coreHandlers } = mockNativeRuntime(
      {
        // The core reports each element written; the backup ends when the test says so.
        backup_create: (args) => {
          const channel = args?.onProgress as { onmessage: (event: unknown) => void };
          channel.onmessage({ done: 1, total: 2 });
          return new Promise((resolve) => {
            finish = () => {
              resolve(coreHandlers.backup_create?.(args));
            };
          });
        },
      },
      {
        core: {
          workspaces: [electronics],
          documents: [course],
          notes: [note],
        } satisfies Partial<CoreDoubleState>,
      },
    );
    const { user } = renderApp('/settings/storage');
    expect(await screen.findByText('Aucune sauvegarde pour l’instant.')).toBeInTheDocument();
    expect(screen.getByText(/Les clés API n’y figurent jamais/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Créer une sauvegarde' }));
    expect(await screen.findByText(/Sauvegarde en cours.*1 \/ 2 éléments/)).toBeInTheDocument();
    finish?.();
    expect(await screen.findByText('Sauvegarde créée.')).toBeInTheDocument();
    expect(screen.queryByText(/Sauvegarde en cours/)).not.toBeInTheDocument();

    const item = itemOf('1 document · 1 note · 1 espace · 0 relation');
    expect(within(item).getByText('Non vérifiée')).toBeInTheDocument();
    expect(within(item).getByText(/ARCHIVE-sauvegarde-.*\.zip$/)).toBeInTheDocument();
    expect(screen.getByText(/^Dernière sauvegarde/)).toBeInTheDocument();
    expect(screen.getByText('Emplacement : C:\\Users\\Alice\\Documents')).toBeInTheDocument();
    expect(calls.filter((call) => call.command === 'backup_create')).toHaveLength(1);
  });

  it('verifies backups and says what is wrong with an altered one', async () => {
    const intact = record({ path: 'C:\\Sauvegardes\\intacte.zip' });
    const altered = record({
      path: 'C:\\Sauvegardes\\modifiee.zip',
      createdAt: CREATED_AT - 86_400_000,
    });
    const { core } = mockNativeRuntime(
      {},
      {
        core: {
          backups: [intact, altered],
          backupChecks: {
            [altered.id]: checkOf(altered, [
              { kind: 'altered', name: 'files/3f/0a1b2c3d-0000-4000-8000-00000000003f.pdf' },
            ]),
          },
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    await screen.findByRole('list', { name: 'Historique' });

    await user.click(within(itemOf('modifiee.zip')).getByRole('button', { name: 'Vérifier' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      /La sauvegarde du 19 novembre 2026.*ne peut pas être restaurée/,
    );
    expect(alert).toHaveTextContent(
      'Un élément a été modifié depuis la sauvegarde : files/3f/0a1b2c3d-0000-4000-8000-00000000003f.pdf.',
    );
    await waitFor(() => {
      expect(within(itemOf('modifiee.zip')).getByText('Altérée')).toBeInTheDocument();
    });
    expect(
      within(itemOf('modifiee.zip')).getByRole('button', { name: 'Restaurer…' }),
    ).toBeDisabled();
    expect(core.backups.find((backup) => backup.id === altered.id)?.valid).toBe(false);

    await user.click(within(itemOf('intacte.zip')).getByRole('button', { name: 'Vérifier' }));
    expect(
      await screen.findByText(/Sauvegarde intacte.*chaque fichier correspond à son empreinte/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(within(itemOf('intacte.zip')).getByText('Vérifiée')).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('restores a backup only after a confirmation that shows its date and contents', async () => {
    const backup = record({ valid: true, verifiedAt: CREATED_AT });
    const { calls, core } = mockNativeRuntime({}, { core: { backups: [backup] } });
    const { user } = renderApp('/settings/storage');
    await screen.findByRole('list', { name: 'Historique' });

    await user.click(within(itemOf('Vérifiée')).getByRole('button', { name: 'Restaurer…' }));
    let dialog = await screen.findByRole('dialog', {
      name: /Restaurer la sauvegarde du 20 novembre 2026/,
    });
    expect(dialog).toHaveTextContent('12 documents · 1 note · 2 espaces · 0 relation');
    expect(dialog).toHaveTextContent('vos données actuelles sont gardées');
    // The safe choice has the focus.
    expect(within(dialog).getByRole('button', { name: 'Annuler' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(calls.some((call) => call.command === 'backup_restore')).toBe(false);

    await user.click(within(itemOf('Vérifiée')).getByRole('button', { name: 'Restaurer…' }));
    dialog = await screen.findByRole('dialog', { name: /Restaurer la sauvegarde/ });
    await user.click(within(dialog).getByRole('button', { name: 'Restaurer et redémarrer' }));
    // The core prepares the restoration and restarts ARCHIVE: the interface waits for it.
    await waitFor(() => {
      expect(core.restoredBackup).toBe(backup.id);
    });
    expect(
      calls.filter((call) => call.command === 'backup_restore').map((call) => call.args?.id),
    ).toEqual([backup.id]);
  });

  it('does not restore a backup whose verification fails at the last moment', async () => {
    const backup = record();
    const { core } = mockNativeRuntime(
      {},
      {
        core: {
          backups: [backup],
          backupChecks: { [backup.id]: checkOf(backup, [{ kind: 'database_damaged' }]) },
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    await screen.findByRole('list', { name: 'Historique' });
    await user.click(within(itemOf('Non vérifiée')).getByRole('button', { name: 'Restaurer…' }));
    const dialog = await screen.findByRole('dialog', { name: /Restaurer la sauvegarde/ });
    await user.click(within(dialog).getByRole('button', { name: 'Restaurer et redémarrer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sa base de données est endommagée.',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(core.restoredBackup).toBeNull();
  });

  it('checks a backup file made elsewhere and adds it to the history', async () => {
    const elsewhere = record({ path: 'D:\\Clé USB\\ARCHIVE-sauvegarde-2026-11-20-1200.zip' });
    const { core } = mockNativeRuntime(
      {},
      {
        core: {
          backupPicks: [
            { path: elsewhere.path, check: checkOf(elsewhere) },
            {
              path: 'D:\\Clé USB\\vacances.zip',
              check: { summary: null, problems: [{ kind: 'not_a_backup' }] },
            },
          ],
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    await screen.findByText('Aucune sauvegarde pour l’instant.');

    await user.click(screen.getByRole('button', { name: 'Vérifier un fichier de sauvegarde…' }));
    expect(await screen.findByText(/Sauvegarde intacte/)).toBeInTheDocument();
    expect(within(await screen.findByRole('list', { name: 'Historique' })).getByText('Vérifiée'));
    expect(itemOf('D:\\Clé USB\\ARCHIVE-sauvegarde-2026-11-20-1200.zip')).toBeInTheDocument();

    // A ZIP that is not a backup is reported, and not remembered.
    await user.click(screen.getByRole('button', { name: 'Vérifier un fichier de sauvegarde…' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ce fichier n’est pas une sauvegarde d’ARCHIVE.',
    );
    expect(core.backups).toHaveLength(1);
  });

  it('shows a backup in its folder, and forgets it without touching the file', async () => {
    const backup = record();
    const { calls, core } = mockNativeRuntime({}, { core: { backups: [backup] } });
    const { user } = renderApp('/settings/storage');
    await screen.findByRole('list', { name: 'Historique' });

    await user.click(
      within(itemOf('Non vérifiée')).getByRole('button', { name: 'Afficher dans le dossier' }),
    );
    await waitFor(() => {
      expect(calls.some((call) => call.command === 'backup_reveal')).toBe(true);
    });
    await user.click(
      within(itemOf('Non vérifiée')).getByRole('button', { name: 'Retirer de l’historique' }),
    );
    expect(
      await screen.findByText('Retirée de l’historique. Le fichier n’a pas été touché.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Aucune sauvegarde pour l’instant.')).toBeInTheDocument();
    expect(core.backups).toEqual([]);
  });

  it('cannot verify or restore a backup whose file is gone', async () => {
    mockNativeRuntime({}, { core: { backups: [record({ available: false })] } });
    renderApp('/settings/storage');
    await screen.findByRole('list', { name: 'Historique' });
    const item = itemOf('Introuvable');
    expect(within(item).getByRole('button', { name: 'Vérifier' })).toBeDisabled();
    expect(within(item).getByRole('button', { name: 'Restaurer…' })).toBeDisabled();
    expect(within(item).getByRole('button', { name: 'Afficher dans le dossier' })).toBeDisabled();
    // It can still leave the history.
    expect(within(item).getByRole('button', { name: 'Retirer de l’historique' })).toBeEnabled();
  });
});

describe('export', () => {
  it('exports the whole base: the notes are converted to Markdown here, the core writes them', async () => {
    const electronics = seedWorkspace('Électronique');
    const course = seedDocument('cours-ne555.pdf', { workspaceId: electronics.workspace.id });
    const note = seedNote('Montage astable', { text: 'Le NE555 oscille.' });
    const { calls, core } = mockNativeRuntime(
      {},
      { core: { workspaces: [electronics], documents: [course], notes: [note] } },
    );
    const { user } = renderApp('/settings/storage');
    const scope = await screen.findByRole('combobox', { name: 'Contenu de l’export' });
    expect(scope).toHaveValue('all');
    await waitFor(() => {
      expect(within(scope).getByRole('option', { name: 'Électronique' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Exporter…' }));
    expect(await screen.findByText('Export terminé.')).toBeInTheDocument();
    expect(screen.getByText(/^Dernier export.*ARCHIVE-export-/)).toBeInTheDocument();
    expect(screen.getByText('1 document · 1 note · 1 espace · 0 relation')).toBeInTheDocument();
    const [written] = core.dataExports;
    expect(written?.scope).toEqual({ kind: 'all' });
    expect(written?.markdown).toEqual({ [note.note.id]: 'Le NE555 oscille.' });
    expect(written?.untitled).toBe('Sans titre');

    await user.click(screen.getByRole('button', { name: 'Afficher le dossier' }));
    await waitFor(() => {
      expect(calls.some((call) => call.command === 'export_reveal')).toBe(true);
    });
  });

  it('exports one workspace, and does nothing when the folder dialog is cancelled', async () => {
    const electronics = seedWorkspace('Électronique');
    const cooking = seedWorkspace('Cuisine');
    const recipe = seedNote('Crêpes', { text: 'Farine', workspaceId: cooking.workspace.id });
    const { core } = mockNativeRuntime(
      {},
      {
        core: {
          workspaces: [electronics, cooking],
          notes: [recipe, seedNote('Hors espace', { text: 'Rien' })],
          exportFolders: [null, 'D:\\Exports'],
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    const scope = await screen.findByRole('combobox', { name: 'Contenu de l’export' });
    await waitFor(() => {
      expect(within(scope).getByRole('option', { name: 'Cuisine' })).toBeInTheDocument();
    });
    await user.selectOptions(scope, 'Cuisine');

    await user.click(screen.getByRole('button', { name: 'Exporter…' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Exporter…' })).toBeEnabled();
    });
    expect(core.dataExports).toEqual([]);
    expect(screen.queryByText(/^Dernier export/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Exporter…' }));
    expect(await screen.findByText('Export terminé.')).toBeInTheDocument();
    expect(core.dataExports[0]?.scope).toEqual({ kind: 'workspace', id: cooking.workspace.id });
    // Only the notes of the workspace went through the conversion.
    expect(Object.keys(core.dataExports[0]?.markdown ?? {})).toEqual([recipe.note.id]);
    expect(core.dataExports[0]?.folder).toMatch(/^D:\\Exports\\ARCHIVE-export-Cuisine-/);
  });

  it('names the documents that could not be exported', async () => {
    const lost = seedDocument('perdu.pdf', { title: 'Document perdu' });
    mockNativeRuntime(
      {},
      {
        core: { documents: [lost, seedDocument('present.pdf')], missingFiles: [lost.document.id] },
      },
    );
    const { user } = renderApp('/settings/storage');
    await user.click(await screen.findByRole('button', { name: 'Exporter…' }));
    expect(
      await screen.findByText('Export terminé, mais des documents manquent.'),
    ).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      '1 document n’a pas été exporté : sa copie gérée est introuvable.',
    );
    expect(alert).toHaveTextContent('Document perdu');
  });
});

describe('integrity of the data', () => {
  it('says the data is sound, with what was checked', async () => {
    mockNativeRuntime({}, { core: { documents: [seedDocument('cours.pdf')] } });
    const { user } = renderApp('/settings/storage');
    await user.click(await screen.findByRole('button', { name: 'Vérifier l’intégrité' }));
    expect(await screen.findByText('Aucun problème détecté.')).toBeInTheDocument();
    expect(
      screen.getByText(
        '1 document vérifié avec son fichier, ainsi que la base de données et l’index de recherche.',
      ),
    ).toBeInTheDocument();
  });

  it('repairs what can be repaired safely, then checks again', async () => {
    const lost = seedDocument('perdu.pdf', { title: 'Cours perdu' });
    const { calls } = mockNativeRuntime(
      {},
      {
        core: {
          documents: [lost],
          integrityProblems: [
            {
              kind: 'missing_file',
              documentId: lost.document.id,
              title: 'Cours perdu',
              inTrash: false,
            },
            { kind: 'unreferenced_files', count: 2, bytes: 2048 },
            { kind: 'search_index', missing: 1, stale: 0 },
          ],
          relinkPicks: ['other', 'same'],
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    await user.click(await screen.findByRole('button', { name: 'Vérifier l’intégrité' }));
    expect(await screen.findByText('Problèmes détectés : 3')).toBeInTheDocument();
    expect(
      screen.getByText('La copie du document « Cours perdu » est introuvable.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir le document' })).toHaveAttribute(
      'href',
      `/library/${lost.document.id}`,
    );

    // The search index, built again from the data.
    await user.click(screen.getByRole('button', { name: 'Reconstruire l’index' }));
    expect(
      await screen.findByText('Index de recherche reconstruit : 1 élément indexé.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Problèmes détectés : 2')).toBeInTheDocument();

    // The files no document refers to, set aside: nothing is deleted.
    await user.click(screen.getByRole('button', { name: 'Mettre de côté' }));
    expect(
      (
        await screen.findAllByText(
          /^2 fichiers mis de côté dans .*unreferenced-files-.*\. Rien n’a été supprimé\.$/,
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(await screen.findByText('Problèmes détectés : 1')).toBeInTheDocument();

    // Another file is refused; the very same file puts the copy back.
    await user.click(screen.getByRole('button', { name: 'Retrouver le fichier…' }));
    expect(
      await screen.findByText(
        'Ce fichier n’est pas celui du document : son contenu est différent. Rien n’a été modifié.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retrouver le fichier…' })).toBeEnabled();
    });
    expect(screen.getByText('Problèmes détectés : 1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retrouver le fichier…' }));
    expect(
      await screen.findByText('La copie de « Cours perdu » est rétablie.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Aucun problème détecté.')).toBeInTheDocument();
    expect(
      calls.filter((call) => call.command === 'documents_relink_file').map((call) => call.args?.id),
    ).toEqual([lost.document.id, lost.document.id]);
  });

  it('explains a damaged database and keeps the technical detail apart', async () => {
    mockNativeRuntime(
      {},
      {
        core: {
          integrityProblems: [
            { kind: 'database_damaged', detail: '*** in database main ***\nPage 12: btree' },
          ],
        },
      },
    );
    const { user } = renderApp('/settings/storage');
    await user.click(await screen.findByRole('button', { name: 'Vérifier l’intégrité' }));
    expect(
      await screen.findByText(
        'La base de données est endommagée. ARCHIVE ne la modifie pas : si des éléments manquent ou ne s’ouvrent plus, restaurez une sauvegarde récente.',
      ),
    ).toBeInTheDocument();
    const detail = screen.getByText('Détail technique');
    expect(detail.closest('details')).toHaveTextContent('Page 12: btree');
  });
});

describe('restoration at start', () => {
  const KEPT =
    'C:\\Users\\Alice\\AppData\\Local\\io.github.lebendo91.archive\\backups\\before-restore-1';

  it('says once that the backup was restored and where the replaced data is', async () => {
    mockNativeRuntime({
      app_status: () => ({
        ...MOCK_READY_STATUS,
        restore: { applied: true, backupCreatedAt: CREATED_AT, keptIn: KEPT },
      }),
    });
    const { user } = renderApp('/');
    const notice = await screen.findByText(/La sauvegarde du 20 novembre 2026.*a été restaurée/);
    expect(notice).toHaveTextContent(`Les données remplacées sont gardées dans ${KEPT}.`);
    await user.click(screen.getByRole('link', { name: 'Paramètres' }));
    await screen.findByRole('heading', { level: 1, name: 'Général' });
    // Told once, and long enough to note the folder: moving through the application does not tell it again.
    const told = useToastStore
      .getState()
      .toasts.filter((item) => item.title.includes('a été restaurée'));
    expect(told).toHaveLength(1);
    expect(told[0]?.duration).toBeGreaterThanOrEqual(30_000);
  });

  it('says when a restoration could not be applied and the data stayed as it was', async () => {
    mockNativeRuntime({
      app_status: () => ({
        ...MOCK_READY_STATUS,
        restore: { applied: false, backupCreatedAt: CREATED_AT + 1, keptIn: null },
      }),
    });
    renderApp('/');
    expect(
      await screen.findByText(
        'La restauration n’a pas pu être appliquée : vos données actuelles sont inchangées.',
      ),
    ).toBeInTheDocument();
  });

  it('says where the data is when a failed restoration could not put everything back', async () => {
    mockNativeRuntime({
      app_status: () => ({
        ...MOCK_READY_STATUS,
        restore: { applied: false, backupCreatedAt: CREATED_AT + 2, keptIn: KEPT },
      }),
    });
    renderApp('/');
    expect(
      await screen.findByText(/rien n’a été supprimé, elle est gardée dans/),
    ).toHaveTextContent(KEPT);
  });
});

describe('settings (specification §15)', () => {
  it('saves the startup page, and sends new content to the default workspace', async () => {
    const research = seedWorkspace('Recherche');
    const old = seedWorkspace('Ancien', { isArchived: true });
    const { calls, settings } = mockNativeRuntime({}, { core: { workspaces: [research, old] } });
    const { user } = renderApp('/settings');
    await screen.findByRole('heading', { level: 1, name: 'Général' });

    const startup = screen.getByRole('group', { name: 'Au démarrage' });
    expect(within(startup).getByRole('radio', { name: /Vue d’ensemble/ })).toBeChecked();
    await user.click(within(startup).getByRole('radio', { name: /Bibliothèque/ }));
    await waitFor(() => {
      expect(settings.startupPage).toBe('library');
    });
    expect(within(startup).getByRole('radio', { name: /Bibliothèque/ })).toBeChecked();

    // Only the workspaces new content can go into: the archived one is not offered.
    const chooser = screen.getByRole('combobox', { name: 'Espace de travail par défaut' });
    expect(
      within(chooser)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Aucun\u00a0: hors de tout espace de travail', 'Recherche']);
    await user.selectOptions(chooser, 'Recherche');
    await waitFor(() => {
      expect(settings.defaultWorkspace).toBe(research.workspace.id);
    });

    // A note created outside any workspace goes there, and so do documents imported outside a workspace.
    await user.click(screen.getByRole('link', { name: 'Notes' }));
    await screen.findByRole('heading', { level: 1, name: 'Notes' });
    const [newNote] = within(screen.getByRole('main')).getAllByRole('button', {
      name: 'Nouvelle note',
    });
    if (!newNote) {
      throw new Error('The Notes page has no button to create a note');
    }
    await user.click(newNote);
    await waitFor(() => {
      expect(calls.find((call) => call.command === 'notes_create')?.args).toMatchObject({
        input: { workspaceId: research.workspace.id },
      });
    });
    await user.click(screen.getByRole('link', { name: 'Bibliothèque' }));
    await user.click(await screen.findByRole('button', { name: 'Importer' }));
    await waitFor(() => {
      expect(calls.find((call) => call.command === 'documents_import_pick')?.args).toMatchObject({
        target: { workspaceId: research.workspace.id },
      });
    });

    // Back to none: content created outside a workspace stays outside any workspace.
    await user.click(screen.getByRole('link', { name: 'Paramètres' }));
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Espace de travail par défaut' }),
      '',
    );
    await waitFor(() => {
      expect(settings.defaultWorkspace).toBeNull();
    });
    expect(calls.filter((call) => call.command === 'settings_update').at(-1)?.args).toEqual({
      patch: { defaultWorkspace: null },
    });
  });

  it('offers to create a workspace when there is none to choose', async () => {
    mockNativeRuntime();
    const { user } = renderApp('/settings');
    expect(
      await screen.findByText('Aucun espace de travail actif pour le moment.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Créer un espace de travail' }));
    expect(await screen.findByRole('dialog', { name: 'Nouvel espace de travail' })).toBeVisible();
  });

  it('shows notifications longer or until closed, and confirmations only when wanted', async () => {
    const { settings } = mockNativeRuntime();
    const { user } = renderApp('/settings');
    await screen.findByRole('heading', { level: 1, name: 'Général' });
    const toasts = () => useToastStore.getState().toasts;

    await user.click(screen.getByRole('radio', { name: /Jusqu’à leur fermeture/ }));
    await waitFor(() => {
      expect(settings.notificationDuration).toBe('until_closed');
    });
    // The confirmation of this very change already stays until it is closed.
    await waitFor(() => {
      expect(toasts().at(-1)).toMatchObject({ title: 'Réglage enregistré.', duration: Infinity });
    });

    await user.click(screen.getByRole('radio', { name: /Prolongée/ }));
    await waitFor(() => {
      expect(toasts().at(-1)?.duration).toBe(10_000);
    });

    useToastStore.setState({ toasts: [] });
    await user.click(
      screen.getByRole('checkbox', { name: 'Afficher les confirmations des actions réussies' }),
    );
    await waitFor(() => {
      expect(settings.notificationConfirmations).toBe(false);
    });
    await user.click(screen.getByRole('radio', { name: /Standard/ }));
    await waitFor(() => {
      expect(settings.notificationDuration).toBe('standard');
    });
    expect(toasts()).toEqual([]);
    // Errors, warnings and what is told nowhere else are always shown.
    const { toast } = await import('@/stores/toasts');
    toast.error('Échec');
    toast.warning('Attention');
    toast.success('Données gardées dans C:\\backups', { essential: true });
    toast.success('Enregistré');
    expect(toasts().map((item) => item.title)).toEqual([
      'Échec',
      'Attention',
      'Données gardées dans C:\\backups',
    ]);
  });

  it('enlarges the whole interface and reduces the animations at once', async () => {
    const { settings } = mockNativeRuntime();
    const { user } = renderApp('/settings/appearance');
    await screen.findByRole('heading', { level: 1, name: 'Apparence' });
    expect(screen.queryByText('Bientôt disponible')).not.toBeInTheDocument();
    const root = document.documentElement;

    await user.click(screen.getByRole('radio', { name: /Très grande/ }));
    expect(root.style.fontSize).toBe('125%');
    await waitFor(() => {
      expect(settings.textSize).toBe('larger');
    });
    await user.click(screen.getByRole('radio', { name: /Toujours réduites/ }));
    expect(root.dataset.motion).toBe('reduced');

    await user.click(screen.getByRole('radio', { name: /Standard/ }));
    await user.click(screen.getByRole('radio', { name: /Suivre le système/ }));
    expect(root.style.fontSize).toBe('');
    expect(root.dataset.motion).toBeUndefined();
    await waitFor(() => {
      expect([settings.textSize, settings.motion]).toEqual(['standard', 'system']);
    });
  });

  it('puts the choice back when the core refuses it', async () => {
    mockNativeRuntime({
      settings_update: () => {
        // The shape of the errors of the native core (a plain object, as Tauri sends it).
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw { code: 'invalid_input', message: 'refused' };
      },
    });
    const { user } = renderApp('/settings/appearance');
    await screen.findByRole('heading', { level: 1, name: 'Apparence' });
    await user.click(screen.getByRole('radio', { name: /Grande \(/ }));
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Standard/ })).toBeChecked();
    });
    expect(document.documentElement.style.fontSize).toBe('');
  });
});
