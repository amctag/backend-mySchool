import { denseRanks } from './grade-ranking';

function ranksOf(
  entries: Array<[string, number | null]>,
): Record<string, number> {
  return Object.fromEntries(
    denseRanks(entries.map(([key, average]) => ({ key, average }))),
  );
}

describe('denseRanks', () => {
  it('gives the next rank after a shared first place, not a skipped one', () => {
    expect(
      ranksOf([
        ['Ahmad', 160],
        ['Monzer', 160],
        ['Saad', 160],
        ['Jad', 155],
        ['Hassan', 155],
        ['Ali', 150],
        ['Omar', 145],
        ['Khaled', 145],
        ['Mohamad', 140],
      ]),
    ).toEqual({
      Ahmad: 1,
      Monzer: 1,
      Saad: 1,
      Jad: 2,
      Hassan: 2,
      Ali: 3,
      Omar: 4,
      Khaled: 4,
      Mohamad: 5,
    });
  });

  it('shares second place and continues with third', () => {
    expect(
      ranksOf([
        ['a', 18],
        ['b', 17],
        ['c', 17],
        ['d', 17],
        ['e', 12],
      ]),
    ).toEqual({ a: 1, b: 2, c: 2, d: 2, e: 3 });
  });

  it('ranks everyone first when all averages are equal', () => {
    expect(
      ranksOf([
        ['a', 14],
        ['b', 14],
        ['c', 14],
      ]),
    ).toEqual({ a: 1, b: 1, c: 1 });
  });

  it('ranks distinct averages 1..n whatever the input order', () => {
    expect(
      ranksOf([
        ['c', 11],
        ['a', 19],
        ['d', 7.5],
        ['b', 15],
      ]),
    ).toEqual({ a: 1, b: 2, c: 3, d: 4 });
  });

  it('ranks a class of 24 students with ties in several places', () => {
    // 24 students over 9 distinct averages: 20, 20, 20, 19.5, 19.5, 18, ...
    const averages = [
      20, 20, 20, 19.5, 19.5, 18, 17, 17, 17, 17, 16.25, 16.25, 15, 14, 14, 13,
      13, 13, 12, 12, 11, 10, 10, 10,
    ];
    const entries = averages.map((average, index): [string, number] => [
      `s${index}`,
      average,
    ]);
    // Reverse to show the input order does not matter.
    const ranks = ranksOf([...entries].reverse());
    const distinct = [...new Set(averages)];
    for (const [key, average] of entries) {
      expect(ranks[key]).toBe(distinct.indexOf(average) + 1);
    }
    expect(Math.max(...Object.values(ranks))).toBe(distinct.length);
    expect(Object.keys(ranks)).toHaveLength(24);
  });

  it('compares decimal averages exactly at the precision given', () => {
    expect(
      ranksOf([
        ['a', 15.67],
        ['b', 15.67],
        ['c', 15.66],
        ['d', 15.6],
        ['e', 15.6],
      ]),
    ).toEqual({ a: 1, b: 1, c: 2, d: 3, e: 3 });
  });

  it('leaves missing averages unranked without consuming a rank', () => {
    const ranks = ranksOf([
      ['a', 12],
      ['missing', null],
      ['b', 12],
      ['c', 9],
    ]);
    expect(ranks).toEqual({ a: 1, b: 1, c: 2 });
    expect(ranks).not.toHaveProperty('missing');
  });

  it('ranks a valid zero average last instead of treating it as missing', () => {
    expect(
      ranksOf([
        ['zero', 0],
        ['a', 5],
        ['alsoZero', 0],
      ]),
    ).toEqual({ a: 1, zero: 2, alsoZero: 2 });
  });

  it('returns no ranks when no one has an average', () => {
    expect(ranksOf([['a', null]])).toEqual({});
    expect(ranksOf([])).toEqual({});
  });

  it('gives the same rank to tied entries regardless of their keys', () => {
    const forward = denseRanks([
      { key: 2, average: 10 },
      { key: 1, average: 10 },
    ]);
    const backward = denseRanks([
      { key: 1, average: 10 },
      { key: 2, average: 10 },
    ]);
    expect([forward.get(1), forward.get(2)]).toEqual([1, 1]);
    expect([backward.get(1), backward.get(2)]).toEqual([1, 1]);
  });
});
