import type { PlannerParams } from './schemas.ts';

/** Key of a tag. Trainers can add their own; the keys below come with the app. */
export type Tag = string;

/** Tags the planner needs for its blocks and split groups. They can be renamed, but not removed. */
export const REQUIRED_TAGS: readonly Tag[] = [
  'chaser',
  'beater',
  'seeker',
  'beginner',
  'throwing_warmup',
  'warmup',
  'agility_ladder',
  'relay',
  'game',
  'finisher',
  'physical',
];

/** Body contact. Cards marked `beforeContact` prepare for an exercise that always has this tag. */
export const CONTACT_TAG: Tag = 'physical';

export const SPLIT_GROUPS = ['chaser', 'beater', 'seeker', 'seeker_beater', 'beginner'] as const;
export type SplitGroup = (typeof SPLIT_GROUPS)[number];

/** Tags an exercise needs for a group. Seekers and beaters can also train together. */
export const GROUP_TAGS: Record<SplitGroup, readonly Tag[]> = {
  chaser: ['chaser'],
  beater: ['beater'],
  seeker: ['seeker'],
  seeker_beater: ['seeker', 'beater'],
  beginner: ['beginner'],
};

/** The chosen groups after a click; nobody can be in the combined group and in a separate one. */
export function toggleGroups(previous: SplitGroup[], next: SplitGroup[]): SplitGroup[] {
  const added = next.find((group) => !previous.includes(group));
  if (added === 'seeker_beater') return next.filter((g) => g !== 'seeker' && g !== 'beater');
  if (added === 'seeker' || added === 'beater') return next.filter((g) => g !== 'seeker_beater');
  return next;
}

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
  exclude: ['seeker'],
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
