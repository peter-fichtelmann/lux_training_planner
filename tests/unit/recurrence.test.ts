import { describe, expect, it } from 'vitest';
import { calendarEntries, occurrences } from '../../shared/recurrence.ts';
import type { Series, Training } from '../../shared/schemas.ts';
import { addDays, toTime, weekdayOf } from '../../shared/time.ts';

const meta = { version: 1, updatedBy: 'x', updatedAt: '' };
const series: Series = {
  id: 's', title: 'Training', weekday: 4, intervalWeeks: 1, startDate: '2026-10-01', endDate: null,
  startTime: '18:30', endTime: '20:30', ...meta,
};
const training = (patch: Partial<Training>): Training => ({
  id: 't', seriesId: 's', seriesDate: '2026-10-08', date: '2026-10-08', startTime: '18:30', endTime: '20:30',
  title: 'Training', status: 'planned', note: '', plan: null, ...meta, ...patch,
});

it('calculates weekdays and dates', () => {
  expect(weekdayOf('2026-12-28')).toBe(1);
  expect(weekdayOf('2026-12-27')).toBe(7);
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(toTime(18 * 60 + 5)).toBe('18:05');
});

describe('occurrences', () => {
  it('keeps the weekday across both clock changes', () => {
    expect(occurrences(series, '2026-10-20', '2026-11-06')).toEqual(['2026-10-22', '2026-10-29', '2026-11-05']);
    expect(occurrences(series, '2027-03-24', '2027-04-02')).toEqual(['2027-03-25', '2027-04-01']);
  });
  it('starts on the first matching weekday and respects the end date', () => {
    const rule = { ...series, startDate: '2026-10-02', endDate: '2026-10-15' };
    expect(occurrences(rule, '2026-09-01', '2026-12-31')).toEqual(['2026-10-08', '2026-10-15']);
  });
  it('keeps the two-week rhythm no matter where the visible range starts', () => {
    const rule = { ...series, intervalWeeks: 2 as const };
    expect(occurrences(rule, '2026-10-01', '2026-11-01')).toEqual(['2026-10-01', '2026-10-15', '2026-10-29']);
    expect(occurrences(rule, '2026-10-05', '2026-11-01')).toEqual(['2026-10-15', '2026-10-29']);
  });
});

describe('calendarEntries', () => {
  const dates = (trainings: Training[]) =>
    calendarEntries([series], trainings, '2026-10-01', '2026-10-15').map((e) => [e.date, e.status, !!e.training]);

  it('replaces a series date with its stored training', () => {
    expect(dates([training({})])).toEqual([
      ['2026-10-01', 'planned', false], ['2026-10-08', 'planned', true], ['2026-10-15', 'planned', false],
    ]);
  });
  it('shows a moved training only on its new date', () => {
    expect(dates([training({ date: '2026-10-09' })]).map(([d]) => d)).toEqual(['2026-10-01', '2026-10-09', '2026-10-15']);
    expect(dates([training({ date: '2026-11-20' })]).map(([d]) => d)).toEqual(['2026-10-01', '2026-10-15']);
  });
  it('keeps cancelled dates visible as cancelled', () => {
    expect(dates([training({ status: 'cancelled' })])[1]).toEqual(['2026-10-08', 'cancelled', true]);
  });
});
