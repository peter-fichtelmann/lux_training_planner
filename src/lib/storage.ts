/** Browser storage can be blocked or full. Nothing stored here is essential, so failures are ignored. */

export function readStored(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(`lux.${key}`) ?? 'null');
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    localStorage.setItem(`lux.${key}`, JSON.stringify(value));
  } catch {
    // ignored, see above
  }
}
