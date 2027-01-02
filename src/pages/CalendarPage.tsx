import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { calendarEntries, type CalendarEntry } from '../../shared/recurrence.ts';
import type { Training } from '../../shared/schemas.ts';
import { addDays, today, weekdayOf } from '../../shared/time.ts';
import { Icon, IconButton } from '../components/Icon.tsx';
import { SeriesDialog } from '../components/SeriesDialog.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, errorText } from '../lib/api.ts';
import { useData } from '../lib/data.tsx';
import { formatDay, formatMonth, weekdayName } from '../lib/format.ts';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;
const shiftMonth = (first: string, months: 1 | -1) => firstOfMonth(addDays(first, months === 1 ? 31 : -1));

export function CalendarPage() {
  const { t, lang } = useI18n();
  const { series } = useData();
  const [search, setSearch] = useSearchParams();
  const now = today();
  const wanted = search.get('monat') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(wanted) ? `${wanted}-01` : firstOfMonth(now);
  const nextMonth = shiftMonth(month, 1);

  const from = addDays(month, 1 - weekdayOf(month));
  const lastDay = addDays(nextMonth, -1);
  const to = addDays(lastDay, 7 - weekdayOf(lastDay));

  const [trainings, setTrainings] = useState<{ from: string; rows: Training[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [showSeries, setShowSeries] = useState(false);

  const load = useCallback(() => {
    api.trainings.range(from, to).then(
      (rows) => {
        setError(null);
        setTrainings({ from, rows });
      },
      setError,
    );
    // `series` changes whenever the shared data was refreshed, so trainings follow along.
  }, [from, to, series]);
  useEffect(load, [load]);

  const loaded = trainings?.from === from;
  const byDate = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();
    if (!loaded) return map;
    for (const entry of calendarEntries(series, trainings.rows, from, to))
      map.set(entry.date, [...(map.get(entry.date) ?? []), entry]);
    return map;
  }, [loaded, series, trainings, from, to]);

  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  const listed = days.filter((day) => day >= month && day < nextMonth && byDate.has(day));

  const show = (date: string) => setSearch({ monat: date.slice(0, 7) }, { replace: true });

  return (
    <div className="page">
      <div className="page-title">
        <h1>{t.nav.calendar}</h1>
        <div className="button-row">
          <button type="button" className="button" data-tour="series" onClick={() => setShowSeries(true)}>
            <Icon name="repeat" /> {t.calendar.series}
          </button>
          <Link className="button button-primary" data-tour="training" to="/training/neu">
            <Icon name="plus" /> {t.calendar.newTraining}
          </Link>
        </div>
      </div>

      <div className="month-nav">
        <IconButton icon="left" label={t.calendar.previous} onClick={() => show(shiftMonth(month, -1))} />
        <h2>{formatMonth(month, lang)}</h2>
        <IconButton icon="right" label={t.calendar.next} onClick={() => show(nextMonth)} />
        {month !== firstOfMonth(now) && (
          <button type="button" className="text-button" onClick={() => show(now)}>
            {t.calendar.today}
          </button>
        )}
      </div>

      {error !== null && (
        <p className="error-box" role="alert">
          {errorText(error, t)}{' '}
          <button type="button" className="text-button" onClick={load}>
            {t.retry}
          </button>
        </p>
      )}

      <div className="month-grid" aria-busy={!loaded}>
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="weekday">
            {weekdayName(weekday, lang, 'short')}
          </div>
        ))}
        {days.map((day) => (
          <div key={day} className="day" data-outside={day < month || day >= nextMonth} data-today={day === now} data-past={day < now}>
            <Link className="day-number" to={`/training/neu?datum=${day}`} title={`${t.calendar.newTraining}: ${formatDay(day, lang)}`}>
              {Number(day.slice(8))}
            </Link>
            {(byDate.get(day) ?? []).map((entry) => (
              <EntryLink key={entry.key} entry={entry} />
            ))}
          </div>
        ))}
      </div>

      <ol className="month-list">
        {loaded && listed.length === 0 && <li className="empty">{t.calendar.noTrainings}</li>}
        {listed.map((day) => (
          <li key={day} data-today={day === now} data-past={day < now}>
            <h3>{formatDay(day, lang)}</h3>
            {(byDate.get(day) ?? []).map((entry) => (
              <EntryLink key={entry.key} entry={entry} />
            ))}
          </li>
        ))}
      </ol>

      {showSeries && <SeriesDialog onClose={() => setShowSeries(false)} />}
    </div>
  );
}

function EntryLink({ entry }: { entry: CalendarEntry }) {
  const { t } = useI18n();
  const hasPlan = (entry.training?.plan?.blocks.length ?? 0) > 0;
  const state = entry.status === 'cancelled' ? 'cancelled' : hasPlan ? 'planned' : 'open';
  return (
    <Link className="entry" data-state={state} to={`/training/${entry.key}`}>
      <span className="entry-time">
        {entry.startTime}–{entry.endTime}
      </span>
      <span className="entry-title">{entry.title}</span>
      <span className="entry-state">
        {state === 'cancelled' ? t.calendar.cancelled : state === 'planned' ? t.calendar.planned : t.calendar.planMissing}
      </span>
    </Link>
  );
}
