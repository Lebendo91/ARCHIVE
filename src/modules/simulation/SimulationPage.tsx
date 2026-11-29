import { useMutation, useQuery } from '@tanstack/react-query';
import { CircleAlert, CircuitBoard, Play } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { Button, Card, CardHeader, Input, Select, Spinner } from '@/components/ui';
import { useI18n, type Locale, type MessageKey } from '@/i18n';
import { LOCALE_TAGS } from '@/i18n/format';
import { errorMessageKey } from '@/services/errors';
import { queryKeys } from '@/services/queries';
import { runSimulation, simulationAvailable, type SimulationOutcome } from '@/services/simulation';
import { isNativeRuntime } from '@/services/tauri';
import { toast } from '@/stores/toasts';
import { SchematicView } from './SchematicView';
import { SimulationResults } from './SimulationResults';
import {
  initialValues,
  TEMPLATE_IDS,
  TEMPLATES,
  type Parameter,
  type ParameterId,
  type Template,
  type TemplateId,
  type Values,
} from './templates';
import { formatQuantity, parseQuantity } from './units';

type Texts = Partial<Record<ParameterId, string>>;

/** A field read: its value, or the message that explains why it cannot be used. */
type Reading = { value: number; error?: undefined } | { value?: undefined; error: string };

interface Run {
  outcome: SimulationOutcome;
  /** The values the circuit was simulated with, to tell when the curves no longer match the fields. */
  values: Values;
}

function initialTexts(template: Template, locale: Locale): Texts {
  const texts: Texts = {};
  for (const parameter of template.parameters) {
    texts[parameter.id] = formatQuantity(parameter.initial, parameter.unit, locale);
  }
  return texts;
}

function sameValues(template: Template, a: Values, b: Values): boolean {
  return template.parameters.every(({ id }) => a[id] === b[id]);
}

export function SimulationPage() {
  const { t, locale } = useI18n();
  const native = isNativeRuntime();
  const engine = useQuery({
    queryKey: queryKeys.simulationEngine,
    queryFn: simulationAvailable,
    enabled: native,
    // The simulator ships with the application: its presence does not change while it runs.
    staleTime: Infinity,
  });
  const [templateId, setTemplateId] = useState<TemplateId>('rc_charge');
  const template = TEMPLATES[templateId];
  const [texts, setTexts] = useState<Texts>(() => initialTexts(template, locale));
  const [run, setRun] = useState<Run | null>(null);
  const simulate = useMutation({ mutationFn: runSimulation });

  const read = (parameter: Parameter): Reading => {
    const value = parseQuantity(texts[parameter.id] ?? '', parameter.unit);
    if (value === null) {
      return {
        error: t('simulation.parameters.invalid', {
          example: formatQuantity(parameter.initial, parameter.unit, locale),
        }),
      };
    }
    if (value < parameter.minimum || value > parameter.maximum) {
      return {
        error: t('simulation.parameters.range', {
          minimum: formatQuantity(parameter.minimum, parameter.unit, locale),
          maximum: formatQuantity(parameter.maximum, parameter.unit, locale),
        }),
      };
    }
    return { value };
  };
  const readings = new Map(template.parameters.map((parameter) => [parameter.id, read(parameter)]));
  const start = readings.get('start')?.value;
  const stop = readings.get('stop')?.value;
  if (start !== undefined && stop !== undefined && stop <= start) {
    readings.set('stop', { error: t('simulation.parameters.order') });
  }
  const valid = [...readings.values()].every((reading) => reading.error === undefined);
  // The schematic follows the fields; a field being typed keeps the template's value until it reads.
  const values = { ...initialValues(template) } as Record<ParameterId, number>;
  for (const [id, reading] of readings) {
    if (reading.value !== undefined) {
      values[id] = reading.value;
    }
  }
  const stale = run !== null && (!valid || !sameValues(template, run.values, values));

  const title = t(`simulation.templates.${templateId}.title` as MessageKey);
  const engineReady = native && engine.data === true;
  const number = new Intl.NumberFormat(LOCALE_TAGS[locale], { maximumSignificantDigits: 3 });

  const choose = (next: TemplateId) => {
    setTemplateId(next);
    setTexts(initialTexts(TEMPLATES[next], locale));
    setRun(null);
    simulate.reset();
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid || !engineReady || simulate.isPending) {
      return;
    }
    const snapshot: Values = { ...values };
    simulate.mutate(template.build(snapshot), {
      onSuccess: (outcome) => {
        setRun({ outcome, values: snapshot });
      },
      onError: (error) => {
        toast.error(t(errorMessageKey(error)));
      },
    });
  };

  let engineNotice: string | null = null;
  if (!native) {
    engineNotice = t('errors.codes.native_runtime_unavailable');
  } else if (engine.isError) {
    engineNotice = t(errorMessageKey(engine.error));
  } else if (engine.data === false) {
    engineNotice = t('simulation.engine.missing');
  }

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3">
        <CardHeader
          icon={CircuitBoard}
          iconTone="interactive"
          headingLevel={2}
          title={t('simulation.title')}
          description={t('simulation.description')}
        />
        <p className="text-xs text-fg-secondary">{t('simulation.prototype')}</p>
      </Card>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="flex flex-col gap-4">
          <Select
            label={t('simulation.template')}
            value={templateId}
            onChange={(event) => {
              const next = TEMPLATE_IDS.find((id) => id === event.target.value);
              if (next) {
                choose(next);
              }
            }}
            className="w-80 max-w-full"
          >
            {TEMPLATE_IDS.map((id) => (
              <option key={id} value={id}>
                {t(`simulation.templates.${id}.title` as MessageKey)}
              </option>
            ))}
          </Select>
          <p className="max-w-2xl text-sm text-fg-secondary">
            {t(`simulation.templates.${templateId}.description` as MessageKey)}
          </p>
          <SchematicView
            spec={template.schematic(values)}
            title={t('simulation.schematic', { circuit: title })}
          />
          <section className="flex flex-col gap-2" aria-labelledby="simulation-theory">
            <h3
              id="simulation-theory"
              className="text-2xs font-semibold tracking-label text-fg-secondary uppercase"
            >
              {t('simulation.theory')}
            </h3>
            {valid ? (
              template.theory(values).map((line) => (
                <p key={line.key} className="text-sm text-fg">
                  {t(
                    line.key,
                    Object.fromEntries(
                      Object.entries(line.values).map(([name, { value, unit }]) => [
                        name,
                        unit ? formatQuantity(value, unit, locale) : number.format(value),
                      ]),
                    ),
                  )}
                </p>
              ))
            ) : (
              <p className="text-sm text-fg-secondary">{t('simulation.theoryHidden')}</p>
            )}
          </section>
        </Card>
        <Card>
          <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
            <div className="flex flex-col gap-1">
              <h3 className="text-2xs font-semibold tracking-label text-fg-secondary uppercase">
                {t('simulation.values')}
              </h3>
              <p className="text-xs text-fg-secondary">{t('simulation.notation')}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {template.parameters.map((parameter) => (
                <Input
                  key={parameter.id}
                  label={t(`simulation.parameters.${parameter.id}` as MessageKey)}
                  value={texts[parameter.id] ?? ''}
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={24}
                  error={readings.get(parameter.id)?.error}
                  onChange={(event) => {
                    const text = event.target.value;
                    setTexts((current) => ({ ...current, [parameter.id]: text }));
                  }}
                />
              ))}
            </div>
            {engineNotice ? (
              <p role="status" className="flex items-start gap-2 text-sm text-warning">
                <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                {engineNotice}
              </p>
            ) : null}
            {native && engine.isPending ? (
              <p role="status" className="flex items-center gap-2 text-sm text-fg-secondary">
                <Spinner />
                {t('simulation.engine.checking')}
              </p>
            ) : null}
            <div>
              <Button
                type="submit"
                variant="primary"
                icon={Play}
                loading={simulate.isPending}
                disabled={!engineReady || !valid}
              >
                {t('simulation.run')}
              </Button>
            </div>
          </form>
        </Card>
      </div>
      {/* A short announcement of each run; the curves and the table are read where they are. */}
      <p role="status" className="sr-only">
        {run?.outcome.outcome === 'completed'
          ? t('simulation.results.announce', {
              duration: formatQuantity(run.outcome.result.durationMs / 1000, 's', locale),
            })
          : ''}
      </p>
      {run ? (
        <SimulationResults
          key={templateId}
          template={template}
          outcome={run.outcome}
          stale={stale}
        />
      ) : (
        <p className="text-sm text-fg-secondary">{t('simulation.empty')}</p>
      )}
    </div>
  );
}
