import type { ConfigService } from '@nestjs/config';
import type {
  AuthenticatedParent,
  AuthenticatedSchool,
} from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ParentService } from '../parent/parent.service';
import { DashboardGradeCardSettingsService } from './dashboard-grade-card-settings.service';
import { DashboardGradesService } from './dashboard-grades.service';

/**
 * Dense student ranking against a real, isolated PostgreSQL database (no
 * Prisma mocks): grade cards (staff and parent/online) and the Class Grade
 * Report must give each student the same dense rank for a section and
 * assessment. Skipped unless TEST_DATABASE_URL points at a local database.
 */

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim();
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
if (TEST_DATABASE_URL) {
  const parsed = new URL(TEST_DATABASE_URL);
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Refusing integration tests: TEST_DATABASE_URL host "${parsed.hostname}" is not local`,
    );
  }
  if (parsed.pathname.replace(/^\//, '') === 'amctag') {
    throw new Error('Refusing integration tests: production database name');
  }
}
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;

/** One course worth the whole average: a mark of 160/200 averages 16/20. */
const COEFFICIENT = 200;

let prisma: PrismaService;
let usernameSeq = 0;

async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
  );
}

async function person(schoolId: number, firstName: string) {
  usernameSeq += 1;
  return prisma.person.create({
    data: {
      username: `rank${usernameSeq}`,
      password: 'not-a-real-secret',
      firstName,
      middleName: '',
      lastName: 'Test',
      schoolId,
    },
  });
}

type Scope = {
  schoolId: number;
  yearId: number;
  classId: number;
  sectionId: number;
  courseId: number;
  creatorId: number;
  terms: number[];
};

/** School with a year, a stage, two terms and a one-course grade form. */
async function school(name: string, yearTitle = '2026-2027') {
  const row = await prisma.school.create({
    data: { name, email: `${name}@example.test`, password: 'x' },
  });
  const creator = await person(row.id, 'Creator');
  const year = await prisma.year.create({
    data: { schoolId: row.id, title: yearTitle, isCurrent: true },
  });
  const stage = await prisma.stage.create({
    data: { schoolId: row.id, title: 'Primary' },
  });
  const course = await prisma.course.create({
    data: { schoolId: row.id, title: 'Mathematics' },
  });
  const term1 = await prisma.gradeType.create({
    data: { schoolId: row.id, title: 'Term 1', type: 'term', isMain: true },
  });
  const term2 = await prisma.gradeType.create({
    data: { schoolId: row.id, title: 'Term 2', type: 'term', isMain: true },
  });
  return {
    schoolId: row.id,
    yearId: year.id,
    stageId: stage.id,
    courseId: course.id,
    creatorId: creator.id,
    terms: [term1.id, term2.id],
  };
}
type School = Awaited<ReturnType<typeof school>>;

async function addYear(s: School, title: string): Promise<School> {
  const year = await prisma.year.create({
    data: { schoolId: s.schoolId, title },
  });
  return { ...s, yearId: year.id };
}

/** A class of the school's year, with its grade form and the given sections. */
async function klass(
  s: School,
  className: string,
  sectionTitles: string[],
): Promise<Scope[]> {
  const row = await prisma.class.create({
    data: { className, stageId: s.stageId, classLevel: 5 },
  });
  await prisma.classCourse.create({
    data: {
      classId: row.id,
      yearId: s.yearId,
      courseId: s.courseId,
      coefficient: COEFFICIENT,
      position: 1,
    },
  });
  const form = await prisma.gradeForm.create({
    data: {
      schoolId: s.schoolId,
      yearId: s.yearId,
      title: `Card ${className}`,
      average: 20,
      minimum: 10,
      gradeFormatId: 1,
      direction: 'ltr',
    },
  });
  await prisma.gradeFormClass.create({
    data: { classId: row.id, gradeFormId: form.id },
  });
  for (const [index, gradeTypeId] of s.terms.entries()) {
    await prisma.gradeFormDetail.create({
      data: { gradeFormId: form.id, gradeTypeId, position: index + 1 },
    });
  }
  const scopes: Scope[] = [];
  for (const title of sectionTitles) {
    const sectionTitle = await prisma.sectionTitle.create({
      data: { schoolId: s.schoolId, title: `${className} ${title}` },
    });
    const section = await prisma.section.create({
      data: {
        schoolId: s.schoolId,
        classId: row.id,
        sectionTitleId: sectionTitle.id,
        yearId: s.yearId,
      },
    });
    scopes.push({
      schoolId: s.schoolId,
      yearId: s.yearId,
      classId: row.id,
      sectionId: section.id,
      courseId: s.courseId,
      creatorId: s.creatorId,
      terms: s.terms,
    });
  }
  return scopes;
}

/**
 * Registers students in a section and records their marks out of 200 per
 * term: `marks[name] = [term1, term2]`; `undefined` records no grade row,
 * `null` records an empty grade.
 */
async function students(
  scope: Scope,
  marks: Record<string, Array<number | null | undefined>>,
  parentId?: number,
): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const name of Object.keys(marks)) {
    const p = await person(scope.schoolId, name);
    const student = await prisma.student.create({
      data: { personId: p.id, parentId: parentId ?? null },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: scope.schoolId,
        sectionId: scope.sectionId,
        studentId: student.id,
        personId: p.id,
      },
    });
    ids.set(name, registration.id);
  }
  for (const [index, gradeTypeId] of scope.terms.entries()) {
    const sheet = await prisma.grade.create({
      data: {
        schoolId: scope.schoolId,
        sectionId: scope.sectionId,
        courseId: scope.courseId,
        gradeTypeId,
        maxGrade: COEFFICIENT,
        publishDate: new Date('2026-11-01T00:00:00Z'),
        personId: scope.creatorId,
      },
    });
    for (const [name, values] of Object.entries(marks)) {
      if (values[index] === undefined) {
        continue;
      }
      await prisma.gradeDetail.create({
        data: {
          gradeId: sheet.id,
          registrationId: ids.get(name)!,
          grade: values[index],
        },
      });
    }
  }
  return ids;
}

const schoolUser = (schoolId: number): AuthenticatedSchool => ({
  id: 1,
  username: 'school',
  role: 'school',
  schoolId,
  sessionId: 's',
});

describeIntegration('Dense student ranking (PostgreSQL)', () => {
  jest.setTimeout(180_000);

  let dashboard: DashboardGradesService;
  let settings: DashboardGradeCardSettingsService;
  let parentService: ParentService;

  /** Report ranks of a section and term, by student name. */
  async function reportRanks(
    scope: Scope,
    gradeTypeId: number,
  ): Promise<Record<string, number | null>> {
    const report = await dashboard.getClassGradeReport(
      schoolUser(scope.schoolId),
      {
        classId: scope.classId,
        sectionId: scope.sectionId,
        yearId: scope.yearId,
        gradeTypeId,
      },
    );
    return Object.fromEntries(
      report.students.map((s) => [s.studentName.split(' ')[0], s.rank]),
    );
  }

  async function cardRanks(
    scope: Scope,
    ids: Map<string, number>,
    gradeTypeId: number,
  ): Promise<Record<string, number | null | undefined>> {
    const result: Record<string, number | null | undefined> = {};
    for (const [name, registrationId] of ids) {
      const card = await dashboard.getGradeCard(schoolUser(scope.schoolId), {
        registrationId,
      });
      result[name] = card.gradeTypes.find(
        (type) => type.gradeTypeId === gradeTypeId,
      )?.rank;
    }
    return result;
  }

  async function showRanking(scope: Scope) {
    await settings.updateSettings(schoolUser(scope.schoolId), scope.yearId, {
      visibility: { ranking: true },
    });
  }

  beforeAll(async () => {
    prisma = new PrismaService({
      get: () => TEST_DATABASE_URL,
    } as unknown as ConfigService);
    await prisma.$connect();
    dashboard = new DashboardGradesService(prisma);
    settings = new DashboardGradeCardSettingsService(prisma, {
      get: (key: string) =>
        key === 'upload.publicBase'
          ? 'https://uploads.example.test/myschool'
          : undefined,
    } as unknown as ConfigService);
    parentService = new ParentService(
      {} as never,
      prisma,
      { get: () => null } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      dashboard,
    );
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.onModuleDestroy();
    }
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('ranks shared first and second places densely, the same on cards, the report and the parent card', async () => {
    const a = await school('Cedar');
    const [section] = await klass(a, 'Grade 5', ['A']);
    const parentPerson = await person(a.schoolId, 'Parent');
    const parent = await prisma.parent.create({
      data: { personId: parentPerson.id },
    });
    const ids = await students(
      section,
      {
        Ahmad: [160, 120],
        Monzer: [160, 150],
        Saad: [160, 150],
        Jad: [155, 150],
        Hassan: [155, 140],
        Ali: [150, 100],
        Omar: [145, 0],
        Khaled: [145, 140],
        Mohamad: [140, 199.5],
        Zero: [0, 0],
        Missing: [null, undefined],
      },
      parent.id,
    );
    await showRanking(section);
    const [term1, term2] = section.terms;

    const expectedTerm1 = {
      Ahmad: 1,
      Monzer: 1,
      Saad: 1,
      Jad: 2,
      Hassan: 2,
      Ali: 3,
      Omar: 4,
      Khaled: 4,
      Mohamad: 5,
      // A valid zero is ranked; a missing grade is not.
      Zero: 6,
      Missing: null,
    };
    // Term 2 is ranked on its own marks; the missing grade row stays unranked.
    const expectedTerm2 = {
      Mohamad: 1,
      Monzer: 2,
      Saad: 2,
      Jad: 2,
      Hassan: 3,
      Khaled: 3,
      Ahmad: 4,
      Ali: 5,
      Omar: 6,
      Zero: 6,
      Missing: null,
    };
    expect(await reportRanks(section, term1)).toEqual(expectedTerm1);
    expect(await cardRanks(section, ids, term1)).toEqual(expectedTerm1);
    expect(await reportRanks(section, term2)).toEqual(expectedTerm2);
    expect(await cardRanks(section, ids, term2)).toEqual(expectedTerm2);

    const card = await dashboard.getGradeCard(schoolUser(a.schoolId), {
      registrationId: ids.get('Jad')!,
    });
    // Marks, averages and results are untouched by ranking.
    expect(card.gradeTypes.find((t) => t.gradeTypeId === term1)).toMatchObject({
      marksSum: 155,
      scaledAverage: 15.5,
      passed: true,
      rankedCount: 10,
    });

    const parentUser = {
      id: parentPerson.id,
      username: 'parent',
      role: 'parent',
      parentId: parent.id,
      sessionId: 'p',
    } as AuthenticatedParent;
    for (const name of ['Saad', 'Hassan', 'Mohamad', 'Missing'] as const) {
      const external = await parentService.getGradeCard(parentUser, {
        registrationId: ids.get(name)!,
      });
      expect(
        external.gradeTypes.find((t) => t.gradeTypeId === term1)?.rank,
      ).toBe(expectedTerm1[name]);
    }
  });

  it('ranks all-equal and all-different sections', async () => {
    const a = await school('Cedar');
    const [equal, different] = await klass(a, 'Grade 5', ['A', 'B']);
    await students(equal, { A1: [150], A2: [150], A3: [150] });
    await students(different, { B1: [120], B2: [180], B3: [150], B4: [90] });
    const [term1] = a.terms;
    expect(await reportRanks(equal, term1)).toEqual({ A1: 1, A2: 1, A3: 1 });
    expect(await reportRanks(different, term1)).toEqual({
      B2: 1,
      B3: 2,
      B1: 3,
      B4: 4,
    });
  });

  it('ranks a section of 24 students with decimal ties consistently', async () => {
    const a = await school('Cedar');
    const [section] = await klass(a, 'Grade 6', ['A']);
    // Marks out of 200 → averages out of 20 with two decimals.
    const marks = [
      151.5, 151.5, 151.4, 190, 190, 180, 175.25, 175.25, 175.25, 170, 160, 160,
      150, 150, 140, 130, 130, 120, 110, 100, 100, 90, 80, 151.5,
    ];
    // Distinct marks high to low:
    // 190, 180, 175.25, 170, 160, 151.5, 151.4, 150, 140, 130, 120, 110, 100, 90, 80
    const distinct = [...new Set(marks)].sort((x, y) => y - x);
    const ids = await students(
      section,
      Object.fromEntries(marks.map((m, i) => [`S${i}`, [m]])),
    );
    await showRanking(section);
    const [term1] = a.terms;
    const expected = Object.fromEntries(
      marks.map((m, i) => [`S${i}`, distinct.indexOf(m) + 1]),
    );
    expect(expected.S0).toBe(6);
    expect(expected.S2).toBe(7);
    expect(expected.S22).toBe(15);
    expect(await reportRanks(section, term1)).toEqual(expected);
    expect(await cardRanks(section, ids, term1)).toEqual(expected);
  });

  it('ranks each school, year, class and section on its own', async () => {
    const a = await school('Cedar');
    const [sectionA, sectionB] = await klass(a, 'Grade 5', ['A', 'B']);
    const [otherClass] = await klass(a, 'Grade 6', ['A']);
    const oldYear = await addYear(a, '2025-2026');
    const [oldSection] = await klass(oldYear, 'Grade 5 old', ['A']);
    const b = await school('Other');
    const [otherSchool] = await klass(b, 'Grade 5', ['A']);

    const ids = await students(sectionA, { X: [150], Y: [140] });
    // Higher marks everywhere else must not push section A's ranks down.
    await students(sectionB, { B1: [200], B2: [190] });
    await students(otherClass, { C1: [200] });
    await students(oldSection, { O1: [200] });
    await students(otherSchool, { Z1: [200] });
    await showRanking(sectionA);

    const [term1] = a.terms;
    expect(await reportRanks(sectionA, term1)).toEqual({ X: 1, Y: 2 });
    expect(await cardRanks(sectionA, ids, term1)).toEqual({ X: 1, Y: 2 });
    expect(await reportRanks(sectionB, term1)).toEqual({ B1: 1, B2: 2 });
    const card = await dashboard.getGradeCard(schoolUser(a.schoolId), {
      registrationId: ids.get('Y')!,
    });
    expect(card.gradeTypes[0].rankedCount).toBe(2);
  });

  it('keeps ranks off the card when the ranking is hidden', async () => {
    const a = await school('Cedar');
    const [section] = await klass(a, 'Grade 5', ['A']);
    const ids = await students(section, { X: [150], Y: [150] });
    const card = await dashboard.getGradeCard(schoolUser(a.schoolId), {
      registrationId: ids.get('X')!,
    });
    expect(card.gradeTypes[0].rank).toBeUndefined();
  });
});
