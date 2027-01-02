import { describe, expect, it } from 'vitest';
import { BLOCK_KINDS, DEFAULT_PARAMS, type Tag } from '../../shared/constants.ts';
import { averageIntensity, blockMinutes, checkPlan, placeSlots, planMinutes, toItem } from '../../shared/plan.ts';
import { generatePlan, groupSizes, mainMinutes, rerollSlot, replaceSlot } from '../../shared/planner.ts';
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
      warmup: 'warmup', agility: 'agility_ladder', relay: 'relay', throwing: 'throwing',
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
      const main = SEEDS.flatMap((seed) => plan({ focus }, seed).blocks.filter((b) => b.kind === 'main'));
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
    const flexible = card('flex', ['chaser'], { optionalTags: ['warmup', 'beater'], minutesMax: 60 });
    const none = { agilityMinutes: 0, relayMinutes: 0, throwingMinutes: 0, gameEarlyMinutes: 0, gameEndMinutes: 0, finisherMinutes: 0, feedbackMinutes: 0 };
    expect(plan({ ...none, endTime: '18:45' }, 1, [flexible]).blocks[0]).toMatchObject({ kind: 'warmup', item: { exerciseId: 'flex' } });
    expect(plan({ ...none, warmupMinutes: 0, endTime: '19:00' }, 1, [flexible]).blocks[0]).toMatchObject({ kind: 'main', item: { exerciseId: 'flex' } });
    const split = plan({ ...none, warmupMinutes: 0, split: true, splitGroups: ['beater'], endTime: '19:00' }, 1, [flexible]);
    expect(split.blocks[0]!.tracks![0]!.slots[0]!.item!.exerciseId).toBe('flex');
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
    const repeated = plan(split, 1, [card('a', ['chaser', 'beater'], { minutesMin: 10 })]);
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
