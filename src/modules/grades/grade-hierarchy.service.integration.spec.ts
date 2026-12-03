import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type {
  AuthenticatedDirector,
  AuthenticatedParent,
  AuthenticatedSchool,
  AuthenticatedTeacher,
} from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { DashboardCoursesService } from '../dashboard/dashboard-courses.service';
import { DashboardGradesService } from '../dashboard/dashboard-grades.service';
import { DirectorAccessService } from '../director/director-access.service';
import { DirectorGradesService } from '../director/director-grades.service';
import { ParentService } from '../parent/parent.service';
import { TeacherAccessService } from '../teacher/teacher-access.service';
import { TeacherGradesService } from '../teacher/teacher-grades.service';
import {
  GradeHierarchyConflictCode,
  GradeHierarchyConflictException,
} from './grade-hierarchy';

/**
 * Service-level regression suite for the ClassCourse hierarchy, run against a
 * real, isolated PostgreSQL database (no Prisma mocks). It calls the actual
 * Teacher, Director, School Admin and Parent services and asserts both their
 * responses and what was persisted.
 *
 * Skipped unless TEST_DATABASE_URL points at a local database; the URL is
 * rejected unless it targets localhost. Schema setup: see
 * grade-concurrency.integration.spec.ts.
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

type Fx = Awaited<ReturnType<typeof seed>>;

let prisma: PrismaService;

async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
  );
  // Make ClassCourse ids deliberately different from Course ids.
  await prisma.$executeRawUnsafe(
    `ALTER SEQUENCE "class_courses_id_seq" RESTART WITH 1000`,
  );
}

let usernameSeq = 0;
async function person(schoolId: number | null, firstName: string) {
  usernameSeq += 1;
  return prisma.person.create({
    data: {
      username: `user${usernameSeq}`,
      password: 'not-a-real-secret',
      firstName,
      middleName: '',
      lastName: 'Test',
      schoolId,
    },
  });
}

/**
 * One school with the mandatory Arabic/French fixture, two sections of the
 * same class in different years, a second school, a teacher assigned to
 * Reading and Arabic, a director, a parent and six students.
 */
async function seed() {
  const school = await prisma.school.create({
    data: { name: 'School A', email: 'a@example.test', password: 'x' },
  });
  const otherSchool = await prisma.school.create({
    data: { name: 'School B', email: 'b@example.test', password: 'x' },
  });
  const creator = await person(school.id, 'Creator'); // id 1: dashboard creator
  const year = await prisma.year.create({
    data: { schoolId: school.id, title: '2026-2027', isCurrent: true },
  });
  const oldYear = await prisma.year.create({
    data: { schoolId: school.id, title: '2025-2026', isCurrent: false },
  });
  const stage = await prisma.stage.create({
    data: { schoolId: school.id, title: 'Primary' },
  });
  const klass = await prisma.class.create({
    data: { className: 'Grade 5', stageId: stage.id, classLevel: 5 },
  });
  const title = await prisma.sectionTitle.create({
    data: { schoolId: school.id, title: 'A' },
  });
  const section = await prisma.section.create({
    data: {
      schoolId: school.id,
      classId: klass.id,
      sectionTitleId: title.id,
      yearId: year.id,
    },
  });
  const oldSection = await prisma.section.create({
    data: {
      schoolId: school.id,
      classId: klass.id,
      sectionTitleId: title.id,
      yearId: oldYear.id,
    },
  });
  const otherStage = await prisma.stage.create({
    data: { schoolId: otherSchool.id, title: 'Other' },
  });
  const otherClass = await prisma.class.create({
    data: { className: 'Other', stageId: otherStage.id, classLevel: 5 },
  });
  const otherYear = await prisma.year.create({
    data: { schoolId: otherSchool.id, title: '2026-2027', isCurrent: true },
  });
  const otherTitle = await prisma.sectionTitle.create({
    data: { schoolId: otherSchool.id, title: 'B' },
  });
  const otherSection = await prisma.section.create({
    data: {
      schoolId: otherSchool.id,
      classId: otherClass.id,
      sectionTitleId: otherTitle.id,
      yearId: otherYear.id,
    },
  });

  const course = (t: string) =>
    prisma.course.create({ data: { schoolId: school.id, title: t } });
  const c = {
    arabic: await course('اللغة العربية'),
    reading: await course('قراءة'),
    grammar: await course('قواعد وإملاء'),
    text: await course('نص وتعبير'),
    french: await course('Français'),
    lecture: await course('Lecture'),
    grammaire: await course('Grammaire et Dictée'),
    expression: await course('Expression Écrite'),
    math: await course('Mathematics'),
    life: await course('Life Sciences'),
    religion: await course('Religion'),
    sports: await course('Sports'),
  };

  let position = 0;
  const cc = async (
    courseId: number,
    coefficient: number,
    parentClassCourseId: number | null = null,
  ) =>
    prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: year.id,
        courseId,
        coefficient,
        parentClassCourseId,
        position: (position += 1),
      },
    });
  const arabicCc = await cc(c.arabic.id, 60);
  const frenchCc = await cc(c.french.id, 60);
  const k = {
    arabic: arabicCc,
    reading: await cc(c.reading.id, 20, arabicCc.id),
    grammar: await cc(c.grammar.id, 20, arabicCc.id),
    text: await cc(c.text.id, 20, arabicCc.id),
    french: frenchCc,
    lecture: await cc(c.lecture.id, 20, frenchCc.id),
    grammaire: await cc(c.grammaire.id, 20, frenchCc.id),
    expression: await cc(c.expression.id, 20, frenchCc.id),
    math: await cc(c.math.id, 30),
    life: await cc(c.life.id, 20),
    religion: await cc(c.religion.id, 20),
    sports: await cc(c.sports.id, 10),
  };

  const gt = (
    t: string,
    extra: { isMain?: boolean; isAbstract?: boolean } = {},
  ) =>
    prisma.gradeType.create({
      data: { schoolId: school.id, title: t, type: 'term', ...extra },
    });
  const types = {
    term: await gt('Term 1', { isMain: true }),
    quiz: await gt('Quiz'),
    exam: await gt('Exam'),
    calc: await gt('Calculated', { isAbstract: true }),
    direct: await gt('Abstract direct', { isAbstract: true }),
  };

  const form = await prisma.gradeForm.create({
    data: {
      schoolId: school.id,
      yearId: year.id,
      title: 'Card',
      average: 20,
      minimum: 10,
      gradeFormatId: 1,
    },
  });
  await prisma.gradeFormClass.create({
    data: { classId: klass.id, gradeFormId: form.id },
  });
  await prisma.gradeFormDetail.create({
    data: { gradeFormId: form.id, gradeTypeId: types.term.id, position: 1 },
  });

  const parentPerson = await person(school.id, 'Parent');
  const parent = await prisma.parent.create({
    data: { personId: parentPerson.id },
  });

  const registrations: number[] = [];
  for (const name of ['Amal', 'Basel', 'Carla', 'Dina', 'Elie', 'Fadi']) {
    const p = await person(school.id, name);
    const student = await prisma.student.create({
      data: { personId: p.id, parentId: name === 'Amal' ? parent.id : null },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: school.id,
        sectionId: section.id,
        studentId: student.id,
        personId: p.id,
      },
    });
    registrations.push(registration.id);
  }

  const teacherPerson = await person(school.id, 'Teacher');
  const teacher = await prisma.teacher.create({
    data: { personId: teacherPerson.id },
  });
  for (const courseId of [c.reading.id, c.arabic.id]) {
    await prisma.teach.create({
      data: {
        teacherId: teacher.id,
        sectionId: section.id,
        courseId,
        yearId: year.id,
      },
    });
  }

  const [amal, basel, carla, dina, elie, fadi] = registrations;
  return {
    schoolId: school.id,
    otherSchoolId: otherSchool.id,
    creatorId: creator.id,
    yearId: year.id,
    classId: klass.id,
    sectionId: section.id,
    oldSectionId: oldSection.id,
    otherSectionId: otherSection.id,
    c,
    k,
    types,
    form,
    parentId: parent.id,
    parentPersonId: parentPerson.id,
    reg: { amal, basel, carla, dina, elie, fadi },
    teacherUser: {
      id: teacherPerson.id,
      username: 'teacher',
      role: 'teacher',
      teacherId: teacher.id,
      schoolId: school.id,
      sessionId: 't',
    } satisfies AuthenticatedTeacher,
    directorUser: {
      id: 1,
      username: 'director',
      role: 'director',
      directorId: 1,
      personId: creator.id,
      schoolId: school.id,
      sessionId: 'd',
    } satisfies AuthenticatedDirector,
    schoolUser: {
      id: 1,
      username: 'school',
      role: 'school',
      schoolId: school.id,
      sessionId: 's',
    } satisfies AuthenticatedSchool,
  };
}

/** Writes a grade sheet + details directly (historical/pre-existing data). */
async function sheet(
  fx: Fx,
  params: {
    courseId: number;
    gradeTypeId?: number;
    maxGrade?: number;
    scores: Record<number, number | null>;
    sectionId?: number;
    schoolId?: number;
    published?: boolean;
  },
) {
  const row = await prisma.grade.create({
    data: {
      schoolId: params.schoolId ?? fx.schoolId,
      sectionId: params.sectionId ?? fx.sectionId,
      courseId: params.courseId,
      gradeTypeId: params.gradeTypeId ?? fx.types.term.id,
      maxGrade: params.maxGrade ?? 20,
      publishDate:
        params.published === false ? null : new Date('2026-11-01T00:00:00Z'),
      personId: fx.creatorId,
    },
  });
  for (const [registrationId, grade] of Object.entries(params.scores)) {
    await prisma.gradeDetail.create({
      data: {
        gradeId: row.id,
        registrationId: Number(registrationId),
        grade,
        comment: grade == null ? 'comment only' : null,
      },
    });
  }
  return row.id;
}

async function detailCount(): Promise<number> {
  return prisma.gradeDetail.count();
}

async function expectConflict(
  promise: Promise<unknown>,
  code: GradeHierarchyConflictCode,
): Promise<void> {
  const error = await promise.then(
    () => {
      throw new Error(`Expected ${code} but the write succeeded`);
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(GradeHierarchyConflictException);
  expect((error as GradeHierarchyConflictException).code).toBe(code);
}

describeIntegration('ClassCourse hierarchy services (PostgreSQL)', () => {
  jest.setTimeout(120_000);

  let teacher: TeacherGradesService;
  let director: DirectorGradesService;
  let dashboard: DashboardGradesService;
  let courses: DashboardCoursesService;
  let parentService: ParentService;
  const notifications: Array<{ personIds: number[] }> = [];
  let fx: Fx;

  beforeAll(async () => {
    prisma = new PrismaService({
      get: () => TEST_DATABASE_URL,
    } as unknown as ConfigService);
    await prisma.$connect();
    const notifier = {
      sendToPersonIds: (personIds: number[]) => {
        notifications.push({ personIds });
        return Promise.resolve();
      },
    };
    teacher = new TeacherGradesService(
      prisma,
      new TeacherAccessService(prisma, {} as never),
      notifier as never,
    );
    director = new DirectorGradesService(
      prisma,
      new DirectorAccessService(prisma),
    );
    dashboard = new DashboardGradesService(prisma);
    courses = new DashboardCoursesService(prisma);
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
    notifications.length = 0;
    fx = await seed();
  });

  describe('fixture sanity', () => {
    it('uses ClassCourse ids that differ from Course ids', () => {
      expect(fx.k.arabic.id).toBeGreaterThanOrEqual(1000);
      expect(fx.k.arabic.id).not.toBe(fx.c.arabic.id);
      expect(fx.k.reading.parentClassCourseId).toBe(fx.k.arabic.id);
      expect(fx.k.reading.parentClassCourseId).not.toBe(fx.c.arabic.id);
    });
  });

  describe('Director grade entry lookup', () => {
    it('opens an existing sheet by gradeId with its saved marks and parent metadata', async () => {
      const id = await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 47 },
      });

      const result = await director.getEntry(fx.directorUser, { gradeId: id });

      expect(result.gradeSheetId).toBe(id);
      expect(
        result.students.find((s) => s.registrationId === fx.reg.amal)?.score,
      ).toBe(47);
      expect(result).toMatchObject({
        classCourseId: fx.k.arabic.id,
        parentClassCourseId: null,
        isParent: true,
        componentCount: 3,
      });
    });

    it('opens the existing sheet by section/course/assessment instead of an empty context', async () => {
      const id = await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [fx.reg.amal]: 12, [fx.reg.basel]: 0 },
      });

      const result = await director.getEntry(fx.directorUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.reading.id,
        gradeTypeId: fx.types.term.id,
      });

      expect(result.gradeSheetId).toBe(id);
      const scores = Object.fromEntries(
        result.students.map((s) => [s.registrationId, s.score]),
      );
      expect(scores[fx.reg.amal]).toBe(12);
      expect(scores[fx.reg.basel]).toBe(0);
      // Component metadata uses the parent's ClassCourse.id, never Course.id.
      expect(result).toMatchObject({
        classCourseId: fx.k.reading.id,
        parentClassCourseId: fx.k.arabic.id,
        isParent: false,
        componentCount: 0,
      });

      const byId = await director.getEntry(fx.directorUser, { gradeId: id });
      expect({
        classCourseId: byId.classCourseId,
        parentClassCourseId: byId.parentClassCourseId,
        isParent: byId.isParent,
      }).toEqual({
        classCourseId: result.classCourseId,
        parentClassCourseId: result.parentClassCourseId,
        isParent: result.isParent,
      });
    });

    it('builds a new-entry context when no sheet exists and lets the director save it', async () => {
      const context = await director.getEntry(fx.directorUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.math.id,
        gradeTypeId: fx.types.term.id,
      });
      expect(context.gradeSheetId).toBeNull();
      expect(context.students).toHaveLength(6);
      expect(context.students.every((s) => s.score === null)).toBe(true);
      expect(context).toMatchObject({
        classCourseId: fx.k.math.id,
        parentClassCourseId: null,
        isParent: false,
        missingComponentCount: 0,
        conflictWarnings: [],
      });

      const saved = await director.save(fx.directorUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.math.id,
        gradeTypeId: fx.types.term.id,
        maxGrade: 30,
        entries: [{ registrationId: fx.reg.amal, score: 16 }],
      });
      expect(saved.gradeSheetId).not.toBeNull();
      expect(
        saved.students.find((s) => s.registrationId === fx.reg.amal)?.score,
      ).toBe(16);
    });

    it('returns NotFoundException for an unknown gradeId', async () => {
      await expect(
        director.getEntry(fx.directorUser, { gradeId: 999_999 }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns standalone metadata for a standalone course', async () => {
      const result = await director.getEntry(fx.directorUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.sports.id,
        gradeTypeId: fx.types.term.id,
      });
      expect(result).toMatchObject({
        classCourseId: fx.k.sports.id,
        parentClassCourseId: null,
        isParent: false,
        componentCount: 0,
      });
      expect(
        result.students.every((s) => s.missingComponentCount === null),
      ).toBe(true);
    });

    it('exposes hierarchy metadata on director course options', async () => {
      type CourseOption = {
        id: number;
        classCourseId: number | null;
        parentClassCourseId: number | null;
        isParent: boolean;
      };
      type ClassOption = {
        sections: Array<{ id: number; courses: CourseOption[] }>;
      };
      const options = await director.listOptions(fx.directorUser);
      const classes = options.classes as ClassOption[];
      const sectionOption = classes[0].sections.find(
        (s) => s.id === fx.sectionId,
      )!;
      const byId = new Map(
        sectionOption.courses.map((course) => [course.id, course]),
      );
      expect(byId.get(fx.c.arabic.id)).toMatchObject({
        isParent: true,
        parentClassCourseId: null,
        classCourseId: fx.k.arabic.id,
      });
      expect(byId.get(fx.c.reading.id)).toMatchObject({
        isParent: false,
        parentClassCourseId: fx.k.arabic.id,
      });
      expect(byId.get(fx.c.math.id)).toMatchObject({
        isParent: false,
        parentClassCourseId: null,
      });
    });
  });

  describe('Teacher grade entry', () => {
    it('returns hierarchy metadata for assigned parent and component courses', async () => {
      const parent = await teacher.getEntry(fx.teacherUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.arabic.id,
        gradeTypeId: fx.types.term.id,
      });
      expect(parent).toMatchObject({
        classCourseId: fx.k.arabic.id,
        parentClassCourseId: null,
        isParent: true,
        componentCount: 3,
      });

      const component = await teacher.getEntry(fx.teacherUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.reading.id,
        gradeTypeId: fx.types.term.id,
      });
      expect(component).toMatchObject({
        classCourseId: fx.k.reading.id,
        parentClassCourseId: fx.k.arabic.id,
        isParent: false,
      });
    });

    it('still enforces teacher assignment for reads and writes', async () => {
      await expect(
        teacher.getEntry(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.math.id,
          gradeTypeId: fx.types.term.id,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.math.id,
          gradeTypeId: fx.types.term.id,
          maxGrade: 30,
          entries: [{ registrationId: fx.reg.amal, score: 10 }],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(await detailCount()).toBe(0);
    });

    it('exposes hierarchy metadata on teacher course options', async () => {
      const options = await teacher.listOptions(fx.teacherUser);
      const coursesById = new Map(
        options.classes[0].sections[0].courses.map((course) => [
          course.id,
          course,
        ]),
      );
      expect(coursesById.get(fx.c.arabic.id)).toMatchObject({
        classCourseId: fx.k.arabic.id,
        parentClassCourseId: null,
        isParent: true,
      });
      expect(coursesById.get(fx.c.reading.id)).toMatchObject({
        classCourseId: fx.k.reading.id,
        parentClassCourseId: fx.k.arabic.id,
        isParent: false,
      });
    });
  });

  describe('Per-student missing components', () => {
    async function seedComponents() {
      const { amal, basel, carla, dina } = fx.reg;
      // Amal: 12, 0, 18 -> complete. Basel: two -> 1 missing.
      // Carla: one -> 2 missing. Dina: none (null score only) -> 3 missing.
      await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [amal]: 12, [basel]: 15, [carla]: 15, [dina]: null },
      });
      await sheet(fx, {
        courseId: fx.c.grammar.id,
        scores: { [amal]: 0, [basel]: 11 },
      });
      await sheet(fx, { courseId: fx.c.text.id, scores: { [amal]: 18 } });
      // Noise that must not count for Dina: other assessment, other year's
      // section and another school's sheet.
      await sheet(fx, {
        courseId: fx.c.grammar.id,
        gradeTypeId: fx.types.quiz.id,
        scores: { [dina]: 9 },
      });
      await sheet(fx, {
        courseId: fx.c.text.id,
        sectionId: fx.oldSectionId,
        scores: { [dina]: 9 },
      });
      await sheet(fx, {
        courseId: fx.c.text.id,
        sectionId: fx.otherSectionId,
        schoolId: fx.otherSchoolId,
        scores: { [dina]: 9 },
      });
    }

    it('counts missing components per student for director and teacher parent sheets', async () => {
      await seedComponents();
      const query = {
        sectionId: fx.sectionId,
        courseId: fx.c.arabic.id,
        gradeTypeId: fx.types.term.id,
      };

      for (const result of [
        await director.getEntry(fx.directorUser, query),
        await teacher.getEntry(fx.teacherUser, query),
      ]) {
        const missing = Object.fromEntries(
          result.students.map((s) => [
            s.registrationId,
            s.missingComponentCount,
          ]),
        );
        expect(missing[fx.reg.amal]).toBe(0); // saved zero is valid
        expect(missing[fx.reg.basel]).toBe(1);
        expect(missing[fx.reg.carla]).toBe(2);
        expect(missing[fx.reg.dina]).toBe(3); // null score, other assessment/year/school ignored
        expect(missing[fx.reg.elie]).toBe(3);
        // Sheet-level value = students with at least one missing component.
        expect(result.missingComponentCount).toBe(5);
        expect(result.conflictWarnings).toEqual([]);
        expect(
          result.students.every((s) => s.hasHierarchyConflict === false),
        ).toBe(true);
        // Teachers/directors get counts only, never component scores.
        expect(result.students.every((s) => s.score === null)).toBe(true);
      }
    });

    it('reports per-student values to the School Admin entry screen', async () => {
      await seedComponents();
      const candidates = await dashboard.getGradeByCourseCandidates(
        fx.schoolUser,
        fx.sectionId,
        fx.c.arabic.id,
        fx.types.term.id,
      );
      expect(candidates.hierarchy).toMatchObject({
        classCourseId: fx.k.arabic.id,
        isParent: true,
        componentCount: 3,
        studentsWithMissingComponents: 5,
        conflictWarnings: [],
      });
      const missing = Object.fromEntries(
        candidates.students.map((s) => [
          s.registrationId,
          s.missingComponentCount,
        ]),
      );
      expect(missing[fx.reg.amal]).toBe(0);
      expect(missing[fx.reg.basel]).toBe(1);
    });
  });

  describe('Conflict prevention across roles', () => {
    const term = () => fx.types.term.id;

    it('allows a direct parent grade alone and component grades alone', async () => {
      await expect(
        director.save(fx.directorUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: term(),
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, score: 47 }],
        }),
      ).resolves.toMatchObject({ conflictWarnings: [] });
      await expect(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.basel, score: 0 }],
        }),
      ).resolves.toMatchObject({ conflictWarnings: [] });
    });

    it('rejects a new conflicting component write on the Teacher path with no writes', async () => {
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 47 },
      });
      const before = await detailCount();
      await expectConflict(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.amal, score: 0 }],
        }),
        'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
      );
      expect(await detailCount()).toBe(before);
      expect(
        await prisma.grade.count({ where: { courseId: fx.c.reading.id } }),
      ).toBe(0);
      expect(notifications).toHaveLength(0);
    });

    it('rejects a new conflicting parent write on the Teacher path', async () => {
      await sheet(fx, {
        courseId: fx.c.text.id,
        scores: { [fx.reg.amal]: 18 },
      });
      await expectConflict(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: term(),
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, score: 50 }],
        }),
        'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST',
      );
      expect(
        await prisma.grade.count({ where: { courseId: fx.c.arabic.id } }),
      ).toBe(0);
    });

    it('rejects conflicting writes on the Director path', async () => {
      await sheet(fx, {
        courseId: fx.c.grammar.id,
        scores: { [fx.reg.basel]: 11 },
      });
      await expectConflict(
        director.save(fx.directorUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: term(),
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.basel, score: 40 }],
        }),
        'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST',
      );
      await sheet(fx, {
        courseId: fx.c.french.id,
        maxGrade: 60,
        scores: { [fx.reg.carla]: 51 },
      });
      await expectConflict(
        director.save(fx.directorUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.lecture.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.carla, score: 16 }],
        }),
        'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
      );
    });

    it('rejects conflicting writes on the School Admin path and keeps bulk saves atomic', async () => {
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 47 },
      });
      const before = await detailCount();
      await expectConflict(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [
            { registrationId: fx.reg.basel, grade: 14 },
            { registrationId: fx.reg.amal, grade: 12 },
          ],
        }),
        'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
      );
      expect(await detailCount()).toBe(before);
      expect(
        await prisma.grade.count({ where: { courseId: fx.c.reading.id } }),
      ).toBe(0);
    });

    it('does not block unrelated students or standalone courses', async () => {
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 47 },
      });
      await expect(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.basel, grade: 14 }],
        }),
      ).resolves.toBeDefined();
      await expect(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.math.id,
          gradeTypeId: term(),
          maxGrade: 30,
          entries: [{ registrationId: fx.reg.amal, grade: 16 }],
        }),
      ).resolves.toBeDefined();
      // A different assessment is a different conflict domain.
      await expect(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: fx.types.quiz.id,
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.amal, grade: 10 }],
        }),
      ).resolves.toBeDefined();
    });

    it('handles historical conflicts the same way on Teacher, Director and School Admin paths', async () => {
      const t = term();
      // Historical conflict for Amal: direct Arabic 50 and Reading 12.
      const parentSheet = await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 50, [fx.reg.dina]: 40 },
      });
      const readingSheet = await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [fx.reg.amal]: 12, [fx.reg.basel]: 13 },
      });
      const scoreOf = async (gradeId: number, registrationId: number) =>
        Number(
          (
            await prisma.gradeDetail.findFirstOrThrow({
              where: { gradeId, registrationId },
            })
          ).grade,
        );

      // Teacher (component side): unchanged conflicting score + unrelated student.
      await expect(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: t,
          maxGrade: 20,
          entries: [
            { registrationId: fx.reg.amal, score: 12 },
            { registrationId: fx.reg.basel, score: 15 },
          ],
        }),
      ).resolves.toBeDefined();
      expect(await scoreOf(readingSheet, fx.reg.basel)).toBe(15);

      // Teacher: changing the conflicting score is rejected, nothing written.
      await expectConflict(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: t,
          maxGrade: 20,
          entries: [
            { registrationId: fx.reg.amal, score: 13 },
            { registrationId: fx.reg.basel, score: 16 },
          ],
        }),
        'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
      );
      expect(await scoreOf(readingSheet, fx.reg.amal)).toBe(12);
      expect(await scoreOf(readingSheet, fx.reg.basel)).toBe(15);

      // Director (parent side): unchanged allowed with an unrelated update.
      await expect(
        director.save(fx.directorUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: t,
          maxGrade: 60,
          entries: [
            { registrationId: fx.reg.amal, score: 50 },
            { registrationId: fx.reg.dina, score: 41 },
          ],
        }),
      ).resolves.toBeDefined();
      expect(await scoreOf(parentSheet, fx.reg.dina)).toBe(41);
      await expectConflict(
        director.save(fx.directorUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: t,
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, score: 55 }],
        }),
        'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
      );

      // School Admin: same rule on both sides.
      await expectConflict(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: t,
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, grade: 49 }],
        }),
        'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
      );
      expect(await scoreOf(parentSheet, fx.reg.amal)).toBe(50);

      // Clearing one side resolves the conflict; the other record is kept,
      // and the remaining side can then be changed freely.
      await dashboard.saveGradeByCourse(fx.schoolUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.reading.id,
        gradeTypeId: t,
        maxGrade: 20,
        entries: [
          { registrationId: fx.reg.amal, grade: null },
          { registrationId: fx.reg.basel, grade: 15 },
        ],
      });
      await expect(
        dashboard.saveGradeByCourse(fx.schoolUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: t,
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, grade: 49 }],
        }),
      ).resolves.toBeDefined();
      expect(await scoreOf(parentSheet, fx.reg.amal)).toBe(49);

      // Introducing a new conflict is still rejected.
      await expectConflict(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: t,
          maxGrade: 20,
          entries: [{ registrationId: fx.reg.amal, score: 12 }],
        }),
        'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
      );
    });

    it('reports actual historical conflicts, preserves them, and clears them when one side is cleared', async () => {
      const parentSheet = await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 50 },
      });
      await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [fx.reg.amal]: 12, [fx.reg.basel]: 13 },
      });

      const parentView = await director.getEntry(fx.directorUser, {
        gradeId: parentSheet,
      });
      expect(parentView.conflictWarnings).toHaveLength(1);
      const flagged = parentView.students.filter((s) => s.hasHierarchyConflict);
      expect(flagged.map((s) => s.registrationId)).toEqual([fx.reg.amal]);

      // Re-saving the unchanged stored score with an unrelated update succeeds.
      await expect(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.reading.id,
          gradeTypeId: term(),
          maxGrade: 20,
          entries: [
            { registrationId: fx.reg.amal, score: 12 },
            { registrationId: fx.reg.basel, score: 14 },
          ],
        }),
      ).resolves.toBeDefined();
      expect(
        await prisma.gradeDetail.count({
          where: { gradeId: parentSheet, grade: { not: null } },
        }),
      ).toBe(1);

      const cleared = await dashboard.saveGradeByCourse(fx.schoolUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.reading.id,
        gradeTypeId: term(),
        maxGrade: 20,
        entries: [
          { registrationId: fx.reg.amal, grade: null },
          { registrationId: fx.reg.basel, grade: 14 },
        ],
      });
      expect(cleared.hierarchy.conflictWarnings).toEqual([]);
      const after = await director.getEntry(fx.directorUser, {
        gradeId: parentSheet,
      });
      expect(after.conflictWarnings).toEqual([]);
      expect(
        after.students.find((s) => s.registrationId === fx.reg.amal)?.score,
      ).toBe(50);
    });

    it('notifies supervisors exactly once per successful draft save and never for rejected saves', async () => {
      const supervisorPerson = await person(fx.schoolId, 'Supervisor');
      const supervisor = await prisma.teacher.create({
        data: { personId: supervisorPerson.id },
      });
      await prisma.teacherSupervisor.create({
        data: {
          teacherId: supervisor.id,
          classId: fx.classId,
          yearId: fx.yearId,
        },
      });

      await teacher.saveSheet(fx.teacherUser, {
        sectionId: fx.sectionId,
        courseId: fx.c.reading.id,
        gradeTypeId: term(),
        maxGrade: 20,
        entries: [{ registrationId: fx.reg.amal, score: 12 }],
      });
      expect(notifications).toEqual([{ personIds: [supervisorPerson.id] }]);

      await expectConflict(
        teacher.saveSheet(fx.teacherUser, {
          sectionId: fx.sectionId,
          courseId: fx.c.arabic.id,
          gradeTypeId: term(),
          maxGrade: 60,
          entries: [{ registrationId: fx.reg.amal, score: 40 }],
        }),
        'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST',
      );
      expect(notifications).toHaveLength(1);
    });
  });

  describe('Grade card (real service)', () => {
    async function seedMandatory() {
      const r = fx.reg.amal;
      const ids: Record<string, number> = {};
      const values: Array<[keyof Fx['c'], number, number]> = [
        ['reading', 12, 20],
        ['grammar', 17, 20],
        ['text', 18, 20],
        ['lecture', 16, 20],
        ['grammaire', 20, 20],
        ['expression', 15, 20],
        ['math', 16, 30],
        ['life', 18, 20],
        ['religion', 13, 20],
        ['sports', 7, 10],
      ];
      for (const [key, score, max] of values) {
        ids[key] = await sheet(fx, {
          courseId: fx.c[key].id,
          maxGrade: max,
          scores: { [r]: score },
        });
      }
      return ids;
    }

    const card = (
      extra: { publishedOnly?: boolean; hideGrades?: boolean } = {},
    ) =>
      dashboard.getGradeCardForSchool(fx.schoolId, {
        registrationId: fx.reg.amal,
        ...extra,
      });

    it('returns 47/60, 51/60 and 152/200 = 15.20/20 with components visible', async () => {
      await seedMandatory();
      const result = await card();
      const t = fx.types.term.id;

      expect(result.cells[`${fx.c.arabic.id}-${t}`]).toMatchObject({
        score: 47,
        maxGrade: 60,
      });
      expect(result.cells[`${fx.c.french.id}-${t}`]).toMatchObject({
        score: 51,
        maxGrade: 60,
      });
      expect(result.coefficientsTotal).toBe(200);
      const term = result.gradeTypes.find((row) => row.gradeTypeId === t)!;
      expect(term.marksSum).toBe(152);
      expect(term.scaledAverage).toBe(15.2);
      expect(term.displayAverage).toBe('15.20');

      for (const key of [
        'reading',
        'grammar',
        'text',
        'lecture',
        'grammaire',
        'expression',
      ] as const) {
        const row = result.courses.find(
          (course) => course.courseId === fx.c[key].id,
        )!;
        expect(row).toBeDefined();
        expect(row.parentClassCourseId).not.toBeNull();
        expect(result.cells[`${fx.c[key].id}-${t}`]).toBeDefined();
      }
      const topLevel = result.courses.filter(
        (row) => row.parentClassCourseId == null,
      );
      expect(topLevel.reduce((s, row) => s + (row.marksSum ?? 0), 0)).toBe(152);
      expect(topLevel.reduce((s, row) => s + row.coefficient, 0)).toBe(200);
      expect(result.conflictWarnings).toEqual([]);
      expect(
        result.courses.every((row) => !row.componentAllocationIncomplete),
      ).toBe(true);
      // Calculated subtotals are flagged; components and standalones are not.
      expect(result.cells[`${fx.c.arabic.id}-${t}`]?.calculated).toBe(true);
      expect(result.cells[`${fx.c.french.id}-${t}`]?.calculated).toBe(true);
      expect(
        result.cells[`${fx.c.reading.id}-${t}`]?.calculated,
      ).toBeUndefined();
      expect(result.cells[`${fx.c.math.id}-${t}`]?.calculated).toBeUndefined();
      // Other (standalone) subjects: 16 + 18 + 13 + 7 = 54 of 80.
      const standalone = topLevel.filter(
        (row) => ![fx.c.arabic.id, fx.c.french.id].includes(row.courseId),
      );
      expect(
        standalone.reduce((sum, row) => sum + (row.marksSum ?? 0), 0),
      ).toBe(54);
      expect(standalone.reduce((sum, row) => sum + row.coefficient, 0)).toBe(
        80,
      );
      // Result with the configured minimum of 10: 15.20 >= 10.
      expect(term.passed).toBe(true);
      expect(result.courses.every((row) => !row.componentsIncomplete)).toBe(
        true,
      );
    });

    it('withholds a parent whose component allocation is incomplete, without scaling marks', async () => {
      await seedMandatory();
      // Arabic 70 with components 20+20+20 = 60 allocated (10 remaining).
      await prisma.classCourse.update({
        where: { id: fx.k.arabic.id },
        data: { coefficient: 70 },
      });
      const result = await card();
      const t = fx.types.term.id;
      const arabic = result.courses.find(
        (row) => row.courseId === fx.c.arabic.id,
      )!;
      const french = result.courses.find(
        (row) => row.courseId === fx.c.french.id,
      )!;

      expect(arabic.componentAllocationIncomplete).toBe(true);
      expect(arabic.componentsIncomplete).toBe(true);
      expect(arabic.marksSum).toBeNull();
      // Neither 47/60 (a completed-looking total) nor 47 scaled to 70.
      expect(result.cells[`${fx.c.arabic.id}-${t}`]).toBeUndefined();
      const term = result.gradeTypes.find((row) => row.gradeTypeId === t)!;
      expect(term.marksSum).toBeNull();
      expect(term.scaledAverage).toBeNull();
      // Components and the fully allocated parent are unaffected.
      expect(result.cells[`${fx.c.reading.id}-${t}`]?.score).toBe(12);
      expect(french.componentAllocationIncomplete).toBe(false);
      expect(result.cells[`${fx.c.french.id}-${t}`]?.score).toBe(51);

      const list = await courses.getClassCourse(fx.schoolUser, fx.k.arabic.id);
      expect(list).toMatchObject({
        childCoefficientTotal: 60,
        remainingCoefficient: 10,
      });
    });

    it('accepts a direct parent grade while its component allocation is still incomplete', async () => {
      await prisma.classCourse.update({
        where: { id: fx.k.arabic.id },
        data: { coefficient: 70 },
      });
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 70,
        scores: { [fx.reg.amal]: 50 },
      });
      const result = await card();
      expect(result.cells[`${fx.c.arabic.id}-${fx.types.term.id}`]?.score).toBe(
        50,
      );
      expect(
        result.courses.find((row) => row.courseId === fx.c.arabic.id)
          ?.componentsIncomplete,
      ).toBe(false);
    });

    it('keeps direct-parent priority for historical conflicts without adding components', async () => {
      await seedMandatory();
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 50 },
      });
      const result = await card();
      const t = fx.types.term.id;
      expect(result.cells[`${fx.c.arabic.id}-${t}`]?.score).toBe(50);
      expect(
        result.gradeTypes.find((row) => row.gradeTypeId === t)?.marksSum,
      ).toBe(155);
      expect(result.conflictWarnings).toHaveLength(1);
    });

    it('derives Result from the grade form minimum for different thresholds', async () => {
      await seedMandatory();
      const t = fx.types.term.id;
      const passedWith = async (minimum: number) => {
        await prisma.gradeForm.update({
          where: { id: fx.form.id },
          data: { minimum },
        });
        return (await card()).gradeTypes.find((row) => row.gradeTypeId === t)
          ?.passed;
      };
      expect(await passedWith(10)).toBe(true);
      expect(await passedWith(15)).toBe(true); // 15.20 >= 15
      expect(await passedWith(16)).toBe(false); // 15.20 < 16
      // Incomplete average: no Result is produced (null -> "Incomplete").
      await prisma.grade.delete({
        where: {
          id: (
            await prisma.grade.findFirstOrThrow({
              where: { courseId: fx.c.text.id },
            })
          ).id,
        },
      });
      expect(await passedWith(10)).toBeNull();
    });

    it('accepts a direct parent grade alone without a warning', async () => {
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 50 },
      });
      const result = await card();
      expect(result.cells[`${fx.c.arabic.id}-${fx.types.term.id}`]?.score).toBe(
        50,
      );
      expect(result.conflictWarnings).toEqual([]);
      // A directly entered parent grade is not labelled as a calculated sum.
      expect(
        result.cells[`${fx.c.arabic.id}-${fx.types.term.id}`]?.calculated,
      ).toBeUndefined();
    });

    it('withholds incomplete parent totals and keeps saved zero valid', async () => {
      const ids = await seedMandatory();
      await prisma.gradeDetail.updateMany({
        where: { gradeId: ids.grammar },
        data: { grade: 0 },
      });
      await prisma.grade.delete({ where: { id: ids.lecture } });
      const result = await card();
      const t = fx.types.term.id;

      expect(result.cells[`${fx.c.arabic.id}-${t}`]?.score).toBe(30);
      expect(result.cells[`${fx.c.french.id}-${t}`]).toBeUndefined();
      const french = result.courses.find(
        (row) => row.courseId === fx.c.french.id,
      )!;
      expect(french.componentsIncomplete).toBe(true);
      expect(french.marksSum).toBeNull();
      // 35 would be the buggy "missing == 0" partial total (20 + 15).
      expect(
        result.gradeTypes.find((row) => row.gradeTypeId === t)?.marksSum,
      ).toBeNull();
    });

    it('keeps standalone behaviour and existing expressions; abstract types without an expression keep saved scores', async () => {
      const pct = await prisma.gradeFormDetail.create({
        data: {
          gradeFormId: fx.form.id,
          gradeTypeId: fx.types.calc.id,
          position: 4,
        },
      });
      for (const source of [fx.types.quiz.id, fx.types.exam.id]) {
        await prisma.gradeFormDetail.create({
          data: { gradeFormId: fx.form.id, gradeTypeId: source, position: 2 },
        });
        await prisma.gradeFormPercentage.create({
          data: {
            gradeFormatDetailId: pct.id,
            sourceGradeTypeId: source,
            percentage: 50,
          },
        });
      }
      await prisma.gradeFormDetail.create({
        data: {
          gradeFormId: fx.form.id,
          gradeTypeId: fx.types.direct.id,
          position: 5,
        },
      });
      const r = fx.reg.amal;
      await sheet(fx, {
        courseId: fx.c.math.id,
        gradeTypeId: fx.types.quiz.id,
        maxGrade: 30,
        scores: { [r]: 10 },
      });
      await sheet(fx, {
        courseId: fx.c.math.id,
        gradeTypeId: fx.types.exam.id,
        maxGrade: 30,
        scores: { [r]: 20 },
      });
      await sheet(fx, {
        courseId: fx.c.math.id,
        gradeTypeId: fx.types.direct.id,
        maxGrade: 30,
        scores: { [r]: 21 },
      });
      for (const key of ['reading', 'grammar', 'text'] as const) {
        await sheet(fx, {
          courseId: fx.c[key].id,
          gradeTypeId: fx.types.quiz.id,
          scores: { [r]: 10 },
        });
      }
      // Exam is missing for Text: the parent Exam and the parent expression are incomplete.
      for (const key of ['reading', 'grammar'] as const) {
        await sheet(fx, {
          courseId: fx.c[key].id,
          gradeTypeId: fx.types.exam.id,
          scores: { [r]: 20 },
        });
      }

      const result = await card();
      expect(result.cells[`${fx.c.math.id}-${fx.types.calc.id}`]?.score).toBe(
        15,
      );
      expect(result.cells[`${fx.c.math.id}-${fx.types.direct.id}`]?.score).toBe(
        21,
      );
      expect(result.cells[`${fx.c.arabic.id}-${fx.types.quiz.id}`]?.score).toBe(
        30,
      );
      expect(
        result.cells[`${fx.c.arabic.id}-${fx.types.exam.id}`],
      ).toBeUndefined();
      expect(
        result.cells[`${fx.c.arabic.id}-${fx.types.calc.id}`],
      ).toBeUndefined();
      expect(
        result.cells[`${fx.c.reading.id}-${fx.types.calc.id}`]?.score,
      ).toBe(15);
    });

    it('applies publication filtering and school visibility for parents, without warnings', async () => {
      const ids = await seedMandatory();
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.amal]: 50 },
      });
      await prisma.grade.update({
        where: { id: ids.lecture },
        data: { publishDate: null },
      });
      const parentUser = {
        id: fx.parentPersonId,
        username: 'parent',
        role: 'parent',
        parentId: fx.parentId,
        sessionId: 'p',
      } as AuthenticatedParent;
      const t = fx.types.term.id;

      const internal = await card();
      expect(internal.cells[`${fx.c.french.id}-${t}`]?.score).toBe(51);
      expect(internal.conflictWarnings.length).toBeGreaterThan(0);

      const visible = await parentService.getGradeCard(parentUser, {
        registrationId: fx.reg.amal,
      });
      expect(visible.gradesAvailable).toBe(true);
      expect(visible.conflictWarnings).toEqual([]);
      expect(visible.cells[`${fx.c.lecture.id}-${t}`]).toBeUndefined();
      expect(visible.cells[`${fx.c.french.id}-${t}`]).toBeUndefined();
      expect(visible.cells[`${fx.c.arabic.id}-${t}`]?.score).toBe(50);
      expect(
        visible.gradeTypes.find((row) => row.gradeTypeId === t)?.marksSum,
      ).toBeNull();

      await prisma.school.update({
        where: { id: fx.schoolId },
        data: { gradesVisibleToParentsAndStudents: false },
      });
      const hidden = await parentService.getGradeCard(parentUser, {
        registrationId: fx.reg.amal,
      });
      expect(hidden.gradesAvailable).toBe(false);
      expect(hidden.cells).toEqual({});
      expect(hidden.coefficientsTotal).toBe(0);
      expect(hidden.conflictWarnings).toEqual([]);
      expect(hidden.courses.every((row) => row.marksSum == null)).toBe(true);
      expect(
        hidden.gradeTypes.every(
          (row) => row.marksSum == null && row.scaledAverage == null,
        ),
      ).toBe(true);

      // Internal views stay available regardless of the parent setting.
      expect((await card()).cells[`${fx.c.arabic.id}-${t}`]?.score).toBe(50);
    });
  });

  describe('Class grade report', () => {
    const fullMarks: Array<[string, number]> = [
      ['reading', 12],
      ['grammar', 17],
      ['text', 18],
      ['lecture', 16],
      ['grammaire', 20],
      ['expression', 15],
      ['math', 16],
      ['life', 18],
      ['religion', 13],
      ['sports', 7],
    ];
    const maxOf = (key: string) =>
      key === 'math' ? 30 : key === 'sports' ? 10 : 20;

    /** One sheet per course for the term, with per-student scores. */
    async function seedClass(
      scoresByStudent: Record<number, Record<string, number | null>>,
    ) {
      for (const [key] of fullMarks) {
        const scores: Record<number, number | null> = {};
        for (const [registrationId, marks] of Object.entries(scoresByStudent)) {
          if (key in marks) scores[Number(registrationId)] = marks[key];
        }
        if (Object.keys(scores).length > 0) {
          await sheet(fx, {
            courseId: fx.c[key as keyof Fx['c']].id,
            maxGrade: maxOf(key),
            scores,
          });
        }
      }
    }

    const report = (extra: { gradeTypeId?: number; sectionId?: number } = {}) =>
      dashboard.getClassGradeReport(fx.schoolUser, {
        classId: fx.classId,
        sectionId: extra.sectionId ?? fx.sectionId,
        yearId: fx.yearId,
        ...(extra.gradeTypeId ? { gradeTypeId: extra.gradeTypeId } : {}),
      });

    it('matches the individual grade card for every student and ranks complete results', async () => {
      const full = Object.fromEntries(fullMarks);
      const zeros = Object.fromEntries(fullMarks.map(([k]) => [k, 0]));
      await seedClass({
        [fx.reg.amal]: full, // 152/200 = 15.20 -> passed
        [fx.reg.fadi]: full, // tie with Amal
        [fx.reg.basel]: {
          ...full,
          math: 0,
          life: 2,
          religion: 2,
          sports: 0,
          reading: 1,
          grammar: 1,
          text: 1,
          lecture: 1,
          grammaire: 1,
          expression: 1,
        },
        [fx.reg.carla]: { ...full, text: null }, // missing component -> incomplete
        [fx.reg.dina]: zeros, // saved zeros are grades -> failed, not incomplete
      });
      // Elie: direct parent grades only plus standalones.
      await sheet(fx, {
        courseId: fx.c.arabic.id,
        maxGrade: 60,
        scores: { [fx.reg.elie]: 50 },
      });
      await sheet(fx, {
        courseId: fx.c.french.id,
        maxGrade: 60,
        scores: { [fx.reg.elie]: 51 },
      });
      for (const key of ['math', 'life', 'religion', 'sports'] as const) {
        await sheet(fx, {
          courseId: fx.c[key].id,
          maxGrade: maxOf(key),
          scores: { [fx.reg.elie]: full[key] },
        });
      }

      const spy = jest.spyOn(prisma.gradeDetail, 'findMany');
      const result = await report();
      expect(spy).toHaveBeenCalledTimes(1); // one batched query, no per-student fetch
      spy.mockRestore();

      const t = fx.types.term.id;
      expect(result.selected).toMatchObject({
        gradeTypeId: t,
        periodGradeTypeId: t,
      });
      expect(result.coefficientsTotal).toBe(200);
      expect(result.students).toHaveLength(6);

      for (const student of result.students) {
        const card = await dashboard.getGradeCard(fx.schoolUser, {
          registrationId: student.registrationId,
        });
        const type = card.gradeTypes.find((row) => row.gradeTypeId === t)!;
        expect(student.marksSum).toBe(type.marksSum);
        expect(student.scaledAverage).toBe(type.scaledAverage);
        expect(student.displayAverage).toBe(type.displayAverage);
        for (const course of card.courses) {
          expect(student.cells[String(course.courseId)].score).toBe(
            card.cells[`${course.courseId}-${t}`]?.score ?? null,
          );
        }
      }

      const by = (id: number) =>
        result.students.find((s) => s.registrationId === id)!;
      expect(by(fx.reg.amal)).toMatchObject({
        marksSum: 152,
        scaledAverage: 15.2,
        result: 'passed',
        rank: 2,
      });
      expect(by(fx.reg.amal).cells[String(fx.c.arabic.id)]).toMatchObject({
        score: 47,
        calculated: true,
      });
      expect(by(fx.reg.amal).cells[String(fx.c.french.id)]).toMatchObject({
        score: 51,
        calculated: true,
      });
      expect(by(fx.reg.fadi)).toMatchObject({ result: 'passed', rank: 2 }); // equal average, equal rank
      expect(by(fx.reg.elie)).toMatchObject({
        marksSum: 155,
        result: 'passed',
        rank: 1,
      });
      expect(by(fx.reg.elie).cells[String(fx.c.arabic.id)]).toMatchObject({
        score: 50,
        calculated: false,
      });
      expect(by(fx.reg.basel).result).toBe('failed');
      expect(by(fx.reg.dina)).toMatchObject({
        marksSum: 0,
        scaledAverage: 0,
        result: 'failed',
        rank: 4, // dense: after Elie 1, Amal & Fadi 2, Basel 3
      });
      expect(by(fx.reg.dina).cells[String(fx.c.reading.id)].score).toBe(0);
      expect(by(fx.reg.carla)).toMatchObject({
        result: 'incomplete',
        rank: null,
        scaledAverage: null,
      });
      expect(by(fx.reg.carla).cells[String(fx.c.arabic.id)]).toMatchObject({
        score: null,
        incomplete: true,
      });
      expect(by(fx.reg.basel).rank).toBe(3);
      expect(result.summary).toEqual({
        totalStudents: 6,
        passed: 3,
        failed: 2,
        incomplete: 1,
        passRate: 60,
      });
      // Components are listed and parents flagged; no hierarchy is invented.
      const arabic = result.courses.find((c) => c.courseId === fx.c.arabic.id)!;
      expect(arabic.isParent).toBe(true);
      expect(
        result.courses.filter(
          (c) => c.parentClassCourseId === arabic.classCourseId,
        ),
      ).toHaveLength(3);
    });

    it('builds term tabs and per-term assessment choices from the grade form', async () => {
      const calc = await prisma.gradeFormDetail.create({
        data: {
          gradeFormId: fx.form.id,
          gradeTypeId: fx.types.calc.id,
          position: 5,
        },
      });
      for (const source of [fx.types.quiz.id, fx.types.exam.id]) {
        await prisma.gradeFormDetail.create({
          data: { gradeFormId: fx.form.id, gradeTypeId: source, position: 3 },
        });
        await prisma.gradeFormPercentage.create({
          data: {
            gradeFormatDetailId: calc.id,
            sourceGradeTypeId: source,
            percentage: 50,
          },
        });
      }
      const result = await report();
      expect(result.periods.map((p) => p.gradeTypeId)).toEqual([
        fx.types.term.id,
        fx.types.calc.id,
      ]);
      expect(result.periods[1].isCalculated).toBe(true);
      expect(result.periods[1].assessments.map((a) => a.gradeTypeId)).toEqual([
        fx.types.calc.id,
        fx.types.quiz.id,
        fx.types.exam.id,
      ]);
      const quiz = await report({ gradeTypeId: fx.types.quiz.id });
      expect(quiz.selected).toMatchObject({
        gradeTypeId: fx.types.quiz.id,
        periodGradeTypeId: fx.types.calc.id,
      });
      // A hidden or foreign assessment cannot be requested.
      await expect(report({ gradeTypeId: fx.types.direct.id })).rejects.toThrow(
        'not a visible column',
      );
    });

    it('returns an empty report for a section without students and isolates schools', async () => {
      const titleRow = await prisma.sectionTitle.create({
        data: { schoolId: fx.schoolId, title: 'B' },
      });
      const emptySection = await prisma.section.create({
        data: {
          schoolId: fx.schoolId,
          classId: fx.classId,
          sectionTitleId: titleRow.id,
          yearId: fx.yearId,
        },
      });
      const empty = await report({ sectionId: emptySection.id });
      expect(empty.students).toEqual([]);
      expect(empty.courses.length).toBeGreaterThan(0);
      expect(empty.summary).toEqual({
        totalStudents: 0,
        passed: 0,
        failed: 0,
        incomplete: 0,
        passRate: null,
      });

      await expect(
        dashboard.getClassGradeReport(
          { ...fx.schoolUser, schoolId: fx.otherSchoolId },
          { classId: fx.classId, sectionId: fx.sectionId },
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        dashboard.getClassGradeReport(fx.schoolUser, {
          classId: fx.classId + 999,
          sectionId: fx.sectionId,
        }),
      ).rejects.toThrow('does not belong to the selected class');
      // Read-only: no grade rows were created or changed by reporting.
      expect(await prisma.grade.count()).toBe(0);
    });
  });

  describe('ClassCourse management rules', () => {
    const update = (id: number, dto: Record<string, unknown>) =>
      courses.updateClassCourse(fx.schoolUser, id, dto);

    it('rejects self-parenting, nesting and promoting a component to parent', async () => {
      await expect(
        update(fx.k.math.id, { parentClassCourseId: fx.k.math.id }),
      ).rejects.toThrow('cannot be its own parent');
      await expect(
        update(fx.k.math.id, { parentClassCourseId: fx.k.reading.id }),
      ).rejects.toThrow('cannot be selected as a parent');
      await expect(
        update(fx.k.arabic.id, { parentClassCourseId: fx.k.french.id }),
      ).rejects.toThrow('cannot become a component');
    });

    it('rejects over-allocation and parent reduction below allocations, but excludes the edited component', async () => {
      await expect(
        update(fx.k.math.id, { parentClassCourseId: fx.k.arabic.id }),
      ).rejects.toThrow('cannot exceed the parent coefficient');
      await expect(update(fx.k.arabic.id, { coefficient: 50 })).rejects.toThrow(
        'cannot be lower than the coefficients already allocated',
      );
      // Editing an existing component re-uses its own allocation.
      await expect(
        update(fx.k.reading.id, { coefficient: 20 }),
      ).resolves.toMatchObject({ parentClassCourseId: fx.k.arabic.id });
      await expect(
        update(fx.k.arabic.id, { coefficient: 70 }),
      ).resolves.toMatchObject({
        remainingCoefficient: 10,
        childCoefficientTotal: 60,
      });
    });

    it('rejects a parent from another class/year and deleting a parent that has components', async () => {
      const otherClass = await prisma.class.create({
        data: {
          className: 'Grade 6',
          stageId: (await prisma.stage.findFirstOrThrow()).id,
          classLevel: 6,
        },
      });
      const foreign = await prisma.classCourse.create({
        data: {
          classId: otherClass.id,
          yearId: fx.yearId,
          courseId: fx.c.math.id,
          coefficient: 60,
        },
      });
      await expect(
        update(fx.k.sports.id, { parentClassCourseId: foreign.id }),
      ).rejects.toThrow('same school, class, and academic year');
      await expect(
        courses.deleteClassCourse(fx.schoolUser, fx.k.arabic.id),
      ).rejects.toThrow('still has component courses');
      expect(
        await prisma.classCourse.count({ where: { id: fx.k.arabic.id } }),
      ).toBe(1);
    });

    it('detaches a component without touching stored grades', async () => {
      await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [fx.reg.amal]: 12 },
      });
      await expect(
        update(fx.k.reading.id, { parentClassCourseId: null }),
      ).resolves.toMatchObject({ parentClassCourseId: null });
      expect(await prisma.gradeDetail.count({ where: { grade: 12 } })).toBe(1);
    });
  });

  describe('Parent deactivation', () => {
    it('rejects deactivating a parent with active components and changes nothing', async () => {
      await sheet(fx, {
        courseId: fx.c.reading.id,
        scores: { [fx.reg.amal]: 12 },
      });
      await expect(
        courses.updateClassCourse(fx.schoolUser, fx.k.arabic.id, {
          status: false,
        }),
      ).rejects.toThrow('has active component courses');
      const arabic = await prisma.classCourse.findUniqueOrThrow({
        where: { id: fx.k.arabic.id },
      });
      expect(arabic.status).toBe(true);
      expect(
        await prisma.classCourse.count({
          where: { parentClassCourseId: fx.k.arabic.id },
        }),
      ).toBe(3);
      expect(await prisma.gradeDetail.count({ where: { grade: 12 } })).toBe(1);
    });

    it('allows deactivating a parent once its components are inactive, and other edits on active parents', async () => {
      await expect(
        courses.updateClassCourse(fx.schoolUser, fx.k.arabic.id, {
          position: 9,
        }),
      ).resolves.toMatchObject({ status: true });
      for (const key of ['reading', 'grammar', 'text'] as const) {
        await courses.updateClassCourse(fx.schoolUser, fx.k[key].id, {
          status: false,
        });
      }
      await expect(
        courses.updateClassCourse(fx.schoolUser, fx.k.arabic.id, {
          status: false,
        }),
      ).resolves.toMatchObject({ status: false });
    });
  });

  describe('Cross-role concurrency', () => {
    it('lets only one of a concurrent Director parent write and Teacher component write succeed', async () => {
      for (let round = 0; round < 5; round += 1) {
        await prisma.gradeDetail.deleteMany();
        await prisma.grade.deleteMany();
        const results = await Promise.allSettled([
          director.save(fx.directorUser, {
            sectionId: fx.sectionId,
            courseId: fx.c.arabic.id,
            gradeTypeId: fx.types.term.id,
            maxGrade: 60,
            entries: [{ registrationId: fx.reg.amal, score: 47 }],
          }),
          teacher.saveSheet(fx.teacherUser, {
            sectionId: fx.sectionId,
            courseId: fx.c.reading.id,
            gradeTypeId: fx.types.term.id,
            maxGrade: 20,
            entries: [{ registrationId: fx.reg.amal, score: 12 }],
          }),
        ]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const rejected = results.find(
          (r) => r.status === 'rejected',
        ) as PromiseRejectedResult;
        expect(rejected.reason).toBeInstanceOf(GradeHierarchyConflictException);

        const scoredCourses = await prisma.gradeDetail.findMany({
          where: { registrationId: fx.reg.amal, grade: { not: null } },
          select: { gradeSheet: { select: { courseId: true } } },
        });
        expect(scoredCourses).toHaveLength(1);
      }
    });

    it('never lets a parent coefficient reduction and a component allocation overflow together', async () => {
      const results = await Promise.allSettled([
        courses.updateClassCourse(fx.schoolUser, fx.k.arabic.id, {
          coefficient: 60,
        }),
        courses.updateClassCourse(fx.schoolUser, fx.k.sports.id, {
          parentClassCourseId: fx.k.arabic.id,
        }),
      ]);
      // Arabic is already fully allocated (60/60): the move must fail.
      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('rejected');

      await prisma.classCourse.update({
        where: { id: fx.k.arabic.id },
        data: { coefficient: 70 },
      });
      const race = await Promise.allSettled([
        courses.updateClassCourse(fx.schoolUser, fx.k.arabic.id, {
          coefficient: 60,
        }),
        courses.updateClassCourse(fx.schoolUser, fx.k.sports.id, {
          parentClassCourseId: fx.k.arabic.id,
        }),
      ]);
      expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const parent = await prisma.classCourse.findUniqueOrThrow({
        where: { id: fx.k.arabic.id },
      });
      const allocated = await prisma.classCourse.aggregate({
        where: { parentClassCourseId: fx.k.arabic.id },
        _sum: { coefficient: true },
      });
      expect(Number(allocated._sum.coefficient)).toBeLessThanOrEqual(
        Number(parent.coefficient),
      );
    });
  });
});
