import { useMemo, useState } from 'react';
import { CONTACT_TAG, GROUP_TAGS, type BlockKind, type SplitGroup, type Tag } from '../../shared/constants.ts';
import { materialLabel, planMaterials } from '../../shared/materials.ts';
import {
  averageIntensity,
  blockMinutes,
  checkPlan,
  newBlock,
  newSlot,
  planMinutes,
  type SlotWarning,
} from '../../shared/plan.ts';
import { groupSizes, lockSlots, replaceSlot, rerollSlot } from '../../shared/planner.ts';
import type { Block, Exercise, Plan, PlanItem, Slot, Track } from '../../shared/schemas.ts';
import { toMinutes, toTime } from '../../shared/time.ts';
import { useI18n } from '../i18n/index.tsx';
import { useData } from '../lib/data.tsx';
import { formatNumber, range } from '../lib/format.ts';
import { materialText } from '../lib/materialText.ts';
import { planToText } from '../lib/planText.ts';
import { ExercisePicker } from './ExercisePicker.tsx';
import { Stepper, StepperRow, TagList } from './Fields.tsx';
import { Icon, IconButton } from './Icon.tsx';
import { Complexity, Flames } from './Scale.tsx';

/** What the exercise picker is open for. */
type Picking =
  | { mode: 'replace'; slotId: string; tags: Tag[] }
  /** Insert after this slot; null adds to the end of the plan. */
  | { mode: 'insert'; after: string | null; tags: Tag[] };

const KIND_TAGS: Partial<Record<BlockKind, Tag>> = {
  warmup: 'warmup',
  agility: 'agility_ladder',
  relay: 'relay',
  throwing: 'throwing_warmup',
  game_early: 'game',
  game_end: 'game',
  finisher: 'finisher',
};

/** One button for many slots. Open gaps are left out, so that the next roll can fill them. */
function LockAll({ slots, label, unlockLabel, onLock, text = false }: {
  slots: Slot[];
  label: string;
  unlockLabel: string;
  onLock: (slotIds: string[], locked: boolean) => void;
  text?: boolean;
}) {
  const filled = slots.filter((slot) => slot.item);
  const locked = filled.length > 0 && filled.every((slot) => slot.locked);
  const shared = {
    type: 'button' as const,
    disabled: filled.length === 0,
    'aria-pressed': locked,
    onClick: () => onLock(filled.map((slot) => slot.id), !locked),
  };
  const name = locked ? unlockLabel : label;
  const icon = locked ? 'lock' : 'unlock';
  return text ? (
    <button className="button button-quiet" {...shared}>
      <Icon name={icon} /> {name}
    </button>
  ) : (
    <IconButton icon={icon} label={name} {...shared} />
  );
}

const allSlots = (blocks: Block[]): Slot[] =>
  blocks.flatMap((block): Slot[] => (block.tracks ? block.tracks.flatMap((track) => track.slots) : [block]));

/** Applies a change to the list (blocks or one track) that contains the slot. */
function changeList(plan: Plan, slotId: string, change: <T extends Slot>(list: T[], index: number) => T[]): Plan {
  const index = plan.blocks.findIndex((block) => block.id === slotId);
  if (index >= 0) return { ...plan, blocks: change(plan.blocks, index) };
  return {
    ...plan,
    blocks: plan.blocks.map((block) =>
      block.tracks
        ? {
            ...block,
            tracks: block.tracks.map((track) => {
              const at = track.slots.findIndex((slot) => slot.id === slotId);
              return at < 0 ? track : { ...track, slots: change(track.slots, at) };
            }),
          }
        : block,
    ),
  };
}

function move(plan: Plan, slotId: string, direction: 1 | -1): Plan {
  return changeList(plan, slotId, (list, index) => {
    const target = index + direction;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target]!, next[index]!];
    return next;
  });
}

const remove = (plan: Plan, slotId: string): Plan =>
  changeList(plan, slotId, (list, index) => list.filter((_, i) => i !== index));

function insertAfter(plan: Plan, slotId: string | null, minutes: number, item: PlanItem): Plan {
  if (slotId === null || plan.blocks.some((block) => block.id === slotId)) {
    const index = slotId === null ? plan.blocks.length : plan.blocks.findIndex((b) => b.id === slotId) + 1;
    return { ...plan, blocks: plan.blocks.toSpliced(index, 0, newBlock('main', minutes, item)) };
  }
  return {
    ...plan,
    blocks: plan.blocks.map((block) =>
      block.tracks
        ? {
            ...block,
            tracks: block.tracks.map((track) => {
              const at = track.slots.findIndex((slot) => slot.id === slotId);
              return at < 0 ? track : { ...track, slots: track.slots.toSpliced(at + 1, 0, newSlot(minutes, item)) };
            }),
          }
        : block,
    ),
  };
}

export function PlanEditor({
  plan,
  onChange,
  startTime,
  endTime,
  editParticipants = false,
}: {
  plan: Plan;
  onChange: (plan: Plan) => void;
  startTime: string;
  endTime: string;
  editParticipants?: boolean;
}) {
  const { t, lang } = useI18n();
  const { exercises, defaults, notify, tagLabel } = useData();
  const [openSlot, setOpenSlot] = useState<string | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  const warnings = useMemo(() => checkPlan(plan), [plan]);
  const materials = useMemo(() => planMaterials(plan), [plan]);
  const average = averageIntensity(plan);

  const start = toMinutes(startTime);
  const planEnd = start + planMinutes(plan);
  const difference = planEnd - toMinutes(endTime);

  const pick = (item: PlanItem, exercise: Exercise | null) => {
    if (!picking) return;
    if (picking.mode === 'replace') {
      onChange(replaceSlot(plan, picking.slotId, { item, emptyReason: null }));
    } else {
      const minutes = exercise ? Math.min(exercise.minutesMax, Math.max(exercise.minutesMin, 10)) : 5;
      onChange(insertAfter(plan, picking.after, minutes, item));
    }
    setPicking(null);
  };

  const rowProps = (slot: Slot, slotStart: number, index: number, length: number, tags: readonly Tag[]) => ({
    slot,
    start: slotStart,
    warnings: warnings.get(slot.id) ?? [],
    open: openSlot === slot.id,
    first: index === 0,
    last: index === length - 1,
    without: (slot.item?.card?.optionalTags ?? []).filter((t) => plan.params?.exclude?.includes(t)).map(tagLabel),
    onToggle: () => setOpenSlot(openSlot === slot.id ? null : slot.id),
    onPatch: (patch: Partial<Slot>) => onChange(replaceSlot(plan, slot.id, patch)),
    onMove: (direction: 1 | -1) => onChange(move(plan, slot.id, direction)),
    onRemove: () => onChange(remove(plan, slot.id)),
    onReplace: () => setPicking({ mode: 'replace', slotId: slot.id, tags: [...tags] }),
    onInsert: () => setPicking({ mode: 'insert', after: slot.id, tags: [] }),
    onReroll: () => {
      const next = rerollSlot(plan, slot.id, exercises, defaults);
      if (next) onChange(next);
      else notify(t.planner.noAlternative);
    },
  });

  const addSplit = () => {
    const participants = plan.participants ?? defaults.participants;
    const sizes = groupSizes({ participants, splitGroups: ['chaser', 'beater'], groupSizes: {} });
    const tracks: Track[] = [...sizes].map(([group, players]) => ({ group, players, slots: [newSlot(15)] }));
    onChange({ ...plan, blocks: [...plan.blocks, { ...newBlock('split', 15), tracks }] });
  };

  const setTrackPlayers = (blockId: string, group: SplitGroup, players: number) =>
    onChange({
      ...plan,
      blocks: plan.blocks.map((block) =>
        block.id === blockId && block.tracks
          ? { ...block, tracks: block.tracks.map((tr) => (tr.group === group ? { ...tr, players } : tr)) }
          : block,
      ),
    });

  const lock = (slotIds: string[], locked: boolean) => onChange(lockSlots(plan, slotIds, locked));

  const copy = () =>
    navigator.clipboard.writeText(planToText(plan, startTime, t, tagLabel)).then(
      () => notify(t.plan.copied),
      () => notify(t.plan.copyFailed),
    );

  let clock = start;
  return (
    <div className="plan">
      <div className="plan-summary">
        {editParticipants && (
          <StepperRow
            label={t.plan.participants}
            value={plan.participants ?? defaults.participants}
            min={1}
            max={99}
            onChange={(participants) => onChange({ ...plan, participants })}
          />
        )}
        {average !== null && (
          <p className="average">
            {t.plan.averageIntensity} <strong>{formatNumber(average, lang)}</strong>
          </p>
        )}
        {plan.blocks.length > 0 && (
          <div className="button-row">
            <LockAll text slots={allSlots(plan.blocks)} label={t.plan.lockAll} unlockLabel={t.plan.unlockAll} onLock={lock} />
            <button type="button" className="button button-quiet" onClick={copy}>
              <Icon name="copy" /> {t.plan.copy}
            </button>
          </div>
        )}
      </div>

      {plan.blocks.length > 0 && difference !== 0 && (
        <p className="warning-box">
          <Icon name="warning" />
          {difference < 0
            ? t.plan.endsEarly(toTime(planEnd), -difference)
            : t.plan.endsLate(toTime(planEnd), difference)}
        </p>
      )}

      <ol className="timeline">
        {plan.blocks.map((block, index) => {
          const blockStart = clock;
          clock += blockMinutes(block);
          if (!block.tracks)
            return (
              <SlotRow
                key={block.id}
                {...rowProps(block, blockStart, index, plan.blocks.length, [KIND_TAGS[block.kind] ?? []].flat())}
                kind={block.kind}
              />
            );
          return (
            <SplitBlock
              key={block.id}
              block={block}
              start={blockStart}
              onMove={(direction) => onChange(move(plan, block.id, direction))}
              onRemove={() => onChange(remove(plan, block.id))}
              onLock={lock}
              onPlayers={(group, players) => setTrackPlayers(block.id, group, players)}
              onAdd={(group) =>
                onChange({
                  ...plan,
                  blocks: plan.blocks.map((b) =>
                    b.id === block.id && b.tracks
                      ? { ...b, tracks: b.tracks.map((tr) => (tr.group === group ? { ...tr, slots: [...tr.slots, newSlot(10)] } : tr)) }
                      : b,
                  ),
                })
              }
              renderSlot={(track, slot, slotStart, at) => (
                <SlotRow key={slot.id} {...rowProps(slot, slotStart, at, track.slots.length, GROUP_TAGS[track.group])} kind="split" />
              )}
            />
          );
        })}
      </ol>

      <div className="button-row">
        <button type="button" className="button button-quiet" onClick={() => setPicking({ mode: 'insert', after: null, tags: [] })}>
          <Icon name="plus" /> {t.plan.addBlock}
        </button>
        {!plan.blocks.some((block) => block.tracks) && (
          <button type="button" className="button button-quiet" onClick={addSplit}>
            <Icon name="plus" /> {t.plan.addSplit}
          </button>
        )}
      </div>

      {plan.blocks.length > 0 && (
        <section className="materials">
          <h3>{t.plan.materials}</h3>
          {materials.length === 0 ? (
            <p className="hint">{t.plan.noMaterials}</p>
          ) : (
            <ul>
              {materials.map((m) => (
                <li key={`${m.name}${m.perPerson}${m.persons}`}>
                  <strong>{m.qty}</strong> {materialLabel(m.name, lang)}
                  {m.perPerson && ` ${t.exercise.perPersons(m.persons)}`}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {picking && <ExercisePicker initialTags={picking.tags} onPick={pick} onClose={() => setPicking(null)} />}
    </div>
  );
}

function SplitBlock({
  block,
  start,
  onMove,
  onRemove,
  onLock,
  onPlayers,
  onAdd,
  renderSlot,
}: {
  block: Block;
  start: number;
  onMove: (direction: 1 | -1) => void;
  onRemove: () => void;
  onLock: (slotIds: string[], locked: boolean) => void;
  onPlayers: (group: SplitGroup, players: number) => void;
  onAdd: (group: SplitGroup) => void;
  renderSlot: (track: Track, slot: Slot, start: number, index: number) => React.ReactNode;
}) {
  const { t } = useI18n();
  const { tagLabel } = useData();
  const minutes = blockMinutes(block);
  return (
    <li className="split">
      <div className="split-header">
        <span className="time">
          {toTime(start)}
          <small>{toTime(start + minutes)}</small>
        </span>
        <h3>{t.kinds.split}</h3>
        <span className="split-actions">
          <LockAll slots={allSlots([block])} label={t.plan.lockSplit} unlockLabel={t.plan.unlockSplit} onLock={onLock} />
          <IconButton icon="up" label={t.plan.moveUp} onClick={() => onMove(-1)} />
          <IconButton icon="down" label={t.plan.moveDown} onClick={() => onMove(1)} />
          <IconButton icon="trash" label={t.plan.remove} onClick={onRemove} />
        </span>
      </div>
      <div className="tracks">
        {(block.tracks ?? []).map((track) => {
          let clock = start;
          return (
            <section key={track.group} className="track" data-group={track.group}>
              <header>
                <h4>{tagLabel(track.group)}</h4>
                <LockAll
                  slots={track.slots}
                  label={t.plan.lockGroup(tagLabel(track.group))}
                  unlockLabel={t.plan.unlockGroup(tagLabel(track.group))}
                  onLock={onLock}
                />
                <Stepper
                  label={t.planner.groupSize(tagLabel(track.group))}
                  value={track.players}
                  min={1}
                  max={99}
                  onChange={(players) => onPlayers(track.group, players)}
                />
              </header>
              <ol>
                {track.slots.map((slot, index) => {
                  const slotStart = clock;
                  clock += slot.minutes;
                  return renderSlot(track, slot, slotStart, index);
                })}
              </ol>
              {track.slots.length === 0 && (
                <button type="button" className="button button-quiet" onClick={() => onAdd(track.group)}>
                  <Icon name="plus" /> {t.plan.addBlock}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </li>
  );
}

interface SlotRowProps {
  slot: Slot;
  kind: BlockKind;
  start: number;
  warnings: SlotWarning[];
  /** Optional tags that are excluded in this plan. */
  without: string[];
  open: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onPatch: (patch: Partial<Slot>) => void;
  onMove: (direction: 1 | -1) => void;
  onRemove: () => void;
  onReplace: () => void;
  onInsert: () => void;
  onReroll: () => void;
}

function SlotRow({ slot, kind, start, warnings, without, open, first, last, ...on }: SlotRowProps) {
  const { t, lang } = useI18n();
  const { tagLabel } = useData();
  const { item } = slot;
  const hints = warnings.flatMap((warning) => {
    switch (warning.type) {
      case 'duration':
        return [t.plan.warnings.duration(range(warning.min, warning.max))];
      case 'players':
        return [t.plan.warnings.players(warning.allowed, warning.actual)];
      case 'repeat':
        return [t.plan.warnings.repeat];
      case 'drop':
        return [t.plan.warnings.drop];
      case 'before_contact':
        return [t.plan.warnings.before_contact(tagLabel(CONTACT_TAG))];
      case 'empty':
        return slot.emptyReason ? [t.plan.emptyReasons[slot.emptyReason]] : [];
    }
  });
  const showKind = kind !== 'main' && kind !== 'split' && t.kinds[kind] !== item?.name;

  return (
    <li className="slot" data-kind={kind} data-open={open} data-empty={!item} style={{ '--minutes': slot.minutes } as React.CSSProperties}>
      <div className="slot-head">
        <span className="time">
          {toTime(start)}
          <small>{t.minutes(slot.minutes)}</small>
        </span>
        <button type="button" className="slot-main" aria-expanded={open} onClick={on.onToggle}>
          {showKind && <span className="kind">{t.kinds[kind]}</span>}
          <span className="slot-name">{item?.name || t.plan.noExercise}</span>
          {item?.card && (
            <span className="meta">
              <Flames min={item.card.intensityMin} max={item.card.intensityMax} />
              <Complexity level={item.card.complexity} />
            </span>
          )}
          {without.length > 0 && <span className="without">{t.plan.without(without.join(', '))}</span>}
          {hints.map((hint) => (
            <span key={hint} className="slot-hint">
              <Icon name="warning" /> {hint}
            </span>
          ))}
        </button>
        <span className="slot-actions">
          <IconButton
            icon={slot.locked ? 'lock' : 'unlock'}
            label={slot.locked ? t.plan.unlock : t.plan.lock}
            aria-pressed={slot.locked}
            onClick={() => on.onPatch({ locked: !slot.locked })}
          />
          {kind !== 'feedback' && (
            <IconButton icon="dice" label={t.plan.reroll} disabled={slot.locked} onClick={on.onReroll} />
          )}
        </span>
      </div>
      {open && (
        <div className="slot-details">
          {item?.description && <p className="description">{item.description}</p>}
          {item && item.materials.length > 0 && (
            <p>
              <strong>{t.exercise.materials}:</strong>{' '}
              {item.materials
                .map((m) => materialText(m, lang, t))
                .join(', ')}
            </p>
          )}
          {item?.card && <TagList tags={item.card.tags} optional={item.card.optionalTags} />}
          <StepperRow label={t.plan.duration} value={slot.minutes} min={1} max={240} step={5} onChange={(minutes) => on.onPatch({ minutes })} />
          <div className="button-row">
            <button type="button" className="button button-quiet" onClick={on.onReplace}>
              <Icon name="swap" /> {t.plan.replace}
            </button>
            <button type="button" className="button button-quiet" onClick={on.onInsert}>
              <Icon name="plus" /> {t.plan.insertBelow}
            </button>
            <IconButton icon="up" label={t.plan.moveUp} disabled={first} onClick={() => on.onMove(-1)} />
            <IconButton icon="down" label={t.plan.moveDown} disabled={last} onClick={() => on.onMove(1)} />
            <IconButton icon="trash" label={t.plan.remove} onClick={on.onRemove} />
          </div>
        </div>
      )}
    </li>
  );
}
