import { expect, it } from 'vitest';
import { activeFilters, matchesFilter, NO_FILTER, type ExerciseFilter } from '../../shared/exerciseFilter.ts';
import { card } from './helpers.ts';

const material = (name: string) => ({ name, qty: 1, perPerson: false });
const cards = [
  card('a', [], { createdBy: 'Kim', updatedBy: 'Alex', intensityMin: 2, intensityMax: 4, complexity: 1, materials: [material('hoop'), material('cones')] }),
  card('b', [], { createdBy: 'Alex', updatedBy: 'Alex', intensityMin: 5, intensityMax: 5, complexity: 3, materials: [material('Hoop')] }),
];
const ids = (filter: Partial<ExerciseFilter>) =>
  cards.filter((e) => matchesFilter(e, { ...NO_FILTER, ...filter })).map((e) => e.id).join('');

it('filters by people, levels and materials, all combined', () => {
  expect(ids({})).toBe('ab');
  expect(ids({ createdBy: 'Kim' })).toBe('a');
  expect(ids({ updatedBy: 'Alex' })).toBe('ab');
  expect(ids({ intensity: [3] })).toBe('a');
  expect(ids({ intensity: [1, 5] })).toBe('b');
  expect(ids({ complexity: [1, 3] })).toBe('ab');
  expect(ids({ materials: ['hoop'] })).toBe('ab');
  expect(ids({ materials: ['hoop', 'cones'] })).toBe('a');
  expect(ids({ updatedBy: 'Alex', complexity: [3], intensity: [2] })).toBe('');
});

it('counts active filters', () => {
  expect(activeFilters(NO_FILTER)).toBe(0);
  expect(activeFilters({ ...NO_FILTER, createdBy: 'Kim', intensity: [1, 2] })).toBe(2);
});

it('filters by number of people and by steps', () => {
  const people = [
    card('range', [], { playersMin: 4, playersMax: 12 }),
    card('fours', [], { playersMin: 4, playersMax: 20, playersStep: 4 }),
    card('list', [], { playersMin: 8, playersMax: 11, playersList: [8, 10, 11] }),
    card('listOfFours', [], { playersMin: 8, playersMax: 16, playersList: [8, 12, 16] }),
  ];
  const found = (filter: Partial<ExerciseFilter>) =>
    people.filter((e) => matchesFilter(e, { ...NO_FILTER, ...filter })).map((e) => e.id).join();
  expect(found({ playersMode: 'exactly', playersValue: 10 })).toBe('range,list');
  expect(found({ playersMode: 'more', playersValue: 12 })).toBe('fours,listOfFours');
  expect(found({ playersMode: 'less', playersValue: 8 })).toBe('range,fours');
  expect(found({ playersMode: 'less', playersValue: 4 })).toBe('');
  expect(found({ playersMode: 'list', playersList: [8, 12] })).toBe('range,fours,listOfFours');
  expect(found({ playersMode: 'list', playersList: [] })).toBe('range,fours,list,listOfFours');
  expect(found({ playersStep: 4 })).toBe('fours,listOfFours');
  expect(found({ playersStep: 4, playersMode: 'more', playersValue: 16 })).toBe('fours');
  expect(activeFilters({ ...NO_FILTER, playersMode: 'list' })).toBe(0);
  expect(activeFilters({ ...NO_FILTER, playersMode: 'less', playersStep: 2 })).toBe(2);
});
