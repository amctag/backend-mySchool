import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CreateDashboardGradeFormDto } from './dto/create-dashboard-grade-form.dto';
import { DashboardGradeFormClassesCoursesResponseDto } from './dto/dashboard-grade-form-classes-courses-response.dto';
import { DashboardGradeFormsQueryDto } from './dto/dashboard-grade-forms-query.dto';
import {
  DashboardGradeFormDetailDto,
  DashboardGradeFormItemDto,
  DashboardGradeFormsResponseDto,
} from './dto/dashboard-grade-forms-response.dto';
import { DashboardGradeFormDetailsListResponseDto } from './dto/dashboard-grade-form-details-response.dto';
import { DashboardGradeFormByClassResponseDto } from './dto/dashboard-grade-form-by-class-response.dto';
import { SaveDashboardGradeFormDetailDto } from './dto/save-dashboard-grade-form-detail.dto';
import { SaveDashboardGradeFormExpressionDto } from './dto/save-dashboard-grade-form-expression.dto';
import { SaveDashboardGradeFormExpressionsDto } from './dto/save-dashboard-grade-form-expressions.dto';
import { UpdateDashboardGradeFormClassesDto } from './dto/update-dashboard-grade-form-classes.dto';
import { UpdateDashboardGradeFormDto } from './dto/update-dashboard-grade-form.dto';
import {
  buildExpressionEdges,
  findCircularSource,
  wouldCreateCycle,
} from './grade-form-expression-graph';

const gradeFormInclude = {
  year: { select: { id: true, title: true } },
  classes: {
    include: {
      class: { select: { id: true, className: true } },
    },
    orderBy: [{ class: { className: 'asc' } }],
  },
} satisfies Prisma.GradeFormInclude;

const gradeFormDetailPercentagesInclude = {
  where: { status: true, sourceGradeTypeId: { not: null } },
  include: {
    sourceGradeType: { select: { id: true, title: true } },
  },
  orderBy: [{ id: 'asc' }],
} satisfies Prisma.GradeFormDetail$percentagesArgs;

type GradeFormRecord = Prisma.GradeFormGetPayload<{
  include: typeof gradeFormInclude;
}>;

type ExpressionTypeOption = {
  id: number;
  title: string;
  /** Already in the saved expression of the edited type. */
  used: boolean;
  position: number;
  isCalculated: boolean;
  /** Already depends on the edited type. */
  circular: boolean;
  /** Assigned to this grade form (as a visible or hidden row). */
  inForm: boolean;
  /** A visible column of this grade form. */
  visibleColumn: boolean;
  /** Calculated type without a formula on this form: not selectable. */
  calculatedOutsideForm: boolean;
};

@Injectable()
export class DashboardGradeFormsService {
  constructor(private readonly prisma: PrismaService) {}

  async listGradeForms(
    user: AuthenticatedSchool,
    query: DashboardGradeFormsQueryDto,
  ): Promise<DashboardGradeFormsResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    const yearId =
      query.yearId ?? (await this.currentYearId(user.schoolId)) ?? undefined;
    const where = this.buildWhere(user.schoolId, { ...query, yearId });
    const orderBy = this.buildOrderBy(query.sortBy, query.sortOrder);

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.gradeForm.count({ where }),
      this.prisma.gradeForm.findMany({
        where,
        include: {
          ...gradeFormInclude,
          _count: { select: { details: true } },
        },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      items: rows.map((row) => this.toListItem(row)),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async getGradeForm(
    user: AuthenticatedSchool,
    id: number,
  ): Promise<DashboardGradeFormDetailDto> {
    const row = await this.findGradeFormForSchool(user.schoolId, id);
    const detailCount = await this.prisma.gradeFormDetail.count({
      where: { gradeFormId: id },
    });
    return this.toFormDetail(row, detailCount);
  }

  async getGradeFormByClass(
    user: AuthenticatedSchool,
    classId: number,
    yearId: number,
  ): Promise<DashboardGradeFormByClassResponseDto> {
    await this.assertClassesForSchool(user.schoolId, [classId]);
    await this.assertYearForSchool(user.schoolId, yearId);

    const row = await this.prisma.gradeForm.findFirst({
      where: {
        schoolId: user.schoolId,
        yearId,
        status: true,
        classes: { some: { classId } },
      },
      include: gradeFormInclude,
      orderBy: [{ id: 'desc' }],
    });

    if (!row) {
      return { gradeForm: null, details: [] };
    }

    const details = await this.prisma.gradeFormDetail.findMany({
      where: {
        gradeFormId: row.id,
        status: true,
        isVisible: true,
      },
      include: {
        gradeType: { select: { id: true, title: true } },
        percentages: gradeFormDetailPercentagesInclude,
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });

    const detailCount = details.length;

    return {
      gradeForm: this.toFormDetail(row, detailCount),
      details: details.map((item) => this.toDetailRow(item)),
    };
  }

  async createGradeForm(
    user: AuthenticatedSchool,
    body: CreateDashboardGradeFormDto,
  ): Promise<DashboardGradeFormDetailDto> {
    await this.assertYearForSchool(user.schoolId, body.yearId);
    await this.assertClassesForSchool(user.schoolId, body.classIds ?? []);

    const created = await this.prisma.gradeForm.create({
      data: {
        schoolId: user.schoolId,
        title: body.title.trim(),
        yearId: body.yearId,
        gradeBackground: body.gradeBackground?.trim() || null,
        average: body.average ?? 0,
        minimum: body.minimum ?? 0,
        direction: body.direction ?? 'ltr',
        tableFormat: body.tableFormat ?? 'grade_on_top',
        gradeFormatId: body.gradeFormatId,
        status: body.status ?? true,
        ...(body.classIds?.length
          ? {
              classes: {
                create: body.classIds.map((classId) => ({ classId })),
              },
            }
          : {}),
      } as unknown as Prisma.GradeFormUncheckedCreateInput,
      include: gradeFormInclude,
    });

    return this.toFormDetail(created as GradeFormRecord, 0);
  }

  async updateGradeForm(
    user: AuthenticatedSchool,
    id: number,
    body: UpdateDashboardGradeFormDto,
  ): Promise<DashboardGradeFormDetailDto> {
    await this.findGradeFormForSchool(user.schoolId, id);

    if (body.yearId !== undefined) {
      await this.assertYearForSchool(user.schoolId, body.yearId);
    }
    if (body.classIds !== undefined) {
      await this.assertClassesForSchool(user.schoolId, body.classIds);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.gradeForm.update({
        where: { id },
        data: {
          ...(body.title !== undefined ? { title: body.title.trim() } : {}),
          ...(body.yearId !== undefined ? { yearId: body.yearId } : {}),
          ...(body.gradeBackground !== undefined
            ? { gradeBackground: body.gradeBackground.trim() || null }
            : {}),
          ...(body.average !== undefined ? { average: body.average } : {}),
          ...(body.minimum !== undefined ? { minimum: body.minimum } : {}),
          ...(body.direction !== undefined ? { direction: body.direction } : {}),
          ...(body.tableFormat !== undefined
            ? { tableFormat: body.tableFormat }
            : {}),
          ...(body.gradeFormatId !== undefined
            ? { gradeFormatId: body.gradeFormatId }
            : {}),
          ...(body.status !== undefined ? { status: body.status } : {}),
        } as unknown as Prisma.GradeFormUncheckedUpdateInput,
      });

      if (body.classIds !== undefined) {
        await tx.gradeFormClass.deleteMany({ where: { gradeFormId: id } });
        if (body.classIds.length > 0) {
          await tx.gradeFormClass.createMany({
            data: body.classIds.map((classId) => ({
              gradeFormId: id,
              classId,
            })),
          });
        }
      }
    });

    const detailCount = await this.prisma.gradeFormDetail.count({
      where: { gradeFormId: id },
    });
    const row = await this.findGradeFormForSchool(user.schoolId, id);
    return this.toFormDetail(row, detailCount);
  }

  async deleteGradeForm(
    user: AuthenticatedSchool,
    id: number,
  ): Promise<void> {
    await this.findGradeFormForSchool(user.schoolId, id);
    await this.prisma.gradeForm.delete({ where: { id } });
  }

  async getGradeFormClassesCourses(
    user: AuthenticatedSchool,
    id: number,
    previewClassIds?: number[],
  ): Promise<DashboardGradeFormClassesCoursesResponseDto> {
    const row = await this.findGradeFormForSchool(user.schoolId, id);
    const savedClassIds = row.classes.map((item) => item.classId);
    const activeClassIds = previewClassIds ?? savedClassIds;

    const classes = await this.prisma.class.findMany({
      where: { stage: { schoolId: user.schoolId } },
      select: { id: true, className: true },
      orderBy: [{ position: 'asc' }, { className: 'asc' }],
    });

    const classCourses =
      activeClassIds.length > 0
        ? await this.prisma.classCourse.findMany({
            where: {
              classId: { in: activeClassIds },
              yearId: row.yearId,
              status: true,
            },
            include: {
              course: { select: { id: true, title: true } },
              class: { select: { className: true } },
            },
            orderBy: [{ course: { title: 'asc' } }],
          })
        : [];

    const coursesById = new Map<
      number,
      { courseTitle: string; classNames: Set<string> }
    >();

    for (const item of classCourses) {
      const existing = coursesById.get(item.courseId);
      if (existing) {
        existing.classNames.add(item.class.className);
        continue;
      }
      coursesById.set(item.courseId, {
        courseTitle: item.course.title,
        classNames: new Set([item.class.className]),
      });
    }

    return {
      gradeFormId: row.id,
      title: row.title,
      yearId: row.year.id,
      yearTitle: row.year.title,
      classIds: savedClassIds,
      classes,
      courses: [...coursesById.entries()].map(([courseId, course]) => ({
        courseId,
        courseTitle: course.courseTitle,
        classNames: [...course.classNames].sort((a, b) => a.localeCompare(b)),
      })),
    };
  }

  async updateGradeFormClasses(
    user: AuthenticatedSchool,
    id: number,
    body: UpdateDashboardGradeFormClassesDto,
  ): Promise<DashboardGradeFormClassesCoursesResponseDto> {
    await this.findGradeFormForSchool(user.schoolId, id);
    await this.assertClassesForSchool(user.schoolId, body.classIds);

    await this.prisma.$transaction(async (tx) => {
      await tx.gradeFormClass.deleteMany({ where: { gradeFormId: id } });
      if (body.classIds.length > 0) {
        await tx.gradeFormClass.createMany({
          data: body.classIds.map((classId) => ({
            gradeFormId: id,
            classId,
          })),
        });
      }
    });

    return this.getGradeFormClassesCourses(user, id);
  }

  async listGradeFormDetails(
    user: AuthenticatedSchool,
    gradeFormId: number,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    const form = await this.findGradeFormForSchool(user.schoolId, gradeFormId);

    const items = await this.prisma.gradeFormDetail.findMany({
      where: { gradeFormId },
      include: {
        gradeType: { select: { id: true, title: true } },
        percentages: gradeFormDetailPercentagesInclude,
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });

    return {
      gradeFormId: form.id,
      title: form.title,
      items: items.map((item) => this.toDetailRow(item)),
    };
  }

  /**
   * Expression sources: the school's whole grade type catalogue (active
   * school and global types, as on /grades/by-type), not only the rows of
   * this form, so hidden ingredients (quizzes, exams) can be combined without
   * becoming grade card columns. This form's rows come first in form order,
   * then the rest of the catalogue in catalogue order. Not paginated.
   *
   * Excluded: the edited type. Flagged (shown, not selectable): types that
   * already depend on the edited one (circular) and calculated types that are
   * not on this form (this form has no formula for them, so they have no value).
   */
  async listGradeFormExpressionTypes(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
  ): Promise<{ items: ExpressionTypeOption[]; total: number }> {
    const detail = await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );
    const [{ details, edges }, catalogue] = await Promise.all([
      this.loadExpressionGraph(gradeFormId),
      this.loadGradeTypeCatalogue(user.schoolId),
    ]);
    const used = new Set(
      details
        .filter((row) => row.id === detailId)
        .flatMap((row) => row.sources),
    );
    const formRows = new Map<number, (typeof details)[number]>();
    for (const row of details) {
      if (!formRows.has(row.gradeTypeId)) {
        formRows.set(row.gradeTypeId, row);
      }
    }

    const options = new Map<number, ExpressionTypeOption>();
    const add = (type: {
      id: number;
      title: string;
      isAbstract: boolean;
      position: number;
    }) => {
      if (type.id === detail.gradeTypeId || options.has(type.id)) {
        return;
      }
      const row = formRows.get(type.id);
      options.set(type.id, {
        id: type.id,
        title: type.title,
        used: used.has(type.id),
        position: type.position,
        isCalculated: type.isAbstract || (row?.sources.length ?? 0) > 0,
        circular: wouldCreateCycle(detail.gradeTypeId, type.id, edges),
        inForm: row != null,
        visibleColumn: row?.isVisible === true,
        calculatedOutsideForm: row == null && type.isAbstract,
      });
    };
    for (const row of details) {
      add({
        id: row.gradeTypeId,
        title: row.title,
        isAbstract: row.isAbstract,
        position: row.position,
      });
    }
    for (const type of catalogue) {
      add(type);
    }
    const items = [...options.values()];
    return { items, total: items.length };
  }

  /** Active grade types of the school plus global ones (the /grades/by-type list). */
  private loadGradeTypeCatalogue(schoolId: number) {
    return this.prisma.gradeType.findMany({
      where: { status: true, OR: [{ schoolId }, { schoolId: null }] },
      select: { id: true, title: true, isAbstract: true, position: true },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * A source must be an active grade type of this school (or a global one).
   * It does not have to be a row or visible column of this form. A
   * calculated type is accepted only when this form holds its formula.
   */
  private async assertExpressionSource(
    schoolId: number,
    gradeFormId: number,
    sourceGradeTypeId: number,
  ): Promise<void> {
    const type = await this.prisma.gradeType.findFirst({
      where: {
        id: sourceGradeTypeId,
        status: true,
        OR: [{ schoolId }, { schoolId: null }],
      },
      select: { id: true, title: true, isAbstract: true },
    });
    if (!type) {
      throw new BadRequestException('Grade type not found');
    }
    if (type.isAbstract) {
      const inForm = await this.prisma.gradeFormDetail.findFirst({
        where: { gradeFormId, gradeTypeId: sourceGradeTypeId },
        select: { id: true },
      });
      if (!inForm) {
        throw new BadRequestException(
          `"${type.title}" is a calculated grade type that is not part of this grade form, so it has no value here`,
        );
      }
    }
  }

  /** Form details in form order with their active expression sources. */
  private async loadExpressionGraph(gradeFormId: number) {
    const rows = await this.prisma.gradeFormDetail.findMany({
      where: { gradeFormId },
      select: {
        id: true,
        gradeTypeId: true,
        position: true,
        isVisible: true,
        gradeType: { select: { title: true, isAbstract: true } },
        percentages: {
          where: { status: true, sourceGradeTypeId: { not: null } },
          select: { sourceGradeTypeId: true },
        },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    const details = rows.map((row) => ({
      id: row.id,
      gradeTypeId: row.gradeTypeId,
      position: row.position,
      isVisible: row.isVisible,
      title: row.gradeType.title,
      isAbstract: row.gradeType.isAbstract,
      sources: row.percentages
        .map((item) => item.sourceGradeTypeId)
        .filter((id): id is number => id != null),
    }));
    return { details, edges: buildExpressionEdges(details) };
  }

  /** Rejects an expression that would make grade types depend on themselves. */
  private async assertNoCircularExpression(
    gradeFormId: number,
    targetGradeTypeId: number,
    sourceGradeTypeIds: number[],
  ): Promise<void> {
    const { details, edges } = await this.loadExpressionGraph(gradeFormId);
    const circular = findCircularSource(
      targetGradeTypeId,
      sourceGradeTypeIds,
      edges,
    );
    if (circular != null) {
      const title =
        details.find((row) => row.gradeTypeId === circular)?.title ??
        `#${circular}`;
      throw new BadRequestException(
        `"${title}" already depends on this grade type, so it cannot be used in its expression (circular dependency)`,
      );
    }
  }

  async listGradeFormExpressions(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
  ): Promise<{
    items: Array<{
      id: number;
      sourceGradeTypeId: number;
      sourceGradeTypeTitle: string;
      percentage: number;
    }>;
  }> {
    await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );

    const rows = await this.prisma.gradeFormPercentage.findMany({
      where: {
        gradeFormatDetailId: detailId,
        status: true,
        sourceGradeTypeId: { not: null },
      },
      include: {
        sourceGradeType: { select: { id: true, title: true } },
      },
      orderBy: [{ id: 'asc' }],
    });

    return {
      items: rows.flatMap((row) => {
        if (row.sourceGradeTypeId == null || row.sourceGradeType == null) {
          return [];
        }
        return [
          {
            id: row.id,
            sourceGradeTypeId: row.sourceGradeTypeId,
            sourceGradeTypeTitle: row.sourceGradeType.title,
            percentage: Number(row.percentage),
          },
        ];
      }),
    };
  }

  async createGradeFormDetail(
    user: AuthenticatedSchool,
    gradeFormId: number,
    body: SaveDashboardGradeFormDetailDto,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    await this.findGradeFormForSchool(user.schoolId, gradeFormId);
    await this.assertGradeTypeForSchool(user.schoolId, body.gradeTypeId);

    await this.prisma.gradeFormDetail.create({
      data: {
        gradeFormId,
        gradeTypeId: body.gradeTypeId,
        position: body.position ?? 0,
        status: body.status ?? true,
        isVisible: body.isVisible ?? true,
        ...(body.percentage !== undefined
          ? {
              percentages: {
                create: {
                  percentage: body.percentage,
                  status: true,
                },
              },
            }
          : {}),
      },
    });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  async updateGradeFormDetail(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
    body: SaveDashboardGradeFormDetailDto,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );
    await this.assertGradeTypeForSchool(user.schoolId, body.gradeTypeId);

    await this.prisma.$transaction(async (tx) => {
      await tx.gradeFormDetail.update({
        where: { id: detailId },
        data: {
          gradeTypeId: body.gradeTypeId,
          position: body.position ?? 0,
          status: body.status ?? true,
          isVisible: body.isVisible ?? true,
        },
      });

      if (body.percentage !== undefined) {
        await this.upsertDetailPercentage(tx, detailId, body.percentage);
      }
    });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  async deleteGradeFormDetail(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );

    await this.prisma.gradeFormDetail.delete({ where: { id: detailId } });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  async replaceGradeFormExpressions(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
    body: SaveDashboardGradeFormExpressionsDto,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    const detail = await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );

    const sourceIds = body.items.map((item) => item.sourceGradeTypeId);
    if (new Set(sourceIds).size !== sourceIds.length) {
      throw new BadRequestException(
        'Each related grade type can only appear once in the expression',
      );
    }

    const total =
      Math.round(
        body.items.reduce((sum, item) => sum + item.percentage, 0) * 100,
      ) / 100;
    if (total !== 100) {
      throw new BadRequestException('Expression total must equal 100%');
    }

    for (const item of body.items) {
      if (item.sourceGradeTypeId === detail.gradeTypeId) {
        throw new BadRequestException(
          'Expression cannot use the same grade type as this detail',
        );
      }
      await this.assertExpressionSource(
        user.schoolId,
        gradeFormId,
        item.sourceGradeTypeId,
      );
    }

    await this.assertNoCircularExpression(
      gradeFormId,
      detail.gradeTypeId,
      sourceIds,
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.gradeFormPercentage.deleteMany({
        where: { gradeFormatDetailId: detailId },
      });
      await tx.gradeFormPercentage.createMany({
        data: body.items.map((item) => ({
          gradeFormatDetailId: detailId,
          sourceGradeTypeId: item.sourceGradeTypeId,
          percentage: item.percentage,
          status: true,
        })),
      });
    });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  async createGradeFormExpression(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
    body: SaveDashboardGradeFormExpressionDto,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    const detail = await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );
    await this.assertGradeTypeForSchool(user.schoolId, body.sourceGradeTypeId);

    if (body.sourceGradeTypeId === detail.gradeTypeId) {
      throw new BadRequestException(
        'Expression cannot use the same grade type as this detail',
      );
    }

    await this.assertExpressionSource(
      user.schoolId,
      gradeFormId,
      body.sourceGradeTypeId,
    );

    const existing = await this.prisma.gradeFormPercentage.findFirst({
      where: {
        gradeFormatDetailId: detailId,
        sourceGradeTypeId: body.sourceGradeTypeId,
        status: true,
      },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException(
        'This grade type is already in the expression',
      );
    }

    const current = await this.prisma.gradeFormPercentage.findMany({
      where: {
        gradeFormatDetailId: detailId,
        status: true,
        sourceGradeTypeId: { not: null },
      },
      select: { sourceGradeTypeId: true },
    });
    await this.assertNoCircularExpression(gradeFormId, detail.gradeTypeId, [
      ...current
        .map((row) => row.sourceGradeTypeId)
        .filter((id): id is number => id != null),
      body.sourceGradeTypeId,
    ]);

    const currentTotal = await this.sumExpressionPercentages(detailId);
    if (currentTotal + body.percentage > 100) {
      throw new BadRequestException('Total cannot exceed 100%');
    }

    await this.prisma.gradeFormPercentage.create({
      data: {
        gradeFormatDetailId: detailId,
        sourceGradeTypeId: body.sourceGradeTypeId,
        percentage: body.percentage,
        status: true,
      },
    });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  async deleteGradeFormExpression(
    user: AuthenticatedSchool,
    gradeFormId: number,
    detailId: number,
    percentageId: number,
  ): Promise<DashboardGradeFormDetailsListResponseDto> {
    await this.findGradeFormDetailForSchool(
      user.schoolId,
      gradeFormId,
      detailId,
    );

    const row = await this.prisma.gradeFormPercentage.findFirst({
      where: {
        id: percentageId,
        gradeFormatDetailId: detailId,
      },
      select: { id: true },
    });
    if (!row) {
      throw new NotFoundException('Expression item not found');
    }

    await this.prisma.gradeFormPercentage.delete({ where: { id: percentageId } });

    return this.listGradeFormDetails(user, gradeFormId);
  }

  private async sumExpressionPercentages(detailId: number): Promise<number> {
    const rows = await this.prisma.gradeFormPercentage.findMany({
      where: {
        gradeFormatDetailId: detailId,
        status: true,
        sourceGradeTypeId: { not: null },
      },
      select: { percentage: true },
    });
    return rows.reduce((sum, row) => sum + Number(row.percentage), 0);
  }

  private async findGradeFormForSchool(
    schoolId: number,
    id: number,
  ): Promise<GradeFormRecord> {
    const row = await this.prisma.gradeForm.findFirst({
      where: { id, schoolId },
      include: gradeFormInclude,
    });

    if (!row) {
      throw new NotFoundException('Grade form not found');
    }

    return row;
  }

  private async findGradeFormDetailForSchool(
    schoolId: number,
    gradeFormId: number,
    detailId: number,
  ) {
    const row = await this.prisma.gradeFormDetail.findFirst({
      where: {
        id: detailId,
        gradeFormId,
        gradeForm: { schoolId },
      },
      include: {
        gradeType: { select: { id: true, title: true } },
      },
    });

    if (!row) {
      throw new NotFoundException('Grade form detail not found');
    }

    return row;
  }

  private async assertGradeTypeForSchool(
    schoolId: number,
    gradeTypeId: number,
  ): Promise<void> {
    const gradeType = await this.prisma.gradeType.findFirst({
      where: {
        id: gradeTypeId,
        status: true,
        OR: [{ schoolId }, { schoolId: null }],
      },
      select: { id: true },
    });

    if (!gradeType) {
      throw new BadRequestException('Grade type not found');
    }
  }

  private async assertYearForSchool(
    schoolId: number,
    yearId: number,
  ): Promise<void> {
    const year = await this.prisma.year.findFirst({
      where: { id: yearId, schoolId },
      select: { id: true },
    });

    if (!year) {
      throw new BadRequestException('Year not found');
    }
  }

  private async assertClassesForSchool(
    schoolId: number,
    classIds: number[],
  ): Promise<void> {
    if (classIds.length === 0) {
      return;
    }

    const count = await this.prisma.class.count({
      where: {
        id: { in: classIds },
        stage: { schoolId },
      },
    });

    if (count !== classIds.length) {
      throw new BadRequestException('One or more classes were not found');
    }
  }

  private buildWhere(
    schoolId: number,
    query: DashboardGradeFormsQueryDto & { yearId?: number },
  ): Prisma.GradeFormWhereInput {
    const search = query.search?.trim();
    return {
      schoolId,
      ...(query.yearId ? { yearId: query.yearId } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: 'insensitive' } },
              { gradeBackground: { contains: search, mode: 'insensitive' } },
              { year: { title: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(
    sortBy?: DashboardGradeFormsQueryDto['sortBy'],
    sortOrder?: DashboardGradeFormsQueryDto['sortOrder'],
  ): Prisma.GradeFormOrderByWithRelationInput[] {
    const direction = sortOrder === 'asc' ? 'asc' : 'desc';
    const idTieBreaker: Prisma.GradeFormOrderByWithRelationInput = {
      id: 'asc',
    };

    switch (sortBy) {
      case 'title':
        return [{ title: direction }, idTieBreaker];
      case 'year':
        return [{ year: { title: direction } }, idTieBreaker];
      case 'direction':
        return [{ direction: direction }, idTieBreaker];
      case 'tableFormat':
        return [{ tableFormat: direction }, idTieBreaker];
      case 'status':
        return [{ status: direction }, idTieBreaker];
      case 'date':
        return [{ createdAt: direction }, idTieBreaker];
      case 'id':
      default:
        return [{ id: direction }];
    }
  }

  private toListItem(
    row: GradeFormRecord & { _count: { details: number } },
  ): DashboardGradeFormItemDto {
    return {
      id: row.id,
      title: row.title,
      yearId: row.year.id,
      yearTitle: row.year.title,
      gradeBackground: row.gradeBackground,
      average: Number(row.average),
      minimum: Number(
        (row as GradeFormRecord & { minimum?: number }).minimum ?? 0,
      ),
      direction: row.direction,
      tableFormat: row.tableFormat,
      gradeFormatId: row.gradeFormatId,
      status: row.status,
      classNames: row.classes.map((item) => item.class.className),
      detailCount: row._count.details,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetailRow(row: {
    id: number;
    gradeFormId: number;
    gradeTypeId: number;
    position: number;
    status: boolean;
    isVisible: boolean;
    createdAt: Date;
    updatedAt: Date;
    gradeType: { id: number; title: string };
    percentages?: Array<{
      id: number;
      percentage: Prisma.Decimal | number;
      sourceGradeTypeId?: number | null;
      sourceGradeType?: { id: number; title: string } | null;
    }>;
  }): DashboardGradeFormDetailsListResponseDto['items'][number] {
    const expressions = (row.percentages ?? [])
      .filter(
        (
          item,
        ): item is typeof item & {
          sourceGradeTypeId: number;
          sourceGradeType: { id: number; title: string };
        } =>
          item.sourceGradeTypeId != null && item.sourceGradeType != null,
      )
      .map((item) => ({
        id: item.id,
        sourceGradeTypeId: item.sourceGradeTypeId,
        sourceGradeTypeTitle: item.sourceGradeType.title,
        percentage: Number(item.percentage),
      }));
    const total = expressions.reduce((sum, item) => sum + item.percentage, 0);

    return {
      id: row.id,
      gradeFormId: row.gradeFormId,
      gradeTypeId: row.gradeTypeId,
      gradeTypeTitle: row.gradeType.title,
      position: row.position,
      percentage: expressions.length > 0 ? total : null,
      expressions,
      status: row.status,
      isVisible: row.isVisible,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async upsertDetailPercentage(
    tx: Prisma.TransactionClient,
    gradeFormatDetailId: number,
    percentage: number,
  ): Promise<void> {
    const existing = await tx.gradeFormPercentage.findFirst({
      where: { gradeFormatDetailId, status: true },
      orderBy: [{ id: 'desc' }],
      select: { id: true },
    });

    if (existing) {
      await tx.gradeFormPercentage.update({
        where: { id: existing.id },
        data: { percentage },
      });
      return;
    }

    await tx.gradeFormPercentage.create({
      data: {
        gradeFormatDetailId,
        percentage,
        status: true,
      },
    });
  }

  private toFormDetail(
    row: GradeFormRecord,
    detailCount: number,
  ): DashboardGradeFormDetailDto {
    return {
      ...this.toListItem({ ...row, _count: { details: detailCount } }),
      classIds: row.classes.map((item) => item.classId),
    };
  }

  private async currentYearId(schoolId: number): Promise<number | null> {
    const year = await this.prisma.year.findFirst({
      where: { schoolId, isCurrent: true },
      select: { id: true },
    });
    return year?.id ?? null;
  }
}
