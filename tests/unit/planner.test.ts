import { describe, expect, it } from 'vitest';
import { BLOCK_KINDS, DEFAULT_PARAMS, toggleGroups, type Tag } from '../../shared/constants.ts';
import { averageIntensity, blockMinutes, checkPlan, placeSlots, planMinutes, toItem } from '../../shared/plan.ts';
import { generatePlan, groupSizes, mainMinutes, lockSlots, rerollSlot, replaceSlot } from '../../shared/planner.ts';
import { planSchema, type Exercise, type Plan, type PlannerParams } from '../../shared/schemas.ts';
import { allowsPlayers, parsePlayersList, playersText } from '../../shared/players.ts';
import { card, richPool, seeded } from './helpers.ts';

const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

function plan(patch: Partial<PlannerParams>, seed: number, pool: Exercise[] = richPool(), old?: Plan) {
  const result = generatePlan({ ...DEFAULT_PARAMS, ...patch }, pool, seeded(seed), old);
  if (!result.ok) throw new Error(result.error);
  return result.plan;
}
const names = (p: Plan) => placeSlots(p).map((s) => s.slot.item?.name ?? '-');
const warningTypes = (p: Plan) => [...checkPlan(p).values()].flat().map((w) => w.type);

const SETTINGS: [string, Partial<PlannerParams>][] = [
  ['defaults', {}],
  ['split', { split: true }],
  ['split with all groups', { split: true, participants: 24, splitGroups: ['chaser', 'beater', 'seeker', 'beginner'] }],
  ['long split', { split: true, splitMinutes: 60, endTime: '21:00' }],
  ['no fixed blocks', { warmupMinutes: 0, agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0 }],
  ['intensity limits', { minIntensity: 2, maxIntensity: 4, gameEarlyMinutes: 0, gameEndMinutes: 0 }],
  ['odd times', { startTime: '18:32', endTime: '20:29' }],
  ['no main part', { endTime: '19:40' }],
  ['small group', { participants: 6 }],
];

describe.each(SETTINGS)('generated plan: %s', (_, patch) => {
  const params = { ...DEFAULT_PARAMS, ...patch };
  const plans = SEEDS.map((seed) => plan(patch, seed));

  it('fills the time exactly, without gaps between blocks or in tracks', () => {
    for (const p of plans) {
      const [sh, sm] = params.startTime.split(':').map(Number);
      const [eh, em] = params.endTime.split(':').map(Number);
      expect(planMinutes(p)).toBe(eh! * 60 + em! - sh! * 60 - sm!);
      for (const block of p.blocks)
        for (const track of block.tracks ?? [])
          expect(track.slots.reduce((sum, s) => sum + s.minutes, 0)).toBe(params.splitMinutes);
    }
  });

  it('keeps the block order and leaves out blocks with 0 minutes', () => {
    const expected: Record<string, number> = {
      warmup: params.warmupMinutes,
      agility: params.agilityMinutes,
      relay: params.relayMinutes,
      throwing: params.throwingMinutes,
      game_early: params.gameEarlyMinutes,
      split: params.split ? params.splitMinutes : 0,
      main: mainMinutes(params),
      game_end: params.gameEndMinutes,
      finisher: params.finisherMinutes,
      feedback: params.feedbackMinutes,
    };
    for (const p of plans) {
      const order = p.blocks.map((b) => BLOCK_KINDS.indexOf(b.kind));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      for (const kind of BLOCK_KINDS) {
        const minutes = p.blocks.filter((b) => b.kind === kind).reduce((s, b) => s + blockMinutes(b), 0);
        expect(minutes, kind).toBe(expected[kind]);
      }
    }
  });

  it('never violates tags, head count or intensity limits', () => {
    const tagOf: Record<string, Tag> = {
      warmup: 'warmup', agility: 'agility_ladder', relay: 'relay', throwing: 'throwing_warmup',
      game_early: 'game', game_end: 'game', finisher: 'finisher',
    };
    for (const p of plans) {
      for (const { slot, kind, block, track, players } of placeSlots(p)) {
        if (kind === 'feedback' || !slot.item) continue;
        const c = slot.item.card!;
        const tag = track === null ? tagOf[kind] : p.blocks[block]!.tracks![track]!.group;
        if (tag) expect(c.tags).toContain(tag);
        expect(players).toBeGreaterThanOrEqual(c.playersMin);
        expect(players).toBeLessThanOrEqual(c.playersMax);
        if (['main', 'split', 'game_early', 'game_end'].includes(kind)) {
          if (params.minIntensity) expect(c.intensityMax).toBeGreaterThanOrEqual(params.minIntensity);
          if (params.maxIntensity) expect(c.intensityMin).toBeLessThanOrEqual(params.maxIntensity);
        }
      }
    }
  });

  it('needs no compromise with enough cards: no drop in complexity, no repeats, no gaps', () => {
    for (const p of plans) {
      const allowed = patch.startTime ? ['duration'] : [];
      expect(warningTypes(p).filter((t) => !allowed.includes(t))).toEqual([]);
    }
  });

  it('is valid for storage', () => {
    for (const p of plans) expect(planSchema.safeParse(p).success).toBe(true);
  });
});

describe('selection', () => {
  it('differs between rolls', () => {
    const rolls = new Set(SEEDS.map((seed) => names(plan({}, seed)).join()));
    expect(rolls.size).toBeGreaterThan(SEEDS.length / 2);
  });

  it('prefers focus tags', () => {
    const share = (focus: Tag[]) => {
      const main = SEEDS.flatMap((seed) => plan({ focus, exclude: [] }, seed).blocks.filter((b) => b.kind === 'main'));
      return main.filter((b) => b.item!.card!.tags.includes('seeker')).length / main.length;
    };
    expect(share(['seeker'])).toBeGreaterThan(0.8);
    expect(share([])).toBeLessThan(0.5);
  });

  it('puts role exercises into the main part only if they are in focus', () => {
    const mainTags = (focus: Tag[]) =>
      SEEDS.flatMap((seed) => plan({ focus }, seed).blocks.filter((b) => b.kind === 'main'))
        .flatMap((b) => b.item!.card!.tags);
    expect(mainTags([])).not.toContain('game');
    expect(mainTags(['game'])).toContain('game');
  });

  it('moves towards the wanted average intensity', () => {
    const average = (avgIntensity: number) =>
      SEEDS.reduce((sum, seed) => sum + averageIntensity(plan({ avgIntensity }, seed))!, 0) / SEEDS.length;
    expect(average(4) - average(2)).toBeGreaterThan(0.4);
  });

  it('reports by how much the fixed blocks are too long', () => {
    expect(generatePlan({ ...DEFAULT_PARAMS, endTime: '19:30' }, richPool())).toEqual({
      ok: false, error: 'too_long', missingMinutes: 10,
    });
    expect(generatePlan({ ...DEFAULT_PARAMS, endTime: '18:00' }, richPool())).toEqual({
      ok: false, error: 'end_before_start',
    });
  });
});

describe('optional and excluded tags', () => {
  const ids = (p: Plan) => placeSlots(p).map((s) => s.slot.item?.exerciseId);

  it('leaves out cards that always have an excluded tag, but keeps optional ones', () => {
    const pool = [
      ...richPool(),
      card('mayContact', ['chaser'], { optionalTags: ['body_contact_with_ground'], complexity: 3 }),
    ];
    let optionalUsed = false;
    for (const seed of Array.from({ length: 40 }, (_, i) => i)) {
      const p = plan({ exclude: ['body_contact_with_ground'] }, seed, pool);
      for (const { slot } of placeSlots(p)) expect(slot.item?.card?.tags ?? []).not.toContain('body_contact_with_ground');
      optionalUsed ||= ids(p).includes('mayContact');
    }
    expect(optionalUsed).toBe(true);
  });

  it('says so if the exclusion leaves nothing', () => {
    const p = plan({ exclude: ['game'] }, 1);
    expect(p.blocks.filter((b) => b.kind.startsWith('game')).map((b) => b.emptyReason)).toEqual(['excluded', 'excluded']);
  });

  it('uses a card with an optional role tag for the block and for the main part', () => {
    const flexible = card('flex', ['physical'], { optionalTags: ['warmup', 'beater'], minutesMax: 60 });
    const none = { agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0 };
    expect(plan({ ...none, endTime: '18:45' }, 1, [flexible]).blocks[0]).toMatchObject({ kind: 'warmup', item: { exerciseId: 'flex' } });
    expect(plan({ ...none, warmupMinutes: 0, endTime: '19:00' }, 1, [flexible]).blocks[0]).toMatchObject({ kind: 'main', item: { exerciseId: 'flex' } });
    const split = plan({ ...none, warmupMinutes: 0, split: true, splitGroups: ['beater'], endTime: '19:00' }, 1, [flexible]);
    expect(split.blocks[0]!.tracks![0]!.slots[0]!.item!.exerciseId).toBe('flex');
  });
});

describe('separate split groups', () => {
  const only = { warmupMinutes: 0, agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0, split: true, splitMinutes: 10, endTime: '18:40' };
  const track = (group: 'chaser' | 'beater' | 'beginner', cards: Exercise[]) =>
    plan({ ...only, splitGroups: [group] }, 1, cards).blocks[0]!.tracks![0]!.slots[0]!;

  it('keeps cards of another position out, in rolls and single rolls', () => {
    const both = Array.from({ length: 6 }, (_, i) => card(`both${i}`, ['chaser', 'beater'], { complexity: 1 + (i % 5) }));
    const pool = [...richPool(), ...both];
    for (const seed of SEEDS) {
      const p = plan({ split: true, splitGroups: ['chaser', 'beater', 'seeker'], participants: 21 }, seed, pool);
      for (const { slot, kind } of placeSlots(p)) {
        if (kind !== 'split') continue;
        expect(slot.item!.card!.tags).toHaveLength(1);
        expect(placeSlots(rerollSlot(p, slot.id, pool, DEFAULT_PARAMS, seeded(seed))!).find((s) => s.slot.id === slot.id)!.slot.item!.name).not.toMatch(/both/);
      }
    }
  });

  it('allows an optional second position and beginners, and explains gaps', () => {
    expect(track('chaser', [card('a', ['chaser', 'beater'])]).emptyReason).toBe('other_group');
    expect(track('chaser', [card('a', ['chaser'], { optionalTags: ['beater'] })]).item!.name).toBe('a');
    expect(track('beater', [card('a', ['chaser'], { optionalTags: ['beater'] })]).emptyReason).toBe('other_group');
    expect(track('chaser', [card('a', ['chaser', 'beginner'])]).item!.name).toBe('a');
    expect(track('beginner', [card('a', ['chaser', 'beater', 'beginner'])]).item!.name).toBe('a');
  });
});

it('locks many slots at once; a new roll then changes nothing', () => {
  const first = plan({ split: true }, 3);
  const locked = lockSlots(first, placeSlots(first).map((s) => s.slot.id), true);
  expect(placeSlots(locked).every((s) => s.slot.locked)).toBe(true);
  const next = plan({ split: true }, 99, richPool(), locked);
  expect(placeSlots(next).map((s) => [s.slot.id, s.start])).toEqual(placeSlots(first).map((s) => [s.slot.id, s.start]));
  expect(placeSlots(lockSlots(locked, [first.blocks[0]!.id], false)).filter((s) => !s.slot.locked)).toHaveLength(1);
});

it('fills the throwing warm-up only with cards made for it', () => {
  const passing = Array.from({ length: 5 }, (_, i) => card(`pass${i}`, ['throwing', 'chaser'], { complexity: 1 }));
  const both = card('hoops', ['throwing', 'chaser'], { optionalTags: ['throwing_warmup'], complexity: 1 });
  const used = { warmup: new Set<string>(), main: new Set<string>() };
  const roles = richPool().filter((e) => !/^(chaser|beater|seeker|beginner|physical)/.test(e.id));
  for (let seed = 0; seed < 40; seed++)
    for (const b of plan({}, seed, [...roles, ...passing, both]).blocks) {
      if (b.kind === 'throwing') used.warmup.add(b.item!.name);
      if (b.kind === 'main') used.main.add(b.item!.name);
    }
  expect([...used.warmup].filter((n) => n.startsWith('pass'))).toEqual([]);
  expect([...used.main].filter((n) => n.startsWith('throw'))).toEqual([]);
  expect([used.warmup.has('hoops'), used.main.has('hoops')]).toEqual([true, true]);
  const gap = plan({}, 1, passing).blocks.find((b) => b.kind === 'throwing')!;
  expect(gap.emptyReason).toBe('no_cards');
});

it('avoids three exercises in a row on the same level, but does not demand pairs', () => {
  const mainLevels = (pool: Exercise[], patch: Partial<PlannerParams> = {}) =>
    SEEDS.map((seed) => plan(patch, seed, pool).blocks.filter((b) => b.kind === 'main').map((b) => b.item!.card!.complexity).join(''));
  const rich = mainLevels(richPool());
  for (const levels of rich) expect(levels).not.toMatch(/(.)\1\1/);
  expect(rich.some((levels) => !/(.)\1/.test(levels))).toBe(true);
  // Without a choice the level simply stays the same instead of leaving gaps.
  const flat = richPool().map((e) => (e.tags.includes('game') ? e : { ...e, complexity: 1 }));
  for (const levels of mainLevels(flat)) expect(levels).toMatch(/^1+$/);
  // Three in a row are still better than a lower level after a higher one.
  const few = richPool().filter((e) => !e.tags.some((tag) => ['chaser', 'beater', 'seeker', 'beginner', 'physical'].includes(tag)));
  const cards = [3, 3, 3, 3].map((complexity, i) => card(`c${i}`, ['chaser'], { complexity, minutesMin: 10 }));
  const low = card('low', ['chaser'], { complexity: 1, minutesMin: 10 });
  const hard = few.map((e) => (e.tags.includes('throwing_warmup') ? { ...e, complexity: 3 } : e));
  for (const levels of mainLevels([...hard, ...cards, low])) expect(levels).toMatch(/^3+$/);
});

describe('preparation for body contact', () => {
  const prep = card('prep', ['chaser', 'physical'], { complexity: 1, minutesMax: 10, beforeContact: true });
  const contact = ['tackle', 'driven', 'tunnel'].map((id) => card(id, ['chaser', 'physical'], { complexity: 2, minutesMin: 10 }));
  const calm = Array.from({ length: 8 }, (_, i) => card(`calm${i}`, ['chaser'], { complexity: 1 + (i % 4), minutesMin: 10 }));
  const roles = richPool().filter((e) => ['warmup', 'agility_ladder', 'relay', 'throwing', 'game', 'finisher'].some((tag) => e.tags.includes(tag)))
    .map((e) => (e.tags.includes('throwing') ? { ...e, complexity: 1 } : e));
  const pool = [...roles, prep, ...contact, ...calm];

  it.each([['main part', {}], ['split', { split: true }], ['focus', { focus: ['physical' as Tag] }]])('is used, but only directly before contact: %s', (_, patch) => {
    let used = 0;
    for (let seed = 0; seed < 60; seed++) {
      const p = plan(patch, seed, pool);
      const slots = placeSlots(p);
      slots.forEach((s, i) => {
        if (s.slot.item?.name !== 'prep') return;
        used++;
        if (slots[i + 1]!.track === s.track) expect(['tackle', 'driven', 'tunnel']).toContain(slots[i + 1]!.slot.item!.name);
      });
      expect(warningTypes(p)).not.toContain('before_contact');
    }
    expect(used).toBeGreaterThan(2);
  });

  it('is left out without a contact exercise, even if that leaves a gap', () => {
    for (const seed of SEEDS) expect(names(plan({}, seed, [...roles, prep, ...calm]))).not.toContain('prep');
    for (const seed of SEEDS) expect(names(plan({}, seed, [...roles, prep]))).not.toContain('prep');
  });

  it('keeps the pair together in single rolls and warns after manual changes', () => {
    let checked = 0;
    for (let seed = 0; seed < 60; seed++) {
      const p = plan({}, seed, pool);
      const slots = placeSlots(p);
      const at = slots.findIndex((s) => s.slot.item?.name === 'prep');
      for (const { slot } of slots) {
        const next = rerollSlot(p, slot.id, pool, DEFAULT_PARAMS, seeded(seed));
        if (next) expect(warningTypes(next)).not.toContain('before_contact');
      }
      if (at < 0) continue;
      checked++;
      const broken = replaceSlot(p, slots[at + 1]!.slot.id, { item: toItem(calm[0]!) });
      expect(checkPlan(broken).get(slots[at]!.slot.id)).toContainEqual({ type: 'before_contact' });
    }
    expect(checked).toBeGreaterThan(3);
  });
});

describe('seekers', () => {
  const pair = (patch: Partial<Exercise>, tags: Tag[] = ['seeker', 'beater']) => card('pair', tags, { minutesMax: 30, ...patch });
  const none = { warmupMinutes: 0, agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0, split: true, splitMinutes: 10, endTime: '18:40' };
  const first = (cards: Exercise[]) =>
    plan({ ...none, splitGroups: ['seeker_beater'] }, 1, cards).blocks[0]!.tracks![0]!.slots[0]!;

  it('are excluded by default, but not from their own split group', () => {
    for (const seed of SEEDS) {
      const p = plan({ split: true, splitGroups: ['chaser', 'seeker'] }, seed);
      for (const { slot, kind, track } of placeSlots(p)) {
        const isSeeker = slot.item?.card?.tags.includes('seeker') ?? false;
        expect(isSeeker).toBe(kind === 'split' && track === 1);
      }
    }
  });

  it('train together with beaters on cards that have both tags', () => {
    expect(first([pair({})]).item!.name).toBe('pair');
    expect(first([pair({ optionalTags: ['seeker'] }, ['beater'])]).item!.name).toBe('pair');
    expect(first([pair({}, ['beater'])]).emptyReason).toBe('no_cards');
    expect(first([pair({}, ['beater', 'seeker', 'chaser'])]).emptyReason).toBe('other_group');
    expect([...groupSizes({ participants: 14, splitGroups: ['chaser', 'seeker_beater'], groupSizes: {} })]).toEqual([['chaser', 8], ['seeker_beater', 6]]);
  });

  it('cannot be chosen twice', () => {
    expect(toggleGroups(['chaser', 'beater'], ['chaser', 'beater', 'seeker_beater'])).toEqual(['chaser', 'seeker_beater']);
    expect(toggleGroups(['chaser', 'seeker_beater'], ['chaser', 'seeker', 'seeker_beater'])).toEqual(['chaser', 'seeker']);
    expect(toggleGroups(['chaser', 'seeker_beater'], ['chaser'])).toEqual(['chaser']);
  });
});

describe('real quadball as the last game', () => {
  const quadball = card('quadball', ['game'], { complexity: 5, intensityMin: 3, intensityMax: 5, playersMin: 12, playersMax: 24, minutesMin: 10, minutesMax: 25, realQuadball: true });
  const pool = [...richPool(), quadball];
  const lastGames = (patch: Partial<PlannerParams>) =>
    SEEDS.map((seed) => plan(patch, seed, pool).blocks.filter((b) => b.kind === 'game_end').map((b) => b.item?.name ?? '-').join());

  it('is always used when it fits, and not for the early game', () => {
    expect(new Set(lastGames({}))).toEqual(new Set(['quadball']));
    for (const seed of SEEDS) {
      const p = plan({}, seed, pool);
      expect(p.blocks.find((b) => b.kind === 'game_early')!.item!.name).not.toBe('quadball');
      expect(warningTypes(p)).toEqual([]);
    }
  });

  it('gives way if switched off or not possible', () => {
    expect(new Set(lastGames({ quadballEnd: false })).size).toBeGreaterThan(1);
    for (const patch of [{ participants: 10 }, { gameEndMinutes: 5 }, { maxIntensity: 2 }]) expect(lastGames(patch).join()).not.toContain('quadball');
  });

  it('can still be replaced by hand', () => {
    const p = plan({}, 1, pool);
    const last = p.blocks.find((b) => b.kind === 'game_end')!;
    const next = rerollSlot(p, last.id, pool, DEFAULT_PARAMS, seeded(2))!;
    const other = next.blocks.find((b) => b.kind === 'game_end')!;
    expect(other.item!.name).not.toBe('quadball');
    const locked = lockSlots(next, [other.id], true);
    expect(plan({}, 5, pool, locked).blocks.find((b) => b.kind === 'game_end')!.item!.name).toBe(other.item!.name);
  });
});

describe('player counts', () => {
  it('understands ranges, steps and single numbers', () => {
    const fits = (patch: Partial<Exercise>) => {
      const c = card('x', [], { playersMin: 4, playersMax: 14, ...patch });
      return [Array.from({ length: 20 }, (_, i) => i + 1).filter((n) => allowsPlayers(c, n)).join(), playersText(c)];
    };
    expect(fits({})).toEqual(['4,5,6,7,8,9,10,11,12,13,14', '4–14']);
    expect(fits({ playersStep: 4 })).toEqual(['4,8,12', '4, 8, 12']);
    expect(fits({ playersStep: 2 })).toEqual(['4,6,8,10,12,14', '4, 6, 8 … 14']);
    expect(fits({ playersMin: 8, playersMax: 11, playersList: [8, 10, 11] })).toEqual(['8,10,11', '8, 10, 11']);
    expect(parsePlayersList('11; 8 und 10, 8, 0, 200')).toEqual([8, 10, 11]);
  });

  it('is respected by the planner and by the plan check', () => {
    const pool = richPool().concat(card('fours', ['chaser'], { playersMin: 4, playersMax: 24, playersStep: 4 }));
    const used = (participants: number) =>
      Array.from({ length: 40 }, (_, i) => plan({ participants, focus: ['chaser'] }, i, pool)).some((p) => names(p).includes('fours'));
    expect(used(14)).toBe(false);
    expect(used(16)).toBe(true);
    const p = plan({ participants: 14 }, 1);
    const main = p.blocks.find((b) => b.kind === 'main')!;
    const wrong = replaceSlot(p, main.id, { item: toItem(pool.at(-1)!) });
    expect(checkPlan(wrong).get(main.id)).toContainEqual({ type: 'players', allowed: '4, 8, 12 … 24', actual: 14 });
  });
});

describe('too few cards', () => {
  it('works without any card and says why', () => {
    const p = plan({ split: true }, 1, []);
    expect(planMinutes(p)).toBe(120);
    const slots = placeSlots(p).filter((s) => s.kind !== 'feedback');
    expect(slots.every((s) => s.slot.item === null && s.slot.emptyReason === 'no_cards')).toBe(true);
  });

  it('names head count and intensity as reasons', () => {
    const only = { warmupMinutes: 0, agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0 };
    const reason = (cards: Exercise[], patch: Partial<PlannerParams> = {}) =>
      plan({ ...only, ...patch }, 1, cards).blocks[0]!.emptyReason;
    expect(reason([card('a', ['chaser'], { playersMin: 20 })])).toBe('players');
    expect(reason([card('a', ['chaser'], { intensityMin: 5, intensityMax: 5 })], { maxIntensity: 3 })).toBe('intensity');
  });

  it('stretches before it repeats, and repeats before complexity drops', () => {
    const base = { agilityMinutes: 0, relayMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0, throwingMinutes: 0, warmupMinutes: 0 };
    const stretched = plan({ ...base, endTime: '18:50' }, 1, [card('a', ['chaser'], { minutesMax: 10 })]);
    expect(warningTypes(stretched)).toEqual(['duration']);
    const split = { ...base, split: true, splitGroups: ['chaser' as const, 'beater' as const], splitMinutes: 10, endTime: '18:40' };
    const repeated = plan(split, 1, [card('a', ['physical'], { optionalTags: ['chaser', 'beater'], minutesMin: 10 })]);
    expect(warningTypes(repeated)).toEqual(['repeat']);
    const dropped = plan(
      { ...split, splitGroups: ['chaser'], endTime: '18:50' }, 1,
      [card('hard', ['chaser'], { complexity: 4, minutesMax: 10 }), card('easy', ['physical'], { complexity: 1, minutesMax: 10 })],
    );
    // Repeating the hard card is preferred over dropping to the easy one.
    expect(names(dropped)).toEqual(['hard', 'hard']);
  });

  it('leaves the rest open when a single short card has to fill a long part', () => {
    const p = plan({ split: true, splitGroups: ['beater'], endTime: '20:10' }, 3, [card('only', ['beater'], { minutesMin: 5, minutesMax: 10 })]);
    const track = p.blocks.find((b) => b.tracks)!.tracks![0]!;
    expect(track.slots.map((s) => [s.item?.name ?? null, s.minutes])).toEqual([['only', 10], [null, 20]]);
    expect(track.slots[1]!.emptyReason).toBe('too_few');
  });
});

describe('locks and single rolls', () => {
  it('keeps locked blocks at their time and rolls the rest', () => {
    for (const seed of SEEDS) {
      const first = plan({}, seed);
      const main = first.blocks.filter((b) => b.kind === 'main');
      const target = main[Math.floor(main.length / 2)]!;
      const old = replaceSlot(first, target.id, { locked: true });
      const next = plan({}, seed + 100, richPool(), old);
      const at = (p: Plan) => placeSlots(p).find((s) => s.slot.id === target.id)!;
      expect(at(next).start).toBe(at(first).start);
      expect(at(next).slot.item).toEqual(target.item);
      expect(planMinutes(next)).toBe(120);
      expect(warningTypes(next)).toEqual([]);
    }
  });

  it('keeps locked slots inside split tracks', () => {
    const first = plan({ split: true }, 5);
    const target = first.blocks.find((b) => b.tracks)!.tracks![1]!.slots[0]!;
    const next = plan({ split: true }, 6, richPool(), replaceSlot(first, target.id, { locked: true }));
    expect(next.blocks.find((b) => b.tracks)!.tracks![1]!.slots[0]!.id).toBe(target.id);
  });

  it('refuses to drop locked blocks when the training gets too short', () => {
    const first = plan({}, 1);
    const locked = { ...first, blocks: first.blocks.map((b) => ({ ...b, locked: true })) };
    expect(generatePlan({ ...DEFAULT_PARAMS, endTime: '20:00' }, richPool(), seeded(1), locked)).toEqual({
      ok: false, error: 'too_long', missingMinutes: 30,
    });
  });

  it('rolls one slot without breaking any rule', () => {
    for (const seed of SEEDS) {
      const first = plan({ split: true }, seed);
      for (const { slot, kind } of placeSlots(first)) {
        const next = rerollSlot(first, slot.id, richPool(), DEFAULT_PARAMS, seeded(seed));
        if (kind === 'feedback') {
          expect(next).toBeNull();
          continue;
        }
        const changed = placeSlots(next!).find((s) => s.slot.id === slot.id)!.slot;
        expect(changed.item!.exerciseId).not.toBe(slot.item!.exerciseId);
        expect(changed.minutes).toBe(slot.minutes);
        const types = warningTypes(next!);
        if (types.length > 0) {
          // A repeat is only acceptable if every unused card would make the complexity drop.
          expect(types).toEqual(['repeat']);
          const used = new Set(placeSlots(first).map((s) => s.slot.item?.exerciseId));
          const tag = changed.item!.card!.tags[0]!;
          for (const other of richPool().filter((e) => e.tags.includes(tag) && !used.has(e.id)))
            expect(warningTypes(replaceSlot(first, slot.id, { item: toItem(other) }))).toContain('drop');
        }
      }
    }
  });

  it('returns null if there is no other card', () => {
    const cards = [card('w', ['warmup'], { minutesMax: 20 })];
    const p = plan({}, 1, cards);
    expect(rerollSlot(p, p.blocks[0]!.id, cards, DEFAULT_PARAMS)).toBeNull();
  });
});

describe('groupSizes', () => {
  it('splits everyone up and respects manual sizes', () => {
    const base = { participants: 14, splitGroups: ['chaser', 'beater'] as PlannerParams['splitGroups'], groupSizes: {} };
    expect([...groupSizes(base)]).toEqual([['chaser', 9], ['beater', 5]]);
    expect([...groupSizes({ ...base, groupSizes: { beater: 6 } })]).toEqual([['chaser', 8], ['beater', 6]]);
    expect([...groupSizes({ ...base, participants: 1 }).values()]).toEqual([1, 1]);
  });
});

describe('checkPlan', () => {
  it('compares each track with the level before the split and the main part with the highest track', () => {
    const item = (complexity: number) => ({ ...plan({}, 1).blocks[0]!.item!, exerciseId: null, card: { ...card('x', ['chaser']), complexity } });
    const slot = (id: string, complexity: number) => ({ id, minutes: 10, locked: false, emptyReason: null, item: item(complexity) });
    const p: Plan = {
      participants: 14,
      params: DEFAULT_PARAMS,
      blocks: [
        { ...slot('t', 2), kind: 'throwing', tracks: null },
        { ...slot('s', 1), item: null, kind: 'split', tracks: [
          { group: 'chaser', players: 7, slots: [slot('a1', 2), slot('a2', 4)] },
          { group: 'beater', players: 7, slots: [slot('b1', 1), slot('b2', 3)] },
        ] },
        { ...slot('m', 3), kind: 'main', tracks: null },
        { ...slot('g', 4), kind: 'game_end', tracks: null },
      ],
    };
    expect([...checkPlan(p)].filter(([, w]) => w.some((x) => x.type === 'drop')).map(([id]) => id)).toEqual(['b1', 'm']);
  });
});
