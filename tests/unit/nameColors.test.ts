import { expect, it } from 'vitest';
import { nameHues } from '../../src/lib/nameColors.ts';

it('gives every name its own hue, whatever the number of trainers', () => {
  for (const count of [1, 2, 12, 13, 40]) {
    const names = Array.from({ length: count }, (_, i) => `Trainer ${i}`);
    expect(new Set(nameHues([...names, ...names]).values()).size).toBe(count);
  }
});

it('keeps the colours of a small team clearly apart', () => {
  const hues = [...nameHues(['Ada', 'Ben', 'Cem', 'Dora', 'Eli', 'Finn']).values()].sort((a, b) => a - b);
  hues.forEach((hue, i) => expect((hues[(i + 1) % hues.length]! - hue + 360) % 360).toBeGreaterThan(30));
});
