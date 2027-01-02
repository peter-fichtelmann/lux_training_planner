import { expect, it } from 'vitest';
import { planMaterials } from '../../shared/materials.ts';
import { newBlock, newSlot, textItem } from '../../shared/plan.ts';
import type { MaterialEntry, Plan } from '../../shared/schemas.ts';

const item = (...materials: [string, number, boolean?][]) => ({
  ...textItem('x'),
  materials: materials.map(([name, qty, perPerson = false]): MaterialEntry => ({ name, qty, perPerson })),
});
const totals = (plan: Plan) =>
  Object.fromEntries(planMaterials(plan).map((m) => [m.perPerson ? `${m.name}*` : m.name, m.qty]));

it('reuses equipment between consecutive blocks', () => {
  const blocks = [newBlock('main', 10, item(['hoop', 2], ['cones', 8])), newBlock('main', 10, item(['hoop', 3]))];
  expect(totals({ participants: 10, params: null, blocks })).toEqual({ hoopset: 1, cones: 8 });
});

it('multiplies entries per person, or keeps them open without a head count', () => {
  const blocks = [newBlock('main', 10, item(['sticks', 1, true]))];
  expect(totals({ participants: 12, params: null, blocks })).toEqual({ sticks: 12 });
  expect(totals({ participants: null, params: null, blocks })).toEqual({ 'sticks*': 1 });
});

it('adds up what parallel tracks use at the same moment', () => {
  const split = {
    ...newBlock('split', 20),
    tracks: [
      { group: 'chaser' as const, players: 9, slots: [newSlot(10, item(['hoop', 3], ['sticks', 1, true])), newSlot(10, item(['cones', 4]))] },
      { group: 'beater' as const, players: 5, slots: [newSlot(15, item(['Hoop', 1], ['sticks', 1, true])), newSlot(5, item(['hoop', 3]))] },
    ],
  };
  // First 10 minutes: 3 + 1 hoops. Later never more than 3.
  expect(totals({ participants: 14, params: null, blocks: [split] })).toEqual({ hoopset: 1, hoop: 1, sticks: 14, cones: 4 });
});

it('counts three hoops as one hoopset, across blocks and tracks', () => {
  const hoops = (...lists: [string, number][][]) =>
    totals({ participants: 10, params: null, blocks: lists.map((l) => newBlock('main', 10, item(...l))) });
  expect(hoops([['hoop', 2]])).toEqual({ hoop: 2 });
  expect(hoops([['hoop', 7]])).toEqual({ hoopset: 2, hoop: 1 });
  expect(hoops([['hoopset', 1], ['hoop', 1]])).toEqual({ hoopset: 1, hoop: 1 });
  // The hoops of a set can be used one by one in another block.
  expect(hoops([['hoopset', 1]], [['hoop', 2]])).toEqual({ hoopset: 1 });
});

it('counts per n people, rounding up for each group', () => {
  const block = newBlock('main', 10, {
    ...textItem('x'),
    materials: [
      { name: 'hoopset', qty: 1, perPerson: true, persons: 6 },
      { name: 'volleyball', qty: 2, perPerson: true, persons: 4 },
    ],
  });
  const at = (participants: number | null) => planMaterials({ participants, params: null, blocks: [block] });
  expect(at(12).map((m) => m.qty)).toEqual([2, 6]);
  expect(at(14).map((m) => m.qty)).toEqual([3, 8]);
  expect(at(null)).toEqual([
    { name: 'hoopset', qty: 1, perPerson: true, persons: 6 },
    { name: 'volleyball', qty: 2, perPerson: true, persons: 4 },
  ]);
  const tracks = [9, 5].map((players, i) => ({ group: (['chaser', 'beater'] as const)[i]!, players, slots: [newSlot(10, block.item)] }));
  expect(planMaterials({ participants: 14, params: null, blocks: [{ ...newBlock('split', 10), tracks }] })[0]!.qty).toBe(3);
});
