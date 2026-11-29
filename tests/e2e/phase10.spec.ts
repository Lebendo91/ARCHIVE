import { coreState, expect, expectNoViolations, failNextCommand, seedCore, test } from './fixtures';
import { seedDocument, seedNote, seedWorkspace } from '../../src/test/coreDouble';

/** Noon UTC: the same day in every time zone the tests may run in. */
const CREATED_AT = Date.UTC(2026, 10, 20, 12, 0);

function knowledgeBase() {
  const electronics = seedWorkspace('Électronique', { color: 'blue', icon: 'cpu' });
  return {
    workspaces: [electronics],
    documents: [seedDocument('cours-ne555.pdf', { workspaceId: electronics.workspace.id })],
    notes: [seedNote('Montage astable')],
  };
}

test.describe('Backups', () => {
  test('creates, verifies and restores a backup after a confirmation, and passes the accessibility audit', async ({
    page,
  }) => {
    await seedCore(page, knowledgeBase());
    await page.goto('/#/settings/storage');
    await expect(page.getByText('Aucune sauvegarde pour l’instant.')).toBeVisible();
    await expectNoViolations(page, 'storage settings without backup');

    // A write that fails is reported, and nothing is added to the history.
    await failNextCommand(page, 'backup_create', 'io');
    await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
    await expect(
      page.getByText('Un fichier ou un dossier est inaccessible.').first(),
    ).toBeVisible();
    expect((await coreState(page)).backups).toEqual([]);

    await page.getByRole('button', { name: 'Créer une sauvegarde' }).click();
    await expect(page.getByText('Sauvegarde créée.').first()).toBeVisible();
    const history = page.getByRole('list', { name: 'Historique' });
    const item = history.getByRole('listitem');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('1 document · 1 note · 1 espace · 0 relation');
    await expect(item.getByText('Non vérifiée')).toBeVisible();

    await item.getByRole('button', { name: 'Vérifier' }).click();
    await expect(page.getByText(/^Sauvegarde intacte/).first()).toBeVisible();
    await expect(item.getByText('Vérifiée')).toBeVisible();
    await expectNoViolations(page, 'storage settings with a verified backup');

    // Cancelled: nothing is prepared.
    await item.getByRole('button', { name: 'Restaurer…' }).click();
    const dialog = page.getByRole('dialog', { name: /Restaurer la sauvegarde du/ });
    await expect(dialog).toContainText('1 document · 1 note · 1 espace · 0 relation');
    await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeFocused();
    await expectNoViolations(page, 'restore confirmation');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect((await coreState(page)).restoredBackup).toBeNull();

    await item.getByRole('button', { name: 'Restaurer…' }).click();
    await dialog.getByRole('button', { name: 'Restaurer et redémarrer' }).click();
    const [backup] = (await coreState(page)).backups;
    await expect.poll(async () => (await coreState(page)).restoredBackup).toBe(backup?.id);
  });

  test('reports a damaged backup and a file that is not one, and keeps the history after a reload', async ({
    page,
  }) => {
    const base = {
      id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      createdAt: CREATED_AT,
      sizeBytes: 3_145_728,
      schemaVersion: 5,
      appVersion: '0.1.0',
      contents: {
        documents: 12,
        notes: 1,
        workspaces: 2,
        tags: 3,
        relations: 4,
        conversations: 1,
        files: 12,
      },
      verifiedAt: null,
      valid: null,
      available: true,
    };
    const damaged = { ...base, path: 'C:\\Sauvegardes\\ARCHIVE-sauvegarde-2026-11-20-1200.zip' };
    await seedCore(page, {
      backups: [damaged],
      backupChecks: {
        [damaged.id]: {
          summary: {
            appVersion: base.appVersion,
            schemaVersion: base.schemaVersion,
            createdAt: base.createdAt,
            contents: base.contents,
            sizeBytes: base.sizeBytes,
          },
          problems: [
            { kind: 'altered', name: 'files/e7/7c9e6679-7425-40de-944b-e07fc1f90ae7.pdf' },
          ],
        },
      },
      backupPicks: [
        {
          path: 'D:\\vacances.zip',
          check: { summary: null, problems: [{ kind: 'not_a_backup' }] },
        },
      ],
    });
    await page.goto('/#/settings/storage');
    const item = page.getByRole('list', { name: 'Historique' }).getByRole('listitem');
    await expect(item).toContainText('12 documents · 1 note · 2 espaces · 4 relations');

    await item.getByRole('button', { name: 'Vérifier' }).click();
    const problems = page.getByRole('alert').filter({ hasText: /ne peut pas être restauré/ });
    await expect(problems).toContainText('La sauvegarde du 20 novembre 2026');
    await expect(problems).toContainText('Un élément a été modifié depuis la sauvegarde');
    await expect(item.getByText('Altérée')).toBeVisible();
    await expect(item.getByRole('button', { name: 'Restaurer…' })).toBeDisabled();
    await expectNoViolations(page, 'damaged backup');

    await page.getByRole('button', { name: 'Vérifier un fichier de sauvegarde…' }).click();
    await expect(problems).toContainText('Ce fichier ne peut pas être restauré');
    await expect(problems).toContainText('Ce fichier n’est pas une sauvegarde d’ARCHIVE.');
    await expect(item).toHaveCount(1);

    // The history is kept by the core: a reload shows the same.
    await page.reload();
    await expect(item.getByText('Altérée')).toBeVisible();
  });
});

test.describe('Export', () => {
  test('exports a workspace in open formats, and passes the accessibility audit', async ({
    page,
  }) => {
    const base = knowledgeBase();
    const [electronics] = base.workspaces;
    const inWorkspace = seedNote('Montage astable', {
      text: 'Le NE555 oscille.',
      workspaceId: electronics?.workspace.id ?? null,
    });
    await seedCore(page, {
      ...base,
      notes: [...base.notes, inWorkspace],
      exportFolders: ['D:\\Exports'],
    });
    await page.goto('/#/settings/storage');
    const scope = page.getByRole('combobox', { name: 'Contenu de l’export' });
    await expect(scope).toHaveValue('all');
    await expect(scope.getByRole('option', { name: 'Électronique' })).toBeAttached();
    await page.getByRole('heading', { name: 'Exporter vos données' }).scrollIntoViewIfNeeded();
    await expectNoViolations(page, 'export card');

    await scope.selectOption({ label: 'Électronique' });
    await page.getByRole('button', { name: 'Exporter…' }).click();
    await expect(page.getByText('Export terminé.').first()).toBeVisible();
    await expect(page.getByText(/^Dernier export.*ARCHIVE-export-Électronique-/)).toBeVisible();
    await expect(page.getByText('1 document · 1 note · 1 espace · 0 relation')).toBeVisible();
    const [written] = (await coreState(page)).dataExports;
    expect(written?.scope).toEqual({ kind: 'workspace', id: electronics?.workspace.id });
    // The note of the workspace, converted to Markdown in the interface.
    expect(written?.markdown).toEqual({ [inWorkspace.note.id]: 'Le NE555 oscille.' });
    await expectNoViolations(page, 'export done');
  });
});

test.describe('Integrity', () => {
  test('explains the problems found and repairs them, and passes the accessibility audit', async ({
    page,
  }) => {
    const lost = seedDocument('perdu.pdf', { title: 'Cours perdu' });
    await seedCore(page, {
      documents: [lost],
      integrityProblems: [
        {
          kind: 'missing_file',
          documentId: lost.document.id,
          title: 'Cours perdu',
          inTrash: false,
        },
        { kind: 'unreferenced_files', count: 3, bytes: 4096 },
        { kind: 'search_index', missing: 1, stale: 2 },
      ],
      relinkPicks: ['same'],
    });
    await page.goto('/#/settings/storage');
    await page.getByRole('button', { name: 'Vérifier l’intégrité' }).click();
    await expect(page.getByText(/^Problèmes détectés.*3$/)).toBeVisible();
    await expect(
      page.getByText('La copie du document « Cours perdu » est introuvable.'),
    ).toBeVisible();
    await expectNoViolations(page, 'integrity problems');

    await page.getByRole('button', { name: 'Reconstruire l’index' }).click();
    await expect(page.getByText(/^Problèmes détectés.*2$/)).toBeVisible();
    await page.getByRole('button', { name: 'Mettre de côté' }).click();
    await expect(page.getByText(/^Problèmes détectés.*1$/)).toBeVisible();
    await page.getByRole('button', { name: 'Retrouver le fichier…' }).click();
    await expect(page.getByText('Aucun problème détecté.')).toBeVisible();
    expect((await coreState(page)).integrityProblems).toEqual([]);
    await expectNoViolations(page, 'integrity sound');
  });
});

test.describe('Settings', () => {
  test('opens after a restart on the chosen page, with the chosen text size, animations and workspace', async ({
    page,
  }) => {
    const base = knowledgeBase();
    const electronicsId = base.workspaces[0]?.workspace.id;
    await seedCore(page, base);
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { level: 1, name: 'Général' })).toBeVisible();
    await expectNoViolations(page, 'general settings');
    await page.getByRole('radio', { name: /Bibliothèque/ }).check();
    await page
      .getByRole('combobox', { name: 'Espace de travail par défaut' })
      .selectOption({ label: 'Électronique' });
    // The confirmations of these choices go away by themselves, as a user would see them do.
    const closeButtons = page.getByRole('button', { name: 'Fermer la notification' });
    const closeNotification = async () => {
      await closeButtons.click();
      await expect(closeButtons).toHaveCount(0);
    };
    await expect(closeButtons).toHaveCount(0, { timeout: 10_000 });
    await page.getByRole('radio', { name: /Jusqu’à leur fermeture/ }).check();
    await expect(page.getByRole('radio', { name: /Jusqu’à leur fermeture/ })).toBeChecked();
    // From now on they stay until they are closed.
    await page.waitForTimeout(6_000);
    await expect(closeButtons).toHaveCount(1);
    await closeNotification();

    await page.getByRole('link', { name: 'Apparence' }).click();
    await page.getByRole('radio', { name: /Grande \(/ }).check();
    await closeNotification();
    await page.getByRole('radio', { name: /Toujours réduites/ }).check();
    await closeNotification();
    await expect(page.locator('html')).toHaveCSS('font-size', '18px');
    await expectNoViolations(page, 'appearance settings');

    // A restart: the address names no page. The settings come back from the core.
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Bibliothèque' })).toBeVisible();
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.locator('html')).toHaveCSS('font-size', '18px');
    // Animations reduced: a transition of 150 ms is now near instant.
    const transition = await page
      .getByRole('link', { name: 'Notes' })
      .first()
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    expect(Number.parseFloat(transition)).toBeLessThan(0.001);
    await expectNoViolations(page, 'library with larger text');

    // A note created outside any workspace goes to the default workspace.
    await page.getByRole('link', { name: 'Notes' }).first().click();
    await page.getByRole('main').getByRole('button', { name: 'Nouvelle note' }).first().click();
    await expect(page).toHaveURL(/#\/notes\/[^/]+$/);
    const notes = (await coreState(page)).notes;
    expect(electronicsId).toBeDefined();
    expect(notes.at(-1)?.note.workspaceId).toBe(electronicsId);
  });
});
