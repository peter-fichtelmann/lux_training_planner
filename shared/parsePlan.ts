import { SPLIT_GROUPS, type SplitGroup } from './constants.ts';
import { newBlock, newSlot, textItem, toItem } from './plan.ts';
import type { Block, Exercise, Plan, PlanItem, Slot } from './schemas.ts';
import { toMinutes, toTime } from './time.ts';

const TIME = String.raw`(\d{1,2})[:.](\d{2})(?:\s*(?:Uhr|h)\b)?`;
const TIMED_LINE = new RegExp(
  String.raw`^[\s*•\-–]*${TIME}(?:\s*(?:-|–|—|bis|to)\s*${TIME})?\s*[-–—:|]?\s*(.*)$`,
  'i',
);
/** Group heading as written by "copy as text", e.g. "Chaser (9):". */
const GROUP_LINE = /^\s*(\S.*?)\s*\((\d{1,2})\):?\s*$/;
const GROUP_NAMES: Record<string, SplitGroup> = { anfänger: 'beginner' };

const MAX_BLOCKS = 80;
const MAX_TRACK_SLOTS = 30;

interface Line {
  start: number;
  end: number | null;
  text: string;
  extra: string[];
}

export interface ParsedPlan {
  plan: Plan;
  startTime: string;
  endTime: string;
  /** Text before the first time, e.g. a heading. */
  intro: string;
}

function clock(hours: string | undefined, minutes: string | undefined): number | null {
  if (hours === undefined || minutes === undefined) return null;
  const h = Number(hours);
  const m = Number(minutes);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/**
 * Reads a plan from plain text with one block per line ("18:30 - 18:45 Aufwärmen" or
 * "18:30 Aufwärmen"). Lines without a time describe the block above them. Without any
 * times the lines share the training time equally. Returns null if there is nothing to read.
 */
export function parsePlan(
  text: string,
  exercises: Exercise[],
  training: { startTime: string; endTime: string; participants: number },
  tagLabel: (tag: string) => string = (tag) => tag,
): ParsedPlan | null {
  const rows = text.split(/\r?\n/).filter((row) => row.trim());
  if (rows.length === 0) return null;

  const main: Line[] = [];
  const groups = new Map<Line, { group: SplitGroup; players: number; lines: Line[] }[]>();
  const intro: string[] = [];
  let target = main;
  for (const row of rows) {
    const last = main.at(-1);
    const heading = GROUP_LINE.exec(row);
    const word = heading?.[1]!.toLowerCase() ?? '';
    const group = GROUP_NAMES[word] ?? SPLIT_GROUPS.find((name) => name === word || tagLabel(name).toLowerCase() === word);
    if (heading && group && last && Number(heading[2]) > 0) {
      const tracks = groups.get(last) ?? [];
      if (!tracks.some((track) => track.group === group)) {
        target = [];
        tracks.push({ group, players: Number(heading[2]), lines: target });
        groups.set(last, tracks);
        continue;
      }
    }
    const match = TIMED_LINE.exec(row);
    const start = clock(match?.[1], match?.[2]);
    if (match && start !== null) {
      // The split training is over once a line starts at or after its end, without indentation.
      if (target !== main && last && !/^\s/.test(row) && start >= (last.end ?? start)) target = main;
      target.push({ start, end: clock(match[3], match[4]), text: match[5]!.trim(), extra: [] });
    } else (target.at(-1)?.extra ?? last?.extra ?? intro).push(row.trim());
  }

  const trainingStart = toMinutes(training.startTime);
  const trainingEnd = toMinutes(training.endTime);
  if (main.length === 0) {
    const names = intro.splice(0).slice(0, MAX_BLOCKS);
    const length = Math.max(names.length, trainingEnd - trainingStart);
    names.forEach((name, i) => {
      const at = (index: number) => trainingStart + Math.floor((index * length) / names.length);
      main.push({ start: at(i), end: at(i + 1), text: name, extra: [] });
    });
  }

  const byName = new Map(exercises.map((e) => [e.name.trim().toLowerCase(), e]));
  const item = ({ text: name, extra }: Line): PlanItem => {
    const card = byName.get(name.toLowerCase());
    const base = card ? toItem(card) : textItem(name.slice(0, 200) || '–');
    const description = [base.description, ...extra].filter(Boolean).join('\n').slice(0, 5000);
    return { ...base, description };
  };
  /** Up to the next line, else to the line's own end, else to the end of the section. */
  const minutes = (lines: Line[], i: number, sectionEnd: number): number => {
    const { start, end } = lines[i]!;
    const until = [lines[i + 1]?.start, end, sectionEnd].find((t) => t != null && t > start);
    return Math.min(600, until == null ? 5 : until - start);
  };

  const lines = main.slice(0, MAX_BLOCKS);
  const blocks = lines.map((line, i): Block => {
    const length = minutes(lines, i, trainingEnd);
    const tracks = groups.get(line);
    if (!tracks) return newBlock('main', length, item(line));
    return {
      ...newBlock('split', length),
      tracks: tracks.map(({ group, players, lines: all }) => {
        const own = all.slice(0, MAX_TRACK_SLOTS);
        const slots = own.map((l, j): Slot => newSlot(minutes(own, j, line.start + length), item(l)));
        return { group, players, slots };
      }),
    };
  });

  const start = lines[0]!.start;
  const last = lines.at(-1)!;
  const end = Math.min(1439, last.start + minutes(lines, lines.length - 1, trainingEnd));
  return {
    plan: { participants: training.participants, params: null, blocks },
    startTime: toTime(start),
    endTime: end > start ? toTime(end) : training.endTime,
    intro: intro.join('\n'),
  };
}
