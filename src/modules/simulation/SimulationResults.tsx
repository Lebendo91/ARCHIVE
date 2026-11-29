import { useState } from 'react';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import { Card } from '@/components/ui';
import { formatList, useI18n, type MessageKey } from '@/i18n';
import type { Signal, SimulationOutcome, SimulationResult } from '@/services/simulation';
import { cn } from '@/utils/cn';
import { cutoffs, decibels } from './chart';
import { Oscilloscope, SWATCH, TONES, type Tone, type Trace } from './Oscilloscope';
import type { Template } from './templates';
import { formatQuantity } from './units';

/** Curves shown together, one hue each. */
const SHOWN_MAX = TONES.length;

function signalId(signal: Signal): string {
  return `${signal.quantity}:${signal.of}`;
}

function signalLabel(signal: Signal): string {
  return signal.quantity === 'voltage' ? `V(${signal.of})` : `I(${signal.of})`;
}

/** The curves shown first: the voltages of the template's probes, one hue each in the fixed order. */
function initialSelection(template: Template, signals: readonly Signal[]): Record<string, Tone> {
  const selection: Record<string, Tone> = {};
  let next = 0;
  for (const probe of template.probes) {
    const signal = signals.find(
      (candidate) => candidate.quantity === 'voltage' && candidate.of === probe,
    );
    const tone = TONES[next];
    if (signal && tone) {
      selection[signalId(signal)] = tone;
      next += 1;
    }
  }
  return selection;
}

function KeyValues({
  result,
  frequency,
  shown,
}: {
  result: SimulationResult;
  frequency: boolean;
  shown: readonly { signal: Signal; tone: Tone }[];
}) {
  const { t, locale } = useI18n();
  if (shown.length === 0) {
    return null;
  }
  return (
    <table className="w-full text-left text-sm">
      <caption className="mb-2 text-left text-2xs font-semibold tracking-label text-fg-secondary uppercase">
        {t('simulation.results.keyValues')}
      </caption>
      <thead>
        <tr className="border-b border-line text-xs text-fg-secondary">
          <th scope="col" className="py-2 pr-4 font-medium">
            {t('simulation.results.signal')}
          </th>
          {frequency ? (
            <>
              <th scope="col" className="py-2 pr-4 font-medium">
                {t('simulation.results.peakGain')}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t('simulation.results.cutoffs')}
              </th>
            </>
          ) : (
            <>
              <th scope="col" className="py-2 pr-4 font-medium">
                {t('simulation.results.minimum')}
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                {t('simulation.results.maximum')}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t('simulation.results.final')}
              </th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {shown.map(({ signal, tone }) => {
          const unit = signal.quantity === 'voltage' ? 'V' : 'A';
          let cells;
          if (frequency) {
            const gains = signal.values.map(decibels);
            const peak = gains.reduce(
              (best, gain, index) => (gain > (gains[best] ?? -Infinity) ? index : best),
              0,
            );
            const found = cutoffs(result.axis, gains);
            cells = (
              <>
                <td className="py-2 pr-4 tabular-nums">
                  {t('simulation.results.peakAt', {
                    gain: formatQuantity(gains[peak] ?? 0, 'dB', locale),
                    frequency: formatQuantity(result.axis[peak] ?? 0, 'Hz', locale),
                  })}
                </td>
                <td className="py-2 tabular-nums">
                  {found.length > 0
                    ? formatList(
                        found.map((value) => formatQuantity(value, 'Hz', locale)),
                        locale,
                      )
                    : t('simulation.results.noCutoff')}
                </td>
              </>
            );
          } else {
            let low = Infinity;
            let high = -Infinity;
            for (const value of signal.values) {
              if (value < low) low = value;
              if (value > high) high = value;
            }
            cells = (
              <>
                <td className="py-2 pr-4 tabular-nums">{formatQuantity(low, unit, locale)}</td>
                <td className="py-2 pr-4 tabular-nums">{formatQuantity(high, unit, locale)}</td>
                <td className="py-2 tabular-nums">
                  {formatQuantity(signal.values[signal.values.length - 1] ?? 0, unit, locale)}
                </td>
              </>
            );
          }
          return (
            <tr
              key={signalId(signal)}
              className="border-b border-line-subtle text-fg last:border-b-0"
            >
              <th scope="row" className="py-2 pr-4 font-normal">
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className={cn('h-0.5 w-4 rounded-full', SWATCH[tone])} />
                  {signalLabel(signal)}
                </span>
              </th>
              {cells}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Netlist({ netlist }: { netlist: string }) {
  const { t } = useI18n();
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-fg-secondary">
        {t('simulation.results.netlist')}
      </summary>
      <p className="mt-2 text-xs text-fg-secondary">{t('simulation.results.netlistHint')}</p>
      <pre className="mt-2 overflow-x-auto rounded-control border border-line bg-obsidian p-3 font-mono text-xs text-fg">
        {netlist}
      </pre>
    </details>
  );
}

function Failure({ outcome }: { outcome: Extract<SimulationOutcome, { outcome: 'failed' }> }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col gap-3">
      <p className="flex items-center gap-2 text-sm font-medium text-warning">
        <TriangleAlert size={16} aria-hidden="true" />
        {t('simulation.failure.title')}
      </p>
      <p className="text-sm text-fg">
        {t(`simulation.failure.reasons.${outcome.reason}` as MessageKey)}
      </p>
      {outcome.node ? (
        <p className="text-sm text-fg-secondary">
          {t('simulation.failure.node', { node: outcome.node })}
        </p>
      ) : null}
      {outcome.component ? (
        <p className="text-sm text-fg-secondary">
          {t('simulation.failure.component', { component: outcome.component })}
        </p>
      ) : null}
      {outcome.detail ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-fg-secondary">
            {t('simulation.failure.detail')}
          </summary>
          <pre className="mt-2 overflow-x-auto font-mono text-xs whitespace-pre-wrap text-fg-secondary">
            {outcome.detail}
          </pre>
        </details>
      ) : null}
      {outcome.reason === 'engine_missing' ? null : <Netlist netlist={outcome.netlist} />}
    </div>
  );
}

/** The result of a run: curves, key values and netlist, or the explanation of a failure. */
export function SimulationResults({
  template,
  outcome,
  stale,
}: {
  template: Template;
  outcome: SimulationOutcome;
  stale: boolean;
}) {
  const { t, locale } = useI18n();
  const signals = outcome.outcome === 'completed' ? outcome.result.signals : [];
  const frequency = template.domain === 'frequency';
  // An AC analysis shows the voltages (gain and phase); a transient one, voltages and currents.
  const offered = frequency ? signals.filter((signal) => signal.quantity === 'voltage') : signals;
  // Until the user picks curves, the template's probes are shown (also after a failed first run).
  const [picked, setPicked] = useState<Record<string, Tone> | null>(null);
  const selection = picked ?? initialSelection(template, signals);

  if (outcome.outcome === 'failed') {
    return (
      <Card>
        <Failure outcome={outcome} />
      </Card>
    );
  }
  const { result } = outcome;
  const shown = offered.flatMap((signal) => {
    const tone = selection[signalId(signal)];
    return tone ? [{ signal, tone }] : [];
  });
  const toggle = (signal: Signal) => {
    const id = signalId(signal);
    if (selection[id]) {
      setPicked(Object.fromEntries(Object.entries(selection).filter(([shown]) => shown !== id)));
      return;
    }
    // The first free hue: the curves already shown keep theirs.
    const used = new Set(Object.values(selection));
    const tone = TONES.find((candidate) => !used.has(candidate));
    if (tone) {
      setPicked({ ...selection, [id]: tone });
    }
  };
  const traces = (
    quantity: Signal['quantity'],
    values: (signal: Signal) => readonly number[],
  ): Trace[] =>
    shown
      .filter(({ signal }) => signal.quantity === quantity)
      .map(({ signal, tone }) => ({
        id: signalId(signal),
        label: signalLabel(signal),
        tone,
        values: values(signal),
      }));
  const voltages = traces('voltage', (signal) =>
    frequency ? signal.values.map(decibels) : signal.values,
  );
  const currents = frequency ? [] : traces('current', (signal) => signal.values);
  const phases = frequency ? traces('voltage', (signal) => signal.phase ?? []) : [];

  return (
    <Card className="flex flex-col gap-6">
      {stale ? (
        <p role="status" className="flex items-center gap-2 text-sm text-warning">
          <CircleAlert size={16} aria-hidden="true" />
          {t('simulation.results.stale')}
        </p>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-2xs font-semibold tracking-label text-fg-secondary uppercase">
          {t('simulation.results.signals', { count: SHOWN_MAX })}
        </legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {offered.map((signal) => {
            const id = signalId(signal);
            const checked = selection[id] !== undefined;
            return (
              <label key={id} className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  className="accent-blue"
                  checked={checked}
                  disabled={!checked && shown.length >= SHOWN_MAX}
                  onChange={() => {
                    toggle(signal);
                  }}
                />
                {signalLabel(signal)}
              </label>
            );
          })}
        </div>
        {offered.some((signal) => signal.quantity === 'current') ? (
          <p className="text-xs text-fg-secondary">{t('simulation.results.currentConvention')}</p>
        ) : null}
      </fieldset>
      {shown.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t('simulation.results.noneShown')}</p>
      ) : null}
      {frequency ? (
        <>
          {voltages.length > 0 ? (
            <Oscilloscope
              title={t('simulation.chart.gain')}
              axis={result.axis}
              logarithmic
              xLabel={t('simulation.chart.frequency')}
              xUnit="Hz"
              yLabel={t('simulation.chart.gainAxis')}
              yUnit="dB"
              traces={voltages}
            />
          ) : null}
          {phases.length > 0 ? (
            <Oscilloscope
              title={t('simulation.chart.phase')}
              axis={result.axis}
              logarithmic
              xLabel={t('simulation.chart.frequency')}
              xUnit="Hz"
              yLabel={t('simulation.chart.phaseAxis')}
              yUnit="°"
              traces={phases}
            />
          ) : null}
        </>
      ) : (
        <>
          {voltages.length > 0 ? (
            <Oscilloscope
              title={t('simulation.chart.voltages')}
              axis={result.axis}
              xLabel={t('simulation.chart.time')}
              xUnit="s"
              yLabel={t('simulation.chart.voltageAxis')}
              yUnit="V"
              traces={voltages}
            />
          ) : null}
          {currents.length > 0 ? (
            <Oscilloscope
              title={t('simulation.chart.currents')}
              axis={result.axis}
              xLabel={t('simulation.chart.time')}
              xUnit="s"
              yLabel={t('simulation.chart.currentAxis')}
              yUnit="A"
              traces={currents}
            />
          ) : null}
        </>
      )}
      <KeyValues result={result} frequency={frequency} shown={shown} />
      <div className="flex flex-col gap-2">
        <p className="text-xs text-fg-secondary">
          {t('simulation.results.duration', {
            duration: formatQuantity(result.durationMs / 1000, 's', locale),
          })}
        </p>
        <Netlist netlist={result.netlist} />
      </div>
    </Card>
  );
}
