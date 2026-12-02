import { competitionRanks } from './dashboard-grades.service';
import {
  DEFAULT_GRADE_CARD_APPEARANCE,
  DEFAULT_GRADE_CARD_VISIBILITY,
  isAllowedLogoUrl,
  resolveGradeCardPresentation,
  safeLogo,
} from './grade-card-settings';

const school = { name: 'School', logo: null, phone: null, address: null };

describe('grade card settings resolver', () => {
  it('re-validates stored JSON so a bad row cannot inject CSS or markup', () => {
    const resolved = resolveGradeCardPresentation(
      7,
      {
        yearId: 7,
        leftSchoolName: '<img src=x onerror=alert(1)>',
        rightSchoolName: 'مدرسة',
        leftSchoolAddress: 'Line 1\nLine 2',
        rightSchoolAddress: '',
        leftSchoolPhones: '',
        rightSchoolPhones: '',
        logoUrl: 'javascript:alert(1)',
        slogan: '',
        cardTitle: 'Bulletin',
        footerText: '',
        labels: { passed: 'Admis', failed: '<b>x</b>', extra: 'dropped' },
        appearance: {
          headerBackground: 'red;background:url(x)',
          borderColor: '#ABC',
          incompleteColor: null,
          fontScale: 500,
          logoSize: 80,
          headerAlignment: 'left',
          injected: '#000000',
        },
        visibility: { ranking: 'yes', result: false, extra: true },
      },
      school,
    );
    expect(resolved.source).toBe('saved');
    expect(resolved.header.leftSchoolName).toBe('');
    expect(resolved.header.rightSchoolName).toBe('مدرسة');
    expect(resolved.header.leftSchoolAddress).toBe('Line 1\nLine 2');
    expect(resolved.header.logoUrl).toBeNull();
    expect(resolved.labels.passed).toBe('Admis');
    expect(resolved.labels.failed).toBe('');
    expect(resolved.labels).not.toHaveProperty('extra');
    expect(resolved.appearance.headerBackground).toBe(
      DEFAULT_GRADE_CARD_APPEARANCE.headerBackground,
    );
    expect(resolved.appearance.borderColor).toBe('#abc');
    expect(resolved.appearance.incompleteColor).toBeNull();
    expect(resolved.appearance.fontScale).toBe(100);
    expect(resolved.appearance.logoSize).toBe(80);
    expect(resolved.appearance.headerAlignment).toBe('split');
    expect(resolved.appearance).not.toHaveProperty('injected');
    expect(resolved.visibility.ranking).toBe(
      DEFAULT_GRADE_CARD_VISIBILITY.ranking,
    );
    expect(resolved.visibility.result).toBe(false);
    expect(resolved.visibility).not.toHaveProperty('extra');
  });

  it('only accepts upload-server or already-used logos', () => {
    const base = 'https://cdn.example.test/myschool';
    expect(isAllowedLogoUrl(`${base}/images/a.png`, base, [])).toBe(true);
    expect(
      isAllowedLogoUrl('https://cdn.example.test/other/a.png', base, []),
    ).toBe(false);
    expect(
      isAllowedLogoUrl('http://old.example.test/a.png', base, [
        'http://old.example.test/a.png',
      ]),
    ).toBe(true);
    expect(
      isAllowedLogoUrl('data:image/png;base64,AA', base, [
        'data:image/png;base64,AA',
      ]),
    ).toBe(false);
    expect(
      isAllowedLogoUrl(
        'https://user:pw@cdn.example.test/myschool/a.png',
        base,
        [],
      ),
    ).toBe(false);
    expect(safeLogo('https://cdn.example.test/a.png" onerror="x')).toBeNull();
  });

  it('ranks by average with ties sharing a rank and incomplete results unranked', () => {
    const ranks = competitionRanks([
      { key: 'a', average: 15.2 },
      { key: 'b', average: 15.5 },
      { key: 'c', average: 15.2 },
      { key: 'd', average: null },
      { key: 'e', average: 9 },
    ]);
    expect(Object.fromEntries(ranks)).toEqual({ b: 1, a: 2, c: 2, e: 4 });
  });
});
