import { BadRequestException } from '@nestjs/common';
import {
  AuthenticatedDirector,
  AuthenticatedSchool,
  AuthenticatedTeacher,
} from '../../auth/interfaces/jwt-payload.interface';
import { DashboardGradesService } from '../dashboard/dashboard-grades.service';
import { DirectorGradesService } from '../director/director-grades.service';
import { TeacherGradesService } from '../teacher/teacher-grades.service';
import {
  assertNoGradeHierarchyConflicts,
  GradeHierarchyConflictCode,
  GradeHierarchyConflictException,
  GradeHierarchyInfo,
} from './grade-hierarchy';

/** Asserts the specific hierarchy rule fired, not just any 400. */
async function expectHierarchyConflict(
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
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as GradeHierarchyConflictException).code).toBe(code);
}
import { GradeHierarchyStore } from './testing/grade-hierarchy-store';

/**
 * Shared conflict prevention across the three grade-writing roles.
 *
 * Direct parent and component grades are mutually exclusive for the same
 * registration, academic year, class-course hierarchy and assessment type.
 */

const SCHOOL = 4;
const YEAR = 12;
const CLASS = 57;
const SECTION = 189;
const REGISTRATION = 2343;
const REGISTRATION_2 = 2344;

const ARABIC = 1;
const READING = 11;
const GRAMMAR = 12;
const TEXT = 13;
const MATH = 2;
const TERM_ONE = 70;

const ARABIC_CC = 100;
const READING_CC = 101;
const GRAMMAR_CC = 102;
const TEXT_CC = 103;

const schoolUser: AuthenticatedSchool = {
  id: 1,
  username: 'school',
  role: 'school',
  schoolId: SCHOOL,
  sessionId: 's',
};

const teacherUser: AuthenticatedTeacher = {
  id: 1992,
  username: 'teacher',
  role: 'teacher',
  teacherId: 31,
  schoolId: SCHOOL,
  sessionId: 't',
};

const directorUser = {
  id: 7,
  username: 'director',
  role: 'director',
  directorId: 3,
  personId: 41,
  schoolId: SCHOOL,
  sessionId: 'd',
} as AuthenticatedDirector;

function setup() {
  const store = new GradeHierarchyStore({
    schoolId: SCHOOL,
    yearId: YEAR,
    classId: CLASS,
    sectionId: SECTION,
    registrationId: REGISTRATION,
  });
  store.addCourse(ARABIC, 'Arabic');
  store.addCourse(READING, 'Reading');
  store.addCourse(GRAMMAR, 'Grammar and Dictation');
  store.addCourse(TEXT, 'Text and Expression');
  store.addCourse(MATH, 'Mathematics');
  store.addClassCourse({ id: ARABIC_CC, courseId: ARABIC, coefficient: 60, position: 1 });
  store.addClassCourse({
    id: READING_CC,
    courseId: READING,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 2,
  });
  store.addClassCourse({
    id: GRAMMAR_CC,
    courseId: GRAMMAR,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 3,
  });
  store.addClassCourse({
    id: TEXT_CC,
    courseId: TEXT,
    coefficient: 20,
    parentClassCourseId: ARABIC_CC,
    position: 4,
  });
  store.addClassCourse({ id: 200, courseId: MATH, coefficient: 30, position: 5 });
  store.addGradeType(TERM_ONE, 'Term 1');
  store.setGradeForm({ average: 20, minimum: 10 });
  store.addFormDetail(TERM_ONE);

  store.registrations.push({
    id: REGISTRATION_2,
    schoolId: SCHOOL,
    sectionId: SECTION,
    studentId: 889,
    status: true,
  });
  store.students.push({
    id: 889,
    parentId: 77,
    person: { firstName: 'Second', middleName: '', lastName: 'Student' },
    registrations: [],
  });

  const dashboard = new DashboardGradesService(store.client as never);
  const teacherAccess = {
    ensureTeacherRole: jest.fn(),
    currentYearId: jest.fn().mockResolvedValue(YEAR),
    isSupervisorOfSection: jest.fn().mockResolvedValue(false),
    supervisorPersonIdsForSection: jest.fn().mockResolvedValue([]),
  };
  const teacher = new TeacherGradesService(
    store.client as never,
    teacherAccess as never,
    { sendToPersonIds: jest.fn() } as never,
  );
  const director = new DirectorGradesService(store.client as never, {
    ensureDirectorRole: jest.fn(),
  } as never);

  jest.spyOn(dashboard, 'getGradeByCourse').mockResolvedValue({} as never);
  jest.spyOn(director, 'getEntry').mockResolvedValue({} as never);
  jest.spyOn(teacher, 'getEntry').mockResolvedValue({} as never);
  jest
    .spyOn(teacher as any, 'notifySupervisorsOfDraftGrades')
    .mockResolvedValue(undefined);

  const adminComponent = (
    grade: number | null | undefined,
    registrationId = REGISTRATION,
  ) =>
    dashboard.saveGradeByCourse(schoolUser, {
      sectionId: SECTION,
      courseId: READING,
      gradeTypeId: TERM_ONE,
      maxGrade: 20,
      entries: [{ registrationId, grade: grade ?? undefined }],
    });

  const adminParent = (grade: number | null | undefined) =>
    dashboard.saveGradeByCourse(schoolUser, {
      sectionId: SECTION,
      courseId: ARABIC,
      gradeTypeId: TERM_ONE,
      maxGrade: 60,
      entries: [{ registrationId: REGISTRATION, grade: grade ?? undefined }],
    });

  const adminBulkComponent = (
    entries: Array<{ registrationId: number; grade?: number }>,
  ) =>
    dashboard.saveGradeByCourse(schoolUser, {
      sectionId: SECTION,
      courseId: READING,
      gradeTypeId: TERM_ONE,
      maxGrade: 20,
      entries,
    });

  const teacherComponent = (grade: number) =>
    teacher.saveSheet(teacherUser, {
      sectionId: SECTION,
      courseId: READING,
      gradeTypeId: TERM_ONE,
      maxGrade: 20,
      entries: [{ registrationId: REGISTRATION, score: grade }],
    });

  const teacherParent = (grade: number) =>
    teacher.saveSheet(teacherUser, {
      sectionId: SECTION,
      courseId: ARABIC,
      gradeTypeId: TERM_ONE,
      maxGrade: 60,
      entries: [{ registrationId: REGISTRATION, score: grade }],
    });

  const directorComponent = (score: number) =>
    director.save(directorUser, {
      sectionId: SECTION,
      courseId: READING,
      gradeTypeId: TERM_ONE,
      maxGrade: 20,
      entries: [{ registrationId: REGISTRATION, score }],
    });

  const directorParent = (score: number) =>
    director.save(directorUser, {
      sectionId: SECTION,
      courseId: ARABIC,
      gradeTypeId: TERM_ONE,
      maxGrade: 60,
      entries: [{ registrationId: REGISTRATION, score }],
    });

  return {
    store,
    dashboard,
    teacher,
    director,
    adminComponent,
    adminParent,
    adminBulkComponent,
    teacherComponent,
    teacherParent,
    directorComponent,
    directorParent,
  };
}

function seedParentGrade(store: GradeHierarchyStore, score = 50) {
  return store.seedSheet({
    courseId: ARABIC,
    gradeTypeId: TERM_ONE,
    maxGrade: 60,
    score,
    registrationId: REGISTRATION,
  });
}

function seedComponentGrade(store: GradeHierarchyStore, score = 12) {
  return store.seedSheet({
    courseId: READING,
    gradeTypeId: TERM_ONE,
    maxGrade: 20,
    score,
    registrationId: REGISTRATION,
  });
}

function detailsFor(store: GradeHierarchyStore, sheetId: number) {
  return store.gradeDetails.filter((row) => row.gradeId === sheetId);
}

describe('Shared grade conflict prevention', () => {
  it('blocks a School Admin component save when a direct parent grade exists', async () => {
    const { store, adminComponent } = setup();
    const parentSheet = seedParentGrade(store);

    await expectHierarchyConflict(adminComponent(12), 'GRADE_HIERARCHY_PARENT_GRADE_EXISTS');
    expect(detailsFor(store, parentSheet)).toHaveLength(1);
  });

  it('blocks a School Admin direct parent save when component grades exist', async () => {
    const { store, adminParent } = setup();
    const componentSheet = seedComponentGrade(store);

    await expectHierarchyConflict(adminParent(50), 'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST');
    expect(detailsFor(store, componentSheet)).toHaveLength(1);
  });

  it('blocks a Teacher component save when a direct parent grade exists', async () => {
    const { store, teacherComponent } = setup();
    seedParentGrade(store);

    await expectHierarchyConflict(teacherComponent(12), 'GRADE_HIERARCHY_PARENT_GRADE_EXISTS');
  });

  it('blocks a Teacher direct parent save when component grades exist', async () => {
    const { store, teacherParent } = setup();
    seedComponentGrade(store);

    await expectHierarchyConflict(teacherParent(50), 'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST');
  });

  it('blocks a Director component save when a direct parent grade exists', async () => {
    const { store, directorComponent } = setup();
    seedParentGrade(store);

    await expectHierarchyConflict(directorComponent(12), 'GRADE_HIERARCHY_PARENT_GRADE_EXISTS');
  });

  it('blocks a Director direct parent save when component grades exist', async () => {
    const { store, directorParent } = setup();
    seedComponentGrade(store);

    await expectHierarchyConflict(directorParent(50), 'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST');
  });

  it('rejects a whole bulk save when any student would conflict and writes nothing', async () => {
    const { store, adminBulkComponent } = setup();
    seedParentGrade(store, 50);

    await expectHierarchyConflict(
      adminBulkComponent([
        { registrationId: REGISTRATION, grade: 12 },
        { registrationId: REGISTRATION_2, grade: 15 },
      ]),
      'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
    );

    expect(
      store.gradeDetails.some(
        (row) =>
          row.registrationId === REGISTRATION_2 &&
          row.gradeId !== undefined,
      ),
    ).toBe(false);
    expect(
      store.grades.some(
        (row) => row.courseId === READING && row.gradeTypeId === TERM_ONE,
      ),
    ).toBe(false);
  });

  it('allows clearing a component to resolve an existing conflict without deleting the parent', async () => {
    const { store, adminComponent } = setup();
    const parentSheet = seedParentGrade(store);
    const componentSheet = seedComponentGrade(store);

    await expect(adminComponent(null)).resolves.toBeDefined();
    expect(detailsFor(store, componentSheet)).toHaveLength(0);
    expect(detailsFor(store, parentSheet)).toHaveLength(1);
  });

  it('allows unchanged historical conflict scores, rejects changing them, and preserves both records', async () => {
    const { store, adminParent, adminComponent } = setup();
    const parentSheet = seedParentGrade(store, 50);
    const componentSheet = seedComponentGrade(store, 12);

    // Re-submitting the stored values does not block the sheet.
    await expect(adminParent(50)).resolves.toBeDefined();
    await expect(adminComponent(12)).resolves.toBeDefined();

    // Changing either side while the conflict remains is rejected.
    await expectHierarchyConflict(
      adminParent(55),
      'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
    );
    await expectHierarchyConflict(
      adminComponent(19),
      'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
    );

    expect(detailsFor(store, parentSheet)[0].grade.toString()).toBe('50');
    expect(detailsFor(store, componentSheet)[0].grade.toString()).toBe('12');
  });

  it('still allows legitimate corrections on the same side of the hierarchy', async () => {
    const { store, adminComponent, adminParent } = setup();
    const componentSheet = seedComponentGrade(store, 12);

    await expect(adminComponent(15)).resolves.toBeDefined();
    expect(detailsFor(store, componentSheet)[0].grade.toString()).toBe('15');

    store.grades = store.grades.filter((row) => row.id !== componentSheet);
    store.gradeDetails = store.gradeDetails.filter(
      (row) => row.gradeId !== componentSheet,
    );
    const parentSheet = seedParentGrade(store, 40);
    await expect(adminParent(45)).resolves.toBeDefined();
    expect(detailsFor(store, parentSheet)[0].grade.toString()).toBe('45');
  });

  it('does not block unrelated standalone course grades', async () => {
    const { store, dashboard } = setup();
    seedParentGrade(store);

    await expect(
      dashboard.saveGradeByCourse(schoolUser, {
        sectionId: SECTION,
        courseId: MATH,
        gradeTypeId: TERM_ONE,
        maxGrade: 30,
        entries: [{ registrationId: REGISTRATION, grade: 16 }],
      }),
    ).resolves.toBeDefined();
  });

  it('detects a parent/component conflict inside one pending batch', async () => {
    const info: GradeHierarchyInfo = {
      own: { id: ARABIC_CC, courseId: ARABIC, parentClassCourseId: null, status: true },
      parent: null,
      children: [
        { id: READING_CC, courseId: READING, parentClassCourseId: ARABIC_CC, status: true },
      ],
      conflictingCourseIds: [READING],
      lockClassCourseIds: [ARABIC_CC, READING_CC],
    };

    await expectHierarchyConflict(
      assertNoGradeHierarchyConflicts({} as never, info, {
        schoolId: SCHOOL,
        sectionId: SECTION,
        gradeTypeId: TERM_ONE,
        entries: [{ registrationId: REGISTRATION, score: 50 }],
        pendingWrites: [
          {
            courseId: READING,
            gradeTypeId: TERM_ONE,
            registrationId: REGISTRATION,
            score: 12,
          },
        ],
      }),
      'GRADE_HIERARCHY_PENDING_CONFLICT',
    );
  });
});
