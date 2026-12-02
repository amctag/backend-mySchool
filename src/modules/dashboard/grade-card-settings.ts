/**
 * Grade card presentation settings: keys, defaults, validation rules and the
 * resolver that turns a saved row (or nothing) into the effective settings for
 * one school and academic year.
 *
 * Presentation only. Nothing here is read by the grade calculation: result
 * labels rename "passed/failed/incomplete" on paper but never change the
 * underlying result.
 */

export const GRADE_CARD_LABEL_KEYS = [
  'studentName',
  'studentNumber',
  'classSection',
  'academicYear',
  'exportDate',
  'courses',
  'gradeType',
  'maxGrade',
  'totalGrades',
  'average',
  'ranking',
  'appreciation',
  'result',
  'passed',
  'failed',
  'incomplete',
  'notice',
  'absenceDays',
  'schoolSignature',
  'parentSignature',
] as const;
export type GradeCardLabelKey = (typeof GRADE_CARD_LABEL_KEYS)[number];

export const GRADE_CARD_VISIBILITY_KEYS = [
  'logo',
  'schoolInfo',
  'slogan',
  'studentNameLabel',
  'studentNumber',
  'classSectionLabel',
  'academicYearLabel',
  'exportDate',
  'totalGrades',
  'average',
  'ranking',
  'appreciation',
  'result',
  'notice',
  'absenceDays',
  'schoolSignature',
  'parentSignature',
  'signatureBoxes',
] as const;
export type GradeCardVisibilityKey =
  (typeof GRADE_CARD_VISIBILITY_KEYS)[number];

export const GRADE_CARD_COLOR_KEYS = [
  'headerBackground',
  'headerText',
  'courseColumnBackground',
  'studentInfoBackground',
  'parentSubtotalBackground',
  'totalRowBackground',
  'alternateRowBackground',
  'textColor',
  'borderColor',
  'passedColor',
  'failedColor',
  'incompleteColor',
] as const;
export type GradeCardColorKey = (typeof GRADE_CARD_COLOR_KEYS)[number];

export const GRADE_CARD_HEADER_ALIGNMENTS = ['split', 'center'] as const;

/**
 * Optional layout overrides for individual cards. 'form' (the default) keeps
 * the class Grade Form's direction / table format; Grade Form records are
 * never changed. The Class Grade Report keeps its student-per-row table.
 */
export const GRADE_CARD_DIRECTIONS = ['form', 'rtl', 'ltr'] as const;
export type GradeCardDirection = (typeof GRADE_CARD_DIRECTIONS)[number];
export const GRADE_CARD_ORIENTATIONS = [
  'form',
  'grade_on_top',
  'course_on_top',
] as const;
export type GradeCardOrientation = (typeof GRADE_CARD_ORIENTATIONS)[number];
export type GradeCardHeaderAlignment =
  (typeof GRADE_CARD_HEADER_ALIGNMENTS)[number];

/** Printable limits: the A4 layouts stay readable and the logo fits the header. */
export const GRADE_CARD_FONT_SCALE = { min: 85, max: 120, default: 100 };
export const GRADE_CARD_LOGO_SIZE = { min: 40, max: 120, default: 72 };
export const GRADE_CARD_LABEL_MAX = 100;
export const GRADE_CARD_TEXT_LIMITS = {
  schoolName: 255,
  address: 500,
  phones: 255,
  logoUrl: 500,
  slogan: 500,
  cardTitle: 255,
  footerText: 1000,
};

/** #RGB or #RRGGBB only: no names, functions, url() or other CSS. */
export const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Text fields accept any language and multiple lines. Angle brackets and
 * control characters (other than line breaks and tabs) are rejected so stored
 * text can never be markup, even if a future renderer stops escaping it.
 */
export const SAFE_TEXT_PATTERN =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /^[^<>\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]*$/;

export type GradeCardLabels = Record<GradeCardLabelKey, string>;
export type GradeCardVisibility = Record<GradeCardVisibilityKey, boolean>;
export type GradeCardAppearance = Record<GradeCardColorKey, string | null> & {
  fontScale: number;
  logoSize: number;
  headerAlignment: GradeCardHeaderAlignment;
  direction: GradeCardDirection;
  tableOrientation: GradeCardOrientation;
};

export type GradeCardHeader = {
  leftSchoolName: string;
  rightSchoolName: string;
  leftSchoolAddress: string;
  rightSchoolAddress: string;
  leftSchoolPhones: string;
  rightSchoolPhones: string;
  logoUrl: string | null;
  slogan: string;
  cardTitle: string;
};

/** What every grade card output receives: no ids, owners or timestamps. */
export type GradeCardPresentation = {
  yearId: number;
  source: 'saved' | 'default';
  header: GradeCardHeader;
  labels: GradeCardLabels;
  appearance: GradeCardAppearance;
  visibility: GradeCardVisibility;
  footerText: string;
};

/**
 * Empty label = the card's built-in label in the card language (Arabic,
 * French or English), so cards without saved settings read exactly as before.
 */
export const DEFAULT_GRADE_CARD_LABELS: GradeCardLabels = Object.fromEntries(
  GRADE_CARD_LABEL_KEYS.map((key) => [key, '']),
) as GradeCardLabels;

/** Suggested Arabic labels offered by the settings page (not applied implicitly). */
export const SUGGESTED_ARABIC_LABELS: GradeCardLabels & { cardTitle: string } =
  {
    cardTitle: 'بطاقة العلامة',
    studentName: 'اسم الطالب',
    studentNumber: 'رقم الطالب',
    classSection: 'الصف والشعبة',
    academicYear: 'السنة الدراسية',
    exportDate: 'التاريخ',
    courses: 'المواد',
    gradeType: 'نوع العلامة',
    maxGrade: 'العلامة القصوى',
    totalGrades: 'المجموع',
    average: 'المعدل',
    ranking: 'المرتبة',
    appreciation: 'التقدير',
    result: 'النتيجة',
    passed: 'ناجح',
    failed: 'راسب',
    incomplete: 'غير مكتمل',
    notice: 'الملاحظة',
    absenceDays: 'عدد أيام الغياب',
    schoolSignature: 'إمضاء المدرسة',
    parentSignature: 'إمضاء الأهل',
  };

/**
 * Defaults keep today's card: header, student details, totals, average and
 * result shown; ranking, appreciation, notice, absence days and signatures off.
 */
export const DEFAULT_GRADE_CARD_VISIBILITY: GradeCardVisibility = {
  logo: true,
  schoolInfo: true,
  slogan: true,
  studentNameLabel: true,
  studentNumber: false,
  classSectionLabel: true,
  academicYearLabel: true,
  exportDate: true,
  totalGrades: true,
  average: true,
  ranking: false,
  appreciation: false,
  result: true,
  notice: false,
  absenceDays: false,
  schoolSignature: true,
  parentSignature: true,
  signatureBoxes: true,
};

/**
 * Null colour = renderer fallback (the class's Grade Form background, then the
 * built-in palette). Passed and failed default to black.
 */
export const DEFAULT_GRADE_CARD_APPEARANCE: GradeCardAppearance = {
  headerBackground: null,
  headerText: null,
  courseColumnBackground: null,
  studentInfoBackground: null,
  parentSubtotalBackground: null,
  totalRowBackground: null,
  alternateRowBackground: null,
  textColor: null,
  borderColor: null,
  passedColor: '#000000',
  failedColor: '#000000',
  incompleteColor: null,
  fontScale: GRADE_CARD_FONT_SCALE.default,
  logoSize: GRADE_CARD_LOGO_SIZE.default,
  headerAlignment: 'split',
  direction: 'form',
  tableOrientation: 'form',
};

export type SchoolProfileForCard = {
  name: string;
  logo: string | null;
  phone: string | null;
  address: string | null;
};

export type GradeCardSettingRow = {
  yearId: number;
  leftSchoolName: string;
  rightSchoolName: string;
  leftSchoolAddress: string;
  rightSchoolAddress: string;
  leftSchoolPhones: string;
  rightSchoolPhones: string;
  logoUrl: string | null;
  slogan: string;
  cardTitle: string;
  footerText: string;
  labels: unknown;
  appearance: unknown;
  visibility: unknown;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function safeText(value: unknown, max: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  return SAFE_TEXT_PATTERN.test(value) ? value.slice(0, max) : '';
}

export function isSafeHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

function clampInt(
  value: unknown,
  range: { min: number; max: number; default: number },
) {
  const number = typeof value === 'number' ? value : Number.NaN;
  return Number.isInteger(number) && number >= range.min && number <= range.max
    ? number
    : range.default;
}

/**
 * Stored JSON is re-validated on read: unknown keys are dropped and invalid
 * values fall back to defaults, so a bad row can never inject CSS or markup.
 */
export function normalizeLabels(value: unknown): GradeCardLabels {
  const raw = asRecord(value);
  return Object.fromEntries(
    GRADE_CARD_LABEL_KEYS.map((key) => [
      key,
      safeText(raw[key], GRADE_CARD_LABEL_MAX).trim(),
    ]),
  ) as GradeCardLabels;
}

export function normalizeVisibility(value: unknown): GradeCardVisibility {
  const raw = asRecord(value);
  return Object.fromEntries(
    GRADE_CARD_VISIBILITY_KEYS.map((key) => [
      key,
      typeof raw[key] === 'boolean'
        ? raw[key]
        : DEFAULT_GRADE_CARD_VISIBILITY[key],
    ]),
  ) as GradeCardVisibility;
}

export function normalizeAppearance(value: unknown): GradeCardAppearance {
  const raw = asRecord(value);
  const colors = Object.fromEntries(
    GRADE_CARD_COLOR_KEYS.map((key) => {
      const value = raw[key];
      if (value === null) {
        return [key, null];
      }
      return [
        key,
        isSafeHexColor(value)
          ? value.toLowerCase()
          : DEFAULT_GRADE_CARD_APPEARANCE[key],
      ];
    }),
  ) as Record<GradeCardColorKey, string | null>;
  const alignment = GRADE_CARD_HEADER_ALIGNMENTS.includes(
    raw.headerAlignment as GradeCardHeaderAlignment,
  )
    ? (raw.headerAlignment as GradeCardHeaderAlignment)
    : DEFAULT_GRADE_CARD_APPEARANCE.headerAlignment;
  return {
    ...colors,
    fontScale: clampInt(raw.fontScale, GRADE_CARD_FONT_SCALE),
    logoSize: clampInt(raw.logoSize, GRADE_CARD_LOGO_SIZE),
    headerAlignment: alignment,
    direction: oneOf(raw.direction, GRADE_CARD_DIRECTIONS, 'form'),
    tableOrientation: oneOf(
      raw.tableOrientation,
      GRADE_CARD_ORIENTATIONS,
      'form',
    ),
  };
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Only absolute http(s) image URLs reach an <img src>. */
export function safeLogo(value: string | null | undefined): string | null {
  const url = value?.trim() ?? '';
  if (
    !url ||
    url.length > GRADE_CARD_TEXT_LIMITS.logoUrl ||
    /[\s<>"']/.test(url)
  ) {
    return null;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? url
      : null;
  } catch {
    return null;
  }
}

/** Header for a year without saved settings: taken from the school profile. */
export function defaultHeader(school: SchoolProfileForCard): GradeCardHeader {
  return {
    leftSchoolName: safeText(school.name, GRADE_CARD_TEXT_LIMITS.schoolName),
    rightSchoolName: '',
    leftSchoolAddress: safeText(school.address, GRADE_CARD_TEXT_LIMITS.address),
    rightSchoolAddress: '',
    leftSchoolPhones: safeText(school.phone, GRADE_CARD_TEXT_LIMITS.phones),
    rightSchoolPhones: '',
    logoUrl: safeLogo(school.logo),
    slogan: '',
    cardTitle: '',
  };
}

/**
 * Effective settings for one school/year. A saved row is used as stored (its
 * header is a snapshot, so later profile edits do not change historical
 * cards). Without a row, defaults are built from the profile; nothing is
 * written.
 */
export function resolveGradeCardPresentation(
  yearId: number,
  row: GradeCardSettingRow | null,
  school: SchoolProfileForCard,
): GradeCardPresentation {
  if (!row) {
    return {
      yearId,
      source: 'default',
      header: defaultHeader(school),
      labels: { ...DEFAULT_GRADE_CARD_LABELS },
      appearance: { ...DEFAULT_GRADE_CARD_APPEARANCE },
      visibility: { ...DEFAULT_GRADE_CARD_VISIBILITY },
      footerText: '',
    };
  }
  const limits = GRADE_CARD_TEXT_LIMITS;
  return {
    yearId: row.yearId,
    source: 'saved',
    header: {
      leftSchoolName: safeText(row.leftSchoolName, limits.schoolName),
      rightSchoolName: safeText(row.rightSchoolName, limits.schoolName),
      leftSchoolAddress: safeText(row.leftSchoolAddress, limits.address),
      rightSchoolAddress: safeText(row.rightSchoolAddress, limits.address),
      leftSchoolPhones: safeText(row.leftSchoolPhones, limits.phones),
      rightSchoolPhones: safeText(row.rightSchoolPhones, limits.phones),
      logoUrl: safeLogo(row.logoUrl),
      slogan: safeText(row.slogan, limits.slogan),
      cardTitle: safeText(row.cardTitle, limits.cardTitle),
    },
    labels: normalizeLabels(row.labels),
    appearance: normalizeAppearance(row.appearance),
    visibility: normalizeVisibility(row.visibility),
    footerText: safeText(row.footerText, limits.footerText),
  };
}

/**
 * A logo must be an https URL on the school upload server (the existing
 * authorized upload flow returns such URLs), or a logo the school already
 * uses: its profile logo or one saved in another of its years. No data:,
 * javascript:, relative or third-party URLs.
 */
export function isAllowedLogoUrl(
  url: string,
  uploadPublicBase: string,
  knownSchoolLogos: Array<string | null | undefined>,
): boolean {
  const value = url.trim();
  if (!value) {
    return true;
  }
  if (!SAFE_TEXT_PATTERN.test(value) || /\s/.test(value)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  // Logos the school already uses may predate https on the upload server.
  if (
    (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
    knownSchoolLogos.some((known) => known?.trim() === value)
  ) {
    return true;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  try {
    const base = new URL(uploadPublicBase.replace(/\/$/, '') + '/');
    return (
      base.protocol === 'https:' &&
      parsed.origin === base.origin &&
      parsed.pathname.startsWith(base.pathname)
    );
  } catch {
    return false;
  }
}
