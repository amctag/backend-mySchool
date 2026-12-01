import { AuthenticatedParent, AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { ParentService } from '../parent/parent.service';
import { DashboardGradesService } from './dashboard-grades.service';
import { dec, GradeHierarchyStore } from '../grades/testing/grade-hierarchy-store';

/**
 * Mandatory grade-card regression fixture and publication/visibility coverage.
 *
 * The fixture mixes two parent courses (six components) with four standalone
 * courses so parent roll-up, coefficient totals and external visibility are
 * exercised together.
 */

const SCHOOL = 4;
const YEAR = 12;
const CLASS = 57;
const SECTION = 189;
const REGISTRATION = 2343;
const PARENT_ID = 77;

const ARABIC = 1;
const FRENCH = 2;
const MATH = 3;
const LIFE = 4;
const RELIGION = 5;
const SPORTS = 6;

const READING = 11;
const GRAMMAR = 12;
const TEXT = 13;
const LECTURE = 21;
const GRAMMAIRE = 22;
const EXPRESSION = 23;

const ARABIC_CC = 100;
const READING_CC = 101;
const GRAMMAR_CC = 102;
const TEXT_CC = 103;
const FRENCH_CC = 200;
const LECTURE_CC = 201;
const GRAMMAIRE_CC = 202;
const EXPRESSION_CC = 203;

const TERM_ONE = 70;
const QUIZ = 71;
const EXAM = 72;
const CALCULATED = 73;

const PUBLISHED = new Date('2026-11-01T00:00:00.000Z');

const schoolUser: AuthenticatedSchool = {
  id: 1,
  username: 'school',
  role: 'school',
  schoolId: SCHOOL,
  sessionId: 's',
};

const parentUser = {
  id: 1,
  username: 'parent',
  role: 'parent',
  parentId: PARENT_ID,
  sessionId: 'p',
} as AuthenticatedParent;

function seedCourses(store: GradeHierarchyStore) {
  store.addCourse(ARABIC, 'Arabic');
  store.addCourse(FRENCH, 'French');
  store.addCourse(MATH, 'Mathematics');
  store.addCourse(LIFE, 'Life Sciences');
  store.addCourse(RELIGION, 'Religion');
  store.addCourse(SPORTS, 'Sports');
  store.addCourse(READING, 'Reading');
  store.addCourse(GRAMMAR, 'Grammar and Dictation');
  store.addCourse(TEXT, 'Text and Expression');
  store.addCourse(LECTURE, 'Lecture');
  store.addCourse(GRAMMAIRE, 'Grammaire et Dictée');
  store.addCourse(EXPRESSION, 'Expression Ecrite');

  store.addClassCourse({ id: ARABIC_CC, courseId: ARABIC, coefficient: 60, position: 1 });
  store.addClassCourse({ id: FRENCH_CC, courseId: FRENCH, coefficient: 60, position: 2 });
  store.addClassCourse({ id: 300, courseId: MATH, coefficient: 30, position: 3 });
  store.addClassCourse({ id: 400, courseId: LIFE, coefficient: 20, position: 4 });
  store.addClassCourse({ id: 500, courseId: RELIGION, coefficient: 20, position: 5 });
  store.addClassCourse({ id: 600, courseId: SPORTS, coefficient: 10, position: 6 });

  store.addClassCourse({
    id: READING_CC,
    courseId: READING,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 7,
  });
  store.addClassCourse({
    id: GRAMMAR_CC,
    courseId: GRAMMAR,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 8,
  });
  store.addClassCourse({
    id: TEXT_CC,
    courseId: TEXT,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 9,
  });
  store.addClassCourse({
    id: LECTURE_CC,
    courseId: LECTURE,
    coefficient: 20,
    parentClassCourseId: FRENCH_CC,
    position: 10,
  });
  store.addClassCourse({
    id: GRAMMAIRE_CC,
    courseId: GRAMMAIRE,
    coefficient: 20,
    parentClassCourseId: FRENCH_CC,
    position: 11,
  });
  store.addClassCourse({
    id: EXPRESSION_CC,
    courseId: EXPRESSION,
    coefficient: 20,
    parentClassCourseId: FRENCH_CC,
    position: 12,
  });
}

function createParentService(
  store: GradeHierarchyStore,
  dashboard: DashboardGradesService,
): ParentService {
  return new ParentService(
    {} as never,
    store.client as never,
    { get: () => null } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    dashboard,
  );
}

function createFixture() {
  const store = new GradeHierarchyStore({
    schoolId: SCHOOL,
    yearId: YEAR,
    classId: CLASS,
    sectionId: SECTION,
    registrationId: REGISTRATION,
    parentId: PARENT_ID,
  });
  seedCourses(store);
  store.addGradeType(TERM_ONE, 'Term 1', { isMain: true });
  store.setGradeForm({ average: 20, minimum: 10 });
  store.addFormDetail(TERM_ONE);

  const dashboard = new DashboardGradesService(store.client as never);
  const parent = createParentService(store, dashboard);
  return { store, dashboard, parent };
}

type SeededSheet = {
  courseId: number;
  sheetId: number;
};

function seedCompleteFixture(store: GradeHierarchyStore): Record<string, SeededSheet> {
  const values: Array<[string, number, number]> = [
    ['reading', READING, 12],
    ['grammar', GRAMMAR, 17],
    ['text', TEXT, 18],
    ['lecture', LECTURE, 16],
    ['grammaire', GRAMMAIRE, 20],
    ['expression', EXPRESSION, 15],
    ['math', MATH, 16],
    ['life', LIFE, 18],
    ['religion', RELIGION, 13],
    ['sports', SPORTS, 7],
  ];

  const result: Record<string, SeededSheet> = {};
  for (const [key, courseId, score] of values) {
    const maxGrade = courseId === MATH ? 30 : courseId === SPORTS ? 10 : 20;
    const sheetId = store.seedSheet({
      courseId,
      gradeTypeId: TERM_ONE,
      maxGrade,
      score,
      publishDate: PUBLISHED,
    });
    result[key] = { courseId, sheetId };
  }
  return result;
}

function card(
  dashboard: DashboardGradesService,
  options: { publishedOnly?: boolean; hideGrades?: boolean } = {},
) {
  return dashboard.getGradeCardForSchool(SCHOOL, {
    registrationId: REGISTRATION,
    ...options,
  });
}

describe('Mandatory grade-card regression fixture', () => {
  it('rolls components into parents and reports 152/200 = 15.20 without duplicating marks or coefficients', async () => {
    const { store, dashboard } = createFixture();
    seedCompleteFixture(store);

    const result = await card(dashboard);

    expect(result.cells[`${ARABIC}-${TERM_ONE}`]).toMatchObject({
      score: 47,
      maxGrade: 60,
    });
    expect(result.cells[`${FRENCH}-${TERM_ONE}`]).toMatchObject({
      score: 51,
      maxGrade: 60,
    });

    expect(result.coefficientsTotal).toBe(200);
    const term = result.gradeTypes.find(
      (row) => row.gradeTypeId === TERM_ONE,
    )!;
    expect(term.marksSum).toBe(152);
    expect(term.scaledAverage).toBe(15.2);
    expect(term.displayAverage).toBe('15.20');

    // Every component remains visible as its own course row.
    for (const courseId of [
      READING,
      GRAMMAR,
      TEXT,
      LECTURE,
      GRAMMAIRE,
      EXPRESSION,
    ]) {
      expect(result.courses.some((row) => row.courseId === courseId)).toBe(true);
      expect(result.cells[`${courseId}-${TERM_ONE}`]).toBeDefined();
    }

    // Parent courses and standalone courses are counted exactly once.
    const topLevel = result.courses.filter(
      (row) => row.parentClassCourseId == null,
    );
    expect(topLevel.reduce((sum, row) => sum + (row.marksSum ?? 0), 0)).toBe(
      152,
    );
    expect(
      topLevel.reduce((sum, row) => sum + row.coefficient, 0),
    ).toBe(200);
    expect(
      result.courses.filter((row) => row.courseId === ARABIC),
    ).toHaveLength(1);
    expect(
      result.courses.filter((row) => row.courseId === FRENCH),
    ).toHaveLength(1);
  });
});

describe('Publication and external visibility', () => {
  it('keeps published components and their parent totals visible externally', async () => {
    const { store, dashboard } = createFixture();
    seedCompleteFixture(store);

    const result = await card(dashboard, { publishedOnly: true });

    expect(result.cells[`${ARABIC}-${TERM_ONE}`]?.score).toBe(47);
    expect(result.cells[`${FRENCH}-${TERM_ONE}`]?.score).toBe(51);
    expect(result.gradesAvailable).toBe(true);
  });

  it('never leaks an unpublished component through the parent total', async () => {
    const { store, dashboard } = createFixture();
    const sheets = seedCompleteFixture(store);
    store.unpublish(sheets.grammar.sheetId);

    const result = await card(dashboard, { publishedOnly: true });

    expect(result.cells[`${GRAMMAR}-${TERM_ONE}`]).toBeUndefined();
    // Parent is incomplete, so no partial parent total is shown.
    expect(result.cells[`${ARABIC}-${TERM_ONE}`]).toBeUndefined();
    const arabic = result.courses.find((row) => row.courseId === ARABIC)!;
    expect(arabic.marksSum).toBeNull();
    expect(arabic.scaledAverage).toBeNull();
    expect(arabic.passed).toBeNull();
    const term = result.gradeTypes.find(
      (row) => row.gradeTypeId === TERM_ONE,
    )!;
    expect(term.marksSum).toBeNull();
    expect(term.scaledAverage).toBeNull();
  });

  it('does not treat a missing component as zero', async () => {
    const { store, dashboard } = createFixture();
    seedCompleteFixture(store);
    // Remove the sheet entirely: the component has no saved score.
    store.grades = store.grades.filter(
      (row) => row.courseId !== TEXT || row.gradeTypeId !== TERM_ONE,
    );

    const result = await card(dashboard, { publishedOnly: true });

    expect(result.cells[`${TEXT}-${TERM_ONE}`]).toBeUndefined();
    expect(result.cells[`${ARABIC}-${TERM_ONE}`]).toBeUndefined();
    expect(
      result.courses.find((row) => row.courseId === ARABIC)?.marksSum,
    ).toBeNull();
    // 29 would be the buggy "missing == 0" result (12 + 17).
    expect(
      result.courses.find((row) => row.courseId === ARABIC)?.marksSum,
    ).not.toBe(29);
  });

  it('keeps a saved zero valid and includes it in a complete parent total', async () => {
    const { store, dashboard } = createFixture();
    const sheets = seedCompleteFixture(store);
    // Re-save an explicit zero on the existing sheet.
    const detail = store.gradeDetails.find(
      (row) => row.gradeId === sheets.grammar.sheetId,
    )!;
    detail.grade = dec(0);

    const result = await card(dashboard, { publishedOnly: true });

    expect(result.cells[`${GRAMMAR}-${TERM_ONE}`]?.score).toBe(0);
    // 12 + 0 + 18 = 30
    expect(result.cells[`${ARABIC}-${TERM_ONE}`]?.score).toBe(30);
    expect(
      result.courses.find((row) => row.courseId === ARABIC)?.marksSum,
    ).toBe(30);
  });

  it('does not present an incomplete component total as a completed grade', async () => {
    const { store, dashboard } = createFixture();
    const sheets = seedCompleteFixture(store);
    store.unpublish(sheets.reading.sheetId);

    const result = await card(dashboard, { publishedOnly: true });
    const arabic = result.courses.find((row) => row.courseId === ARABIC)!;
    expect(arabic.marksSum).toBeNull();
    expect(arabic.passed).toBeNull();
    expect(arabic.displayAverage).toBeNull();
  });

  it('hides every external mark and calculated total when school visibility is off', async () => {
    const { store, dashboard, parent } = createFixture();
    seedCompleteFixture(store);
    store.setVisibility(false);

    const result = await parent.getGradeCard(parentUser, {
      registrationId: REGISTRATION,
    });

    expect(result.gradesAvailable).toBe(false);
    expect(result.cells).toEqual({});
    expect(result.coefficientsTotal).toBe(0);
    expect(result.courses.every((row) => row.marksSum == null)).toBe(true);
    expect(
      result.gradeTypes.every(
        (row) => row.marksSum == null && row.scaledAverage == null,
      ),
    ).toBe(true);
  });

  it('applies publication filtering when school visibility is on', async () => {
    const { store, dashboard, parent } = createFixture();
    const sheets = seedCompleteFixture(store);
    store.unpublish(sheets.expression.sheetId);

    const result = await parent.getGradeCard(parentUser, {
      registrationId: REGISTRATION,
    });

    expect(result.gradesAvailable).toBe(true);
    expect(result.cells[`${EXPRESSION}-${TERM_ONE}`]).toBeUndefined();
    expect(result.cells[`${FRENCH}-${TERM_ONE}`]).toBeUndefined();
    expect(result.cells[`${ARABIC}-${TERM_ONE}`]?.score).toBe(47);
  });

  it('keeps internal grade cards accessible and hides conflict warnings from parents', async () => {
    const { store, dashboard, parent } = createFixture();
    seedCompleteFixture(store);
    // Direct parent grade plus component grades: an internal conflict.
    store.seedSheet({
      courseId: ARABIC,
      gradeTypeId: TERM_ONE,
      maxGrade: 60,
      score: 50,
      publishDate: PUBLISHED,
    });

    const internal = await dashboard.getGradeCard(schoolUser, {
      registrationId: REGISTRATION,
    });
    expect(internal.gradesAvailable).toBe(true);
    expect(internal.cells[`${ARABIC}-${TERM_ONE}`]?.score).toBe(50);
    expect(internal.conflictWarnings.length).toBeGreaterThan(0);

    const external = await parent.getGradeCard(parentUser, {
      registrationId: REGISTRATION,
    });
    expect(external.conflictWarnings).toEqual([]);
  });

  it('leaves existing assessment expressions unchanged', async () => {
    const { store, dashboard } = createFixture();
    store.addGradeType(QUIZ, 'Quiz');
    store.addGradeType(EXAM, 'Exam');
    store.addGradeType(CALCULATED, 'Calculated', { isAbstract: true });
    store.formDetails = [
      { gradeTypeId: QUIZ },
      { gradeTypeId: EXAM },
      {
        gradeTypeId: CALCULATED,
        sources: [
          { sourceGradeTypeId: QUIZ, percentage: 50 },
          { sourceGradeTypeId: EXAM, percentage: 50 },
        ],
      },
    ];
    store.seedSheet({
      courseId: MATH,
      gradeTypeId: QUIZ,
      maxGrade: 30,
      score: 10,
      publishDate: PUBLISHED,
    });
    store.seedSheet({
      courseId: MATH,
      gradeTypeId: EXAM,
      maxGrade: 30,
      score: 20,
      publishDate: PUBLISHED,
    });

    const result = await card(dashboard);
    expect(result.cells[`${MATH}-${CALCULATED}`]?.score).toBe(15);
    expect(
      result.courses.find((row) => row.courseId === MATH)?.marksSum,
    ).toBe(30);
  });
});
