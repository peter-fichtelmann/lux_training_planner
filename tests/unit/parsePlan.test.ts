import { expect, it } from 'vitest';
import { de } from '../../src/i18n/de.ts';
import { en } from '../../src/i18n/en.ts';
import { planToText } from '../../src/lib/planText.ts';
import { DEFAULT_PARAMS } from '../../shared/constants.ts';
import { parsePlan } from '../../shared/parsePlan.ts';
import { blockMinutes } from '../../shared/plan.ts';
import { generatePlan } from '../../shared/planner.ts';
import { planSchema } from '../../shared/schemas.ts';
import { card, richPool, seeded } from './helpers.ts';

const training = { startTime: '18:30', endTime: '20:30', participants: 14 };
const parse = (text: string, cards = [card('Passquadrat', ['chaser'])]) => {
  const parsed = parsePlan(text, cards, training)!;
  expect(planSchema.safeParse(parsed.plan).success).toBe(true);
  return parsed;
};
const blocks = (text: string) => parse(text).plan.blocks.map((b) => [b.minutes, b.item?.name]);

it('reads ranges, uneven spacing and names that start with a digit', () => {
  const text = '18:30 - 18:45 Aufwärmen \n19:45 – 20:05 Blocken\n20:05- 20:20 2 Wellen Angriff (3 Chaser vs 2)\r\n20:20 - 20:30 Tabata';
  expect(blocks(text)).toEqual([
    [75, 'Aufwärmen'], [20, 'Blocken'], [15, '2 Wellen Angriff (3 Chaser vs 2)'], [10, 'Tabata'],
  ]);
});

it('reads start times only and ends with the training', () => {
  expect(blocks('18:30 Aufwärmen\n19:00 einwerfen\n19.05 Uhr passquadrat\n20:20 Sally + Feedback')).toEqual([
    [30, 'Aufwärmen'], [5, 'einwerfen'], [75, 'Passquadrat'], [10, 'Sally + Feedback'],
  ]);
});

it('takes over the times of the text and links cards by name', () => {
  const parsed = parse('Training Samstag\n13:00 - 13:15 PASSQUADRAT\nmit zwei Bällen\n13:15 - 15:00 Spiel');
  expect([parsed.startTime, parsed.endTime, parsed.intro]).toEqual(['13:00', '15:00', 'Training Samstag']);
  expect(parsed.plan.blocks[0]!.item).toMatchObject({ exerciseId: 'Passquadrat', description: 'mit zwei Bällen' });
});

it('shares the time if there are no times', () => {
  expect(blocks('Aufwärmen\nWerfen\n\nSpiel')).toEqual([[40, 'Aufwärmen'], [40, 'Werfen'], [40, 'Spiel']]);
});

it('ignores empty text and survives nonsense', () => {
  expect(parsePlan(' \n ', [], training)).toBeNull();
  for (const text of ['99:99 x', '20:00 a\n19:00 b', '23:59 a', '18:30', 'x\n'.repeat(200), '18:30 a\n'.repeat(200)]) parse(text);
});

it('reads back what "copy as text" writes, including split training', () => {
  for (const t of [de, en]) {
    const label = (tag: string) => (tag === 'beater' ? 'Beater & Co. (neu)' : (t.tags as Record<string, string>)[tag] ?? tag);
    for (let seed = 1; seed <= 8; seed++) {
      const params = { ...DEFAULT_PARAMS, split: true, participants: 24, splitGroups: ['chaser' as const, 'beater' as const, 'beginner' as const] };
      const result = generatePlan(params, richPool(), seeded(seed));
      if (!result.ok) throw new Error(result.error);
      const text = planToText(result.plan, '18:30', t, label);
      const parsed = parsePlan(text, richPool(), training, label)!;
      expect(planToText(parsed.plan, parsed.startTime, t, label)).toBe(text);
      expect(parsed.plan.blocks.map(blockMinutes)).toEqual(result.plan.blocks.map(blockMinutes));
    }
  }
});
