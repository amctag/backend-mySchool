/**
 * Dependency graph of grade form expressions: a calculated grade type
 * depends on the grade types listed in its expression. Used to keep
 * expressions acyclic (no self, direct or indirect circular references).
 * Pure functions; the calculation itself is not touched.
 */

/** gradeTypeId → grade type ids its expression uses. */
export type ExpressionEdges = Map<number, Set<number>>;

export function buildExpressionEdges(
  details: Array<{
    gradeTypeId: number;
    sources: Array<number | null | undefined>;
  }>,
): ExpressionEdges {
  const edges: ExpressionEdges = new Map();
  for (const detail of details) {
    const set = edges.get(detail.gradeTypeId) ?? new Set<number>();
    for (const source of detail.sources) {
      if (source != null) {
        set.add(source);
      }
    }
    edges.set(detail.gradeTypeId, set);
  }
  return edges;
}

/** Every grade type `start` depends on, directly or through other expressions. */
export function dependenciesOf(
  start: number,
  edges: ExpressionEdges,
): Set<number> {
  const seen = new Set<number>();
  const stack = [...(edges.get(start) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (seen.has(next)) {
      continue;
    }
    seen.add(next);
    stack.push(...(edges.get(next) ?? []));
  }
  return seen;
}

/**
 * True when `target` may not use `source`: the same type, or `source`
 * already depends on `target` (adding the edge would close a loop).
 */
export function wouldCreateCycle(
  target: number,
  source: number,
  edges: ExpressionEdges,
): boolean {
  return source === target || dependenciesOf(source, edges).has(target);
}

/**
 * First source that makes the proposed expression of `target` circular, or
 * null. The target's current expression is replaced by `sources` first.
 */
export function findCircularSource(
  target: number,
  sources: number[],
  edges: ExpressionEdges,
): number | null {
  const proposed: ExpressionEdges = new Map(edges);
  proposed.set(target, new Set(sources));
  for (const source of sources) {
    if (wouldCreateCycle(target, source, proposed)) {
      return source;
    }
  }
  return null;
}
