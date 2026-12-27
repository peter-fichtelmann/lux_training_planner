import type { PlannerParams } from './schemas.ts';

export const TAGS = [
  'chaser',
  'beater',
  'seeker',
  'beginner',
  'throwing',
  'longshots',
  'physical',
  'body_contact_with_ground',
  'warmup',
  'agility_ladder',
  'relay',
  'game',
  'finisher',
] as const;
export type Tag = (typeof TAGS)[number];

export const SPLIT_GROUPS = ['chaser', 'beater', 'seeker', 'beginner'] as const;
export type SplitGroup = (typeof SPLIT_GROUPS)[number];

/** Preset materials. Anything else on a card is free text. */
export const MATERIALS = [
  'sticks',
  'hoop',
  'hoopset',
  'volleyball',
  'dodgeball',
  'snitch',
  'headbands',
  'bibs',
  'cones',
  'agility_ladder',
  'tackle_pad',
  'mats',
  'stopwatch',
] as const;
export type Material = (typeof MATERIALS)[number];

export const BLOCK_KINDS = [
  'warmup',
  'agility',
  'relay',
  'throwing',
  'game_early',
  'split',
  'main',
  'game_end',
  'finisher',
  'feedback',
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const DEFAULT_PARAMS: PlannerParams = {
  participants: 14,
  startTime: '18:30',
  endTime: '20:30',
  focus: [],
  split: false,
  splitGroups: ['chaser', 'beater'],
  splitMinutes: 30,
  groupSizes: {},
  warmupMinutes: 15,
  agilityMinutes: 5,
  relayMinutes: 5,
  throwingMinutes: 10,
  gameEarlyMinutes: 10,
  gameEndMinutes: 15,
  finisherMinutes: 5,
  feedbackMinutes: 5,
  minIntensity: null,
  maxIntensity: null,
  avgIntensity: null,
};
