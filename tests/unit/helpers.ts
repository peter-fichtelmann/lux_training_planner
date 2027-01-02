import type { Tag } from '../../shared/constants.ts';
import type { Exercise } from '../../shared/schemas.ts';

/** Small deterministic random generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function card(id: string, tags: Tag[], patch: Partial<Exercise> = {}): Exercise {
  return {
    id,
    name: id,
    description: '',
    materials: [],
    intensityMin: 2,
    intensityMax: 3,
    complexity: 2,
    playersMin: 2,
    playersMax: 40,
    minutesMin: 5,
    minutesMax: 15,
    tags,
    needsReview: false,
    createdBy: 'test',
    version: 1,
    updatedBy: 'test',
    updatedAt: '2026-01-01T00:00:00Z',
    ...patch,
  };
}

/** A pool that is large enough to never need a compromise with default settings. */
export function richPool(): Exercise[] {
  const cards: Exercise[] = [];
  const add = (prefix: string, count: number, tags: Tag[], patch: (i: number) => Partial<Exercise>) => {
    for (let i = 0; i < count; i++) cards.push(card(`${prefix}${i}`, tags, patch(i)));
  };
  add('warmup', 3, ['warmup'], () => ({ complexity: 1, minutesMin: 10, minutesMax: 20 }));
  add('agility', 3, ['agility_ladder'], () => ({ complexity: 1, minutesMax: 10 }));
  add('relay', 3, ['relay'], () => ({ complexity: 1, intensityMin: 4, intensityMax: 5 }));
  add('throw', 4, ['throwing', 'throwing_warmup'], (i) => ({ complexity: 1 + (i % 2) }));
  add('game', 4, ['game'], () => ({ complexity: 5, intensityMin: 4, intensityMax: 5, minutesMax: 20 }));
  add('finisher', 3, ['finisher'], () => ({ complexity: 1, intensityMin: 5, intensityMax: 5 }));
  const varied = (i: number) => ({
    complexity: 1 + (i % 5),
    intensityMin: 1 + (i % 4),
    intensityMax: 2 + (i % 4),
  });
  add('chaser', 15, ['chaser'], varied);
  add('beater', 15, ['beater'], varied);
  add('seeker', 15, ['seeker'], varied);
  add('beginner', 15, ['beginner'], varied);
  add('physical', 10, ['physical', 'body_contact_with_ground'], varied);
  return cards;
}
