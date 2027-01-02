import { CONTACT_TAG, type BlockKind, type Tag } from './constants.ts';
import { allowsPlayers, playersText } from './players.ts';
import type { Block, Exercise, Plan, PlanItem, Slot } from './schemas.ts';
import { toMinutes } from './time.ts';

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/** All tags a card can have, always or optionally. */
export const possibleTags = (card: { tags: Tag[]; optionalTags?: Tag[] | undefined }): Tag[] => [
  ...card.tags,
  ...(card.optionalTags ?? []),
];

export function toItem(exercise: Exercise): PlanItem {
  return {
    exerciseId: exercise.id,
    name: exercise.name,
    description: exercise.description,
    materials: exercise.materials,
    card: {
      intensityMin: exercise.intensityMin,
      intensityMax: exercise.intensityMax,
      complexity: exercise.complexity,
      playersMin: exercise.playersMin,
      playersMax: exercise.playersMax,
      playersStep: exercise.playersStep,
      playersList: exercise.playersList,
      minutesMin: exercise.minutesMin,
      minutesMax: exercise.minutesMax,
      tags: exercise.tags,
      optionalTags: exercise.optionalTags,
      beforeContact: exercise.beforeContact,
    },
  };
}

export function textItem(name: string): PlanItem {
  return { exerciseId: null, name, description: '', materials: [], card: null };
}

export function newSlot(minutes: number, item: PlanItem | null = null): Slot {
  return { id: newId(), minutes, locked: false, item, emptyReason: null };
}

export function newBlock(kind: BlockKind, minutes: number, item: PlanItem | null = null): Block {
  return { ...newSlot(minutes, item), kind, tracks: null };
}

const sum = (slots: Slot[]) => slots.reduce((total, slot) => total + slot.minutes, 0);

export function blockMinutes(block: Block): number {
  return block.tracks ? Math.max(0, ...block.tracks.map((t) => sum(t.slots))) : block.minutes;
}

export function planMinutes(plan: Plan): number {
  return plan.blocks.reduce((total, block) => total + blockMinutes(block), 0);
}

export interface PlacedSlot {
  slot: Slot;
  kind: BlockKind;
  /** Index of the block within the plan. */
  block: number;
  /** Minutes since midnight. */
  start: number;
  /** Index of the parallel track, null outside split training. */
  track: number | null;
  /** People doing this exercise; null if unknown. */
  players: number | null;
  /** Share of the team: 1, or 1/n with n parallel tracks. */
  share: number;
}

/** Every slot of the plan with its start time, in order of blocks, then tracks. */
export function placeSlots(plan: Plan, startTime = '00:00'): PlacedSlot[] {
  const placed: PlacedSlot[] = [];
  let start = toMinutes(startTime);
  plan.blocks.forEach((block, blockIndex) => {
    if (block.tracks) {
      block.tracks.forEach((track, index) => {
        let trackStart = start;
        for (const slot of track.slots) {
          placed.push({
            slot,
            kind: 'split',
            block: blockIndex,
            start: trackStart,
            track: index,
            players: track.players,
            share: 1 / (block.tracks?.length ?? 1),
          });
          trackStart += slot.minutes;
        }
      });
    } else {
      placed.push({
        slot: block,
        kind: block.kind,
        block: blockIndex,
        start,
        track: null,
        players: plan.participants,
        share: 1,
      });
    }
    start += blockMinutes(block);
  });
  return placed;
}

/** Expected intensity of an exercise, taking the wanted limits into account. */
export function expectedIntensity(
  card: { intensityMin: number; intensityMax: number },
  limits?: { minIntensity: number | null; maxIntensity: number | null } | null,
): number {
  const low = Math.max(card.intensityMin, limits?.minIntensity ?? 1);
  const high = Math.min(card.intensityMax, limits?.maxIntensity ?? 5);
  // Fixed blocks such as the warm-up ignore the limits and can lie outside of them.
  if (low > high) return (card.intensityMin + card.intensityMax) / 2;
  return (low + high) / 2;
}

/** Average intensity weighted by time, over all blocks that use an exercise card. */
export function averageIntensity(plan: Plan): number | null {
  let weighted = 0;
  let minutes = 0;
  for (const { slot, share } of placeSlots(plan)) {
    if (!slot.item?.card) continue;
    weighted += expectedIntensity(slot.item.card, plan.params) * slot.minutes * share;
    minutes += slot.minutes * share;
  }
  return minutes === 0 ? null : weighted / minutes;
}

/** Blocks between which the tactical complexity must not drop. */
const CHAIN: BlockKind[] = ['throwing', 'split', 'main', 'game_end'];

export type SlotWarning =
  | { type: 'empty' }
  | { type: 'duration'; min: number; max: number }
  | { type: 'players'; allowed: string; actual: number }
  | { type: 'repeat' }
  | { type: 'drop' }
  | { type: 'before_contact' };

export const isContact = (card: { tags: Tag[]; beforeContact?: boolean | undefined }): boolean =>
  card.tags.includes(CONTACT_TAG) && !card.beforeContact;

const EXERCISE_KINDS: BlockKind[] = ['game_early', 'split', 'main', 'game_end'];

/** Ids of preparation exercises that are not directly followed by one with body contact. */
export function misplacedPreparations(plan: Plan): Set<string> {
  const placed = placeSlots(plan);
  const misplaced = new Set<string>();
  placed.forEach(({ slot, block, track }, i) => {
    if (!slot.item?.card?.beforeContact) return;
    const next = placed[i + 1];
    // At the end of a track the next block counts; a split starts with several exercises at once.
    const following =
      next?.block === block && next.track === track
        ? [next]
        : placed.filter((p, j) => {
            const before = placed[j - 1];
            return p.block === block + 1 && (before?.block !== p.block || before.track !== p.track);
          });
    const fits = following.some(
      (p) => EXERCISE_KINDS.includes(p.kind) && p.slot.item?.card && isContact(p.slot.item.card),
    );
    if (!fits) misplaced.add(slot.id);
  });
  return misplaced;
}

/** Everything about a plan a trainer should know, by slot id. Always calculated from the current plan. */
export function checkPlan(plan: Plan): Map<string, SlotWarning[]> {
  const warnings = new Map<string, SlotWarning[]>();
  const seen = new Set<string>();
  const misplaced = plan.params ? misplacedPreparations(plan) : new Set<string>();
  const focus = plan.params?.focus ?? [];
  let level = 0;
  let trackLevel = 0;
  let splitLevel = 0;
  let previous = '';

  for (const { slot, kind, block, track, players } of placeSlots(plan)) {
    // Parallel tracks all start from the level before the split; afterwards the highest one counts.
    if (!previous.startsWith(`${block}|`)) {
      level = Math.max(level, splitLevel);
      splitLevel = 0;
    }
    if (previous !== `${block}|${track}`) trackLevel = level;
    previous = `${block}|${track}`;
    const found: SlotWarning[] = [];
    const { item } = slot;
    if (!item) {
      found.push({ type: 'empty' });
    } else if (item.card) {
      const { card } = item;
      if (slot.minutes < card.minutesMin || slot.minutes > card.minutesMax)
        found.push({ type: 'duration', min: card.minutesMin, max: card.minutesMax });
      if (players !== null && !allowsPlayers(card, players))
        found.push({
          type: 'players',
          allowed: playersText(card),
          actual: players,
        });
      if (plan.params) {
        const isGame = kind === 'game_early' || kind === 'game_end';
        if (item.exerciseId && seen.has(item.exerciseId) && !isGame) found.push({ type: 'repeat' });
        if (CHAIN.includes(kind) && !possibleTags(card).some((tag) => focus.includes(tag))) {
          const reference = track === null ? level : trackLevel;
          if (card.complexity < reference) found.push({ type: 'drop' });
          const next = Math.max(reference, card.complexity);
          if (track === null) level = next;
          else {
            trackLevel = next;
            splitLevel = Math.max(splitLevel, next);
          }
        }
      }
    }
    if (misplaced.has(slot.id)) found.push({ type: 'before_contact' });
    if (item?.exerciseId) seen.add(item.exerciseId);
    if (found.length) warnings.set(slot.id, found);
  }
  return warnings;
}
