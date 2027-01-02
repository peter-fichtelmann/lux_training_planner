import { placeSlots } from './plan.ts';
import type { Plan } from './schemas.ts';

/** Materials with a fixed key. Equipment keeps its English name, as the team uses it. */
const LABELS: Record<string, { de: string; en: string }> = {
  sticks: { de: 'Sticks', en: 'Sticks' },
  hoop: { de: 'Hoop', en: 'Hoop' },
  hoopset: { de: 'Hoopset', en: 'Hoopset' },
  volleyball: { de: 'Volleyball', en: 'Volleyball' },
  dodgeball: { de: 'Dodgeball', en: 'Dodgeball' },
  flagset: { de: 'Flagset', en: 'Flagset' },
  cones: { de: 'Hütchen', en: 'Cones' },
  agility_ladder: { de: 'Agility Ladder', en: 'Agility Ladder' },
  tackle_pad: { de: 'Tackle Pad', en: 'Tackle Pad' },
};
const HOOPS_PER_SET = 3;

export const materialLabel = (name: string, lang: 'de' | 'en'): string =>
  Object.hasOwn(LABELS, name) ? LABELS[name]![lang] : name;

/** Free text that means a known material ("Hoop", "Hütchen") becomes its key. */
export function normalizeMaterial(name: string): string {
  const text = name.trim();
  const lower = text.toLowerCase();
  const known = Object.entries(LABELS).find(
    ([key, label]) =>
      key === lower || label.de.toLowerCase() === lower || label.en.toLowerCase() === lower,
  );
  return known?.[0] ?? text;
}

export interface MaterialTotal {
  name: string;
  /** Pieces needed. For perPerson entries without a known head count this is per `persons` people. */
  qty: number;
  perPerson: boolean;
  persons: number;
}

/**
 * Materials for the whole training: the highest quantity in use at any one time.
 * Consecutive blocks reuse equipment, parallel tracks need it at the same time.
 * Hoopsets are counted as three hoops each, and every three hoops are shown as one hoopset.
 */
export function planMaterials(plan: Plan): MaterialTotal[] {
  const slots = placeSlots(plan);
  const totals = new Map<string, MaterialTotal>();
  // Demand only ever rises when a slot starts, so those moments are enough.
  for (const moment of new Set(slots.map((s) => s.start))) {
    const demand = new Map<string, MaterialTotal>();
    for (const { slot, start, players } of slots) {
      if (start > moment || start + slot.minutes <= moment) continue;
      for (const material of slot.item?.materials ?? []) {
        const perPerson = material.perPerson && players === null;
        let name = normalizeMaterial(material.name);
        const persons = perPerson ? (material.persons ?? 1) : 1;
        // A started group needs its own equipment: 14 people with one per 6 need three.
        let qty =
          material.perPerson && players !== null
            ? material.qty * Math.ceil(players / (material.persons ?? 1))
            : material.qty;
        if (name === 'hoopset') {
          name = 'hoop';
          qty *= HOOPS_PER_SET;
        }
        const key = `${name.toLowerCase()}|${perPerson}|${persons}`;
        demand.set(key, { name, perPerson, persons, qty: (demand.get(key)?.qty ?? 0) + qty });
      }
    }
    for (const [key, entry] of demand)
      if (entry.qty > (totals.get(key)?.qty ?? 0)) totals.set(key, entry);
  }
  return [...totals.values()].flatMap((total) => {
    if (total.name !== 'hoop') return [total];
    const hoops = total.qty % HOOPS_PER_SET;
    return [
      { ...total, name: 'hoopset', qty: (total.qty - hoops) / HOOPS_PER_SET },
      { ...total, qty: hoops },
    ].filter((entry) => entry.qty > 0);
  });
}
