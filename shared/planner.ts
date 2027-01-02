import { GROUP_TAGS, type BlockKind, type SplitGroup, type Tag } from './constants.ts';
import {
  averageIntensity,
  checkPlan,
  expectedIntensity,
  isContact,
  misplacedPreparations,
  newBlock,
  newSlot,
  placeSlots,
  possibleTags,
  textItem,
  toItem,
} from './plan.ts';
import { allowsPlayers } from './players.ts';
import type { Block, EmptyReason, Exercise, Plan, PlannerParams, Slot, Track } from './schemas.ts';
import { toMinutes } from './time.ts';

export type Rng = () => number;

const STEP = 5;
const ATTEMPTS = 400;
/** The result is drawn at random from this many of the best attempts. */
const SHORTLIST = 12;

/** Cards with these tags have their own block and stay out of the main part unless they are in focus. */
const ROLE_TAGS: Tag[] = [
  'warmup',
  'agility_ladder',
  'relay',
  'throwing_warmup',
  'game',
  'finisher',
];
const KIND_TAG: Partial<Record<BlockKind, Tag>> = {
  warmup: 'warmup',
  agility: 'agility_ladder',
  relay: 'relay',
  throwing: 'throwing_warmup',
  game_early: 'game',
  game_end: 'game',
  finisher: 'finisher',
};
const LIMITED_KINDS: BlockKind[] = ['game_early', 'split', 'main', 'game_end'];

/** Positions train separately in a split; beginners can come from any position. */
const POSITIONS: Tag[] = ['chaser', 'beater', 'seeker'];

/** Rough share of each position on the pitch (chaser includes the keeper). */
const GROUP_WEIGHT: Record<SplitGroup, number> = {
  chaser: 4,
  beater: 2,
  seeker: 1,
  seeker_beater: 3,
  beginner: 2,
};

/** Relaxation levels in the order they are tried, with their penalty. */
const STRICT = 0;
const STRETCH = 1;
const REPEAT = 2;
const DROP = 3;
const LEVEL_COST = [0, 10, 40, 160];
const EMPTY_COST = 1000;
/** Worse than a gap: preparation for body contact without the contact is never wanted. */
const MISPLACED_COST = 10_000;

export function groupSizes(
  params: Pick<PlannerParams, 'participants' | 'splitGroups' | 'groupSizes'>,
): Map<SplitGroup, number> {
  const sizes = new Map<SplitGroup, number>();
  let left = params.participants;
  const open = params.splitGroups.filter((group) => {
    const fixed = params.groupSizes[group];
    if (fixed === undefined) return true;
    left -= fixed;
    return false;
  });
  let weight = open.reduce((total, group) => total + GROUP_WEIGHT[group], 0);
  const calculated = new Map<SplitGroup, number>();
  for (const group of open) {
    const size = Math.max(1, Math.round((left * GROUP_WEIGHT[group]) / weight));
    calculated.set(group, size);
    left -= size;
    weight -= GROUP_WEIGHT[group];
  }
  for (const group of params.splitGroups)
    sizes.set(group, params.groupSizes[group] ?? calculated.get(group) ?? 1);
  return sizes;
}

function fixedMinutes(params: PlannerParams): number {
  return (
    params.warmupMinutes +
    params.agilityMinutes +
    params.relayMinutes +
    params.throwingMinutes +
    params.gameEarlyMinutes +
    (params.split && params.splitGroups.length > 0 ? params.splitMinutes : 0) +
    params.gameEndMinutes +
    params.finisherMinutes +
    params.feedbackMinutes
  );
}

/** Minutes left for the main part; negative if the fixed blocks do not fit. */
export function mainMinutes(params: PlannerParams): number {
  return toMinutes(params.endTime) - toMinutes(params.startTime) - fixedMinutes(params);
}

interface Pool {
  cards: Exercise[];
  /** Shown if nothing suitable is left. */
  reason: EmptyReason;
}

/**
 * Applies the rules that are never relaxed: tag, excluded tags, head count and intensity limits.
 * An optional tag makes a card available for that tag, but never keeps it out of anything.
 */
function poolFor(
  kind: BlockKind,
  group: SplitGroup | null,
  players: number,
  params: PlannerParams,
  exercises: Exercise[],
): Pool {
  const own = group ? GROUP_TAGS[group] : [];
  const needed = group ? own : [KIND_TAG[kind] ?? []].flat();
  const tagged = exercises.filter((e) => {
    if (kind === 'main' || kind === 'split') {
      const roles = ROLE_TAGS.filter((role) => e.tags.includes(role));
      if (roles.length > 0 && !roles.some((role) => params.focus.includes(role)))
        return false;
    }
    return needed.every((tag) => possibleTags(e).includes(tag));
  });
  if (tagged.length === 0) return { cards: [], reason: 'no_cards' };

  // A card that always involves another position does not work for one position alone.
  const others = own.some((tag) => POSITIONS.includes(tag))
    ? POSITIONS.filter((position) => !own.includes(position))
    : [];
  const separate = tagged.filter((e) => !others.some((position) => e.tags.includes(position)));
  if (separate.length === 0) return { cards: [], reason: 'other_group' };

  // Choosing a group for the split outweighs excluding its tag.
  const excluded = (params.exclude ?? []).filter((tag) => !own.includes(tag));
  const allowed = separate.filter((e) => !e.tags.some((tag) => excluded.includes(tag)));
  if (allowed.length === 0) return { cards: [], reason: 'excluded' };

  const fitting = allowed.filter((e) => allowsPlayers(e, players));
  if (fitting.length === 0) return { cards: [], reason: 'players' };

  if (!LIMITED_KINDS.includes(kind)) return { cards: fitting, reason: 'too_few' };
  const cards = fitting.filter(
    (e) =>
      (params.minIntensity === null || e.intensityMax >= params.minIntensity) &&
      (params.maxIntensity === null || e.intensityMin <= params.maxIntensity),
  );
  return { cards, reason: cards.length === 0 ? 'intensity' : 'too_few' };
}

/** A card's time range on the 5-minute grid. */
function gridRange(e: Exercise): [number, number] {
  const min = Math.ceil(e.minutesMin / STEP) * STEP;
  const max = Math.floor(e.minutesMax / STEP) * STEP;
  if (min <= max) return [min, max];
  const nearest = Math.max(STEP, Math.round((e.minutesMin + e.minutesMax) / 2 / STEP) * STEP);
  return [nearest, nearest];
}

const inFocus = (e: { tags: Tag[]; optionalTags?: Tag[] | undefined }, focus: Tag[]) =>
  possibleTags(e).some((tag) => focus.includes(tag));

function weightOf(e: Exercise, params: PlannerParams): number {
  const matches = possibleTags(e).filter((tag) => params.focus.includes(tag)).length;
  const distance =
    params.avgIntensity === null ? 0 : Math.abs(expectedIntensity(e, params) - params.avgIntensity);
  return (1 + 3 * matches) * Math.exp(-0.6 * distance);
}

function pickWeighted<T>(options: T[], weight: (option: T) => number, rng: Rng): T {
  const weights = options.map(weight);
  let target = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < options.length; i++) {
    target -= weights[i]!;
    if (target < 0) return options[i]!;
  }
  return options[options.length - 1]!;
}

function shuffle<T>(items: T[], rng: Rng): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

interface Bounds {
  low: number;
  high: number;
}

interface FillContext {
  params: PlannerParams;
  used: Set<string>;
  rng: Rng;
  /** Exercises may already have been used without this counting as a relaxation. */
  repeatsAllowed: boolean;
  /** Use as few exercises as possible instead of mixing. */
  compact: boolean;
}

function candidates(pool: Pool, bounds: Bounds, level: number, ctx: FillContext): Exercise[] {
  return pool.cards.filter(
    (e) =>
      (level >= REPEAT || ctx.repeatsAllowed || !ctx.used.has(e.id)) &&
      (level >= DROP ||
        inFocus(e, ctx.params.focus) ||
        (e.complexity >= bounds.low && e.complexity <= bounds.high)),
  );
}

/** Moves preparation for body contact directly before such an exercise, if the order by complexity allows it. */
function pairPreparation(sorted: Exercise[]): Exercise[] {
  let result = sorted;
  for (const prep of sorted.filter((e) => e.beforeContact)) {
    const rest = result.filter((e) => e !== prep);
    const later = rest.filter((e) => e.complexity >= prep.complexity);
    const contact =
      later.find((e) => e.complexity === prep.complexity && isContact(e)) ??
      later.find((e) => e.complexity > prep.complexity);
    if (!contact) continue;
    const next = later.find((e) => e.complexity === contact.complexity && isContact(e));
    if (!next) continue;
    const others = rest.filter((e) => e !== next);
    const at = others.findIndex((e) => e.complexity >= next.complexity);
    result = others.toSpliced(at < 0 ? others.length : at, 0, prep, next);
  }
  return result;
}

/** Lowest complexity first; focus exercises may end up anywhere. */
function order(cards: Exercise[], ctx: FillContext): Exercise[] {
  const mixed = shuffle(cards, ctx.rng);
  const byComplexity = (a: Exercise, b: Exercise) => a.complexity - b.complexity;
  const free = mixed.filter((e) => inFocus(e, ctx.params.focus));
  if (free.length === 0 || ctx.rng() < 0.5)
    return pairPreparation(mixed.sort(byComplexity));
  const result = mixed.filter((e) => !free.includes(e)).sort(byComplexity);
  for (const e of free) result.splice(Math.floor(ctx.rng() * (result.length + 1)), 0, e);
  return result;
}

/** Spreads `total` minutes over the chosen cards, leaving their own range only if unavoidable. */
function spread(cards: Exercise[], total: number, rng: Rng): number[] {
  const ranges = cards.map(gridRange);
  const minutes = ranges.map(([min]) => min);
  let open = total - minutes.reduce((a, b) => a + b, 0);
  const change = (allowed: (i: number) => boolean, step: number) => {
    while (step > 0 ? open >= STEP : open < 0) {
      const options = minutes.map((_, i) => i).filter(allowed);
      if (options.length === 0) return;
      minutes[options[Math.floor(rng() * options.length)]!]! += step;
      open -= step;
    }
  };
  change((i) => minutes[i]! > STEP, -STEP);
  change((i) => minutes[i]! < ranges[i]![1], STEP);
  change((i) => minutes[i]! < 2 * ranges[i]![1], STEP);
  minutes[minutes.length - 1]! += open; // remainder below 5 minutes
  return minutes;
}

function choose(total: number, options: Exercise[], stretch: boolean, ctx: FillContext) {
  const range = (e: Exercise): [number, number] => {
    const [min, max] = gridRange(e);
    return stretch ? [STEP, 2 * max] : [min, max];
  };
  const chosen: Exercise[] = [];
  let min = 0;
  let max = 0;
  for (;;) {
    const enough = max >= total;
    if (enough && (ctx.compact || ctx.rng() < 0.6)) return { chosen, enough };
    const next = options.filter((e) => !chosen.includes(e) && min + range(e)[0] <= total);
    if (next.length === 0) return { chosen, enough };
    const pick = pickWeighted(next, (e) => weightOf(e, ctx.params), ctx.rng);
    chosen.push(pick);
    min += range(pick)[0];
    max += range(pick)[1];
  }
}

interface Filled {
  slots: Slot[];
  cost: number;
}

function emptySlot(minutes: number, reason: EmptyReason): Slot {
  return { ...newSlot(minutes), emptyReason: reason };
}

/** Fills a stretch of time without locked slots. */
function fillGap(minutes: number, pool: Pool, bounds: Bounds, ctx: FillContext): Filled {
  if (minutes <= 0) return { slots: [], cost: 0 };
  const grid = Math.max(STEP, Math.floor(minutes / STEP) * STEP);
  const finish = (cards: Exercise[], total: number): Slot[] => {
    const ordered = order(cards, ctx);
    for (const e of ordered) ctx.used.add(e.id);
    const spreadMinutes = spread(ordered, Math.max(total, STEP), ctx.rng);
    return ordered.map((e, i) => newSlot(Math.min(spreadMinutes[i]!, minutes), toItem(e)));
  };

  for (const level of [STRICT, STRETCH, REPEAT, DROP]) {
    const options = candidates(pool, bounds, level, ctx);
    for (let i = 0; i < (options.length > 1 ? 5 : 1); i++) {
      const { chosen, enough } = choose(grid, options, level >= STRETCH, ctx);
      if (enough) return { slots: finish(chosen, minutes), cost: LEVEL_COST[level]! };
    }
  }

  // Not enough cards: use what there is and leave the rest visibly open.
  const { chosen } = choose(grid, candidates(pool, bounds, STRETCH, ctx), false, ctx);
  const covered = chosen.reduce((total, e) => total + gridRange(e)[1], 0);
  const slots = chosen.length > 0 ? finish(chosen, covered) : [];
  const rest = minutes - slots.reduce((total, slot) => total + slot.minutes, 0);
  if (rest > 0) slots.push(emptySlot(rest, pool.reason));
  return { slots, cost: EMPTY_COST + rest };
}

/** Complexity that counts for the order: focus exercises and free text do not. */
function levels(slots: Slot[], focus: Tag[]): number[] {
  return slots.flatMap(({ item }) =>
    item?.card && !inFocus(item.card, focus) ? [item.card.complexity] : [],
  );
}

/** Fills a section around its locked slots, which keep their position if the section keeps its length. */
function fillSection(
  minutes: number,
  previous: Slot[],
  pool: Pool,
  bounds: Bounds,
  ctx: FillContext,
): Filled {
  const locked = previous.filter((slot) => slot.locked);
  const gaps = [0];
  for (const slot of previous) {
    if (slot.locked) gaps.push(0);
    else gaps[gaps.length - 1]! += slot.minutes;
  }
  let open = minutes - locked.reduce((total, slot) => total + slot.minutes, 0);
  open -= gaps.reduce((a, b) => a + b, 0);
  if (open > 0) gaps[Math.max(0, gaps.findLastIndex((gap) => gap > 0))]! += open;
  for (let i = gaps.length - 1; i >= 0 && open < 0; i--) {
    const cut = Math.min(gaps[i]!, -open);
    gaps[i]! -= cut;
    open += cut;
  }

  const slots: Slot[] = [];
  let cost = 0;
  gaps.forEach((gap, i) => {
    const before = levels([...slots, ...locked.slice(0, i)], ctx.params.focus);
    const after = levels(locked.slice(i), ctx.params.focus);
    const filled = fillGap(
      gap,
      pool,
      { low: Math.max(bounds.low, ...before), high: Math.min(bounds.high, ...after) },
      ctx,
    );
    cost += filled.cost;
    slots.push(...filled.slots);
    if (locked[i]) slots.push(locked[i]);
  });
  return { slots, cost };
}

export type PlannerResult =
  | { ok: true; plan: Plan }
  | { ok: false; error: 'too_long'; missingMinutes: number }
  | { ok: false; error: 'end_before_start' };

/**
 * Creates a random plan. Locked slots of `previous` are kept, everything else is rolled again.
 */
export function generatePlan(
  params: PlannerParams,
  exercises: Exercise[],
  rng: Rng = Math.random,
  previous: Plan | null = null,
): PlannerResult {
  if (toMinutes(params.endTime) <= toMinutes(params.startTime))
    return { ok: false, error: 'end_before_start' };

  const old = (kind: BlockKind): Block[] =>
    previous?.blocks.filter((block) => block.kind === kind && !block.tracks) ?? [];
  const oldTrack = (group: SplitGroup): Slot[] =>
    previous?.blocks.flatMap((b) => b.tracks ?? []).find((t) => t.group === group)?.slots ?? [];
  const lockedMinutes = (slots: Slot[]) =>
    slots.reduce((total, slot) => total + (slot.locked ? slot.minutes : 0), 0);
  // A locked block is kept even if its section has been shortened in the settings.
  const length = (kind: BlockKind, minutes: number) => Math.max(minutes, lockedMinutes(old(kind)));

  const sizes = groupSizes(params);
  const groups = params.split && params.splitMinutes > 0 ? params.splitGroups : [];
  const time = {
    warmup: length('warmup', params.warmupMinutes),
    agility: length('agility', params.agilityMinutes),
    relay: length('relay', params.relayMinutes),
    throwing: length('throwing', params.throwingMinutes),
    game_early: length('game_early', params.gameEarlyMinutes),
    split:
      groups.length > 0
        ? Math.max(params.splitMinutes, ...groups.map((g) => lockedMinutes(oldTrack(g))))
        : 0,
    game_end: length('game_end', params.gameEndMinutes),
    finisher: length('finisher', params.finisherMinutes),
    feedback: length('feedback', params.feedbackMinutes),
  };
  const available = toMinutes(params.endTime) - toMinutes(params.startTime);
  const main = available - Object.values(time).reduce((a, b) => a + b, 0);
  const missing = lockedMinutes(old('main')) - main;
  if (missing > 0) return { ok: false, error: 'too_long', missingMinutes: missing };

  const pool = (kind: BlockKind) => poolFor(kind, null, params.participants, params, exercises);
  const pools = {
    warmup: pool('warmup'),
    agility: pool('agility'),
    relay: pool('relay'),
    throwing: pool('throwing'),
    game_early: pool('game_early'),
    main: pool('main'),
    game_end: pool('game_end'),
    finisher: pool('finisher'),
  };
  // The pool already respects head count, intensity and excluded tags, so what is left is possible.
  const quadball = pools.game_end.cards.filter(
    (e) => e.realQuadball && e.minutesMin <= time.game_end,
  );
  if (params.quadballEnd && quadball.length > 0 && !old('game_end').some((slot) => slot.locked))
    pools.game_end = { ...pools.game_end, cards: quadball };
  const trackPools = new Map(
    groups.map((g) => [g, poolFor('split', g, sizes.get(g) ?? 1, params, exercises)]),
  );
  const lockedIds = (previous ? placeSlots(previous) : []).flatMap(({ slot }) =>
    slot.locked && slot.item?.exerciseId ? [slot.item.exerciseId] : [],
  );

  const attempt = (): { plan: Plan; cost: number } => {
    const used = new Set(lockedIds);
    let cost = 0;
    // Half of the attempts do without preparation cards, so there is always a plan without a misplaced one.
    const withPreparation = rng() < 0.5;
    const usable = (pool: Pool): Pool =>
      withPreparation ? pool : { ...pool, cards: pool.cards.filter((e) => !e.beforeContact) };
    const fill = (
      kind: keyof typeof pools,
      minutes: number,
      bounds: Bounds = { low: 1, high: 5 },
    ): Slot[] => {
      const isGame = kind === 'game_early' || kind === 'game_end';
      const filled = fillSection(minutes, old(kind), usable(pools[kind]), bounds, {
        params,
        used,
        rng,
        repeatsAllowed: false,
        compact: kind !== 'main',
      });
      // Playing the same game twice is normal, so it should not outweigh a real compromise.
      cost += isGame && filled.cost === LEVEL_COST[REPEAT] ? 1 : filled.cost;
      return filled.slots;
    };
    const top = (slots: Slot[], fallback: number) =>
      Math.max(fallback, ...levels(slots, params.focus));

    const throwing = fill('throwing', time.throwing);
    const start = top(throwing, 1);
    const gameEnd = fill('game_end', time.game_end, { low: start, high: 5 });
    const ceiling = Math.min(5, ...levels(gameEnd, params.focus));

    // Leave room for the main part, which has to be at least as complex as every track.
    const splitCeiling =
      main > 0 ? start + Math.floor(rng() * (Math.max(0, ceiling - start) + 1)) : ceiling;
    const tracks: Track[] = groups.map((group) => {
      const filled = fillSection(
        time.split,
        oldTrack(group),
        usable(trackPools.get(group)!),
        { low: start, high: splitCeiling },
        { params, used, rng, repeatsAllowed: false, compact: false },
      );
      cost += filled.cost;
      return { group, players: sizes.get(group) ?? 1, slots: filled.slots };
    });
    const mainFloor = Math.max(start, ...tracks.map((track) => top(track.slots, start)));
    const mainSlots = fill('main', main, { low: mainFloor, high: ceiling });

    const blocks = (kind: BlockKind, slots: Slot[]): Block[] =>
      slots.map((slot) => ({ ...slot, kind, tracks: null }));
    const feedback = old('feedback').some((slot) => slot.locked)
      ? old('feedback').filter((slot) => slot.locked)
      : time.feedback > 0
        ? [newBlock('feedback', time.feedback, textItem('Feedback'))]
        : [];
    return {
      cost,
      plan: {
        participants: params.participants,
        params,
        blocks: [
          ...blocks('warmup', fill('warmup', time.warmup)),
          ...blocks('agility', fill('agility', time.agility)),
          ...blocks('relay', fill('relay', time.relay)),
          ...blocks('throwing', throwing),
          ...blocks('game_early', fill('game_early', time.game_early)),
          ...(tracks.length > 0 ? [{ ...newBlock('split', time.split), tracks }] : []),
          ...blocks('main', mainSlots),
          ...blocks('game_end', gameEnd),
          ...blocks('finisher', fill('finisher', time.finisher)),
          ...feedback,
        ],
      },
    };
  };

  const results = Array.from({ length: ATTEMPTS }, attempt).map(({ plan, cost }) => ({
    plan,
    cost: cost + MISPLACED_COST * misplacedPreparations(plan).size,
    score: score(plan, params),
  }));
  const lowestCost = Math.min(...results.map((r) => r.cost));
  const best = results
    .filter((r) => r.cost === lowestCost)
    .sort((a, b) => b.score - a.score)
    .slice(0, SHORTLIST);
  return { ok: true, plan: best[Math.floor(rng() * best.length)]!.plan };
}

/**
 * Exercises in the main part that are the third or later in a row on the same complexity level.
 * Two in a row are fine. Dropping to a lower level is worse than any of this.
 */
function levelRepeats(plan: Plan): number {
  const runs: number[] = [];
  let previous: number | null = null;
  for (const block of plan.blocks) {
    const level = block.kind === 'main' ? block.item?.card?.complexity : undefined;
    if (level === undefined) continue;
    if (level === previous) runs[runs.length - 1]! += 1;
    else runs.push(1);
    previous = level;
  }
  return runs.reduce((total, run) => total + Math.max(0, run - 2), 0);
}

/** How well a plan meets the soft wishes: focus, average intensity, no long stretch on one level. */
function score(plan: Plan, params: PlannerParams): number {
  let total = -1.5 * levelRepeats(plan);
  if (params.focus.length > 0) {
    let matching = 0;
    let minutes = 0;
    let level = 1;
    for (const { slot, kind, share } of placeSlots(plan)) {
      if (kind !== 'main' && kind !== 'split') continue;
      minutes += slot.minutes * share;
      const card = slot.item?.card;
      if (!card) continue;
      if (inFocus(card, params.focus)) matching += slot.minutes * share;
      if (kind === 'main') {
        total -= 0.1 * Math.max(0, level - card.complexity);
        level = Math.max(level, card.complexity);
      }
    }
    if (minutes > 0) total += (4 * matching) / minutes;
  }
  const average = averageIntensity(plan);
  if (params.avgIntensity !== null && average !== null)
    total -= 4 * Math.abs(average - params.avgIntensity);
  return total;
}

/**
 * Replaces one slot with another random exercise of the same length.
 * Returns null if there is no alternative.
 */
export function rerollSlot(
  plan: Plan,
  slotId: string,
  exercises: Exercise[],
  fallback: PlannerParams,
  rng: Rng = Math.random,
): Plan | null {
  const placed = placeSlots(plan);
  const target = placed.find(({ slot }) => slot.id === slotId);
  if (!target || target.kind === 'feedback') return null;
  const params: PlannerParams = {
    ...(plan.params ?? fallback),
    ...(plan.participants === null ? {} : { participants: plan.participants }),
  };
  const track =
    target.track === null ? null : plan.blocks[target.block]!.tracks![target.track]!;
  const pool = poolFor(
    target.kind,
    track?.group ?? null,
    track?.players ?? params.participants,
    params,
    exercises,
  );
  const current = target.slot.item?.exerciseId;
  const misplacedBefore = misplacedPreparations(plan).size;
  const cards = pool.cards.filter(
    (e) =>
      e.id !== current &&
      misplacedPreparations(replaceSlot(plan, slotId, { item: toItem(e) })).size <= misplacedBefore,
  );
  if (cards.length === 0) return null;

  const others = placed.filter(({ slot }) => slot.id !== slotId);
  const used = new Set(others.flatMap(({ slot }) => slot.item?.exerciseId ?? []));
  const minutes = target.slot.minutes;
  const fits = (e: Exercise, factor: number) =>
    minutes * factor >= e.minutesMin && minutes <= e.minutesMax * factor;
  const replace = (e: Exercise): Plan => replaceSlot(plan, slotId, { item: toItem(e), emptyReason: null });
  const drops = (p: Plan) =>
    [...checkPlan(p).values()].flat().filter((warning) => warning.type === 'drop').length;
  const dropsBefore = drops({ ...plan, params });
  const ordered = (e: Exercise) => drops({ ...replace(e), params }) <= dropsBefore;

  const levelsToTry = [
    (e: Exercise) => fits(e, 1) && !used.has(e.id) && ordered(e),
    (e: Exercise) => fits(e, 2) && !used.has(e.id) && ordered(e),
    (e: Exercise) => fits(e, 2) && ordered(e),
    () => true,
  ];
  for (const allowed of levelsToTry) {
    let options = cards.filter(allowed);
    const varied = options.filter((e) => levelRepeats(replace(e)) === 0);
    if (varied.length > 0) options = varied;
    if (options.length > 0)
      return replace(pickWeighted(options, (e) => weightOf(e, params), rng));
  }
  return null;
}

/** Locks or unlocks several slots at once. */
export function lockSlots(plan: Plan, slotIds: string[], locked: boolean): Plan {
  return slotIds.reduce((next, id) => replaceSlot(next, id, { locked }), plan);
}

export function replaceSlot(plan: Plan, slotId: string, patch: Partial<Slot>): Plan {
  const apply = <T extends Slot>(slot: T): T => (slot.id === slotId ? { ...slot, ...patch } : slot);
  return {
    ...plan,
    blocks: plan.blocks.map((block) =>
      block.tracks
        ? {
            ...block,
            tracks: block.tracks.map((track) => ({ ...track, slots: track.slots.map(apply) })),
          }
        : apply(block),
    ),
  };
}
