import { z } from 'zod';
import { BLOCK_KINDS, SPLIT_GROUPS } from './constants.ts';
import { dateIsValid } from './time.ts';

const scale = z.number().int().min(1).max(5);
const players = z.number().int().min(1).max(99);
const cardMinutes = z.number().int().min(1).max(240);
const id = z.string().min(1).max(64);

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const dateSchema = z.string().refine(dateIsValid);

const tagKeys = z.array(z.string().min(1).max(64)).max(100);
const tagLabel = z.string().trim().min(1).max(40);
export const newTagSchema = z.object({ label: tagLabel });
/** null brings back the built-in name. */
export const renameTagSchema = z.object({ label: tagLabel.nullable() });
export interface TagEntry {
  key: string;
  label: string | null;
}

const materialName = z.string().trim().min(1).max(60);
export const newMaterialSchema = z.object({ name: materialName });

export const materialSchema = z.object({
  /** A key from shared/materials.ts or free text. */
  name: materialName,
  qty: z.number().int().min(1).max(99),
  /** true: the quantity depends on the number of people. */
  perPerson: z.boolean(),
  /** With perPerson: quantity for every n people, e.g. 1 hoopset per 6. Missing means 1. */
  persons: z.number().int().min(1).max(99).optional(),
});
export type MaterialEntry = z.infer<typeof materialSchema>;

const cardFields = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(5000),
  materials: z.array(materialSchema).max(30),
  intensityMin: scale,
  intensityMax: scale,
  complexity: scale,
  playersMin: players,
  playersMax: players,
  // Optional, because plans saved before these existed do not have them.
  playersStep: z.number().int().min(1).max(50).optional(),
  playersList: z.array(players).max(99).optional(),
  minutesMin: cardMinutes,
  minutesMax: cardMinutes,
  /** Tags that always apply. */
  tags: tagKeys,
  /** Tags that can apply, depending on how the exercise is run. */
  optionalTags: tagKeys.optional(),
  /** The real game, preferred as the last game of a training. */
  realQuadball: z.boolean().optional(),
  /** Preparation, only used directly before an exercise with body contact. */
  beforeContact: z.boolean().optional(),
});

export const exerciseInputSchema = cardFields.refine(
  (e) =>
    e.intensityMin <= e.intensityMax && e.playersMin <= e.playersMax && e.minutesMin <= e.minutesMax &&
    (e.playersList ?? []).every((n) => n >= e.playersMin && n <= e.playersMax),
  { message: 'range' },
);
export type ExerciseInput = z.infer<typeof exerciseInputSchema>;

interface RowMeta {
  id: string;
  version: number;
  updatedBy: string;
  updatedAt: string;
}
export type Exercise = ExerciseInput & RowMeta & { needsReview: boolean; createdBy: string };

/** Copy of a card inside a plan. Free-text blocks only have a name. */
export const planItemSchema = z.object({
  exerciseId: id.nullable(),
  name: z.string().trim().max(200),
  description: z.string().max(5000),
  materials: z.array(materialSchema).max(30),
  card: cardFields.omit({ name: true, description: true, materials: true }).nullable(),
});
export type PlanItem = z.infer<typeof planItemSchema>;

export const EMPTY_REASONS = ['no_cards', 'other_group', 'excluded', 'players', 'intensity', 'too_few'] as const;
export type EmptyReason = (typeof EMPTY_REASONS)[number];

const slotSchema = z.object({
  id,
  minutes: z.number().int().min(1).max(600),
  locked: z.boolean(),
  item: planItemSchema.nullable(),
  emptyReason: z.enum(EMPTY_REASONS).nullable(),
});
export type Slot = z.infer<typeof slotSchema>;

const trackSchema = z.object({
  group: z.enum(SPLIT_GROUPS),
  players,
  slots: z.array(slotSchema).max(30),
});
export type Track = z.infer<typeof trackSchema>;

/** For split blocks the tracks count; `minutes` and `item` of the block itself are unused. */
const blockSchema = slotSchema.extend({
  kind: z.enum(BLOCK_KINDS),
  tracks: z.array(trackSchema).max(SPLIT_GROUPS.length).nullable(),
});
export type Block = z.infer<typeof blockSchema>;

const blockMinutes = z.number().int().min(0).max(240);
const optionalScale = z.number().min(1).max(5).nullable();

export const plannerParamsSchema = z.object({
  participants: players,
  startTime: timeSchema,
  endTime: timeSchema,
  focus: tagKeys,
  /** Exercises that always have one of these tags are left out. */
  exclude: tagKeys.optional(),
  split: z.boolean(),
  splitGroups: z.array(z.enum(SPLIT_GROUPS)).max(SPLIT_GROUPS.length),
  splitMinutes: blockMinutes,
  /** Manually set group sizes. Missing groups are calculated. */
  groupSizes: z.partialRecord(z.enum(SPLIT_GROUPS), players),
  warmupMinutes: blockMinutes,
  agilityMinutes: blockMinutes,
  relayMinutes: blockMinutes,
  throwingMinutes: blockMinutes,
  gameEarlyMinutes: blockMinutes,
  gameEndMinutes: blockMinutes,
  /** Use real quadball as the last game whenever it fits. */
  quadballEnd: z.boolean().optional(),
  finisherMinutes: blockMinutes,
  feedbackMinutes: blockMinutes,
  minIntensity: optionalScale,
  maxIntensity: optionalScale,
  avgIntensity: optionalScale,
});
export type PlannerParams = z.infer<typeof plannerParamsSchema>;

export const planSchema = z.object({
  participants: players.nullable(),
  /** The planner settings this plan came from, or null if it was written by hand. */
  params: plannerParamsSchema.nullable(),
  blocks: z.array(blockSchema).max(80),
});
export type Plan = z.infer<typeof planSchema>;

const title = z.string().trim().min(1).max(120);

export const seriesInputSchema = z
  .object({
    title,
    weekday: z.number().int().min(1).max(7),
    intervalWeeks: z.union([z.literal(1), z.literal(2)]),
    startDate: dateSchema,
    endDate: dateSchema.nullable(),
    startTime: timeSchema,
    endTime: timeSchema,
  })
  .refine((s) => s.startTime < s.endTime && (s.endDate === null || s.startDate <= s.endDate), {
    message: 'range',
  });
export type SeriesInput = z.infer<typeof seriesInputSchema>;
export type Series = SeriesInput & RowMeta;

export const trainingInputSchema = z
  .object({
    seriesId: id.nullable(),
    seriesDate: dateSchema.nullable(),
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    title,
    status: z.enum(['planned', 'cancelled']),
    note: z.string().max(5000),
    plan: planSchema.nullable(),
  })
  .refine((t) => t.startTime < t.endTime && (t.seriesId === null) === (t.seriesDate === null), {
    message: 'range',
  });
export type TrainingInput = z.infer<typeof trainingInputSchema>;
export type Training = TrainingInput & RowMeta;

export const loginSchema = z.object({
  password: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(40),
});
