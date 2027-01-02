import type { PlannerParams } from './schemas.ts';

/** Key of a tag. Trainers can add their own; the keys below come with the app. */
export type Tag = string;

/** Tags the planner needs for its blocks and split groups. They can be renamed, but not removed. */
export const REQUIRED_TAGS: readonly Tag[] = [
  'chaser',
  'beater',
  'seeker',
  'beginner',
  'throwing',
  'warmup',
  'agility_ladder',
  'relay',
  'game',
  'finisher',
];

export const SPLIT_GROUPS = ['chaser', 'beater', 'seeker', 'beginner'] as const;
export type SplitGroup = (typeof SPLIT_GROUPS)[number];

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
  exclude: [],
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
  quadballEnd: true,
  finisherMinutes: 5,
  feedbackMinutes: 5,
  minIntensity: null,
  maxIntensity: null,
  avgIntensity: null,
};
