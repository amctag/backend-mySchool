/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument --
   This suite intentionally drives the real Prisma client against a throwaway
   PostgreSQL instance; some helper values are plain JSON from Prisma. */
import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { DashboardCoursesService } from '../dashboard/dashboard-courses.service';
import { DashboardGradesService } from '../dashboard/dashboard-grades.service';

/**
 * Real-PostgreSQL concurrency coverage for the class-course hierarchy.
 *
 * These tests run only when TEST_DATABASE_URL points at an isolated local
 * database. They never touch the production connection in .env: the URL is
 * rejected up-front unless it targets localhost/127.0.0.1.
 *
 * Run with:
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55499/myschool_test?sslmode=disable \
 *     npx jest --runInBand src/modules/grades/grade-concurrency.integration.spec.ts
 */

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim();

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const FORBIDDEN_HOSTS = new Set(['82.29.180.63']);

function assertIsolatedTestDatabase(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid PostgreSQL URL');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `Refusing concurrency tests: TEST_DATABASE_URL must be a PostgreSQL URL (got ${parsed.protocol})`,
    );
  }
  if (FORBIDDEN_HOSTS.has(parsed.hostname)) {
    throw new Error(
      'Refusing concurrency tests: TEST_DATABASE_URL points at the production host',
    );
  }
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Refusing concurrency tests: TEST_DATABASE_URL host "${parsed.hostname}" is not local. Use an isolated Docker database.`,
    );
  }
  if (parsed.pathname.replace(/^\//, '') === 'amctag') {
    throw new Error(
      'Refusing concurrency tests: TEST_DATABASE_URL targets the production database name (amctag)',
    );
  }
}

if (TEST_DATABASE_URL) {
  assertIsolatedTestDatabase(TEST_DATABASE_URL);
}

const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;

const schoolUser: AuthenticatedSchool = {
  id: 1,
  username: 'concurrency-school',
  role: 'school',
  schoolId: 1,
  sessionId: 'concurrency-session',
};

type Fixture = {
  schoolId: number;
  yearId: number;
  classId: number;
  sectionId: number;
  registrationId: number;
  gradeTypeId: number;
  parentCourseId: number;
  parentClassCourseId: number;
  childCourseId: number;
  childClassCourseId: number;
  secondParentCourseId: number;
  secondParentClassCourseId: number;
};

describeIntegration('grade hierarchy concurrency (PostgreSQL)', () => {
  jest.setTimeout(120_000);

  let prisma: PrismaService;
  let courses: DashboardCoursesService;
  let grades: DashboardGradesService;

  beforeAll(async () => {
    prisma = new PrismaService({
      get: () => TEST_DATABASE_URL,
    } as unknown as ConfigService);
    await prisma.$connect();
    courses = new DashboardCoursesService(prisma);
    grades = new DashboardGradesService(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.onModuleDestroy();
    }
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  async function resetDatabase(): Promise<void> {
    const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `;
    const list = tables
      .map((table) => `"public"."${table.tablename}"`)
      .join(', ');
    if (list.length > 0) {
      await prisma.$executeRawUnsafe(
        `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
      );
    }
  }

  type ChildPlacement = 'parent' | 'second' | 'none';

  /**
   * Seeds one school, one class/section, one registration and this hierarchy:
   *   parent (coefficient 60)
   *     ├─ existing child A (coefficient 20)
   *     └─ existing child B (coefficient 20)   => 40 allocated, 20 free
   *   second parent (coefficient 60)
   *   movable child (coefficient 20, placement chosen per test)
   */
  async function seedFixture(
    childPlacement: ChildPlacement = 'second',
  ): Promise<Fixture> {
    const school = await prisma.school.create({
      data: {
        name: 'Concurrency School',
        email: 'concurrency@example.test',
        password: 'not-a-real-secret',
      },
    });

    // Person 1 is the hard-coded creator used by saveGradeByCourse.
    await prisma.person.create({
      data: {
        username: 'creator',
        password: 'not-a-real-secret',
        firstName: 'Card',
        middleName: '',
        lastName: 'Creator',
        schoolId: school.id,
      },
    });

    const year = await prisma.year.create({
      data: { schoolId: school.id, title: '2026', isCurrent: true },
    });
    const stage = await prisma.stage.create({
      data: { schoolId: school.id, title: 'Primary' },
    });
    const klass = await prisma.class.create({
      data: { className: 'Grade 5', stageId: stage.id, classLevel: 5 },
    });
    const sectionTitle = await prisma.sectionTitle.create({
      data: { schoolId: school.id, title: 'A' },
    });
    const section = await prisma.section.create({
      data: {
        schoolId: school.id,
        classId: klass.id,
        sectionTitleId: sectionTitle.id,
        yearId: year.id,
        status: 1,
      },
    });

    const createCourse = (title: string) =>
      prisma.course.create({
        data: { schoolId: school.id, title, status: true },
      });

    const parentCourse = await createCourse('Arabic');
    const childCourse = await createCourse('Reading');
    const existingChildA = await createCourse('Grammar');
    const existingChildB = await createCourse('Text');
    const secondParentCourse = await createCourse('Mathematics');

    const parentClassCourse = await prisma.classCourse.create({
      data: {
        classId: klass.id,
        courseId: parentCourse.id,
        yearId: year.id,
        coefficient: 60,
        position: 1,
      },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        courseId: existingChildA.id,
        yearId: year.id,
        coefficient: 20,
        parentClassCourseId: parentClassCourse.id,
        position: 2,
      },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        courseId: existingChildB.id,
        yearId: year.id,
        coefficient: 20,
        parentClassCourseId: parentClassCourse.id,
        position: 3,
      },
    });
    const secondParentClassCourse = await prisma.classCourse.create({
      data: {
        classId: klass.id,
        courseId: secondParentCourse.id,
        yearId: year.id,
        coefficient: 60,
        position: 5,
      },
    });
    const childClassCourse = await prisma.classCourse.create({
      data: {
        classId: klass.id,
        courseId: childCourse.id,
        yearId: year.id,
        coefficient: 20,
        parentClassCourseId:
          childPlacement === 'parent'
            ? parentClassCourse.id
            : childPlacement === 'second'
              ? secondParentClassCourse.id
              : null,
        position: 4,
      },
    });

    const studentPerson = await prisma.person.create({
      data: {
        username: 'student',
        password: 'not-a-real-secret',
        firstName: 'Pupil',
        middleName: '',
        lastName: 'One',
        schoolId: school.id,
      },
    });
    const student = await prisma.student.create({
      data: { personId: studentPerson.id },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: school.id,
        sectionId: section.id,
        studentId: student.id,
        personId: studentPerson.id,
        status: true,
      },
    });

    const gradeType = await prisma.gradeType.create({
      data: {
        schoolId: school.id,
        title: 'Term 1',
        type: 'term',
        status: true,
      },
    });

    return {
      schoolId: school.id,
      yearId: year.id,
      classId: klass.id,
      sectionId: section.id,
      registrationId: registration.id,
      gradeTypeId: gradeType.id,
      parentCourseId: parentCourse.id,
      parentClassCourseId: parentClassCourse.id,
      childCourseId: childCourse.id,
      childClassCourseId: childClassCourse.id,
      secondParentCourseId: secondParentCourse.id,
      secondParentClassCourseId: secondParentClassCourse.id,
    };
  }

  function isBadRequest(reason: unknown): boolean {
    return reason instanceof BadRequestException;
  }

  async function remainingCoefficient(parentClassCourseId: number) {
    const parent = await prisma.classCourse.findUniqueOrThrow({
      where: { id: parentClassCourseId },
      select: { coefficient: true },
    });
    const children = await prisma.classCourse.aggregate({
      where: { parentClassCourseId },
      _sum: { coefficient: true },
    });
    return Number(parent.coefficient) - Number(children._sum.coefficient ?? 0);
  }

  /** True when one registration holds grades for both a parent and a child. */
  async function hasParentChildGradeConflict(
    fixture: Fixture,
    parentCourseId: number,
    childCourseId: number,
  ): Promise<boolean> {
    const rows = await prisma.gradeDetail.findMany({
      where: {
        registrationId: fixture.registrationId,
        grade: { not: null },
        gradeSheet: {
          schoolId: fixture.schoolId,
          sectionId: fixture.sectionId,
          gradeTypeId: fixture.gradeTypeId,
          courseId: { in: [parentCourseId, childCourseId] },
        },
      },
      select: { gradeSheet: { select: { courseId: true } } },
    });
    const courseIds = new Set(rows.map((row) => row.gradeSheet.courseId));
    return courseIds.has(parentCourseId) && courseIds.has(childCourseId);
  }

  it('allows only one of two concurrent coefficient allocations that overflow the parent', async () => {
    const fixture = await seedFixture();

    const overflowA = await prisma.course.create({
      data: { schoolId: fixture.schoolId, title: 'Overflow A', status: true },
    });
    const overflowB = await prisma.course.create({
      data: { schoolId: fixture.schoolId, title: 'Overflow B', status: true },
    });

    const results = await Promise.allSettled([
      courses.createClassCourse(schoolUser, {
        classId: fixture.classId,
        courseId: overflowA.id,
        yearId: fixture.yearId,
        parentClassCourseId: fixture.parentClassCourseId,
        coefficient: 15,
      }),
      courses.createClassCourse(schoolUser, {
        classId: fixture.classId,
        courseId: overflowB.id,
        yearId: fixture.yearId,
        parentClassCourseId: fixture.parentClassCourseId,
        coefficient: 15,
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected.some((result) =>
        isBadRequest((result as PromiseRejectedResult).reason),
      ),
    ).toBe(true);

    // 60 parent - 40 existing children - 15 accepted = 5 remaining, never < 0.
    const remaining = await remainingCoefficient(fixture.parentClassCourseId);
    expect(remaining).toBeGreaterThanOrEqual(0);
    expect(remaining).toBe(5);
  });

  it('allows only one of a concurrent direct-parent and component grade write', async () => {
    const fixture = await seedFixture('parent');

    const results = await Promise.allSettled([
      grades.saveGradeByCourse(schoolUser, {
        sectionId: fixture.sectionId,
        courseId: fixture.parentCourseId,
        gradeTypeId: fixture.gradeTypeId,
        maxGrade: 20,
        entries: [{ registrationId: fixture.registrationId, grade: 18 }],
      }),
      grades.saveGradeByCourse(schoolUser, {
        sectionId: fixture.sectionId,
        courseId: fixture.childCourseId,
        gradeTypeId: fixture.gradeTypeId,
        maxGrade: 20,
        entries: [{ registrationId: fixture.registrationId, grade: 18 }],
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected.some((result) =>
        isBadRequest((result as PromiseRejectedResult).reason),
      ),
    ).toBe(true);

    expect(
      await hasParentChildGradeConflict(
        fixture,
        fixture.parentCourseId,
        fixture.childCourseId,
      ),
    ).toBe(false);
  });

  it('does not let a concurrent hierarchy move bypass the direct-parent/component guard', async () => {
    const fixture = await seedFixture();

    // The movable child starts under a different parent and already has a grade.
    await grades.saveGradeByCourse(schoolUser, {
      sectionId: fixture.sectionId,
      courseId: fixture.childCourseId,
      gradeTypeId: fixture.gradeTypeId,
      maxGrade: 20,
      entries: [{ registrationId: fixture.registrationId, grade: 15 }],
    });

    const results = await Promise.allSettled([
      grades.saveGradeByCourse(schoolUser, {
        sectionId: fixture.sectionId,
        courseId: fixture.parentCourseId,
        gradeTypeId: fixture.gradeTypeId,
        maxGrade: 20,
        entries: [{ registrationId: fixture.registrationId, grade: 18 }],
      }),
      courses.updateClassCourse(schoolUser, fixture.childClassCourseId, {
        parentClassCourseId: fixture.parentClassCourseId,
      }),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(
      rejected.some((result) =>
        isBadRequest((result as PromiseRejectedResult).reason),
      ),
    ).toBe(true);

    const moved = await prisma.classCourse.findUniqueOrThrow({
      where: { id: fixture.childClassCourseId },
      select: { parentClassCourseId: true },
    });

    // Invariant: the move must never leave a registration with both a direct
    // parent grade and a component grade inside the same hierarchy.
    if (moved.parentClassCourseId === fixture.parentClassCourseId) {
      expect(
        await hasParentChildGradeConflict(
          fixture,
          fixture.parentCourseId,
          fixture.childCourseId,
        ),
      ).toBe(false);
    }
  });

  it('rejects a hierarchy move when parent and component grades already exist (deterministic)', async () => {
    const fixture = await seedFixture('second');

    // Grade the movable component under its current parent.
    await grades.saveGradeByCourse(schoolUser, {
      sectionId: fixture.sectionId,
      courseId: fixture.childCourseId,
      gradeTypeId: fixture.gradeTypeId,
      maxGrade: 20,
      entries: [{ registrationId: fixture.registrationId, grade: 15 }],
    });
    // Grade the direct parent. Allowed because the two courses are unrelated.
    await grades.saveGradeByCourse(schoolUser, {
      sectionId: fixture.sectionId,
      courseId: fixture.parentCourseId,
      gradeTypeId: fixture.gradeTypeId,
      maxGrade: 20,
      entries: [{ registrationId: fixture.registrationId, grade: 18 }],
    });

    await expect(
      courses.updateClassCourse(schoolUser, fixture.childClassCourseId, {
        parentClassCourseId: fixture.parentClassCourseId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const moved = await prisma.classCourse.findUniqueOrThrow({
      where: { id: fixture.childClassCourseId },
      select: { parentClassCourseId: true },
    });
    expect(moved.parentClassCourseId).toBe(
      fixture.secondParentClassCourseId,
    );
  });
});
