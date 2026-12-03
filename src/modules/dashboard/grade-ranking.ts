/**
 * Dense ranking ("1, 1, 2, 3") by average, highest first: equal averages
 * share a rank and the next lower average takes the next rank, however many
 * entries share the previous one. Entries without an average (incomplete
 * results) are not ranked. Ties are never broken by key, name or id.
 *
 * Averages are compared exactly as given; callers pass the already rounded
 * scaled average, so ranking follows the same precision as the printed value.
 */
export function denseRanks<K>(
  entries: Array<{ key: K; average: number | null }>,
): Map<K, number> {
  const ranked = entries
    .filter(
      (entry): entry is { key: K; average: number } => entry.average != null,
    )
    .sort((a, b) => b.average - a.average);
  const ranks = new Map<K, number>();
  let rank = 0;
  let previousAverage: number | null = null;
  for (const entry of ranked) {
    if (entry.average !== previousAverage) {
      rank += 1;
      previousAverage = entry.average;
    }
    ranks.set(entry.key, rank);
  }
  return ranks;
}
