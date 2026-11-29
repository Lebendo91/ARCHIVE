import { coreState, expect, expectNoViolations, seedCore, test } from './fixtures';

test.describe('Electronic simulation', () => {
  test('simulates a template circuit, reads its curves with the crosshair, and passes the accessibility audit', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Simulation' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Simulation');
    const run = page.getByRole('button', { name: 'Lancer la simulation' });
    await expect(run).toBeEnabled();
    await expectNoViolations(page, 'simulation before a run');

    await run.click();
    const voltages = page.getByRole('img', { name: /^Tensions/ });
    await expect(voltages).toBeVisible();
    await expect(page.getByRole('table', { name: 'Valeurs remarquables' })).toBeVisible();
    await expectNoViolations(page, 'simulation results');

    // The crosshair reads the values under the pointer, and goes away with it.
    const box = await voltages.boundingBox();
    expect(box).not.toBeNull();
    await voltages.hover({ position: { x: (box?.width ?? 0) * 0.4, y: (box?.height ?? 0) / 2 } });
    const figure = page.getByRole('figure', { name: 'Tensions' });
    const readout = figure.getByText(/^[\d,]+\sms$/);
    await expect(readout).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(readout).toBeHidden();

    // From the keyboard: another template, run with Enter.
    await page
      .getByRole('combobox', { name: 'Circuit modèle' })
      .selectOption({ label: 'Filtre passe-bas RC' });
    await expect(voltages).toBeHidden();
    await run.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('img', { name: /^Diagramme de Bode, gain/ })).toBeVisible();
    await expect(page.getByRole('img', { name: /^Diagramme de Bode, phase/ })).toBeVisible();
    await expect(
      page
        .getByRole('table', { name: 'Valeurs remarquables' })
        .getByRole('row', { name: /V\(out\)/ }),
    ).toContainText('1,59 kHz');
    expect((await coreState(page)).simulations.map((circuit) => circuit.analysis.type)).toEqual([
      'transient',
      'ac',
    ]);
    await expectNoViolations(page, 'Bode diagram');
  });

  test('explains a simulation that fails', async ({ page }) => {
    await seedCore(page, {
      simulationFailure: {
        outcome: 'failed',
        reason: 'timed_out',
        detail: 'ngspice stopped after 30 s',
        netlist: '',
      },
    });
    await page.goto('/#/simulation');
    await page.getByRole('button', { name: 'Lancer la simulation' }).click();
    const failure = page.getByRole('alert');
    await expect(failure).toContainText('La simulation a duré plus de 30');
    await failure.getByText('Messages du simulateur').click();
    await expect(failure.getByText('ngspice stopped after 30 s')).toBeVisible();
    await expectNoViolations(page, 'simulation failure');
  });
});
