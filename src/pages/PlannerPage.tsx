import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { SPLIT_GROUPS, toggleGroups } from '../../shared/constants.ts';
import { generatePlan, groupSizes, mainMinutes } from '../../shared/planner.ts';
import { calendarEntries, type CalendarEntry } from '../../shared/recurrence.ts';
import type { Plan, PlannerParams } from '../../shared/schemas.ts';
import { addDays, toMinutes, today } from '../../shared/time.ts';
import { Dialog } from '../components/Dialog.tsx';
import { Chips, Field, StepperRow } from '../components/Fields.tsx';
import { Icon } from '../components/Icon.tsx';
import { PlanEditor } from '../components/PlanEditor.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { entryToInput, loadTraining, saveTraining, type LoadedTraining } from '../lib/entries.ts';
import { formatDate, formatDay } from '../lib/format.ts';
import { readStored, writeStored } from '../lib/storage.ts';

const DRAFT = 'planner.v3';
interface Draft {
  params: PlannerParams;
  plan: Plan | null;
}

function readDraft(): Draft | null {
  const draft = readStored(DRAFT) as Draft | null;
  if (draft) return draft;
  // Drafts from before seekers were excluded by default: keep everything but that setting.
  const old = readStored('planner.v2') as Draft | null;
  if (!old) return null;
  const { exclude: _exclude, ...params } = old.params;
  return { ...old, params };
}

/** Planner, either free or for one training (`?fuer=<key>`). */
export function PlannerPage() {
  const { t } = useI18n();
  const { series, defaults } = useData();
  const [search] = useSearchParams();
  const key = search.get('fuer');
  const [target, setTarget] = useState<{ key: string; training: LoadedTraining | null } | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!key) return;
    let current = true;
    setError(null);
    loadTraining(key, series).then(
      (training) => current && setTarget({ key, training }),
      (failure) => current && setError(failure),
    );
    return () => {
      current = false;
    };
    // Only when another training is opened; a refresh of `series` must not discard the plan.
  }, [key]);

  if (!key) {
    const draft = readDraft();
    return (
      <Planner
        key="free"
        target={null}
        initial={{ params: { ...defaults, ...draft?.params }, plan: draft?.plan ?? null }}
      />
    );
  }
  if (error) return <p className="page notice-page">{errorText(error, t)}</p>;
  if (target?.key !== key) return <p className="page notice-page">{t.loading}</p>;
  if (!target.training) return <p className="page notice-page">{t.errors.not_found}</p>;

  const { input } = target.training;
  const params = {
    ...defaults,
    ...input.plan?.params,
    ...(input.plan?.participants ? { participants: input.plan.participants } : {}),
    startTime: input.startTime,
    endTime: input.endTime,
  };
  return <Planner key={key} target={target.training} initial={{ params, plan: input.plan }} />;
}

function Planner({ target, initial }: { target: LoadedTraining | null; initial: Draft }) {
  const { t, lang } = useI18n();
  const { exercises, tags, defaults, reload, notify, notifyError } = useData();
  const navigate = useNavigate();
  const [params, setParams] = useState(() => ({
    ...initial.params,
    focus: initial.params.focus.filter((tag) => tags.includes(tag)),
    exclude: (initial.params.exclude ?? []).filter((tag) => tags.includes(tag)),
  }));
  const [plan, setPlan] = useState(initial.plan);
  const [showSettings, setShowSettings] = useState(initial.plan === null);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) writeStored(DRAFT, { params, plan } satisfies Draft);
  }, [target, params, plan]);

  const change = (patch: Partial<PlannerParams>) => {
    setError(null);
    setParams((current) => ({ ...current, ...patch }));
  };

  const generate = () => {
    if (params.split && params.splitGroups.length === 0) return setError(t.planner.noGroups);
    const result = generatePlan(params, exercises, Math.random, plan);
    if (!result.ok)
      return setError(
        result.error === 'end_before_start'
          ? t.planner.endBeforeStart
          : mainMinutes(params) < 0
            ? t.planner.tooLong(-mainMinutes(params))
            : t.planner.lockedTooLong(result.missingMinutes),
      );
    setError(null);
    setPlan(result.plan);
    setShowSettings(false);
  };

  const startTime = plan?.params?.startTime ?? params.startTime;
  const endTime = plan?.params?.endTime ?? params.endTime;

  const save = async (training: LoadedTraining, keepTimes: boolean) => {
    setBusy(true);
    try {
      const saved = await saveTraining(training.stored, {
        ...training.input,
        ...(keepTimes ? {} : { startTime, endTime }),
        status: 'planned',
        plan,
      });
      navigate(`/training/${saved.id}`);
    } catch (failure) {
      notifyError(failure);
      setBusy(false);
    }
  };

  const saveDefaults = async () => {
    try {
      await api.defaults.save(params);
      await reload();
      notify(t.planner.defaultsSaved);
    } catch (failure) {
      notifyError(failure);
    }
  };

  return (
    <div className="page planner" data-has-plan={plan !== null}>
      <div className="page-title">
        <div>
          <h1>{t.planner.title}</h1>
          {target && <p className="subtitle">{t.planner.forTraining(`${formatDay(target.input.date, lang)}, ${target.input.title}`)}</p>}
        </div>
      </div>

      <section className="planner-settings">
        <button type="button" className="button settings-toggle" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
          {t.planner.settings}
          <Icon name={showSettings ? 'up' : 'down'} />
        </button>
        <div className="settings-body" data-open={showSettings}>
          <Settings params={params} onChange={change} />
          <div className="button-row">
            <button type="button" className="button button-quiet" onClick={saveDefaults}>
              {t.planner.saveDefaults}
            </button>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => change(target ? { ...defaults, startTime: params.startTime, endTime: params.endTime } : defaults)}
            >
              {t.planner.resetDefaults}
            </button>
          </div>
        </div>
        <div className="generate">
          {error && (
            <p className="error-box" role="alert">
              {error}
            </p>
          )}
          <button type="button" className="button button-primary button-large" data-tour="generate" onClick={generate}>
            <Icon name="dice" /> {plan ? t.planner.regenerate : t.planner.generate}
          </button>
          {plan && <p className="hint">{t.planner.regenerateHint}</p>}
        </div>
      </section>

      <section className="planner-result">
        {plan ? (
          <>
            <PlanEditor plan={plan} onChange={setPlan} startTime={startTime} endTime={endTime} />
            <div className="save-bar">
              <button
                type="button"
                className="button button-primary"
                disabled={busy}
                onClick={() => (target ? void save(target, false) : setChoosing(true))}
              >
                <Icon name="calendar" /> {target ? t.planner.apply : t.planner.saveToCalendar}
              </button>
            </div>
          </>
        ) : (
          <p className="empty">{t.planner.empty}</p>
        )}
      </section>

      {choosing && (
        <TrainingChooser
          busy={busy}
          onClose={() => setChoosing(false)}
          onChoose={(entry) => {
            if (entry.training?.plan && !window.confirm(t.planner.confirmReplace)) return;
            void save({ stored: entry.training, input: entryToInput(entry) }, true);
          }}
          onDate={(date) =>
            void save(
              {
                stored: null,
                input: {
                  seriesId: null,
                  seriesDate: null,
                  date,
                  startTime,
                  endTime,
                  title: t.series.defaultTitle,
                  status: 'planned',
                  note: '',
                  plan: null,
                },
              },
              true,
            )
          }
        />
      )}
    </div>
  );
}

function Settings({ params, onChange }: { params: PlannerParams; onChange: (patch: Partial<PlannerParams>) => void }) {
  const { t } = useI18n();
  const { tags, tagLabel } = useData();
  const sizes = groupSizes(params);
  const left = mainMinutes(params);
  const total = toMinutes(params.endTime) - toMinutes(params.startTime);

  const minutes = (
    label: string,
    key: 'warmupMinutes' | 'agilityMinutes' | 'relayMinutes' | 'throwingMinutes' | 'gameEarlyMinutes' | 'gameEndMinutes' | 'finisherMinutes' | 'feedbackMinutes' | 'splitMinutes',
  ) => <StepperRow label={label} value={params[key]} min={0} max={240} step={5} onChange={(value) => onChange({ [key]: value })} />;

  const intensity = (label: string, key: 'minIntensity' | 'maxIntensity' | 'avgIntensity', step: number) => (
    <Field label={label}>
      <select value={params[key] ?? ''} onChange={(e) => onChange({ [key]: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">{t.planner.any}</option>
        {Array.from({ length: 4 / step + 1 }, (_, i) => 1 + i * step).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </Field>
  );

  return (
    <>
      <fieldset>
        <legend>{t.planner.basics}</legend>
        <StepperRow label={t.planner.participants} value={params.participants} min={1} max={99} onChange={(participants) => onChange({ participants })} />
        <div className="field-pair">
          <Field label={t.planner.start}>
            <input type="time" value={params.startTime} onChange={(e) => e.target.value && onChange({ startTime: e.target.value })} />
          </Field>
          <Field label={t.planner.end}>
            <input type="time" value={params.endTime} onChange={(e) => e.target.value && onChange({ endTime: e.target.value })} />
          </Field>
        </div>
      </fieldset>

      <fieldset>
        <legend>{t.planner.focus}</legend>
        <Chips options={tags} selected={params.focus} onChange={(focus) => onChange({ focus, exclude: params.exclude?.filter((tag) => !focus.includes(tag)) })} label={t.planner.focus} text={tagLabel} />
        <p className="hint">{t.planner.focusHint}</p>
      </fieldset>

      <fieldset>
        <legend>{t.planner.exclude}</legend>
        <Chips
          options={tags}
          selected={params.exclude ?? []}
          onChange={(exclude) => onChange({ exclude, focus: params.focus.filter((tag) => !exclude.includes(tag)) })}
          label={t.planner.exclude}
          text={tagLabel}
        />
        <p className="hint">{t.planner.excludeHint}</p>
      </fieldset>

      <fieldset>
        <legend>{t.planner.blocks}</legend>
        <TimeBudget params={params} />
        <p className={left < 0 ? 'budget-text over' : 'budget-text'}>
          {total <= 0 ? t.planner.endBeforeStart : left < 0 ? t.planner.tooLong(-left) : t.planner.mainLeft(left)}
        </p>
        {minutes(t.kinds.warmup, 'warmupMinutes')}
        {minutes(t.kinds.agility, 'agilityMinutes')}
        {minutes(t.kinds.relay, 'relayMinutes')}
        {minutes(t.kinds.throwing, 'throwingMinutes')}
        {minutes(t.kinds.game_early, 'gameEarlyMinutes')}
        {minutes(t.kinds.game_end, 'gameEndMinutes')}
        {params.gameEndMinutes > 0 && (
          <label className="check">
            <input type="checkbox" checked={params.quadballEnd ?? true} onChange={(e) => onChange({ quadballEnd: e.target.checked })} />
            {t.planner.quadballEnd}
          </label>
        )}
        {minutes(t.kinds.finisher, 'finisherMinutes')}
        {minutes(t.kinds.feedback, 'feedbackMinutes')}
        <p className="hint">{t.planner.blocksHint}</p>
      </fieldset>

      <fieldset>
        <legend>{t.planner.split}</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={params.split}
            onChange={(e) =>
              onChange({ split: e.target.checked, splitMinutes: params.splitMinutes > 0 ? params.splitMinutes : 30 })
            }
          />
          {t.planner.split}
        </label>
        <p className="hint">{t.planner.splitHint}</p>
        {params.split && (
          <>
            {minutes(t.planner.splitMinutes, 'splitMinutes')}
            <Chips
              options={SPLIT_GROUPS}
              selected={params.splitGroups}
              onChange={(next) => onChange({ splitGroups: toggleGroups(params.splitGroups, next), groupSizes: {} })}
              label={t.planner.splitGroups}
              text={(group) => tagLabel(group)}
            />
            {params.splitGroups.map((group) => (
              <StepperRow
                key={group}
                label={t.planner.groupSize(tagLabel(group))}
                value={sizes.get(group) ?? 1}
                min={1}
                max={99}
                onChange={(size) => onChange({ groupSizes: { ...params.groupSizes, [group]: size } })}
              />
            ))}
          </>
        )}
      </fieldset>

      <fieldset>
        <legend>{t.planner.intensity}</legend>
        <div className="field-triple">
          {intensity(t.planner.minIntensity, 'minIntensity', 1)}
          {intensity(t.planner.maxIntensity, 'maxIntensity', 1)}
          {intensity(t.planner.avgIntensity, 'avgIntensity', 0.5)}
        </div>
      </fieldset>
    </>
  );
}

/** Shows at a glance how the training time is divided up. */
function TimeBudget({ params }: { params: PlannerParams }) {
  const parts: [string, number][] = [
    ['warmup', params.warmupMinutes + params.agilityMinutes + params.relayMinutes],
    ['throwing', params.throwingMinutes],
    ['game', params.gameEarlyMinutes],
    ['split', params.split && params.splitGroups.length > 0 ? params.splitMinutes : 0],
    ['main', Math.max(0, mainMinutes(params))],
    ['game', params.gameEndMinutes],
    ['finisher', params.finisherMinutes + params.feedbackMinutes],
  ];
  return (
    <div className="budget" aria-hidden="true" data-over={mainMinutes(params) < 0}>
      {parts.map(([part, minutes], index) => minutes > 0 && <i key={index} data-part={part} style={{ flexGrow: minutes }} />)}
    </div>
  );
}

function TrainingChooser({
  busy,
  onChoose,
  onDate,
  onClose,
}: {
  busy: boolean;
  onChoose: (entry: CalendarEntry) => void;
  onDate: (date: string) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const { series } = useData();
  const from = today();
  const [entries, setEntries] = useState<CalendarEntry[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [date, setDate] = useState(from);
  const to = useMemo(() => addDays(from, 42), [from]);

  useEffect(() => {
    api.trainings.range(from, to).then(
      (trainings) =>
        setEntries(calendarEntries(series, trainings, from, to).filter((e) => e.status === 'planned').slice(0, 10)),
      setError,
    );
  }, [series, from, to]);

  return (
    <Dialog title={t.planner.chooseTraining} onClose={onClose}>
      {error !== null && <p className="error-box">{errorText(error, t)}</p>}
      {entries === null && error === null && <p>{t.loading}</p>}
      {entries && entries.length > 0 && (
        <>
          <h3>{t.planner.upcoming}</h3>
          <ul className="picker-list">
            {entries.map((entry) => (
              <li key={entry.key}>
                <button type="button" disabled={busy} onClick={() => onChoose(entry)}>
                  <strong>{formatDate(entry.date, lang)}</strong>
                  <span className="meta">
                    {entry.startTime}–{entry.endTime} {entry.title}
                    {entry.training?.plan && <span className="badge">{t.planner.hasPlan}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          onDate(date);
        }}
      >
        <Field label={t.planner.otherDate}>
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <button className="button" disabled={busy || !date}>
          {t.save}
        </button>
      </form>
      <Link to="/" className="text-button">
        {t.toCalendar}
      </Link>
    </Dialog>
  );
}
