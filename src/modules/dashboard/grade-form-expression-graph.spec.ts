import {
  buildExpressionEdges,
  dependenciesOf,
  findCircularSource,
  wouldCreateCycle,
} from './grade-form-expression-graph';

describe('grade form expression graph', () => {
  // Year (1) = Term A (2) + Term B (3); Term A = Quiz (4) + Exam (5).
  const edges = buildExpressionEdges([
    { gradeTypeId: 1, sources: [2, 3] },
    { gradeTypeId: 2, sources: [4, 5, null] },
    { gradeTypeId: 3, sources: [] },
    { gradeTypeId: 4, sources: [] },
    { gradeTypeId: 5, sources: [] },
  ]);

  it('collects direct and indirect dependencies', () => {
    expect([...dependenciesOf(1, edges)].sort()).toEqual([2, 3, 4, 5]);
    expect([...dependenciesOf(4, edges)]).toEqual([]);
  });

  it('flags self, direct and indirect circular references only', () => {
    expect(wouldCreateCycle(2, 2, edges)).toBe(true); // self
    expect(wouldCreateCycle(2, 1, edges)).toBe(true); // Year already uses Term A
    expect(wouldCreateCycle(4, 1, edges)).toBe(true); // Year → Term A → Quiz
    expect(wouldCreateCycle(3, 2, edges)).toBe(false); // calculated source is fine
    expect(wouldCreateCycle(1, 4, edges)).toBe(false);
  });

  it('checks a proposed expression with the target expression replaced', () => {
    expect(findCircularSource(4, [5, 1], edges)).toBe(1);
    expect(findCircularSource(3, [2, 4], edges)).toBeNull();
    // Replacing Term A's own sources can remove a loop it would otherwise form.
    expect(findCircularSource(2, [3], edges)).toBeNull();
  });

  it('terminates on an existing (legacy) cycle', () => {
    const looped = buildExpressionEdges([
      { gradeTypeId: 7, sources: [8] },
      { gradeTypeId: 8, sources: [7] },
    ]);
    expect([...dependenciesOf(7, looped)].sort()).toEqual([7, 8]);
  });
});
