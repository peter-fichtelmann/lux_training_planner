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
  expect(totals({ participants: 10, params: null, blocks })).toEqual({ hoop: 3, cones: 8 });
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
  expect(totals({ participants: 14, params: null, blocks: [split] })).toEqual({ hoop: 4, sticks: 14, cones: 4 });
});
