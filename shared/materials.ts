import { MATERIALS } from './constants.ts';
import { placeSlots } from './plan.ts';
import type { Plan } from './schemas.ts';

export interface MaterialTotal {
  name: string;
  /** Pieces needed. For perPerson entries without a known head count this is per person. */
  qty: number;
  perPerson: boolean;
}

/** Free text that matches a preset ("Hoop") counts as that preset. */
function normalize(name: string): string {
  const lower = name.trim().toLowerCase();
  return MATERIALS.find((preset) => preset === lower) ?? name.trim();
}

/**
 * Materials for the whole training: the highest quantity in use at any one time.
 * Consecutive blocks reuse equipment, parallel tracks need it at the same time.
 */
export function planMaterials(plan: Plan): MaterialTotal[] {
  const slots = placeSlots(plan);
  const totals = new Map<string, MaterialTotal>();
  // Demand only ever rises when a slot starts, so those moments are enough.
  for (const moment of new Set(slots.map((s) => s.start))) {
    const demand = new Map<string, MaterialTotal>();
    for (const { slot, start, players } of slots) {
      if (start > moment || start + slot.minutes <= moment) continue;
      const own = new Map<string, MaterialTotal>();
      for (const material of slot.item?.materials ?? []) {
        const perPerson = material.perPerson && players === null;
        const qty = material.perPerson && players !== null ? material.qty * players : material.qty;
        const name = normalize(material.name);
        const key = `${name.toLowerCase()}|${perPerson}`;
        const sum = (own.get(key)?.qty ?? 0) + qty;
        own.set(key, { name, qty: sum, perPerson });
      }
      for (const [key, entry] of own)
        demand.set(key, { ...entry, qty: (demand.get(key)?.qty ?? 0) + entry.qty });
    }
    for (const [key, entry] of demand)
      if (entry.qty > (totals.get(key)?.qty ?? 0))
        totals.set(key, entry);
  }
  return [...totals.values()];
}
