import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockNativeRuntime, renderApp } from '@/test/render';

/** Accessible names and descriptions keep non-breaking spaces; text matchers turn them into spaces. */
const NB = '\u00a0';

const TEMPLATE_TITLES = [
  'Charge d’un condensateur (RC)',
  'Filtre passe-bas RC',
  'Circuit RLC série (passe-bande)',
  'Redressement simple alternance',
  'Amplificateur inverseur',
];

/** Waits until the simulator is known to be there, then runs the circuit and waits for its curves. */
async function runCircuit(user: ReturnType<typeof renderApp>['user']) {
  const run = await screen.findByRole('button', { name: 'Lancer la simulation' });
  await waitFor(() => {
    expect(run).toBeEnabled();
  });
  await user.click(run);
  return run;
}

describe('Phase 11: electronic simulation', () => {
  it('is reached from the sidebar and simulates the charge of a capacitor', async () => {
    const { core } = mockNativeRuntime();
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'Simulation' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Simulation' }),
    ).toBeInTheDocument();

    const template = screen.getByRole('combobox', { name: 'Circuit modèle' });
    expect(
      within(template)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(TEMPLATE_TITLES);
    const schematic = screen.getByRole('img', {
      name: `Schéma du circuit${NB}: Charge d’un condensateur (RC)`,
    });
    expect(schematic).toHaveTextContent(`R1 = 1 kΩ`);
    expect(schematic).toHaveTextContent(`C1 = 1 µF`);
    expect(
      screen.getByText(`τ = R1·C1 = 1 ms. À t = τ, V(out) atteint 63 % de E, soit 3,16 V.`),
    ).toBeInTheDocument();

    await runCircuit(user);
    const table = await screen.findByRole('table', { name: 'Valeurs remarquables' });
    expect(within(table).getByRole('row', { name: /^V\(in\)/ })).toHaveTextContent(
      `V(in)0 V5 V5 V`,
    );
    expect(within(table).getByRole('row', { name: /^V\(out\)/ })).toHaveTextContent(
      `V(out)0 V4,97 V4,97 V`,
    );
    // The curves, described for screen readers.
    expect(
      screen.getByRole('img', {
        name: `Tensions${NB}: V(in) de 0${NB}V à 5${NB}V et V(out) de 0${NB}V à 4,97${NB}V.`,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(`Calculé par ngspice en 42 ms.`)).toBeInTheDocument();
    expect(screen.getByText('Netlist générée')).toBeInTheDocument();

    // The circuit sent is a structure the native core turns into a netlist, never a netlist.
    expect(core.simulations).toEqual([
      {
        components: [
          {
            kind: 'voltage_source',
            name: 'E',
            plus: 'in',
            minus: '0',
            waveform: {
              shape: 'pulse',
              low: 0,
              high: 5,
              delay: 0,
              rise: 5e-8,
              fall: 5e-8,
              width: 0.05,
              period: 0.1,
            },
          },
          { kind: 'resistor', name: 'R1', a: 'in', b: 'out', ohms: 1000 },
          { kind: 'capacitor', name: 'C1', a: 'out', b: '0', farads: 1e-6 },
        ],
        analysis: { type: 'transient', step: 5e-6, stop: 0.005 },
      },
    ]);
  });

  it('reads values in engineering notation and explains the ones it refuses', async () => {
    mockNativeRuntime();
    const { user } = renderApp('/simulation');
    const resistance = await screen.findByRole('textbox', { name: 'R1' });
    await user.clear(resistance);
    await user.type(resistance, '2k2');
    expect(screen.getByRole('img', { name: /^Schéma du circuit/ })).toHaveTextContent(
      `R1 = 2,2 kΩ`,
    );
    expect(screen.getByText(/^τ = R1·C1 = 2,2/)).toHaveTextContent(`τ = R1·C1 = 2,2 ms.`);

    await user.clear(resistance);
    await user.type(resistance, 'abc');
    expect(resistance).toHaveAccessibleDescription(`Valeur illisible. Exemple${NB}: 1${NB}kΩ.`);
    expect(
      screen.getByText('Corrigez les valeurs pour afficher les repères théoriques.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lancer la simulation' })).toBeDisabled();

    await user.clear(resistance);
    await user.type(resistance, '0,5');
    expect(resistance).toHaveAccessibleDescription(`Valeur attendue entre 1${NB}Ω et 10${NB}MΩ.`);

    await user.clear(resistance);
    await user.type(resistance, '4,7 kOhm');
    expect(resistance).not.toHaveAccessibleDescription();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Lancer la simulation' })).toBeEnabled();
    });
  });

  it('marks the curves out of date when a value changes, then simulates the new values', async () => {
    const { core } = mockNativeRuntime();
    const { user } = renderApp('/simulation');
    const run = await runCircuit(user);
    await screen.findByRole('table', { name: 'Valeurs remarquables' });
    const stale =
      'Les valeurs ont changé depuis cette simulation. Relancez-la pour mettre les courbes à jour.';
    expect(screen.queryByText(stale)).not.toBeInTheDocument();

    const step = screen.getByRole('textbox', { name: 'Échelon E' });
    await user.clear(step);
    await user.type(step, '10');
    expect(screen.getByText(stale)).toBeInTheDocument();

    await user.click(run);
    await waitFor(() => {
      expect(screen.queryByText(stale)).not.toBeInTheDocument();
    });
    expect(core.simulations).toHaveLength(2);
    expect(core.simulations[1]?.components[0]).toMatchObject({ waveform: { high: 10 } });
  });

  it('draws the Bode diagram of a filter, gain and phase apart, with its cut-off frequency', async () => {
    const { core } = mockNativeRuntime();
    const { user } = renderApp('/simulation');
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Circuit modèle' }),
      'Filtre passe-bas RC',
    );
    expect(
      screen.getByText(
        `Fréquence de coupure fc = 1/(2π·R1·C1) = 1,59 kHz. À fc, le gain vaut −3 dB et la phase −45°.`,
      ),
    ).toBeInTheDocument();

    const run = await runCircuit(user);
    expect(
      await screen.findByRole('img', { name: /^Diagramme de Bode, gain/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /^Diagramme de Bode, phase/ })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Valeurs remarquables' });
    expect(within(table).getByRole('row', { name: /^V\(out\)/ })).toHaveTextContent(
      `V(out)0 dB à 10 Hz1,59 kHz`,
    );
    // An AC analysis shows voltages only.
    expect(screen.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual(
      ['V(in)', 'V(out)'],
    );
    expect(core.simulations[0]?.analysis).toEqual({
      type: 'ac',
      pointsPerDecade: 100,
      start: 10,
      stop: 1e6,
    });

    // The end of the range must be above its start.
    const stop = screen.getByRole('textbox', { name: 'Fréquence de fin' });
    await user.clear(stop);
    await user.type(stop, '5');
    expect(stop).toHaveAccessibleDescription('La fréquence de fin doit dépasser celle de début.');
    expect(run).toBeDisabled();
  });

  it('shows up to four curves, each keeping its hue, voltages and currents on separate charts', async () => {
    mockNativeRuntime();
    const { user } = renderApp('/simulation');
    await runCircuit(user);
    const input = await screen.findByRole('checkbox', { name: 'V(in)' });
    const output = screen.getByRole('checkbox', { name: 'V(out)' });
    const current = screen.getByRole('checkbox', { name: 'I(E)' });
    expect(input).toBeChecked();
    expect(output).toBeChecked();
    expect(current).not.toBeChecked();
    expect(screen.queryByRole('img', { name: /^Courants/ })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Le courant d’une source est compté positif quand elle le débite (convention générateur).',
      ),
    ).toBeInTheDocument();

    await user.click(current);
    expect(screen.getByRole('img', { name: /^Courants/ })).toBeInTheDocument();
    // The legend of the voltages, the first chart.
    const swatch = (curve: string) => {
      const [legend] = screen.getAllByRole('list', { name: 'Légende' });
      return legend ? within(legend).getByText(curve).firstElementChild : null;
    };
    expect(swatch('V(out)')).toHaveClass('bg-amber');
    // Hiding V(in) leaves V(out) its hue: a hue follows its curve, never its rank.
    await user.click(input);
    expect(swatch('V(out)')).toHaveClass('bg-amber');
    await user.click(output);
    expect(screen.queryByRole('img', { name: /^Tensions/ })).not.toBeInTheDocument();
    await user.click(current);
    expect(screen.getByText('Cochez une grandeur pour afficher sa courbe.')).toBeInTheDocument();
  });

  it('explains a failed simulation with the component involved and the simulator messages', async () => {
    mockNativeRuntime(
      {},
      {
        core: {
          simulationFailure: {
            outcome: 'failed',
            reason: 'singular_matrix',
            component: 'E',
            detail: 'Error: singular matrix: check node in',
            netlist: '',
          },
        },
      },
    );
    const { user } = renderApp('/simulation');
    await runCircuit(user);
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('La simulation n’a pas abouti');
    expect(failure).toHaveTextContent(
      `Le circuit n’a pas de solution unique : un nœud est isolé de la masse, ou deux sources imposent des tensions contradictoires.`,
    );
    expect(failure).toHaveTextContent(`Composant en cause : E`);
    await user.click(within(failure).getByText('Messages du simulateur'));
    expect(within(failure).getByText('Error: singular matrix: check node in')).toBeVisible();
    expect(within(failure).getByText('Netlist générée')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Valeurs remarquables' })).not.toBeInTheDocument();
  });

  it('is explained in the user guide and credited, with its licences, in About', async () => {
    const { user, unmount } = renderApp('/help');
    const guide = screen.getByRole('region', { name: 'Guide d’utilisation' });
    await user.click(within(guide).getByText('Simulation électronique'));
    const topic = within(guide).getByText('Simulation électronique').closest('details');
    expect(topic).toHaveAttribute('open');
    expect(topic).toHaveTextContent('n’exécute jamais un fichier de circuit reçu');
    unmount();

    renderApp('/settings/about');
    const credit = (await screen.findByText('ngspice')).closest('li');
    expect(credit).toHaveTextContent('BSD-3-Clause, LGPL-2.0+, MPL-2.0');
    expect(
      screen.getByText(/^Le simulateur ngspice est livré comme programme séparé/),
    ).toHaveTextContent('ngspice-47.tar.gz');
  });

  it('says why it cannot run without the simulator or outside the desktop application', async () => {
    mockNativeRuntime({}, { core: { simulationEngine: false } });
    const { unmount } = renderApp('/simulation');
    expect(
      await screen.findByText(
        'Le simulateur ngspice est introuvable. Réinstallez ARCHIVE pour le rétablir.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lancer la simulation' })).toBeDisabled();
    unmount();
  });
});
