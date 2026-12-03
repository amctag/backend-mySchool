import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { DashboardGradeFormsService } from './dashboard-grade-forms.service';
import { DashboardGradesService } from './dashboard-grades.service';

/**
 * Expression dropdown and expression validation against a real, isolated
 * PostgreSQL database. Skipped unless TEST_DATABASE_URL is a local database.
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

let prisma: PrismaService;

async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  `;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`,
  );
}

const user = (schoolId: number): AuthenticatedSchool => ({
  id: 1,
  username: 'school',
  role: 'school',
  schoolId,
  sessionId: 's',
});

describeIntegration('Grade form expression types (PostgreSQL)', () => {
  jest.setTimeout(120_000);
  let forms: DashboardGradeFormsService;
  let grades: DashboardGradesService;

  beforeAll(async () => {
    prisma = new PrismaService({
      get: () => TEST_DATABASE_URL,
    } as unknown as ConfigService);
    await prisma.$connect();
    forms = new DashboardGradeFormsService(prisma);
    grades = new DashboardGradesService(prisma);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.onModuleDestroy();
    }
  });

  beforeEach(resetDatabase);

  async function school(name: string) {
    const row = await prisma.school.create({
      data: { name, email: `${name}@example.test`, password: 'x' },
    });
    const year = await prisma.year.create({
      data: { schoolId: row.id, title: '2026-2027', isCurrent: true },
    });
    return { id: row.id, yearId: year.id };
  }

  /** A form with `count` grade types; positions reversed to prove ordering. */
  async function form(
    s: { id: number; yearId: number },
    count: number,
    title = `Form ${count}`,
  ) {
    const gradeForm = await prisma.gradeForm.create({
      data: {
        schoolId: s.id,
        yearId: s.yearId,
        title,
        average: 20,
        minimum: 10,
        gradeFormatId: 1,
      },
    });
    const details: Array<{ id: number; gradeTypeId: number; title: string }> =
      [];
    for (let i = 0; i < count; i += 1) {
      const name = [`Contrôle ${i}`, `اختبار ${i}`, `Quiz ${i}`][i % 3];
      const type = await prisma.gradeType.create({
        data: {
          schoolId: s.id,
          title: `${name} (${title})`,
          type: i < 2 ? 'term' : 'exam',
          isAbstract: i < 2,
        },
      });
      const detail = await prisma.gradeFormDetail.create({
        data: {
          gradeFormId: gradeForm.id,
          gradeTypeId: type.id,
          position: count - i,
        },
      });
      details.push({ id: detail.id, gradeTypeId: type.id, title: type.title });
    }
    return { id: gradeForm.id, details };
  }

  it.each([5, 20, 21, 50, 100])(
    'offers all %i form types (form order first) plus the rest of the school catalogue',
    async (count) => {
      const s = await school('a');
      const f = await form(s, count);
      // Unrelated types: another form of the same school, another school.
      await form(s, 3, 'Other form');
      await form(await school('b'), 3, 'Other school');

      const edited = f.details[0];
      const result = await forms.listGradeFormExpressionTypes(
        user(s.id),
        f.id,
        edited.id,
      );
      // count - 1 form types + 3 catalogue types of the other form.
      expect(result.total).toBe(count - 1 + 3);
      expect(result.items).toHaveLength(count - 1 + 3);
      expect(result.items.map((item) => item.id)).not.toContain(
        edited.gradeTypeId,
      );
      // Form order = position ascending = the reverse of creation here.
      expect(result.items.slice(0, count - 1).map((item) => item.id)).toEqual(
        f.details
          .slice(1)
          .reverse()
          .map((detail) => detail.gradeTypeId),
      );
      expect(
        result.items.slice(0, count - 1).every((item) => item.inForm),
      ).toBe(true);
      // Catalogue types outside the form follow; the other school never appears.
      const outside = result.items.slice(count - 1);
      expect(
        outside.every((item) => !item.inForm && /Other form/.test(item.title)),
      ).toBe(true);
      expect(outside.map((item) => item.calculatedOutsideForm)).toEqual([
        true,
        true,
        false,
      ]);
      expect(result.items.some((item) => /Other school/.test(item.title))).toBe(
        false,
      );
      // The last types (beyond any 10/20/25 first page) are present.
      expect(result.items.map((item) => item.id)).toContain(
        f.details[count - 1].gradeTypeId,
      );
      expect(
        result.items.find((i) => i.id === f.details[1].gradeTypeId),
      ).toMatchObject({ isCalculated: true, circular: false });
    },
  );

  it('flags saved, calculated and circular options; rejects self, direct and indirect loops without changing anything', async () => {
    const s = await school('a');
    const f = await form(s, 6);
    const [year, term, quiz, exam, extra, other] = f.details;
    // Saved: Year = 50% Term + 50% Extra; Term = 50% Quiz + 50% Exam.
    await forms.replaceGradeFormExpressions(user(s.id), f.id, year.id, {
      items: [
        { sourceGradeTypeId: term.gradeTypeId, percentage: 50 },
        { sourceGradeTypeId: extra.gradeTypeId, percentage: 50 },
      ],
    });
    await forms.replaceGradeFormExpressions(user(s.id), f.id, term.id, {
      items: [
        { sourceGradeTypeId: quiz.gradeTypeId, percentage: 50 },
        { sourceGradeTypeId: exam.gradeTypeId, percentage: 50 },
      ],
    });
    const snapshot = async () =>
      prisma.gradeFormPercentage.findMany({
        orderBy: { id: 'asc' },
        select: {
          gradeFormatDetailId: true,
          sourceGradeTypeId: true,
          percentage: true,
        },
      });
    const saved = await snapshot();

    // Options for Quiz: Year and Term depend on Quiz → circular.
    const forQuiz = await forms.listGradeFormExpressionTypes(
      user(s.id),
      f.id,
      quiz.id,
    );
    const flag = (id: number) => forQuiz.items.find((item) => item.id === id);
    expect(flag(year.gradeTypeId)).toMatchObject({
      circular: true,
      isCalculated: true,
    });
    expect(flag(term.gradeTypeId)).toMatchObject({
      circular: true,
      isCalculated: true,
    });
    expect(flag(other.gradeTypeId)).toMatchObject({ circular: false });
    // Options for Year: its saved components are marked used, all listed.
    const forYear = await forms.listGradeFormExpressionTypes(
      user(s.id),
      f.id,
      year.id,
    );
    expect(forYear.total).toBe(5);
    expect(
      forYear.items
        .filter((item) => item.used)
        .map((i) => i.id)
        .sort(),
    ).toEqual([term.gradeTypeId, extra.gradeTypeId].sort());
    // A calculated type is a valid dependency when it does not loop.
    expect(forYear.items.find((i) => i.id === term.gradeTypeId)?.circular).toBe(
      false,
    );

    const attempt = (detailId: number, sources: number[]) =>
      forms.replaceGradeFormExpressions(user(s.id), f.id, detailId, {
        items: sources.map((id, index) => ({
          sourceGradeTypeId: id,
          percentage: index === 0 ? 100 - (sources.length - 1) * 10 : 10,
        })),
      });
    // Self reference.
    await expect(attempt(other.id, [other.gradeTypeId])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    // Direct loop: Term uses Year, Year already uses Term.
    await expect(attempt(term.id, [year.gradeTypeId])).rejects.toThrow(
      /circular/,
    );
    // Indirect loop: Quiz uses Year (Year → Term → Quiz).
    await expect(
      attempt(quiz.id, [year.gradeTypeId, other.gradeTypeId]),
    ).rejects.toThrow(/circular/);
    // Single-item endpoint is checked too.
    await expect(
      forms.createGradeFormExpression(user(s.id), f.id, exam.id, {
        sourceGradeTypeId: term.gradeTypeId,
        percentage: 10,
      }),
    ).rejects.toThrow(/circular/);
    // Duplicate component.
    await expect(
      forms.replaceGradeFormExpressions(user(s.id), f.id, other.id, {
        items: [
          { sourceGradeTypeId: quiz.gradeTypeId, percentage: 50 },
          { sourceGradeTypeId: quiz.gradeTypeId, percentage: 50 },
        ],
      }),
    ).rejects.toThrow(/only appear once/);
    expect(await snapshot()).toEqual(saved);

    // Valid: Other = 100% Term (calculated, no loop).
    await attempt(other.id, [term.gradeTypeId]);
    expect((await snapshot()).length).toBe(saved.length + 1);
  });

  it('rejects other schools’ forms and keeps calculated grades unchanged', async () => {
    const s = await school('a');
    const b = await school('b');
    const f = await form(s, 4);
    const [term, quiz, exam] = f.details;
    await expect(
      forms.listGradeFormExpressionTypes(user(b.id), f.id, term.id),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Card: Term = 50% Quiz + 50% Exam for one student.
    await forms.replaceGradeFormExpressions(user(s.id), f.id, term.id, {
      items: [
        { sourceGradeTypeId: quiz.gradeTypeId, percentage: 50 },
        { sourceGradeTypeId: exam.gradeTypeId, percentage: 50 },
      ],
    });
    const stage = await prisma.stage.create({
      data: { schoolId: s.id, title: 'P' },
    });
    const klass = await prisma.class.create({
      data: { className: 'C', stageId: stage.id, classLevel: 1 },
    });
    await prisma.gradeFormClass.create({
      data: { classId: klass.id, gradeFormId: f.id },
    });
    const st = await prisma.sectionTitle.create({
      data: { schoolId: s.id, title: 'A' },
    });
    const section = await prisma.section.create({
      data: {
        schoolId: s.id,
        classId: klass.id,
        sectionTitleId: st.id,
        yearId: s.yearId,
      },
    });
    const course = await prisma.course.create({
      data: { schoolId: s.id, title: 'Math' },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: s.yearId,
        courseId: course.id,
        coefficient: 20,
      },
    });
    const person = await prisma.person.create({
      data: {
        username: 'st',
        password: 'x',
        firstName: 'S',
        middleName: '',
        lastName: 'T',
        schoolId: s.id,
      },
    });
    const student = await prisma.student.create({
      data: { personId: person.id },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: s.id,
        sectionId: section.id,
        studentId: student.id,
        personId: person.id,
      },
    });
    for (const [type, score] of [
      [quiz, 12],
      [exam, 16],
    ] as const) {
      const sheet = await prisma.grade.create({
        data: {
          schoolId: s.id,
          sectionId: section.id,
          courseId: course.id,
          gradeTypeId: type.gradeTypeId,
          maxGrade: 20,
          personId: person.id,
          publishDate: new Date('2026-11-01T00:00:00Z'),
        },
      });
      await prisma.gradeDetail.create({
        data: {
          gradeId: sheet.id,
          registrationId: registration.id,
          grade: score,
        },
      });
    }
    const card = () =>
      grades.getGradeCard(user(s.id), { registrationId: registration.id });
    const before = await card();
    expect(before.cells[`${course.id}-${term.gradeTypeId}`]?.score).toBe(14);

    await forms.listGradeFormExpressionTypes(user(s.id), f.id, term.id);
    await expect(
      forms.replaceGradeFormExpressions(user(s.id), f.id, quiz.id, {
        items: [{ sourceGradeTypeId: term.gradeTypeId, percentage: 100 }],
      }),
    ).rejects.toThrow(/circular/);
    expect(await card()).toEqual(before);
  });

  it('40-type school, 13-row form: catalogue types outside the form can be selected, saved and calculated without becoming columns', async () => {
    const s = await school('a');
    const b = await school('b');
    // School catalogue: 40 types. Form: 13 rows (Term 1 calculated + 12
    // assessments, 2 of them hidden rows). 27 types are not on the form.
    const types: Array<{ id: number; title: string }> = [];
    for (let i = 0; i < 40; i += 1) {
      types.push(
        await prisma.gradeType.create({
          data: {
            schoolId: s.id,
            title: i === 0 ? 'Term 1' : `Assessment ${i}`,
            type: i === 0 ? 'term' : 'exam',
            isAbstract: i === 0 || i === 39,
            position: i,
          },
          select: { id: true, title: true },
        }),
      );
    }
    const otherSchoolType = await prisma.gradeType.create({
      data: { schoolId: b.id, title: 'Other school quiz', type: 'exam' },
    });
    const inactive = await prisma.gradeType.create({
      data: {
        schoolId: s.id,
        title: 'Retired quiz',
        type: 'exam',
        status: false,
      },
    });
    const gradeForm = await prisma.gradeForm.create({
      data: {
        schoolId: s.id,
        yearId: s.yearId,
        title: 'Card',
        average: 20,
        minimum: 10,
        gradeFormatId: 1,
      },
    });
    const details: number[] = [];
    for (let i = 0; i < 13; i += 1) {
      const row = await prisma.gradeFormDetail.create({
        data: {
          gradeFormId: gradeForm.id,
          gradeTypeId: types[i].id,
          position: i + 1,
          isVisible: !(i === 11 || i === 12),
        },
      });
      details.push(row.id);
    }
    const term = { detailId: details[0], gradeTypeId: types[0].id };
    const listed = await forms.listGradeFormExpressionTypes(
      user(s.id),
      gradeForm.id,
      term.detailId,
    );
    // Before: 12 (form rows only). After: 39 = all active catalogue types except Term 1.
    expect(listed.total).toBe(39);
    expect(listed.items.filter((item) => item.inForm)).toHaveLength(12);
    expect(listed.items.filter((item) => !item.inForm)).toHaveLength(27);
    expect(listed.items.find((i) => i.id === types[12].id)).toMatchObject({
      inForm: true,
      visibleColumn: false,
    });
    expect(listed.items.find((i) => i.id === types[30].id)).toMatchObject({
      inForm: false,
      calculatedOutsideForm: false,
    });
    expect(listed.items.find((i) => i.id === types[39].id)).toMatchObject({
      inForm: false,
      calculatedOutsideForm: true,
    });
    expect(listed.items.map((i) => i.id)).not.toContain(otherSchoolType.id);
    expect(listed.items.map((i) => i.id)).not.toContain(inactive.id);

    // Invalid sources are rejected before anything is written.
    const save = (sourceIds: number[]) =>
      forms.replaceGradeFormExpressions(
        user(s.id),
        gradeForm.id,
        term.detailId,
        {
          items: sourceIds.map((id) => ({
            sourceGradeTypeId: id,
            percentage: 100 / sourceIds.length,
          })),
        },
      );
    await expect(save([types[39].id])).rejects.toThrow(
      /not part of this grade form/,
    );
    await expect(save([otherSchoolType.id])).rejects.toThrow(
      /Grade type not found/,
    );
    await expect(save([inactive.id])).rejects.toThrow(/Grade type not found/);
    expect(await prisma.gradeFormPercentage.count()).toBe(0);

    // Term 1 = 50% hidden form row (Assessment 12) + 25% + 25% catalogue types
    // that are not on the form (Assessment 20 and 30).
    await forms.replaceGradeFormExpressions(
      user(s.id),
      gradeForm.id,
      term.detailId,
      {
        items: [
          { sourceGradeTypeId: types[12].id, percentage: 50 },
          { sourceGradeTypeId: types[20].id, percentage: 25 },
          { sourceGradeTypeId: types[30].id, percentage: 25 },
        ],
      },
    );
    // Single-item endpoint accepts an outside catalogue type too.
    await forms.createGradeFormExpression(
      user(s.id),
      gradeForm.id,
      details[5],
      {
        sourceGradeTypeId: types[25].id,
        percentage: 40,
      },
    );
    // Nothing was added to the form.
    expect(
      await prisma.gradeFormDetail.count({
        where: { gradeFormId: gradeForm.id },
      }),
    ).toBe(13);

    // Card for one student.
    const stage = await prisma.stage.create({
      data: { schoolId: s.id, title: 'P' },
    });
    const klass = await prisma.class.create({
      data: { className: 'C', stageId: stage.id, classLevel: 1 },
    });
    await prisma.gradeFormClass.create({
      data: { classId: klass.id, gradeFormId: gradeForm.id },
    });
    const st = await prisma.sectionTitle.create({
      data: { schoolId: s.id, title: 'A' },
    });
    const section = await prisma.section.create({
      data: {
        schoolId: s.id,
        classId: klass.id,
        sectionTitleId: st.id,
        yearId: s.yearId,
      },
    });
    const course = await prisma.course.create({
      data: { schoolId: s.id, title: 'Math' },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: s.yearId,
        courseId: course.id,
        coefficient: 20,
      },
    });
    const person = await prisma.person.create({
      data: {
        username: 'st40',
        password: 'x',
        firstName: 'S',
        middleName: '',
        lastName: 'T',
        schoolId: s.id,
      },
    });
    const student = await prisma.student.create({
      data: { personId: person.id },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: s.id,
        sectionId: section.id,
        studentId: student.id,
        personId: person.id,
      },
    });
    for (const [type, score] of [
      [types[12], 10],
      [types[20], 16],
      [types[30], 20],
    ] as const) {
      const sheet = await prisma.grade.create({
        data: {
          schoolId: s.id,
          sectionId: section.id,
          courseId: course.id,
          gradeTypeId: type.id,
          maxGrade: 20,
          personId: person.id,
          publishDate: new Date('2026-11-01T00:00:00Z'),
        },
      });
      await prisma.gradeDetail.create({
        data: {
          gradeId: sheet.id,
          registrationId: registration.id,
          grade: score,
        },
      });
    }
    const card = await grades.getGradeCard(user(s.id), {
      registrationId: registration.id,
    });
    // 0.5 × 10 + 0.25 × 16 + 0.25 × 20 = 14.
    expect(card.cells[`${course.id}-${term.gradeTypeId}`]?.score).toBe(14);
    // Columns stay the 11 visible form rows; ingredients do not become columns.
    const columns = card.gradeTypes.map((type) => type.gradeTypeId);
    expect(columns).toHaveLength(11);
    expect(columns).not.toContain(types[12].id);
    expect(columns).not.toContain(types[20].id);
    expect(columns).not.toContain(types[30].id);
  });
});
