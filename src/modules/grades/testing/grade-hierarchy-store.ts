/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await --
   This file is an untyped in-memory stand-in for PrismaService used by tests. */
import { Prisma } from '@prisma/client';

export type Row = Record<string, any>;
type Where = Record<string, any>;

export const dec = (value: number | null | undefined) =>
  value == null ? null : new Prisma.Decimal(value);

export function matches(row: Row, where: Where | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) return true;
    if (key === 'OR') {
      return (expected as Where[]).some((part) => matches(row, part));
    }
    if (key === 'AND') {
      return (expected as Where[]).every((part) => matches(row, part));
    }
    if (key === 'NOT') {
      return !matches(row, expected as Where);
    }
    if (expected !== null && typeof expected === 'object') {
      if ('in' in expected) return expected.in.includes(row[key]);
      if ('notIn' in expected) return !expected.notIn.includes(row[key]);
      if ('not' in expected) {
        return expected.not === null
          ? row[key] != null
          : row[key] !== expected.not;
      }
      if ('lte' in expected) {
        return (
          row[key] != null &&
          new Date(row[key]).getTime() <= new Date(expected.lte).getTime()
        );
      }
      if ('gte' in expected) {
        return (
          row[key] != null &&
          new Date(row[key]).getTime() >= new Date(expected.gte).getTime()
        );
      }
      if ('lt' in expected) {
        return (
          row[key] != null &&
          new Date(row[key]).getTime() < new Date(expected.lt).getTime()
        );
      }
      if ('gt' in expected) {
        return (
          row[key] != null &&
          new Date(row[key]).getTime() > new Date(expected.gt).getTime()
        );
      }
      if ('some' in expected) {
        const values = Array.isArray(row[key]) ? row[key] : [];
        return values.some((value: Row) => matches(value, expected.some));
      }
      if ('none' in expected) {
        const values = Array.isArray(row[key]) ? row[key] : [];
        return values.every((value: Row) => !matches(value, expected.none));
      }
      return matches(row[key] ?? {}, expected as Where);
    }
    return row[key] === expected;
  });
}

export type GradeHierarchyStoreOptions = {
  schoolId?: number;
  yearId?: number;
  classId?: number;
  sectionId?: number;
  registrationId?: number;
  studentId?: number;
  parentId?: number;
};

/**
 * Minimal in-memory Prisma implementation covering the grade card, grade save
 * and parent visibility paths. Courses are seeded by tests.
 */
export class GradeHierarchyStore {
  schoolId: number;
  yearId: number;
  classId: number;
  sectionId: number;
  registrationId: number;
  studentId: number;
  parentId: number;

  schools: Row[];
  sections: Row[];
  registrations: Row[];
  students: Row[];
  courses: Row[] = [];
  classCourses: Row[] = [];
  gradeTypes: Row[] = [];
  gradeForm: Row | null = null;
  formDetails: Array<{ gradeTypeId: number; sources?: Row[] }> = [];
  teaches: Row[] = [];
  persons: Row[] = [{ id: 1, firstName: 'Admin', lastName: 'User' }];
  grades: Row[] = [];
  gradeDetails: Row[] = [];
  private nextId = 10000;

  constructor(options: GradeHierarchyStoreOptions = {}) {
    this.schoolId = options.schoolId ?? 4;
    this.yearId = options.yearId ?? 12;
    this.classId = options.classId ?? 57;
    this.sectionId = options.sectionId ?? 189;
    this.registrationId = options.registrationId ?? 2343;
    this.studentId = options.studentId ?? 888;
    this.parentId = options.parentId ?? 77;

    this.schools = [
      {
        id: this.schoolId,
        name: 'School',
        gradesVisibleToParentsAndStudents: true,
        teachersCanPublishGrades: true,
      },
    ];
    this.sections = [
      {
        id: this.sectionId,
        schoolId: this.schoolId,
        classId: this.classId,
        yearId: this.yearId,
        status: 1,
      },
    ];
    this.students = [
      {
        id: this.studentId,
        parentId: this.parentId,
        person: { firstName: 'Same', middleName: '', lastName: 'Name' },
        registrations: [
          {
            id: this.registrationId,
            schoolId: this.schoolId,
            sectionId: this.sectionId,
            studentId: this.studentId,
            status: true,
            section: {
              id: this.sectionId,
              schoolId: this.schoolId,
              classId: this.classId,
              yearId: this.yearId,
              class: { id: this.classId, className: 'Class' },
              sectionTitle: { title: 'A' },
              school: { name: 'School' },
              year: { title: '2026-2027' },
            },
          },
        ],
      },
    ];
    this.registrations = [
      {
        id: this.registrationId,
        schoolId: this.schoolId,
        sectionId: this.sectionId,
        studentId: this.studentId,
        status: true,
      },
    ];
  }

  setVisibility(visible: boolean) {
    this.schools[0].gradesVisibleToParentsAndStudents = visible;
  }

  addCourse(id: number, title: string) {
    this.courses.push({ id, title, schoolId: this.schoolId, status: true });
  }

  addGradeType(
    id: number,
    title: string,
    options: { isAbstract?: boolean; isMain?: boolean } = {},
  ) {
    this.gradeTypes.push({
      id,
      title,
      schoolId: this.schoolId,
      status: true,
      isAbstract: options.isAbstract ?? false,
      isMain: options.isMain ?? false,
      position: id,
    });
  }

  addClassCourse(params: {
    id: number;
    courseId: number;
    coefficient: number;
    parentClassCourseId?: number | null;
    position?: number;
  }) {
    this.classCourses.push({
      id: params.id,
      classId: this.classId,
      yearId: this.yearId,
      courseId: params.courseId,
      coefficient: dec(params.coefficient),
      parentClassCourseId: params.parentClassCourseId ?? null,
      status: true,
      position: params.position ?? 0,
    });
  }

  setGradeForm(options: {
    average: number;
    minimum: number;
    direction?: string;
    tableFormat?: string;
    gradeFormatId?: number;
  }) {
    this.gradeForm = {
      id: 10,
      schoolId: this.schoolId,
      yearId: this.yearId,
      classId: this.classId,
      title: 'Form',
      direction: options.direction ?? 'rtl',
      tableFormat: options.tableFormat ?? 'grade_on_top',
      gradeFormatId: options.gradeFormatId ?? 1,
      average: options.average,
      minimum: options.minimum,
      status: true,
    };
  }

  addFormDetail(
    gradeTypeId: number,
    sources: Array<{ sourceGradeTypeId: number; percentage: number }> = [],
  ) {
    this.formDetails.push({
      gradeTypeId,
      sources: sources.map((source) => ({
        sourceGradeTypeId: source.sourceGradeTypeId,
        percentage: source.percentage,
      })),
    });
  }

  seedSheet(params: {
    courseId: number;
    gradeTypeId: number;
    maxGrade?: number;
    publishDate?: Date | null;
    registrationId?: number;
    score?: number | null;
    comment?: string | null;
  }): number {
    const id = this.nextId++;
    this.grades.push({
      id,
      schoolId: this.schoolId,
      sectionId: this.sectionId,
      courseId: params.courseId,
      gradeTypeId: params.gradeTypeId,
      maxGrade: dec(params.maxGrade ?? 20),
      publishDate: params.publishDate ?? null,
      personId: 1,
    });
    if (params.score !== undefined || params.comment) {
      this.gradeDetails.push({
        id: this.nextId++,
        gradeId: id,
        registrationId: params.registrationId ?? this.registrationId,
        grade: dec(params.score ?? null),
        comment: params.comment ?? null,
      });
    }
    return id;
  }

  publish(sheetId: number) {
    const sheet = this.grades.find((row) => row.id === sheetId);
    if (sheet) {
      sheet.publishDate = new Date('2026-11-01T00:00:00.000Z');
    }
  }

  unpublish(sheetId: number) {
    const sheet = this.grades.find((row) => row.id === sheetId);
    if (sheet) {
      sheet.publishDate = null;
    }
  }

  private gradeTypeById(id: number) {
    return this.gradeTypes.find((row) => row.id === id);
  }

  private withCourse(row: Row): Row {
    return {
      ...row,
      course: this.courses.find((course) => course.id === row.courseId),
    };
  }

  private withSheet(detail: Row) {
    return {
      ...detail,
      gradeSheet: this.grades.find((sheet) => sheet.id === detail.gradeId),
    };
  }

  private studentFor(row: Row) {
    const student = this.students.find((item) => item.id === row.studentId);
    return {
      id: row.studentId,
      person: student?.person ?? {
        firstName: 'Same',
        middleName: '',
        lastName: 'Name',
      },
      parent: null,
    };
  }

  private sectionFor(row: Row) {
    const section = this.sections.find((item) => item.id === row.sectionId)!;
    return {
      ...section,
      class: { className: 'Class' },
      sectionTitle: { title: 'A' },
      year: { id: section.yearId, title: String(section.yearId) },
    };
  }

  readonly client = {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => fn(this.client),
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    person: {
      findUnique: async ({ where }: { where: Where }) =>
        this.persons.find((row) => row.id === where.id) ?? null,
    },
    // No saved grade card settings: cards use the default presentation.
    gradeCardSetting: { findUnique: async () => null },
    school: {
      findUnique: async ({ where }: { where: Where }) =>
        this.schools.find((row) => row.id === where.id) ?? null,
      findFirst: async ({ where }: { where: Where }) =>
        this.schools.find((row) => matches(row, where)) ?? null,
    },
    section: {
      findFirst: async ({ where }: { where: Where }) =>
        this.sections.find((row) => matches(row, where)) ?? null,
    },
    teach: {
      findFirst: async ({ where }: { where: Where }) => {
        const section = this.sections.find(
          (row) =>
            row.id === where.sectionId &&
            row.schoolId === where.section?.schoolId,
        );
        if (!section) return null;
        return {
          id: 1,
          courseId: where.courseId,
          sectionId: section.id,
          course: this.courses.find((row) => row.id === where.courseId),
          section: {
            id: section.id,
            classId: section.classId,
            yearId: section.yearId,
            class: { id: section.classId, className: 'Class' },
            sectionTitle: { title: 'A' },
          },
        };
      },
    },
    gradeType: {
      findFirst: async ({ where }: { where: Where }) =>
        this.gradeTypes.find((row) => matches(row, where)) ?? null,
      findMany: async ({ where }: { where: Where }) =>
        this.gradeTypes.filter((row) => matches(row, where)),
    },
    classCourse: {
      // Relation filters (e.g. course.schoolId) are evaluated against the
      // joined course, like Prisma does.
      findFirst: async ({ where }: { where: Where }) =>
        this.classCourses
          .map((row) => this.withCourse(row))
          .find((row) => matches(row, where)) ?? null,
      findUnique: async ({ where }: { where: Where }) =>
        this.classCourses.find((row) => row.id === where.id) ?? null,
      findMany: async ({ where }: { where: Where }) =>
        this.classCourses
          .map((row) => this.withCourse(row))
          .filter((row) => matches(row, where))
          .sort((a, b) => a.position - b.position),
      aggregate: async ({ where }: { where: Where }) => {
        const rows = this.classCourses.filter((row) => matches(row, where));
        return {
          _sum: {
            coefficient: rows.reduce(
              (sum, row) => sum + Number(row.coefficient ?? 0),
              0,
            ),
          },
        };
      },
    },
    registration: {
      findFirst: async ({ where }: { where: Where }) => {
        const row = this.registrations.find((item) => matches(item, where));
        if (!row) return null;
        return {
          ...row,
          student: this.studentFor(row),
          section: this.sectionFor(row),
        };
      },
      findMany: async ({ where }: { where: Where }) =>
        this.registrations
          .filter((row) => matches(row, where))
          .map((row) => ({ ...row, student: this.studentFor(row) })),
    },
    student: {
      findMany: async ({ where }: { where: Where }) =>
        this.students.filter((row) => matches(row, where)),
    },
    gradeForm: {
      findFirst: async ({ where }: { where: Where }) => {
        const form = this.gradeForm;
        if (!form) return null;
        const classFilter = where.classes?.some?.classId;
        const ok =
          form.schoolId === where.schoolId &&
          form.yearId === where.yearId &&
          form.status === where.status &&
          (classFilter == null || form.classId === classFilter);
        return ok ? form : null;
      },
    },
    gradeFormDetail: {
      findMany: async () =>
        this.formDetails.map((detail, index) => ({
          id: 500 + index,
          gradeTypeId: detail.gradeTypeId,
          gradeFormId: this.gradeForm?.id ?? 10,
          position: index + 1,
          status: true,
          isVisible: true,
          gradeType: this.gradeTypeById(detail.gradeTypeId),
          percentages: (detail.sources ?? []).map((source) => ({
            sourceGradeTypeId: source.sourceGradeTypeId,
            percentage: dec(source.percentage),
          })),
        })),
    },
    grade: {
      findFirst: async ({ where }: { where: Where }) => {
        const sheet = this.grades.find((row) => matches(row, where));
        if (!sheet) return null;
        return {
          ...sheet,
          details: this.gradeDetails.filter(
            (row) => row.gradeId === sheet.id,
          ),
        };
      },
      findMany: async ({ where }: { where: Where }) =>
        this.grades.filter((row) => matches(row, where)),
      create: async ({ data }: { data: Row }) => {
        const row = {
          id: this.nextId++,
          ...data,
          maxGrade: dec(data.maxGrade),
        };
        this.grades.push(row);
        return row;
      },
      update: async ({ where, data }: { where: Where; data: Row }) => {
        const row = this.grades.find((item) => item.id === where.id)!;
        Object.assign(row, data);
        if (data.maxGrade !== undefined) row.maxGrade = dec(data.maxGrade);
        return row;
      },
      deleteMany: async ({ where }: { where: Where }) => {
        this.grades = this.grades.filter((row) => !matches(row, where));
        return { count: 0 };
      },
    },
    gradeDetail: {
      findMany: async ({ where }: { where: Where }) => {
        const { gradeSheet, ...flatWhere } = where;
        return this.gradeDetails
          .map((row) => this.withSheet(row))
          .filter(
            (row) =>
              row.gradeSheet &&
              matches(row, flatWhere) &&
              matches(row.gradeSheet, gradeSheet),
          );
      },
      findFirst: async ({ where }: { where: Where }) => {
        const { gradeSheet, ...flatWhere } = where;
        return (
          this.gradeDetails
            .map((row) => this.withSheet(row))
            .find(
              (row) =>
                row.gradeSheet &&
                matches(row, flatWhere) &&
                matches(row.gradeSheet, gradeSheet),
            ) ?? null
        );
      },
      deleteMany: async ({ where }: { where: Where }) => {
        this.gradeDetails = this.gradeDetails.filter(
          (row) => !matches(row, where),
        );
        return { count: 0 };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { gradeId_registrationId: Where };
        create: Row;
        update: Row;
      }) => {
        const existing = this.gradeDetails.find((row) =>
          matches(row, where.gradeId_registrationId),
        );
        if (existing) {
          Object.assign(existing, update);
          existing.grade = dec(update.grade);
          return existing;
        }
        const row = {
          id: this.nextId++,
          ...create,
          grade: dec(create.grade),
        };
        this.gradeDetails.push(row);
        return row;
      },
    },
  };
}
