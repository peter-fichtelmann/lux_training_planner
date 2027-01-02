/** Successive multiples of this angle stay as far apart on the colour wheel as possible. */
const GOLDEN_ANGLE = 137.508;
/** The first name gets a clear blue. */
const START = 255;

/** A hue for every name, no two alike and clearly different within a small team. */
export function nameHues(names: Iterable<string>): Map<string, number> {
  const sorted = [...new Set(names)].sort();
  return new Map(sorted.map((name, i) => [name, (START + i * GOLDEN_ANGLE) % 360]));
}
