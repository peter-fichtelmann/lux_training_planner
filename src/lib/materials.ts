import type { Material } from '../../shared/constants.ts';

/** Equipment keeps its English name in both languages, as the team uses it. */
const LABELS: Record<Material, string> = {
  sticks: 'Sticks',
  hoop: 'Hoop',
  hoopset: 'Hoopset',
  volleyball: 'Volleyball',
  dodgeball: 'Dodgeball',
  snitch: 'Snitch',
  headbands: 'Headbands',
  bibs: 'Bibs',
  cones: 'Cones',
  agility_ladder: 'Agility Ladder',
  tackle_pad: 'Tackle Pad',
  mats: 'Mats',
  stopwatch: 'Stopwatch',
};

export const materialLabel = (name: string): string =>
  name in LABELS ? LABELS[name as Material] : name;
