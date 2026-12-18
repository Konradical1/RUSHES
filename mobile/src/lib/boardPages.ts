// board_page returns visible positions (one-based, after blocks) separately from competition ranks.
export const PAGE_SIZE = 50;
export const pageOf = (position: number) => Math.floor((position - 1) / PAGE_SIZE) * PAGE_SIZE;
export type PageInfo = { total: number; mine: number | null; loaded: number[]; version: number };

/** Bound the number of actual rows kept as you scroll. Keep the podium and nearby pages.
 * A player passing another between requests must never appear twice. */
export function mergePage<T extends { position: number; userId: string }>(
  old: T[], incoming: T[], start: number, total: number, pages: number[],
) {
  const loaded = [start, ...pages.filter(p => p !== start && p < total)]
    .filter((p, i) => p === 0 || i < 6);
  const ids = new Set(incoming.map(r => r.userId));
  const keep = old.filter(r => r.position <= total && pageOf(r.position) !== start &&
    loaded.includes(pageOf(r.position)) && !ids.has(r.userId));
  return { rows: [...keep, ...incoming].sort((a, b) => a.position - b.position), loaded };
}
