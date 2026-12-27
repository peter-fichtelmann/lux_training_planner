import { blockMinutes } from '../../shared/plan.ts';
import type { Plan, Slot } from '../../shared/schemas.ts';
import { toMinutes, toTime } from '../../shared/time.ts';
import type { Messages } from '../i18n/de.ts';

/** The plan as plain lines, e.g. "18:30 - 18:45 Aufwärmen". */
export function planToText(plan: Plan, startTime: string, t: Messages, tagLabel: (tag: string) => string): string {
  const lines: string[] = [];
  const line = (start: number, minutes: number, text: string, indent = '') =>
    lines.push(`${indent}${toTime(start)} - ${toTime(start + minutes)} ${text}`);
  const label = (slot: Slot) => slot.item?.name || t.plan.noExercise;

  let start = toMinutes(startTime);
  for (const block of plan.blocks) {
    const minutes = blockMinutes(block);
    if (block.tracks) {
      line(start, minutes, t.kinds.split);
      for (const track of block.tracks) {
        lines.push(`  ${tagLabel(track.group)} (${track.players}):`);
        let trackStart = start;
        for (const slot of track.slots) {
          line(trackStart, slot.minutes, label(slot), '  ');
          trackStart += slot.minutes;
        }
      }
    } else line(start, minutes, label(block));
    start += minutes;
  }
  return lines.join('\n');
}
