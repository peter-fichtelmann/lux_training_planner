import type { Exercise, Series, Training } from '../shared/schemas.ts';

/** Database rows as D1 returns them, and their conversion to API objects. */

interface MetaRow {
  id: string;
  version: number;
  updated_by: string;
  updated_at: string;
}
const meta = (row: MetaRow) => ({
  id: row.id,
  version: row.version,
  updatedBy: row.updated_by,
  updatedAt: row.updated_at,
});

export interface ExerciseRow extends MetaRow {
  name: string;
  description: string;
  materials: string;
  intensity_min: number;
  intensity_max: number;
  complexity: number;
  players_min: number;
  players_max: number;
  players_step: number;
  players_list: string;
  minutes_min: number;
  minutes_max: number;
  tags: string;
  optional_tags: string;
  real_quadball: number;
  before_contact: number;
  needs_review: number;
  created_by: string;
}

export const toExercise = (row: ExerciseRow): Exercise => ({
  ...meta(row),
  name: row.name,
  description: row.description,
  materials: JSON.parse(row.materials),
  intensityMin: row.intensity_min,
  intensityMax: row.intensity_max,
  complexity: row.complexity,
  playersMin: row.players_min,
  playersMax: row.players_max,
  playersStep: row.players_step,
  playersList: JSON.parse(row.players_list),
  minutesMin: row.minutes_min,
  minutesMax: row.minutes_max,
  tags: JSON.parse(row.tags),
  optionalTags: JSON.parse(row.optional_tags),
  realQuadball: row.real_quadball === 1,
  beforeContact: row.before_contact === 1,
  needsReview: row.needs_review === 1,
  createdBy: row.created_by,
});

export interface SeriesRow extends MetaRow {
  title: string;
  weekday: number;
  interval_weeks: 1 | 2;
  start_date: string;
  end_date: string | null;
  start_time: string;
  end_time: string;
}

export const toSeries = (row: SeriesRow): Series => ({
  ...meta(row),
  title: row.title,
  weekday: row.weekday,
  intervalWeeks: row.interval_weeks,
  startDate: row.start_date,
  endDate: row.end_date,
  startTime: row.start_time,
  endTime: row.end_time,
});

export interface TrainingRow extends MetaRow {
  series_id: string | null;
  series_date: string | null;
  date: string;
  start_time: string;
  end_time: string;
  title: string;
  status: 'planned' | 'cancelled';
  note: string;
  plan: string | null;
}

export const toTraining = (row: TrainingRow): Training => ({
  ...meta(row),
  seriesId: row.series_id,
  seriesDate: row.series_date,
  date: row.date,
  startTime: row.start_time,
  endTime: row.end_time,
  title: row.title,
  status: row.status,
  note: row.note,
  plan: row.plan === null ? null : JSON.parse(row.plan),
});
