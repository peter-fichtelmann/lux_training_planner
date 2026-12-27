import { useState } from 'react';
import type { Series, SeriesInput } from '../../shared/schemas.ts';
import { today, weekdayOf } from '../../shared/time.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { formatDate, weekdayName } from '../lib/format.ts';
import { Dialog } from './Dialog.tsx';
import { Field } from './Fields.tsx';
import { Icon, IconButton } from './Icon.tsx';

export function SeriesDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n();
  const { series } = useData();
  const [editing, setEditing] = useState<Series | 'new' | null>(null);

  if (editing)
    return (
      <Dialog key="form" title={editing === 'new' ? t.series.new : t.series.editTitle} onClose={() => setEditing(null)}>
        <SeriesForm series={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      </Dialog>
    );
  return (
    <Dialog key="list" title={t.calendar.series} onClose={onClose}>
      {series.length === 0 && <p className="hint">{t.series.empty}</p>}
      <ul className="series-list">
        {series.map((s) => (
          <li key={s.id}>
            <div>
              <strong>{s.title}</strong>
              <span>
                {t.series.summary(weekdayName(s.weekday, lang), s.startTime, s.endTime)}
                {s.intervalWeeks === 2 && ` · ${t.series.biweekly}`}
              </span>
              <span className="hint">
                {t.series.startDate} {formatDate(s.startDate, lang)}
                {s.endDate && ` ${t.to} ${formatDate(s.endDate, lang)}`}
              </span>
            </div>
            <IconButton icon="edit" label={`${t.edit}: ${s.title}`} onClick={() => setEditing(s)} />
          </li>
        ))}
      </ul>
      <button type="button" className="button button-primary" onClick={() => setEditing('new')}>
        <Icon name="plus" /> {t.series.new}
      </button>
    </Dialog>
  );
}

function SeriesForm({ series, onDone }: { series: Series | null; onDone: () => void }) {
  const { t, lang } = useI18n();
  const { reload, defaults } = useData();
  const [form, setForm] = useState<SeriesInput>(() => {
    if (series) {
      const { id: _id, version: _v, updatedAt: _at, updatedBy: _by, ...input } = series;
      return input;
    }
    return {
      title: t.series.defaultTitle,
      weekday: weekdayOf(today()),
      intervalWeeks: 1,
      startDate: today(),
      endDate: null,
      startTime: defaults.startTime,
      endTime: defaults.endTime,
    };
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (change: Partial<SeriesInput>) => setForm((current) => ({ ...current, ...change }));

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
      onDone();
    } catch (failure) {
      setError(errorText(failure, t));
      setBusy(false);
    }
  };

  return (
    <form
      className="form"
      onSubmit={(event) => {
        event.preventDefault();
        if (form.startTime >= form.endTime || (form.endDate && form.endDate < form.startDate))
          return setError(t.series.rangeError);
        void run(() => (series ? api.series.update(series, form) : api.series.create(form)));
      }}
    >
      <Field label={t.series.title}>
        <input required maxLength={120} value={form.title} onChange={(e) => patch({ title: e.target.value })} />
      </Field>
      <div className="field-pair">
        <Field label={t.series.weekday}>
          <select value={form.weekday} onChange={(e) => patch({ weekday: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {weekdayName(n, lang)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t.series.rhythm}>
          <select value={form.intervalWeeks} onChange={(e) => patch({ intervalWeeks: e.target.value === '2' ? 2 : 1 })}>
            <option value={1}>{t.series.weekly}</option>
            <option value={2}>{t.series.biweekly}</option>
          </select>
        </Field>
        <Field label={t.training.start}>
          <input type="time" required value={form.startTime} onChange={(e) => patch({ startTime: e.target.value })} />
        </Field>
        <Field label={t.training.end}>
          <input type="time" required value={form.endTime} onChange={(e) => patch({ endTime: e.target.value })} />
        </Field>
        <Field label={t.series.startDate}>
          <input type="date" required value={form.startDate} onChange={(e) => patch({ startDate: e.target.value })} />
        </Field>
        <Field label={t.series.endDate}>
          <input type="date" value={form.endDate ?? ''} min={form.startDate} onChange={(e) => patch({ endDate: e.target.value || null })} />
        </Field>
      </div>
      {series && <p className="hint">{t.series.editHint}</p>}
      {error && (
        <p className="error-box" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        {series && (
          <button
            type="button"
            className="button button-danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t.series.confirmDelete(series.title))) void run(() => api.series.remove(series.id));
            }}
          >
            {t.delete}
          </button>
        )}
        <button type="button" className="button" onClick={onDone}>
          {t.cancel}
        </button>
        <button className="button button-primary" disabled={busy}>
          {t.save}
        </button>
      </div>
    </form>
  );
}
