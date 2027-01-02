import { normalizeMaterial } from './materials.ts';
import type { Exercise } from './schemas.ts';

export interface ExerciseFilter {
  /** Empty strings and empty lists mean "any". */
  createdBy: string;
  updatedBy: string;
  /** A card matches if its intensity range contains one of these levels. */
  intensity: number[];
  complexity: number[];
  /** A card has to use all of these. */
  materials: string[];
}

export const NO_FILTER: ExerciseFilter = {
  createdBy: '',
  updatedBy: '',
  intensity: [],
  complexity: [],
  materials: [],
};

const materialKey = (name: string) => normalizeMaterial(name).toLowerCase();

export function matchesFilter(e: Exercise, filter: ExerciseFilter): boolean {
  const used = e.materials.map((m) => materialKey(m.name));
  return (
    (filter.createdBy === '' || e.createdBy === filter.createdBy) &&
    (filter.updatedBy === '' || e.updatedBy === filter.updatedBy) &&
    (filter.intensity.length === 0 ||
      filter.intensity.some((level) => level >= e.intensityMin && level <= e.intensityMax)) &&
    (filter.complexity.length === 0 || filter.complexity.includes(e.complexity)) &&
    filter.materials.every((name) => used.includes(materialKey(name)))
  );
}

/** Number of criteria in use. */
export const activeFilters = (filter: ExerciseFilter): number =>
  Object.values(filter).filter((value: string | unknown[]) => value.length > 0).length;
