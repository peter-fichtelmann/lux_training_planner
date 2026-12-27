import { useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { parsePlan } from '../../shared/parsePlan.ts';
import { newBlock, textItem } from '../../shared/plan.ts';
import type { Plan, Training, TrainingInput } from '../../shared/schemas.ts';
import { dateIsValid, today } from '../../shared/time.ts';
import { Field } from '../components/Fields.tsx';
import { Icon } from '../components/Icon.tsx';
import { PlanEditor } from '../components/PlanEditor.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, ApiFailure, errorText } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { loadTraining, saveTraining, trainingToInput, type LoadedTraining } from '../lib/entries.ts';
import { formatDay, formatTimestamp } from '../lib/format.ts';

export function TrainingPage() {
  const { t } = useI18n();
  const { series, defaults } = useData();
  const { key = '' } = useParams();
  const [search] = useSearchParams();
  const [state, setState] = useState<{ key: string; loaded: LoadedTraining | null } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setError(null);
    if (key === 'neu') {
      const wanted = search.get('datum') ?? '';
      const input: TrainingInput = {
        seriesId: null,
        seriesDate: null,
        date: dateIsValid(wanted) ? wanted : today(),
        startTime: defaults.startTime,
        endTime: defaults.endTime,
        title: t.series.defaultTitle,
        status: 'planned',
        note: '',
        plan: null,
      };
      setState({ key, loaded: { stored: null, input } });
      return;
    }
    loadTraining(key, series).then(
      (loaded) => current && setState({ key, loaded }),
      (failure) => current && setError(failure),
    );
    return () => {
      current = false;
    };
    // Shared data refreshes in the background and must not reset what is being typed.
  }, [key, attempt]);

  if (error !== null) return <p className="page notice-page">{errorText(error, t)}</p>;
  if (state?.key !== key) return <p className="page notice-page">{t.loading}</p>;
  if (!state.loaded) return <p className="page notice-page">{t.errors.not_found}</p>;
  return (
    <TrainingEditor
      key={`${key}-${state.loaded.stored?.version ?? 0}-${attempt}`}
      loaded={state.loaded}
      onReload={() => {
        setState(null);
        setAttempt(attempt + 1);
      }}
    />
  );
}

function TrainingEditor({ loaded, onReload }: { loaded: LoadedTraining; onReload: () => void }) {
  const { t, lang } = useI18n();
  const { defaults, exercises, notify, tagLabel } = useData();
  const [pasted, setPasted] = useState('');
  const navigate = useNavigate();
  const [stored, setStored] = useState<Training | null>(loaded.stored);
  const [baseline, setBaseline] = useState(loaded.input);
  const [form, setForm] = useState(loaded.input);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const patch = (change: Partial<TrainingInput>) => setForm((current) => ({ ...current, ...change }));

  const isDirty = pasted.trim() !== '' || JSON.stringify(form) !== JSON.stringify(baseline);
  const dirty = useRef(false);
  dirty.current = isDirty;

  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(t.leaveUnsaved)) blocker.proceed();
    else blocker.reset();
  }, [blocker, t]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /** Saves and returns the stored training, or null if that failed. */
  const save = async (input: TrainingInput): Promise<Training | null> => {
    if (input.startTime >= input.endTime) {
      setError(new ApiFailure('invalid', 400));
      return null;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await saveTraining(stored, input);
      const next = trainingToInput(saved);
      setStored(saved);
      setBaseline(next);
      setForm(next);
      dirty.current = false;
      return saved;
    } catch (failure) {
      setError(failure);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (input: TrainingInput) => {
    const saved = await save(input);
    if (!saved) return;
    notify(t.saved);
    if (!stored) navigate(`/training/${saved.id}`, { replace: true });
  };

  const openPlanner = async () => {
    const saved = isDirty || !stored ? await save(form) : stored;
    if (saved) navigate(`/planer?fuer=${saved.id}`);
  };

  const remove = async () => {
    if (!stored || !window.confirm(stored.seriesId ? t.training.confirmReset : t.training.confirmDelete)) return;
    setBusy(true);
    try {
      await api.trainings.remove(stored.id);
      dirty.current = false;
      setBaseline(form);
      navigate(`/?monat=${form.date.slice(0, 7)}`);
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  const setPlan = (plan: Plan) => patch({ plan });
  const writeByHand = () =>
    setPlan({
      participants: defaults.participants,
      params: null,
      blocks: [newBlock('warmup', defaults.warmupMinutes || 15, textItem(t.kinds.warmup))],
    });
  const usePasted = () => {
    const parsed = parsePlan(pasted, exercises, { ...form, participants: defaults.participants }, tagLabel);
    if (!parsed) return;
    const { plan, startTime, endTime, intro } = parsed;
    patch({ plan, startTime, endTime, note: [form.note, intro].filter(Boolean).join('\n').slice(0, 5000) });
    setPasted('');
  };
  const cancelled = form.status === 'cancelled';
  const conflict = error instanceof ApiFailure && error.code === 'conflict';

  return (
    <div className="page training">
      <div className="page-title">
        <div>
          <h1>{stored || form.seriesId ? formatDay(form.date, lang) : t.training.new}</h1>
          {stored && <p className="subtitle">{t.changedBy(stored.updatedBy, formatTimestamp(stored.updatedAt, lang))}</p>}
        </div>
      </div>
      {cancelled && <p className="warning-box">{t.training.cancelledNote}</p>}

      <section className="training-facts">
        <Field label={t.training.title}>
          <input value={form.title} maxLength={120} onChange={(e) => patch({ title: e.target.value })} />
        </Field>
        <Field label={t.training.date}>
          <input type="date" value={form.date} onChange={(e) => e.target.value && patch({ date: e.target.value })} />
        </Field>
        <Field label={t.training.start}>
          <input type="time" value={form.startTime} onChange={(e) => e.target.value && patch({ startTime: e.target.value })} />
        </Field>
        <Field label={t.training.end}>
          <input type="time" value={form.endTime} onChange={(e) => e.target.value && patch({ endTime: e.target.value })} />
        </Field>
        <Field label={t.training.note}>
          <textarea rows={2} maxLength={5000} placeholder={t.training.notePlaceholder} value={form.note} onChange={(e) => patch({ note: e.target.value })} />
        </Field>
      </section>

      <section>
        <div className="section-title">
          <h2>{t.training.plan}</h2>
          <button type="button" className="button" disabled={busy || pasted.trim() !== ''} onClick={openPlanner}>
            <Icon name="dice" /> {form.plan ? t.plan.openInPlanner : t.plan.usePlanner}
          </button>
        </div>
        {form.plan ? (
          <PlanEditor plan={form.plan} onChange={setPlan} startTime={form.startTime} endTime={form.endTime} editParticipants />
        ) : (
          <div className="empty">
            <p>{t.plan.empty}</p>
            <div className="paste">
              <Field label={t.plan.paste} hint={t.plan.pasteHint}>
                <textarea
                  rows={8}
                  maxLength={20000}
                  placeholder={'18:30 - 18:45 Aufwärmen\n18:45 - 18:50 Agility\n…'}
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                />
              </Field>
              <button type="button" className="button button-primary" disabled={!pasted.trim()} onClick={usePasted}>
                {t.plan.pasteApply}
              </button>
            </div>
            <button type="button" className="button" onClick={writeByHand}>
              <Icon name="edit" /> {t.plan.writeByHand}
            </button>
          </div>
        )}
      </section>

      <div className="save-bar">
        {error !== null && (
          <p className="error-box" role="alert">
            {errorText(error, t)}{' '}
            {conflict && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  dirty.current = false;
                  onReload();
                }}
              >
                {t.reload}
              </button>
            )}
          </p>
        )}
        {isDirty && error === null && <span className="unsaved">{t.training.unsaved}</span>}
        <button type="button" className="button button-primary" disabled={busy || pasted.trim() !== '' || (!isDirty && stored !== null) || !form.title.trim()} onClick={() => void submit(form)}>
          {t.save}
        </button>
      </div>

      <div className="button-row danger-row">
        {(stored || form.seriesId) && (
          <button type="button" className="button button-quiet" disabled={busy} onClick={() => void submit({ ...form, status: cancelled ? 'planned' : 'cancelled' })}>
            {cancelled ? t.training.restore : t.training.cancelDate}
          </button>
        )}
        {stored && (
          <button type="button" className="button button-quiet button-danger" disabled={busy} onClick={remove}>
            <Icon name="trash" /> {stored.seriesId ? t.training.resetDate : t.training.delete}
          </button>
        )}
      </div>
    </div>
  );
}
