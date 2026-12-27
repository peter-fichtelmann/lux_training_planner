import type { Series, SeriesInput, Training } from './schemas.ts';
import { fromDayNumber, toDayNumber, weekdayOf } from './time.ts';

type Rule = Pick<SeriesInput, 'weekday' | 'intervalWeeks' | 'startDate' | 'endDate'>;

/** All dates of a series between `from` and `to` (both inclusive). */
export function occurrences(series: Rule, from: string, to: string): string[] {
  const start = toDayNumber(series.startDate);
  const first = start + ((series.weekday - weekdayOf(series.startDate) + 7) % 7);
  const last = Math.min(
    toDayNumber(to),
    series.endDate === null ? Number.POSITIVE_INFINITY : toDayNumber(series.endDate),
  );
  const step = series.intervalWeeks * 7;
  const skipped = Math.max(0, Math.ceil((toDayNumber(from) - first) / step));
  const dates: string[] = [];
  for (let day = first + skipped * step; day <= last; day += step) dates.push(fromDayNumber(day));
  return dates;
}

export interface CalendarEntry {
  /** Stable key, also used in links. */
  key: string;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  status: 'planned' | 'cancelled';
  seriesId: string | null;
  seriesDate: string | null;
  /** null while a series date has not been touched yet. */
  training: Training | null;
}

export function occurrenceKey(seriesId: string, date: string): string {
  return `${seriesId}_${date}`;
}

/**
 * Merges stored trainings with the calculated dates of all series.
 * `trainings` must contain every row whose date *or* series date is in range.
 */
export function calendarEntries(
  series: Series[],
  trainings: Training[],
  from: string,
  to: string,
): CalendarEntry[] {
  const touched = new Set(
    trainings.flatMap((t) =>
      t.seriesId && t.seriesDate ? [occurrenceKey(t.seriesId, t.seriesDate)] : [],
    ),
  );
  const entries: CalendarEntry[] = trainings
    .filter((t) => t.date >= from && t.date <= to)
    .map((t) => ({
      key: t.id,
      date: t.date,
      startTime: t.startTime,
      endTime: t.endTime,
      title: t.title,
      status: t.status,
      seriesId: t.seriesId,
      seriesDate: t.seriesDate,
      training: t,
    }));
  for (const s of series) {
    for (const date of occurrences(s, from, to)) {
      const key = occurrenceKey(s.id, date);
      if (touched.has(key)) continue;
      entries.push({
        key,
        date,
        startTime: s.startTime,
        endTime: s.endTime,
        title: s.title,
        status: 'planned',
        seriesId: s.id,
        seriesDate: date,
        training: null,
      });
    }
  }
  return entries.sort((a, b) =>
    `${a.date}${a.startTime}${a.title}`.localeCompare(`${b.date}${b.startTime}${b.title}`),
  );
}
