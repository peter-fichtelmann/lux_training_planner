/** How many participants an exercise works for. Plans saved earlier only have min and max. */
export interface PlayerCount {
  playersMin: number;
  playersMax: number;
  /** Every n-th number from playersMin on; 1 or missing means every number. */
  playersStep?: number | undefined;
  /** If not empty, only these numbers count. */
  playersList?: number[] | undefined;
}

export function allowsPlayers(card: PlayerCount, players: number): boolean {
  if (card.playersList?.length) return card.playersList.includes(players);
  return (
    players >= card.playersMin &&
    players <= card.playersMax &&
    (players - card.playersMin) % (card.playersStep ?? 1) === 0
  );
}

/** "4–24", "4, 8, 12 … 24" or "8, 10, 11" */
export function playersText(card: PlayerCount): string {
  const { playersMin: min, playersMax: max, playersStep: step = 1, playersList: list } = card;
  if (list?.length) return list.join(', ');
  if (step === 1) return min === max ? `${min}` : `${min}–${max}`;
  const numbers: number[] = [];
  for (let n = min; n <= max; n += step) numbers.push(n);
  return numbers.length <= 5
    ? numbers.join(', ')
    : `${numbers.slice(0, 3).join(', ')} … ${numbers.at(-1)}`;
}

/** Reads "8, 10, 11" as sorted numbers from 1 to 99 without duplicates. */
export function parsePlayersList(text: string): number[] {
  const numbers = (text.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 99);
  return [...new Set(numbers)].sort((a, b) => a - b);
}
