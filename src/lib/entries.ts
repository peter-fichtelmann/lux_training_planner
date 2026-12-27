import { occurrenceKey, type CalendarEntry } from '../../shared/recurrence.ts';
import type { Series, Training, TrainingInput } from '../../shared/schemas.ts';
import { api } from './api.ts';

export const trainingToInput = (t: Training): TrainingInput => ({
  seriesId: t.seriesId,
  seriesDate: t.seriesDate,
  date: t.date,
  startTime: t.startTime,
  endTime: t.endTime,
  title: t.title,
  status: t.status,
  note: t.note,
  plan: t.plan,
});

export function entryToInput(entry: CalendarEntry): TrainingInput {
  if (entry.training) return trainingToInput(entry.training);
  const { seriesId, seriesDate, date, startTime, endTime, title, status } = entry;
  return { seriesId, seriesDate, date, startTime, endTime, title, status, note: '', plan: null };
}

export interface LoadedTraining {
  /** null as long as nothing has been stored for this date. */
  stored: Training | null;
  input: TrainingInput;
}

/** Loads a training by its link key: the id of a stored training, or series id and date. */
export async function loadTraining(key: string, series: Series[]): Promise<LoadedTraining | null> {
  const [seriesId, date] = key.split('_');
  if (!date) {
    const stored = await api.trainings.get(key);
    return { stored, input: trainingToInput(stored) };
  }
  const source = series.find((s) => s.id === seriesId);
  if (!source) return null;
  const trainings = await api.trainings.range(date, date);
  const stored = trainings.find(
    (t) => t.seriesId && t.seriesDate && occurrenceKey(t.seriesId, t.seriesDate) === key,
  );
  if (stored) return { stored, input: trainingToInput(stored) };
  return {
    stored: null,
    input: {
      seriesId: source.id,
      seriesDate: date,
      date,
      startTime: source.startTime,
      endTime: source.endTime,
      title: source.title,
      status: 'planned',
      note: '',
      plan: null,
    },
  };
}

export const saveTraining = (stored: Training | null, input: TrainingInput): Promise<Training> =>
  stored ? api.trainings.update(stored, input) : api.trainings.create(input);
