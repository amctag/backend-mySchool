import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type {
  AuthenticatedParent,
  AuthenticatedSchool,
} from '../../auth/interfaces/jwt-payload.interface';
import { ROLES_KEY } from '../../common/decorators/roles.decorator';
import { createValidationPipe } from '../../config/validation';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ParentService } from '../parent/parent.service';
import { DashboardGradeCardSettingsController } from './dashboard-grade-card-settings.controller';
import { DashboardGradeCardSettingsService } from './dashboard-grade-card-settings.service';
import { DashboardGradesService } from './dashboard-grades.service';
import {
  CopyGradeCardSettingsDto,
  UpdateGradeCardSettingsDto,
} from './dto/dashboard-grade-card-settings.dto';

/**
 * Grade Card Settings against a real, isolated PostgreSQL database (no Prisma
 * mocks). Skipped unless TEST_DATABASE_URL points at a local database.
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

const UPLOAD_BASE = 'https://uploads.example.test/myschool';
const PROFILE_LOGO = 'https://legacy.example.test/logo-a.png';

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

async function person(schoolId: number | null, firstName: string) {
  usernameSeq += 1;
  return prisma.person.create({
    data: {
      username: `gcs${usernameSeq}`,
      password: 'not-a-real-secret',
      firstName,
      middleName: '',
      lastName: 'Test',
      schoolId,
    },
  });
}

/**
 * School A with an old and a current year (one section each, same class),
 * School B with a year of the same title, three students in the current year
 * (one with a parent) and one in the old year.
 */
async function seed() {
  const school = await prisma.school.create({
    data: {
      name: 'Cedar Valley School',
      email: 'a@example.test',
      password: 'x',
      logo: PROFILE_LOGO,
      phone: '01 234 567',
      address: 'Main street',
    },
  });
  const otherSchool = await prisma.school.create({
    data: { name: 'School B', email: 'b@example.test', password: 'x' },
  });
  const creator = await person(school.id, 'Creator');
  const oldYear = await prisma.year.create({
    data: { schoolId: school.id, title: '2025-2026' },
  });
  const year = await prisma.year.create({
    data: { schoolId: school.id, title: '2026-2027', isCurrent: true },
  });
  const otherYear = await prisma.year.create({
    data: { schoolId: otherSchool.id, title: '2026-2027', isCurrent: true },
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

  const arabic = await prisma.course.create({
    data: { schoolId: school.id, title: 'اللغة العربية' },
  });
  const reading = await prisma.course.create({
    data: { schoolId: school.id, title: 'قراءة' },
  });
  const grammar = await prisma.course.create({
    data: { schoolId: school.id, title: 'قواعد' },
  });
  const math = await prisma.course.create({
    data: { schoolId: school.id, title: 'Mathematics' },
  });
  const term = await prisma.gradeType.create({
    data: { schoolId: school.id, title: 'Term 1', type: 'term', isMain: true },
  });

  for (const [y, s] of [
    [year.id, section.id],
    [oldYear.id, oldSection.id],
  ] as const) {
    const arabicCc = await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: y,
        courseId: arabic.id,
        coefficient: 40,
        position: 1,
      },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: y,
        courseId: reading.id,
        coefficient: 20,
        parentClassCourseId: arabicCc.id,
        position: 2,
      },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: y,
        courseId: grammar.id,
        coefficient: 20,
        parentClassCourseId: arabicCc.id,
        position: 3,
      },
    });
    await prisma.classCourse.create({
      data: {
        classId: klass.id,
        yearId: y,
        courseId: math.id,
        coefficient: 20,
        position: 4,
      },
    });
    const form = await prisma.gradeForm.create({
      data: {
        schoolId: school.id,
        yearId: y,
        title: `Card ${s}`,
        average: 20,
        minimum: 10,
        gradeFormatId: 1,
        direction: 'rtl',
        gradeBackground: y === year.id ? '#ABCDEF' : 'red; background:url(x)',
      },
    });
    await prisma.gradeFormClass.create({
      data: { classId: klass.id, gradeFormId: form.id },
    });
    await prisma.gradeFormDetail.create({
      data: { gradeFormId: form.id, gradeTypeId: term.id, position: 1 },
    });
  }

  const parentPerson = await person(school.id, 'Parent');
  const parent = await prisma.parent.create({
    data: { personId: parentPerson.id },
  });
  const register = async (
    name: string,
    sectionId: number,
    withParent = false,
  ) => {
    const p = await person(school.id, name);
    const student = await prisma.student.create({
      data: { personId: p.id, parentId: withParent ? parent.id : null },
    });
    const registration = await prisma.registration.create({
      data: {
        schoolId: school.id,
        sectionId,
        studentId: student.id,
        personId: p.id,
      },
    });
    return { registrationId: registration.id, studentId: student.id };
  };
  const amal = await register('Amal', section.id, true);
  const basel = await register('Basel', section.id);
  const carla = await register('Carla', section.id);
  const older = await register('Older', oldSection.id);

  const schoolUser = (schoolId: number): AuthenticatedSchool => ({
    id: 1,
    username: 'school',
    role: 'school',
    schoolId,
    sessionId: 's',
  });

  return {
    schoolId: school.id,
    otherSchoolId: otherSchool.id,
    creatorId: creator.id,
    yearId: year.id,
    oldYearId: oldYear.id,
    otherYearId: otherYear.id,
    classId: klass.id,
    sectionId: section.id,
    oldSectionId: oldSection.id,
    courses: { arabic, reading, grammar, math },
    termId: term.id,
    parentId: parent.id,
    parentPersonId: parentPerson.id,
    amal,
    basel,
    carla,
    older,
    user: schoolUser(school.id),
    otherUser: schoolUser(otherSchool.id),
  };
}
type Fx = Awaited<ReturnType<typeof seed>>;

async function grades(
  fx: Fx,
  courseId: number,
  scores: Record<number, number | null>,
  options: { sectionId?: number; published?: boolean; maxGrade?: number } = {},
) {
  const row = await prisma.grade.create({
    data: {
      schoolId: fx.schoolId,
      sectionId: options.sectionId ?? fx.sectionId,
      courseId,
      gradeTypeId: fx.termId,
      maxGrade: options.maxGrade ?? 20,
      publishDate:
        options.published === false ? null : new Date('2026-11-01T00:00:00Z'),
      personId: fx.creatorId,
    },
  });
  for (const [registrationId, grade] of Object.entries(scores)) {
    await prisma.gradeDetail.create({
      data: { gradeId: row.id, registrationId: Number(registrationId), grade },
    });
  }
}

/** Runs a body through the application's global ValidationPipe. */
async function validate<T extends object>(
  metatype: new () => T,
  value: unknown,
): Promise<T> {
  return (await createValidationPipe().transform(value, {
    type: 'body',
    metatype,
  })) as T;
}

async function validationError(
  metatype: new () => object,
  value: unknown,
): Promise<Record<string, string>> {
  const error = await validate(metatype, value).then(
    () => {
      throw new Error('Expected validation to fail');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  return (
    (error as BadRequestException).getResponse() as {
      fieldErrors: Record<string, string>;
    }
  ).fieldErrors;
}

describeIntegration('Grade card settings (PostgreSQL)', () => {
  jest.setTimeout(120_000);

  let settings: DashboardGradeCardSettingsService;
  let dashboard: DashboardGradesService;
  let parentService: ParentService;
  let fx: Fx;

  const fullSettings = (
    overrides: Partial<UpdateGradeCardSettingsDto> = {},
  ): UpdateGradeCardSettingsDto => ({
    leftSchoolName: 'École du Cèdre',
    rightSchoolName: 'مدرسة وادي الأرز',
    leftSchoolAddress: 'Rue 1\nVille',
    rightSchoolAddress: 'الشارع الأول',
    leftSchoolPhones: '01 000 000',
    rightSchoolPhones: '01 000 000',
    logoUrl: `${UPLOAD_BASE}/images/logo-2026.png`,
    slogan: 'العلم نور',
    cardTitle: 'بطاقة العلامة',
    footerText: 'Thank you',
    labels: { passed: 'ناجح بامتياز', average: 'المعدل العام' },
    appearance: { headerBackground: '#54D994', passedColor: '#006400' },
    visibility: { ranking: true, absenceDays: true, parentSignature: true },
    ...overrides,
  });

  beforeAll(async () => {
    prisma = new PrismaService({
      get: () => TEST_DATABASE_URL,
    } as unknown as ConfigService);
    await prisma.$connect();
    settings = new DashboardGradeCardSettingsService(prisma, {
      get: (key: string) =>
        key === 'upload.publicBase' ? UPLOAD_BASE : undefined,
    } as unknown as ConfigService);
    dashboard = new DashboardGradesService(prisma);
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
    fx = await seed();
  });

  it('returns profile-based defaults for an unsaved year without writing', async () => {
    const response = await settings.getSettings(fx.user, fx.yearId);
    expect(response.saved).toBe(false);
    expect(response.updatedAt).toBeNull();
    expect(response.settings.source).toBe('default');
    expect(response.settings.header).toMatchObject({
      leftSchoolName: 'Cedar Valley School',
      leftSchoolAddress: 'Main street',
      leftSchoolPhones: '01 234 567',
      logoUrl: PROFILE_LOGO,
      rightSchoolName: '',
    });
    expect(response.settings.appearance.passedColor).toBe('#000000');
    expect(response.settings.appearance.failedColor).toBe('#000000');
    expect(response.settings.visibility.ranking).toBe(false);
    expect(response.years.map((y) => [y.title, y.hasSettings])).toEqual([
      ['2026-2027', false],
      ['2025-2026', false],
    ]);
    // A card read for that year also writes nothing.
    await dashboard.getGradeCard(fx.user, {
      registrationId: fx.amal.registrationId,
    });
    expect(await prisma.gradeCardSetting.count()).toBe(0);
  });

  it('creates, then updates, a single row per school and year', async () => {
    const created = await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings(),
    );
    expect(created.saved).toBe(true);
    expect(created.settings.labels.passed).toBe('ناجح بامتياز');
    expect(created.settings.labels.failed).toBe('');
    expect(created.settings.appearance.headerBackground).toBe('#54d994');
    expect(created.settings.header.leftSchoolAddress).toBe('Rue 1\nVille');

    const updated = await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({ cardTitle: 'Bulletin', labels: {} }),
    );
    expect(updated.settings.header.cardTitle).toBe('Bulletin');
    expect(updated.settings.labels.passed).toBe('');
    expect(await prisma.gradeCardSetting.count()).toBe(1);

    // Concurrent first saves of another year still produce one row.
    await Promise.all(
      [1, 2, 3].map(() =>
        settings.updateSettings(fx.user, fx.oldYearId, fullSettings()),
      ),
    );
    expect(
      await prisma.gradeCardSetting.count({ where: { yearId: fx.oldYearId } }),
    ).toBe(1);

    // The database itself enforces the unique (school_id, year_id) key.
    const duplicate = await prisma.gradeCardSetting
      .create({ data: { schoolId: fx.schoolId, yearId: fx.yearId } })
      .catch((error: unknown) => error);
    expect(duplicate).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((duplicate as Prisma.PrismaClientKnownRequestError).code).toBe(
      'P2002',
    );
  });

  it('keeps two years of one school, and two schools, independent', async () => {
    await settings.updateSettings(
      fx.user,
      fx.oldYearId,
      fullSettings({ cardTitle: 'Old card' }),
    );
    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({ cardTitle: 'New card' }),
    );
    await settings.updateSettings(fx.otherUser, fx.otherYearId, {
      cardTitle: 'School B card',
    });

    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({ cardTitle: 'New card v2' }),
    );
    expect(
      (await settings.getSettings(fx.user, fx.oldYearId)).settings.header
        .cardTitle,
    ).toBe('Old card');
    expect(
      (await settings.getSettings(fx.otherUser, fx.otherYearId)).settings.header
        .cardTitle,
    ).toBe('School B card');
    expect(
      (await settings.getSettings(fx.user, fx.yearId)).settings.header
        .cardTitle,
    ).toBe('New card v2');
  });

  it('rejects other schools’ years and unknown years without writing', async () => {
    for (const call of [
      () => settings.getSettings(fx.otherUser, fx.yearId),
      () => settings.updateSettings(fx.otherUser, fx.yearId, fullSettings()),
      () => settings.getSettings(fx.user, fx.otherYearId),
      () => settings.getSettings(fx.user, 999_999),
      () =>
        settings.copySettings(fx.otherUser, {
          sourceYearId: fx.oldYearId,
          targetYearId: fx.otherYearId,
        }),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(await prisma.gradeCardSetting.count()).toBe(0);
  });

  it('is restricted to School Admin sessions', () => {
    expect(
      Reflect.getMetadata(ROLES_KEY, DashboardGradeCardSettingsController),
    ).toEqual(['school']);
  });

  it('copies another year after confirmation and never changes the source', async () => {
    await expect(
      settings.copySettings(fx.user, {
        sourceYearId: fx.oldYearId,
        targetYearId: fx.yearId,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      settings.copySettings(fx.user, {
        sourceYearId: fx.yearId,
        targetYearId: fx.yearId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await settings.updateSettings(
      fx.user,
      fx.oldYearId,
      fullSettings({ cardTitle: 'Old card' }),
    );
    const sourceBefore = await prisma.gradeCardSetting.findFirstOrThrow({
      where: { yearId: fx.oldYearId },
    });

    const copied = await settings.copySettings(fx.user, {
      sourceYearId: fx.oldYearId,
      targetYearId: fx.yearId,
    });
    expect(copied.year.id).toBe(fx.yearId);
    expect(copied.settings.header.cardTitle).toBe('Old card');
    expect(copied.settings.labels.passed).toBe('ناجح بامتياز');

    // Target now exists: copying again needs overwrite=true.
    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({ cardTitle: 'Edited' }),
    );
    const conflict = await settings
      .copySettings(fx.user, {
        sourceYearId: fx.oldYearId,
        targetYearId: fx.yearId,
      })
      .catch((error: unknown) => error);
    expect(conflict).toBeInstanceOf(ConflictException);
    expect((conflict as ConflictException).getResponse()).toMatchObject({
      code: 'GRADE_CARD_SETTINGS_EXIST',
    });
    expect(
      (await settings.getSettings(fx.user, fx.yearId)).settings.header
        .cardTitle,
    ).toBe('Edited');

    const overwritten = await settings.copySettings(fx.user, {
      sourceYearId: fx.oldYearId,
      targetYearId: fx.yearId,
      overwrite: true,
    });
    expect(overwritten.settings.header.cardTitle).toBe('Old card');

    // Independent copy: editing the target leaves the source untouched.
    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({ cardTitle: 'Target only' }),
    );
    const sourceAfter = await prisma.gradeCardSetting.findFirstOrThrow({
      where: { yearId: fx.oldYearId },
    });
    expect(sourceAfter).toEqual(sourceBefore);
    expect(await prisma.gradeCardSetting.count()).toBe(2);
  });

  it('keeps historical cards on their own year settings and header snapshot', async () => {
    // Save the old year with the profile header, then change the profile.
    const defaults = (await settings.getSettings(fx.user, fx.oldYearId))
      .settings;
    await settings.updateSettings(fx.user, fx.oldYearId, {
      ...defaults.header,
      cardTitle: 'Card 2025',
    });
    await prisma.school.update({
      where: { id: fx.schoolId },
      data: { name: 'Renamed School', logo: `${UPLOAD_BASE}/images/new.png` },
    });

    const oldCard = await dashboard.getGradeCard(fx.user, {
      registrationId: fx.older.registrationId,
    });
    expect(oldCard.cardSettings?.yearId).toBe(fx.oldYearId);
    expect(oldCard.cardSettings?.header).toMatchObject({
      leftSchoolName: 'Cedar Valley School',
      logoUrl: PROFILE_LOGO,
      cardTitle: 'Card 2025',
    });

    // The current year has nothing saved: defaults follow the new profile,
    // and the old year's settings are not borrowed.
    const newCard = await dashboard.getGradeCard(fx.user, {
      registrationId: fx.amal.registrationId,
    });
    expect(newCard.cardSettings?.source).toBe('default');
    expect(newCard.cardSettings?.header.leftSchoolName).toBe('Renamed School');
    expect(newCard.cardSettings?.header.cardTitle).toBe('');

    // A new logo for the new year does not touch the old year's logo.
    await settings.updateSettings(fx.user, fx.yearId, fullSettings());
    expect(
      (await settings.getSettings(fx.user, fx.oldYearId)).settings.header
        .logoUrl,
    ).toBe(PROFILE_LOGO);
  });

  it('validates colours, text, numbers and logo references', async () => {
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        appearance: { headerBackground: 'red' },
      }),
    ).toHaveProperty(['appearance.headerBackground']);
    for (const color of ['#12345', 'url(x)', '#fff;color:red', 'rgb(0,0,0)']) {
      expect(
        await validationError(UpdateGradeCardSettingsDto, {
          appearance: { passedColor: color },
        }),
      ).toHaveProperty(['appearance.passedColor']);
    }
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        labels: { passed: '<script>alert(1)</script>' },
      }),
    ).toHaveProperty(['labels.passed']);
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        appearance: { fontScale: 300, logoSize: 5 },
      }),
    ).toEqual(
      expect.objectContaining({
        'appearance.fontScale': expect.stringMatching(/./) as unknown,
        'appearance.logoSize': expect.stringMatching(/./) as unknown,
      }),
    );
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        labels: { unknown: 'x' },
      }),
    ).toHaveProperty(['labels.unknown']);
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        schoolId: fx.otherSchoolId,
      }),
    ).toHaveProperty('schoolId');
    expect(
      await validationError(CopyGradeCardSettingsDto, {
        sourceYearId: 'x',
        targetYearId: 2,
      }),
    ).toHaveProperty('sourceYearId');

    // Valid input passes the pipe: nulls clear colours, Arabic/French text and
    // multiline addresses are kept.
    const valid = await validate(UpdateGradeCardSettingsDto, {
      leftSchoolAddress: 'Rue 1\nBeyrouth',
      labels: { passed: 'Admis', failed: 'راسب' },
      appearance: {
        headerBackground: null,
        passedColor: '#1A7F5A',
        fontScale: 110,
      },
      visibility: { ranking: true },
    });
    expect(valid.appearance?.headerBackground).toBeNull();
    expect(valid.appearance?.passedColor).toBe('#1A7F5A');

    for (const logoUrl of [
      'https://evil.example.test/logo.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'http://uploads.example.test/myschool/images/a.png',
      '/images/a.png',
      'https://uploads.example.test/other/a.png',
    ]) {
      await expect(
        settings.updateSettings(fx.user, fx.yearId, { logoUrl }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(await prisma.gradeCardSetting.count()).toBe(0);

    // Upload-server URLs and the school's own profile logo are accepted.
    await settings.updateSettings(fx.user, fx.yearId, {
      logoUrl: `${UPLOAD_BASE}/images/logo.png`,
    });
    await settings.updateSettings(fx.user, fx.oldYearId, {
      logoUrl: PROFILE_LOGO,
    });
    expect(await prisma.gradeCardSetting.count()).toBe(2);
  });

  it('never changes calculated grades, and only shows the presentation to parents', async () => {
    const { amal, basel, carla } = fx;
    const { reading, grammar, math, arabic } = fx.courses;
    await grades(fx, reading.id, {
      [amal.registrationId]: 15,
      [basel.registrationId]: 10,
      [carla.registrationId]: 18,
    });
    await grades(fx, grammar.id, {
      [amal.registrationId]: 17,
      [basel.registrationId]: 10,
      [carla.registrationId]: 16,
    });
    await grades(fx, math.id, {
      [amal.registrationId]: 16,
      [basel.registrationId]: 8,
      [carla.registrationId]: 18,
    });
    // Unpublished direct Arabic grade for Carla: hidden from parents.
    await grades(
      fx,
      arabic.id,
      { [carla.registrationId]: 30 },
      { published: false, maxGrade: 40 },
    );

    // Everything except presentation-only fields (settings, rank, absences).
    const strip = (card: object) =>
      JSON.parse(
        JSON.stringify(card, (key, value: unknown) =>
          ['cardSettings', 'absenceDays', 'rank', 'rankedCount'].includes(key)
            ? undefined
            : value,
        ),
      ) as unknown;
    const before = await dashboard.getGradeCard(fx.user, {
      registrationId: amal.registrationId,
    });
    expect(before.gradeTypes[0]).toMatchObject({
      marksSum: 48,
      scaledAverage: 16,
      passed: true,
    });
    expect(before.gradeTypes[0].rank).toBeUndefined();
    expect(before.gradeForm?.gradeBackground).toBe('#abcdef');
    expect(before.cells[`${arabic.id}-${fx.termId}`]?.score).toBe(32);

    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({
        labels: { passed: 'X', failed: 'Y', incomplete: 'Z' },
        visibility: {
          ranking: true,
          totalGrades: false,
          average: false,
          result: false,
        },
      }),
    );
    const after = await dashboard.getGradeCard(fx.user, {
      registrationId: amal.registrationId,
    });
    expect(strip(after as never)).toEqual(strip(before as never));
    expect(after.cardSettings?.labels.passed).toBe('X');

    // Ranking: Carla 60 (direct 30/40 + math 18 → 48/60 = 16; internal
    // card uses the direct grade), Amal 16, Basel 9.33 → Carla & Amal tie.
    const carlaCard = await dashboard.getGradeCard(fx.user, {
      registrationId: carla.registrationId,
    });
    const ranks = [after, carlaCard].map((card) => card.gradeTypes[0].rank);
    expect(ranks).toEqual([1, 1]);
    expect(after.gradeTypes[0].rankedCount).toBe(3);

    // Parent / online card: presentation settings only, no ids or metadata;
    // publication rules unchanged (Carla's unpublished direct grade is not
    // used, so the parent-side ranking only counts published values).
    const parentUser = {
      id: fx.parentPersonId,
      username: 'parent',
      role: 'parent',
      parentId: fx.parentId,
      sessionId: 'p',
    } as AuthenticatedParent;
    const external = await parentService.getGradeCard(parentUser, {
      registrationId: amal.registrationId,
    });
    expect(Object.keys(external.cardSettings ?? {}).sort()).toEqual(
      [
        'appearance',
        'footerText',
        'header',
        'labels',
        'source',
        'visibility',
        'yearId',
      ].sort(),
    );
    expect(JSON.stringify(external.cardSettings)).not.toMatch(
      /schoolId|updatedAt|createdAt/,
    );
    expect(external.cardSettings?.labels.passed).toBe('X');
    expect(external.conflictWarnings).toEqual([]);
    expect(external.gradeTypes[0].scaledAverage).toBe(16);
    expect(external.gradeTypes[0].rank).toBe(1);
    // The parent of Amal cannot open Basel's card.
    await expect(
      parentService.getGradeCard(parentUser, {
        registrationId: basel.registrationId,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // School visibility switch still hides grades; ranking is not computed.
    await prisma.school.update({
      where: { id: fx.schoolId },
      data: { gradesVisibleToParentsAndStudents: false },
    });
    const hidden = await parentService.getGradeCard(parentUser, {
      registrationId: amal.registrationId,
    });
    expect(hidden.gradesAvailable).toBe(false);
    expect(hidden.cells).toEqual({});
    expect(hidden.gradeTypes[0].rank).toBeUndefined();
    expect(hidden.cardSettings?.header.rightSchoolName).toBe(
      'مدرسة وادي الأرز',
    );
  });

  it('counts absence days from daily attendance only, and not per-course attendance', async () => {
    await settings.updateSettings(fx.user, fx.yearId, fullSettings());
    const register = async (
      date: string,
      status: 'absent' | 'excused' | 'late' | 'present',
      courseId: number | null = null,
    ) => {
      const attendance = await prisma.attendance.create({
        data: {
          date: new Date(date),
          sectionId: fx.sectionId,
          courseId,
          personId: fx.creatorId,
        },
      });
      await prisma.attendanceDetail.create({
        data: {
          attendanceId: attendance.id,
          studentId: fx.amal.studentId,
          status,
        },
      });
    };
    await register('2026-10-01', 'absent');
    await register('2026-10-02', 'excused');
    await register('2026-10-03', 'late');
    await register('2026-10-04', 'present');
    await register('2026-10-05', 'absent', fx.courses.math.id);

    const card = await dashboard.getGradeCard(fx.user, {
      registrationId: fx.amal.registrationId,
    });
    expect(card.absenceDays).toBe(2);

    await prisma.school.update({
      where: { id: fx.schoolId },
      data: { attendanceMode: 'teacher_course' },
    });
    const perCourse = await dashboard.getGradeCard(fx.user, {
      registrationId: fx.amal.registrationId,
    });
    expect(perCourse.absenceDays).toBeNull();
  });

  it('gives the class report the settings of the section’s academic year', async () => {
    await settings.updateSettings(
      fx.user,
      fx.oldYearId,
      fullSettings({ cardTitle: 'Old' }),
    );
    const current = await dashboard.getClassGradeReport(fx.user, {
      classId: fx.classId,
      sectionId: fx.sectionId,
    });
    expect(current.cardSettings.source).toBe('default');
    expect(current.gradeForm?.gradeBackground).toBe('#abcdef');
    const old = await dashboard.getClassGradeReport(fx.user, {
      classId: fx.classId,
      sectionId: fx.oldSectionId,
    });
    expect(old.cardSettings.header.cardTitle).toBe('Old');
    // An unsafe Grade Form background never reaches the client.
    expect(old.gradeForm?.gradeBackground).toBeNull();
  });

  it('saves layout overrides and labels, restores them on reload, and keeps the Grade Form otherwise', async () => {
    // No override: defaults are "form", signatures shown.
    const initial = await settings.getSettings(fx.user, fx.yearId);
    expect(initial.settings.appearance).toMatchObject({
      direction: 'form',
      tableOrientation: 'form',
    });
    expect(initial.settings.visibility).toMatchObject({
      parentSignature: true,
      schoolSignature: true,
      signatureBoxes: true,
    });

    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({
        labels: {
          studentName: 'اسم الطالب',
          classSection: 'الصف والشعبة',
          courses: 'المواد',
          parentSignature: 'إمضاء الأهل',
          schoolSignature: 'إمضاء المدرسة',
        },
        appearance: { direction: 'ltr', tableOrientation: 'course_on_top' },
        visibility: { schoolSignature: false },
      }),
    );
    // "Reload": a fresh read returns exactly what was saved.
    const reloaded = await settings.getSettings(fx.user, fx.yearId);
    expect(reloaded.settings.appearance).toMatchObject({
      direction: 'ltr',
      tableOrientation: 'course_on_top',
    });
    expect(reloaded.settings.labels).toMatchObject({
      studentName: 'اسم الطالب',
      classSection: 'الصف والشعبة',
      courses: 'المواد',
    });
    // An explicit "off" is respected; the other signature keeps its default.
    expect(reloaded.settings.visibility.schoolSignature).toBe(false);
    expect(reloaded.settings.visibility.parentSignature).toBe(true);

    // The Grade Form record itself is never modified.
    const form = await prisma.gradeForm.findFirstOrThrow({
      where: { yearId: fx.yearId },
      select: { direction: true, tableFormat: true },
    });
    expect(form).toEqual({ direction: 'rtl', tableFormat: 'standard' });

    // The old year has no override and keeps its Grade Form behaviour.
    const oldYear = await settings.getSettings(fx.user, fx.oldYearId);
    expect(oldYear.settings.appearance.direction).toBe('form');

    // Invalid values are rejected by the API.
    expect(
      await validationError(UpdateGradeCardSettingsDto, {
        appearance: { direction: 'up', tableOrientation: 'diagonal' },
      }),
    ).toEqual(
      expect.objectContaining({
        'appearance.direction': expect.stringMatching(/./) as unknown,
        'appearance.tableOrientation': expect.stringMatching(/./) as unknown,
      }),
    );
  });

  it('delivers the year settings to the public online (parent) card', async () => {
    await settings.updateSettings(
      fx.user,
      fx.yearId,
      fullSettings({
        labels: { studentName: 'Nom complet', courses: 'Matières' },
        appearance: { direction: 'rtl', tableOrientation: 'grade_on_top' },
      }),
    );
    // A different school with the same year title is unaffected.
    await settings.updateSettings(fx.otherUser, fx.otherYearId, {
      labels: { studentName: 'Other school' },
      appearance: { direction: 'ltr' },
    });
    const parentUser = {
      id: fx.parentPersonId,
      username: 'parent',
      role: 'parent',
      parentId: fx.parentId,
      sessionId: 'p',
    } as AuthenticatedParent;
    const external = await parentService.getGradeCard(parentUser, {
      registrationId: fx.amal.registrationId,
    });
    expect(external.cardSettings?.yearId).toBe(fx.yearId);
    expect(external.cardSettings?.labels).toMatchObject({
      studentName: 'Nom complet',
      courses: 'Matières',
    });
    expect(external.cardSettings?.appearance).toMatchObject({
      direction: 'rtl',
      tableOrientation: 'grade_on_top',
    });
    expect(external.cardSettings?.visibility.parentSignature).toBe(true);
    // The API keeps reporting the Grade Form values; the override is applied
    // by the shared card renderer (Flutter clients are unaffected).
    expect(external.gradeForm?.direction).toBe('rtl');
  });
});
