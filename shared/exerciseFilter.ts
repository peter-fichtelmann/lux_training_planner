import { normalizeMaterial } from './materials.ts';
import { allowedPlayers, playersStepOf } from './players.ts';
import type { Exercise } from './schemas.ts';

/** exactly / more / less compare with one number; list asks for several numbers at once. */
export type PlayersMode = 'any' | 'exactly' | 'more' | 'less' | 'list';

export interface ExerciseFilter {
  /** Empty strings and empty lists mean "any". */
  createdBy: string;
  updatedBy: string;
  /** A card matches if its intensity range contains one of these levels. */
  intensity: number[];
  complexity: number[];
  /** A card has to use all of these. */
  materials: string[];
  playersMode: PlayersMode;
  playersValue: number;
  playersList: number[];
  /** Only cards that go up in steps of this size; 0 = any. */
  playersStep: number;
}

export const NO_FILTER: ExerciseFilter = {
  createdBy: '',
  updatedBy: '',
  intensity: [],
  complexity: [],
  materials: [],
  playersMode: 'any',
  playersValue: 14,
  playersList: [],
  playersStep: 0,
};

function matchesPlayers(e: Exercise, filter: ExerciseFilter): boolean {
  const allowed = allowedPlayers(e);
  const { playersValue: value } = filter;
  switch (filter.playersMode) {
    case 'any':
      return true;
    case 'exactly':
      return allowed.includes(value);
    case 'more':
      return allowed.some((n) => n > value);
    case 'less':
      return allowed.some((n) => n < value);
    case 'list':
      return filter.playersList.every((n) => allowed.includes(n));
  }
}

const materialKey = (name: string) => normalizeMaterial(name).toLowerCase();

export function matchesFilter(e: Exercise, filter: ExerciseFilter): boolean {
  const used = e.materials.map((m) => materialKey(m.name));
  return (
    (filter.createdBy === '' || e.createdBy === filter.createdBy) &&
    (filter.updatedBy === '' || e.updatedBy === filter.updatedBy) &&
    (filter.intensity.length === 0 ||
      filter.intensity.some((level) => level >= e.intensityMin && level <= e.intensityMax)) &&
    (filter.complexity.length === 0 || filter.complexity.includes(e.complexity)) &&
    filter.materials.every((name) => used.includes(materialKey(name))) &&
    matchesPlayers(e, filter) &&
    (filter.playersStep === 0 || playersStepOf(e) === filter.playersStep)
  );
}

/** Number of criteria in use. */
export const activeFilters = (filter: ExerciseFilter): number =>
  [
    filter.createdBy !== '',
    filter.updatedBy !== '',
    filter.intensity.length > 0,
    filter.complexity.length > 0,
    filter.materials.length > 0,
    filter.playersMode === 'list' ? filter.playersList.length > 0 : filter.playersMode !== 'any',
    filter.playersStep > 0,
  ].filter(Boolean).length;
