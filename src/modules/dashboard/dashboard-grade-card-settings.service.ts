import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  CopyGradeCardSettingsDto,
  GradeCardSettingsResponseDto,
  UpdateGradeCardSettingsDto,
} from './dto/dashboard-grade-card-settings.dto';
import {
  DEFAULT_GRADE_CARD_APPEARANCE,
  DEFAULT_GRADE_CARD_VISIBILITY,
  isAllowedLogoUrl,
  normalizeAppearance,
  normalizeLabels,
  normalizeVisibility,
  resolveGradeCardPresentation,
  type GradeCardPresentation,
  type SchoolProfileForCard,
} from './grade-card-settings';

const SETTING_SELECT = {
  yearId: true,
  leftSchoolName: true,
  rightSchoolName: true,
  leftSchoolAddress: true,
  rightSchoolAddress: true,
  leftSchoolPhones: true,
  rightSchoolPhones: true,
  logoUrl: true,
  slogan: true,
  cardTitle: true,
  footerText: true,
  labels: true,
  appearance: true,
  visibility: true,
  updatedAt: true,
} satisfies Prisma.GradeCardSettingSelect;

type GradeCardSettingsClient = Pick<
  PrismaService,
  'gradeCardSetting' | 'school'
>;

/**
 * Effective presentation settings for the academic year of the card being
 * rendered (never the school's current year). Shared by the individual card,
 * the parent/online card, bulk printing and the class report. Read-only.
 */
export async function loadGradeCardPresentation(
  prisma: GradeCardSettingsClient,
  schoolId: number,
  yearId: number,
): Promise<GradeCardPresentation> {
  const [row, school] = await Promise.all([
    prisma.gradeCardSetting.findUnique({
      where: { schoolId_yearId: { schoolId, yearId } },
      select: SETTING_SELECT,
    }),
    prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true, logo: true, phone: true, address: true },
    }),
  ]);
  return resolveGradeCardPresentation(
    yearId,
    row,
    school ?? { name: '', logo: null, phone: null, address: null },
  );
}

@Injectable()
export class DashboardGradeCardSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async getSettings(
    user: AuthenticatedSchool,
    yearId: number,
  ): Promise<GradeCardSettingsResponseDto> {
    await this.assertYear(user.schoolId, yearId);
    return this.buildResponse(user.schoolId, yearId);
  }

  async updateSettings(
    user: AuthenticatedSchool,
    yearId: number,
    dto: UpdateGradeCardSettingsDto,
  ): Promise<GradeCardSettingsResponseDto> {
    const schoolId = user.schoolId;
    await this.assertYear(schoolId, yearId);
    const logoUrl = dto.logoUrl?.trim() || null;
    if (logoUrl) {
      await this.assertLogo(schoolId, logoUrl);
    }
    const data = {
      leftSchoolName: dto.leftSchoolName?.trim() ?? '',
      rightSchoolName: dto.rightSchoolName?.trim() ?? '',
      leftSchoolAddress: dto.leftSchoolAddress?.trim() ?? '',
      rightSchoolAddress: dto.rightSchoolAddress?.trim() ?? '',
      leftSchoolPhones: dto.leftSchoolPhones?.trim() ?? '',
      rightSchoolPhones: dto.rightSchoolPhones?.trim() ?? '',
      logoUrl,
      slogan: dto.slogan?.trim() ?? '',
      cardTitle: dto.cardTitle?.trim() ?? '',
      footerText: dto.footerText?.trim() ?? '',
      labels: normalizeLabels(dto.labels ?? {}),
      appearance: normalizeAppearance({
        ...DEFAULT_GRADE_CARD_APPEARANCE,
        ...(dto.appearance ?? {}),
      }),
      visibility: normalizeVisibility({
        ...DEFAULT_GRADE_CARD_VISIBILITY,
        ...(dto.visibility ?? {}),
      }),
    };
    // One row per (school, year): INSERT … ON CONFLICT on the unique key, so
    // two concurrent first saves cannot create two rows.
    await this.prisma.gradeCardSetting.upsert({
      where: { schoolId_yearId: { schoolId, yearId } },
      create: { schoolId, yearId, ...data },
      update: data,
    });
    return this.buildResponse(schoolId, yearId);
  }

  /**
   * Copies one saved year onto another year of the same school. The source is
   * only read. Existing target settings are replaced only with overwrite=true.
   * Settings hold no student data or grades, so none can be copied.
   */
  async copySettings(
    user: AuthenticatedSchool,
    dto: CopyGradeCardSettingsDto,
  ): Promise<GradeCardSettingsResponseDto> {
    const schoolId = user.schoolId;
    if (dto.sourceYearId === dto.targetYearId) {
      throw new BadRequestException(
        'Choose a different academic year to copy from',
      );
    }
    await this.assertYear(schoolId, dto.sourceYearId);
    await this.assertYear(schoolId, dto.targetYearId);

    const source = await this.prisma.gradeCardSetting.findUnique({
      where: {
        schoolId_yearId: { schoolId, yearId: dto.sourceYearId },
      },
      select: SETTING_SELECT,
    });
    if (!source) {
      throw new NotFoundException(
        'No grade card settings are saved for the source academic year',
      );
    }
    // Presentation fields only: no ids, owner, year or timestamps.
    const data = {
      leftSchoolName: source.leftSchoolName,
      rightSchoolName: source.rightSchoolName,
      leftSchoolAddress: source.leftSchoolAddress,
      rightSchoolAddress: source.rightSchoolAddress,
      leftSchoolPhones: source.leftSchoolPhones,
      rightSchoolPhones: source.rightSchoolPhones,
      logoUrl: source.logoUrl,
      slogan: source.slogan,
      cardTitle: source.cardTitle,
      footerText: source.footerText,
      labels: source.labels as Prisma.InputJsonValue,
      appearance: source.appearance as Prisma.InputJsonValue,
      visibility: source.visibility as Prisma.InputJsonValue,
    };
    const where = {
      schoolId_yearId: { schoolId, yearId: dto.targetYearId },
    };

    if (dto.overwrite) {
      await this.prisma.gradeCardSetting.upsert({
        where,
        create: { schoolId, yearId: dto.targetYearId, ...data },
        update: data,
      });
    } else {
      try {
        // create() fails on the unique key if the target already has settings,
        // even when another admin saved them a moment ago.
        await this.prisma.gradeCardSetting.create({
          data: { schoolId, yearId: dto.targetYearId, ...data },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'GRADE_CARD_SETTINGS_EXIST',
            message:
              'Grade card settings already exist for the target academic year. Confirm to overwrite them.',
          });
        }
        throw error;
      }
    }
    return this.buildResponse(schoolId, dto.targetYearId);
  }

  private async buildResponse(
    schoolId: number,
    yearId: number,
  ): Promise<GradeCardSettingsResponseDto> {
    const [school, row, years, savedYears] = await Promise.all([
      this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { name: true, logo: true, phone: true, address: true },
      }),
      this.prisma.gradeCardSetting.findUnique({
        where: { schoolId_yearId: { schoolId, yearId } },
        select: SETTING_SELECT,
      }),
      this.prisma.year.findMany({
        where: { schoolId },
        select: { id: true, title: true, isCurrent: true },
        orderBy: [{ title: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.gradeCardSetting.findMany({
        where: { schoolId },
        select: { yearId: true },
      }),
    ]);
    if (!school) {
      throw new NotFoundException('School not found');
    }
    const saved = new Set(savedYears.map((item) => item.yearId));
    const yearList = years.map((year) => ({
      ...year,
      hasSettings: saved.has(year.id),
    }));
    const profile: SchoolProfileForCard = school;
    return {
      year: yearList.find((year) => year.id === yearId)!,
      saved: row != null,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      settings: resolveGradeCardPresentation(yearId, row, profile),
      schoolProfile: profile,
      years: yearList,
    };
  }

  /** The year must belong to the authenticated school (tenant from the token). */
  private async assertYear(schoolId: number, yearId: number): Promise<void> {
    const year = await this.prisma.year.findFirst({
      where: { id: yearId, schoolId },
      select: { id: true },
    });
    if (!year) {
      throw new NotFoundException('Academic year not found');
    }
  }

  private async assertLogo(schoolId: number, logoUrl: string): Promise<void> {
    const [school, details, savedLogos] = await Promise.all([
      this.prisma.school.findUnique({
        where: { id: schoolId },
        select: { logo: true },
      }),
      this.prisma.schoolDetail.findUnique({
        where: { schoolId },
        select: { logo: true },
      }),
      this.prisma.gradeCardSetting.findMany({
        where: { schoolId, logoUrl: { not: null } },
        select: { logoUrl: true },
      }),
    ]);
    const publicBase = this.config.get<string>('upload.publicBase') ?? '';
    const known = [
      school?.logo,
      details?.logo,
      ...savedLogos.map((row) => row.logoUrl),
    ];
    if (!isAllowedLogoUrl(logoUrl, publicBase, known)) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: [
          'logoUrl must be an image uploaded through the school upload service',
        ],
        fieldErrors: {
          logoUrl:
            'Upload the logo here, or choose the school profile logo. External links are not accepted.',
        },
      });
    }
  }
}
