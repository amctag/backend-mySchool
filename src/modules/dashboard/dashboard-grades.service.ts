import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { PrismaService } from '../../database/prisma/prisma.service';
import { DashboardGradesByCourseQueryDto } from './dto/dashboard-grades-by-course-query.dto';
import {
  DashboardGradeByCourseCandidatesResponseDto,
  DashboardGradeHierarchyContextDto,
  DashboardGradeByCourseDetailResponseDto,
  DashboardGradeByCourseItemDto,
  DashboardGradesByCourseResponseDto,
} from './dto/dashboard-grades-by-course-response.dto';
import { DashboardGradeTypesListResponseDto } from './dto/dashboard-grade-types-list-response.dto';
import { DashboardGradeCardQueryDto } from './dto/dashboard-grade-card-query.dto';
import {
  DashboardGradeCardResponseDto,
  DashboardGradeCardCellDto,
} from './dto/dashboard-grade-card-response.dto';
import { SaveDashboardGradeByCourseDto } from './dto/save-dashboard-grade-by-course.dto';
import {
  ClassGradeReportCellDto,
  ClassGradeReportCourseDto,
  ClassGradeReportResult,
  ClassGradeReportStudentDto,
  DashboardClassGradeReportQueryDto,
  DashboardClassGradeReportResponseDto,
} from './dto/dashboard-class-grade-report.dto';
import { SaveDashboardGradeTypeDto } from './dto/save-dashboard-grade-type.dto';
import { DashboardGradeTypeListItemDto } from './dto/dashboard-grade-types-list-response.dto';
import { studentNameFromRow } from './student-name';
import {
  GradeHierarchyDiagnostics,
  StudentHierarchyStatus,
  findGradeHierarchy,
  guardGradeSheetWrite,
  loadGradeHierarchyDiagnostics,
  runSerializableTransaction,
} from '../grades/grade-hierarchy';
import { loadGradeCardPresentation } from './dashboard-grade-card-settings.service';
import { isSafeHexColor } from './grade-card-settings';

type AbstractGradeRecipe = {
  gradeTypeId: number;
  sources: Array<{ sourceGradeTypeId: number; percentage: number }>;
};

/** Server-controlled presentation/security options; never populated from HTTP query params. */
export type DashboardGradeCardOptions = {
  publishedOnly?: boolean;
  hideGrades?: boolean;
  /** Internal-only diagnostics. External callers (parents/students) must pass false. */
  includeConflictWarnings?: boolean;
};

type GradeCardContext = Awaited<
  ReturnType<DashboardGradesService['loadGradeCardContext']>
>;

/** Registration fields the grade card prints. */
type GradeCardRegistration = {
  id: number;
  student: {
    id: number;
    person: { firstName: string; middleName: string; lastName: string };
    parent?: { person: { firstName: string; lastName: string } } | null;
  };
  section: {
    id: number;
    classId: number;
    yearId: number;
    class: { className: string };
    sectionTitle: { title: string };
    year: { id: number; title: string };
  };
};

type GradeCardDetailRow = {
  grade: Prisma.Decimal | null;
  comment: string | null;
  gradeSheet: {
    courseId: number;
    gradeTypeId: number;
    maxGrade: Prisma.Decimal;
  };
};

const DASHBOARD_CREATOR_PERSON_ID = 1;
const DEFAULT_MAX_GRADE = 100;

const gradeSheetInclude = {
  course: { select: { id: true, title: true } },
  gradeType: { select: { id: true, title: true } },
  section: {
    select: {
      id: true,
      classId: true,
      class: { select: { className: true } },
      sectionTitle: { select: { title: true } },
      year: { select: { id: true, title: true } },
    },
  },
  details: {
    include: {
      registration: {
        include: {
          student: {
            include: {
              person: {
                select: {
                  firstName: true,
                  middleName: true,
                  lastName: true,
                },
              },
              parent: {
                select: {
                  person: {
                    select: {
                      firstName: true,
                      lastName: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    orderBy: [{ id: 'asc' }],
  },
} satisfies Prisma.GradeInclude;

type GradeSheetRecord = {
  id: number;
  maxGrade: Prisma.Decimal;
  publishDate: Date | null;
  createdAt: Date;
  course: { id: number; title: string };
  gradeType: { id: number; title: string };
  section: {
    id: number;
    classId: number;
    class: { className: string };
    sectionTitle: { title: string };
    year: { id: number; title: string };
  };
  details: Array<{
    id: number;
    registrationId: number;
    grade: Prisma.Decimal | null;
    comment: string | null;
    registration: {
      student: {
        id: number;
        person: {
          firstName: string;
          middleName: string;
          lastName: string;
        };
        parent?: {
          person: {
            firstName: string;
            lastName: string;
          };
        } | null;
      };
    };
  }>;
};

/** Grade Form background is free text; only a plain hex colour reaches CSS. */
function safeGradeBackground(value: string | null | undefined): string | null {
  const color = value?.trim() ?? '';
  return isSafeHexColor(color) ? color.toLowerCase() : null;
}

/**
 * Competition ranking ("1, 2, 2, 4") by average, highest first. Entries
 * without an average (incomplete results) are not ranked.
 */
export function competitionRanks<K>(
  entries: Array<{ key: K; average: number | null }>,
): Map<K, number> {
  const ranked = entries
    .filter(
      (entry): entry is { key: K; average: number } => entry.average != null,
    )
    .sort((a, b) => b.average - a.average);
  const ranks = new Map<K, number>();
  ranked.forEach((entry, index) => {
    const previous = ranked[index - 1];
    ranks.set(
      entry.key,
      previous && previous.average === entry.average
        ? ranks.get(previous.key)!
        : index + 1,
    );
  });
  return ranks;
}

function rankedCountOf(
  ranks: Map<number, Map<number, number | null>>,
  gradeTypeId: number,
): number {
  let count = 0;
  for (const byType of ranks.values()) {
    if (byType.get(gradeTypeId) != null) {
      count += 1;
    }
  }
  return count;
}

@Injectable()
export class DashboardGradesService {
  constructor(private readonly prisma: PrismaService) {}

  async listGradeTypes(
    user: AuthenticatedSchool,
    includeInactive = false,
  ): Promise<DashboardGradeTypesListResponseDto> {
    const items = await this.prisma.gradeType.findMany({
      where: {
        ...(includeInactive ? {} : { status: true }),
        OR: [{ schoolId: user.schoolId }, { schoolId: null }],
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });

    return { items: items.map((item) => this.toGradeTypeItem(item)) };
  }

  async createGradeType(
    user: AuthenticatedSchool,
    body: SaveDashboardGradeTypeDto,
  ): Promise<DashboardGradeTypeListItemDto> {
    const title = body.title.trim();
    const type = body.type.trim();
    if (!title) {
      throw new BadRequestException('Title is required');
    }
    if (!type) {
      throw new BadRequestException('Type is required');
    }

    const row = await this.prisma.gradeType.create({
      data: {
        schoolId: user.schoolId,
        title,
        type,
        isAbstract: body.isAbstract ?? false,
        position: body.position ?? 0,
        isMain: body.isMain ?? false,
        status: body.status ?? true,
      },
    });

    return this.toGradeTypeItem(row);
  }

  async updateGradeType(
    user: AuthenticatedSchool,
    id: number,
    body: SaveDashboardGradeTypeDto,
  ): Promise<DashboardGradeTypeListItemDto> {
    const existing = await this.prisma.gradeType.findFirst({
      where: { id, schoolId: user.schoolId },
    });
    if (!existing) {
      throw new NotFoundException('Grade type not found');
    }

    const title = body.title.trim();
    const type = body.type.trim();
    if (!title) {
      throw new BadRequestException('Title is required');
    }
    if (!type) {
      throw new BadRequestException('Type is required');
    }

    const row = await this.prisma.gradeType.update({
      where: { id },
      data: {
        title,
        type,
        isAbstract: body.isAbstract ?? false,
        position: body.position ?? 0,
        isMain: body.isMain ?? false,
        status: body.status ?? true,
      },
    });

    return this.toGradeTypeItem(row);
  }

  private toGradeTypeItem(row: {
    id: number;
    schoolId: number | null;
    title: string;
    isAbstract: boolean;
    position: number;
    isMain: boolean;
    type: string;
    status: boolean;
    createdAt: Date;
    updatedAt: Date;
  }): DashboardGradeTypeListItemDto {
    return {
      id: row.id,
      schoolId: row.schoolId,
      title: row.title,
      isAbstract: row.isAbstract,
      position: row.position,
      isMain: row.isMain,
      type: row.type,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async getGradeCard(
    user: AuthenticatedSchool,
    query: DashboardGradeCardQueryDto,
  ): Promise<DashboardGradeCardResponseDto> {
    return this.getGradeCardForSchool(user.schoolId, query);
  }

  /** Shared by school dashboard and parent app (caller must authorize). */
  async getGradeCardForSchool(
    schoolId: number,
    query: DashboardGradeCardQueryDto & DashboardGradeCardOptions,
  ): Promise<DashboardGradeCardResponseDto> {
    const registration = await this.prisma.registration.findFirst({
      where: {
        id: query.registrationId,
        schoolId,
        status: true,
      },
      include: {
        student: {
          select: {
            id: true,
            person: {
              select: {
                firstName: true,
                middleName: true,
                lastName: true,
              },
            },
            parent: {
              select: {
                person: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        },
        section: {
          select: {
            id: true,
            classId: true,
            yearId: true,
            class: { select: { className: true } },
            sectionTitle: { select: { title: true } },
            year: { select: { id: true, title: true } },
          },
        },
      },
    });

    if (!registration) {
      throw new NotFoundException('Registration not found');
    }

    const { section } = registration;

    if (query.sectionId !== undefined && section.id !== query.sectionId) {
      throw new BadRequestException(
        'Registration does not match the selected section',
      );
    }
    if (query.classId !== undefined && section.classId !== query.classId) {
      throw new BadRequestException(
        'Registration does not match the selected class',
      );
    }
    if (query.yearId !== undefined && section.yearId !== query.yearId) {
      throw new BadRequestException(
        'Registration does not match the selected year',
      );
    }

    const context = await this.loadGradeCardContext(schoolId, section);
    const { courseIds, gradeTypeIds, childrenByParent } = context;

    const gradeDetails =
      courseIds.length > 0 && !query.hideGrades
        ? await this.prisma.gradeDetail.findMany({
            where: {
              registrationId: registration.id,
              gradeSheet: {
                schoolId,
                sectionId: section.id,
                courseId: { in: courseIds },
                ...(query.publishedOnly ? { publishDate: { not: null, lte: new Date() } } : {}),
                ...(gradeTypeIds.length > 0
                  ? { gradeTypeId: { in: gradeTypeIds } }
                  : {}),
              },
            },
            select: {
              grade: true,
              comment: true,
              gradeSheet: {
                select: {
                  courseId: true,
                  gradeTypeId: true,
                  maxGrade: true,
                },
              },
            },
          })
        : [];

    // External cards only load published rows. Detect a direct parent grade
    // even when it is still unpublished so component totals do not leak while
    // the authoritative parent grade is hidden.
    const hiddenDirectParentKeys = new Set<string>();
    if (query.publishedOnly && !query.hideGrades && childrenByParent.size > 0) {
      const parentCourseIds = [...childrenByParent.keys()];
      const hiddenParentGrades = await this.prisma.gradeDetail.findMany({
        where: {
          registrationId: registration.id,
          grade: { not: null },
          gradeSheet: {
            schoolId,
            sectionId: section.id,
            courseId: { in: parentCourseIds },
            ...(gradeTypeIds.length > 0
              ? { gradeTypeId: { in: gradeTypeIds } }
              : {}),
          },
        },
        select: {
          gradeSheet: { select: { courseId: true, gradeTypeId: true } },
        },
      });
      for (const row of hiddenParentGrades) {
        hiddenDirectParentKeys.add(
          `${row.gradeSheet.courseId}-${row.gradeSheet.gradeTypeId}`,
        );
      }
    }

    const { card } = this.buildGradeCard(
      context,
      registration,
      gradeDetails,
      hiddenDirectParentKeys,
      query,
    );

    // Presentation settings of the card's own academic year (never the
    // school's current year). They change what is printed, not the grades.
    const cardSettings = await loadGradeCardPresentation(
      this.prisma,
      schoolId,
      section.yearId,
    );
    card.cardSettings = cardSettings;

    if (cardSettings.visibility.ranking && !query.hideGrades) {
      const ranks = await this.sectionRanks(schoolId, context, section, query);
      const own = ranks.get(registration.id);
      for (const type of card.gradeTypes) {
        type.rank = own?.get(type.gradeTypeId) ?? null;
        type.rankedCount = rankedCountOf(ranks, type.gradeTypeId);
      }
    }
    if (cardSettings.visibility.absenceDays) {
      card.absenceDays = await this.absenceDays(
        schoolId,
        section.id,
        registration.student.id,
      );
    }
    return card;
  }

  /**
   * Rank of every active student of the section, per assessment, computed
   * with the same buildGradeCard calculation and the same visibility rules as
   * the requested card (published grades only for parents). Competition
   * ranking ("1, 2, 2, 4") by average; incomplete results are not ranked.
   * Two queries for the whole section (no per-student queries).
   */
  private async sectionRanks(
    schoolId: number,
    context: GradeCardContext,
    section: GradeCardRegistration['section'],
    query: DashboardGradeCardOptions,
  ): Promise<Map<number, Map<number, number | null>>> {
    const { courseIds, gradeTypeIds, childrenByParent } = context;
    const registrations = await this.prisma.registration.findMany({
      where: { sectionId: section.id, schoolId, status: true },
      select: {
        id: true,
        student: {
          select: {
            id: true,
            person: {
              select: { firstName: true, middleName: true, lastName: true },
            },
          },
        },
      },
    });
    const registrationIds = registrations.map((row) => row.id);
    const sheetFilter = {
      schoolId,
      sectionId: section.id,
      ...(gradeTypeIds.length > 0 ? { gradeTypeId: { in: gradeTypeIds } } : {}),
    };
    const [details, hiddenParents] =
      registrationIds.length > 0 && courseIds.length > 0
        ? await Promise.all([
            this.prisma.gradeDetail.findMany({
              where: {
                registrationId: { in: registrationIds },
                gradeSheet: {
                  ...sheetFilter,
                  courseId: { in: courseIds },
                  ...(query.publishedOnly
                    ? { publishDate: { not: null, lte: new Date() } }
                    : {}),
                },
              },
              select: {
                registrationId: true,
                grade: true,
                comment: true,
                gradeSheet: {
                  select: { courseId: true, gradeTypeId: true, maxGrade: true },
                },
              },
            }),
            query.publishedOnly && childrenByParent.size > 0
              ? this.prisma.gradeDetail.findMany({
                  where: {
                    registrationId: { in: registrationIds },
                    grade: { not: null },
                    gradeSheet: {
                      ...sheetFilter,
                      courseId: { in: [...childrenByParent.keys()] },
                    },
                  },
                  select: {
                    registrationId: true,
                    gradeSheet: {
                      select: { courseId: true, gradeTypeId: true },
                    },
                  },
                })
              : Promise.resolve([]),
          ])
        : [[], []];

    const detailsByRegistration = new Map<number, GradeCardDetailRow[]>();
    for (const row of details) {
      const list = detailsByRegistration.get(row.registrationId) ?? [];
      list.push(row);
      detailsByRegistration.set(row.registrationId, list);
    }
    const hiddenByRegistration = new Map<number, Set<string>>();
    for (const row of hiddenParents) {
      const set =
        hiddenByRegistration.get(row.registrationId) ?? new Set<string>();
      set.add(`${row.gradeSheet.courseId}-${row.gradeSheet.gradeTypeId}`);
      hiddenByRegistration.set(row.registrationId, set);
    }

    const averages = new Map<number, Map<number, number | null>>();
    for (const registration of registrations) {
      const { card } = this.buildGradeCard(
        context,
        { id: registration.id, student: registration.student, section },
        detailsByRegistration.get(registration.id) ?? [],
        hiddenByRegistration.get(registration.id) ?? new Set<string>(),
        { publishedOnly: query.publishedOnly, includeConflictWarnings: false },
      );
      for (const type of card.gradeTypes) {
        const byType =
          averages.get(type.gradeTypeId) ?? new Map<number, number | null>();
        byType.set(
          registration.id,
          type.passed == null ? null : type.scaledAverage,
        );
        averages.set(type.gradeTypeId, byType);
      }
    }

    const result = new Map<number, Map<number, number | null>>();
    for (const [gradeTypeId, byRegistration] of averages) {
      const ranks = competitionRanks(
        [...byRegistration].map(([key, average]) => ({ key, average })),
      );
      for (const registration of registrations) {
        const own =
          result.get(registration.id) ?? new Map<number, number | null>();
        own.set(gradeTypeId, ranks.get(registration.id) ?? null);
        result.set(registration.id, own);
      }
    }
    return result;
  }

  /**
   * Days with a recorded absence (absent or excused; late is not an absence)
   * in the section's daily attendance. Only section-level registers count:
   * when the school takes attendance per course there is no reliable daily
   * figure, so null is returned instead of an invented number.
   */
  private async absenceDays(
    schoolId: number,
    sectionId: number,
    studentId: number,
  ): Promise<number | null> {
    const school = await this.prisma.school.findUnique({
      where: { id: schoolId },
      select: { attendanceMode: true },
    });
    if (!school || school.attendanceMode === 'teacher_course') {
      return null;
    }
    const rows = await this.prisma.attendanceDetail.findMany({
      where: {
        studentId,
        deletedAt: null,
        status: { in: ['absent', 'excused'] },
        attendance: {
          sectionId,
          courseId: null,
          deletedAt: null,
          status: true,
          section: { schoolId },
        },
      },
      select: { attendance: { select: { date: true } } },
    });
    return new Set(
      rows.map((row) => row.attendance.date.toISOString().slice(0, 10)),
    ).size;
  }

  /**
   * Loads everything a grade card needs that is shared by every student of a
   * class/section: grade form, ordered class courses, form details and
   * expressions, and the parent/component hierarchy. Used by the individual
   * card and by the class report so both run the same calculation.
   */
  private async loadGradeCardContext(
    schoolId: number,
    section: { id: number; classId: number; yearId: number },
  ) {
    const [gradeFormRow, classCourses] = await Promise.all([
      this.prisma.gradeForm.findFirst({
        where: {
          schoolId,
          yearId: section.yearId,
          status: true,
          classes: { some: { classId: section.classId } },
        },
        orderBy: [{ id: 'desc' }],
        select: {
          id: true,
          title: true,
          direction: true,
          tableFormat: true,
          gradeFormatId: true,
          average: true,
          minimum: true,
          gradeBackground: true,
        },
      }),
      this.prisma.classCourse.findMany({
        where: {
          classId: section.classId,
          yearId: section.yearId,
          status: true,
        },
        include: {
          course: { select: { id: true, title: true } },
        },
        orderBy: this.buildGradeCardCourseOrder(),
      }),
    ]);

    // Post-process course order:
    // - Courses with position > 0 appear first (sorted by position ASC, title ASC, id ASC)
    // - Courses with position = 0 appear after (sorted by title ASC, id ASC)
    // - When ALL positions are 0, this preserves the original alphabetical ordering
    const positionedCourses = classCourses.filter(
      (course) => course.position > 0,
    );
    const unpositionedCourses = classCourses.filter(
      (course) => course.position === 0,
    );
    // Replace classCourses with the ordered combination
    classCourses.length = 0;
    classCourses.push(...positionedCourses, ...unpositionedCourses);

    const allFormDetails =
      gradeFormRow === null
        ? []
        : await this.prisma.gradeFormDetail.findMany({
            where: {
              gradeFormId: gradeFormRow.id,
              status: true,
            },
            include: {
              gradeType: {
                select: {
                  id: true,
                  title: true,
                  isAbstract: true,
                },
              },
              percentages: {
                where: { status: true, sourceGradeTypeId: { not: null } },
                select: {
                  sourceGradeTypeId: true,
                  percentage: true,
                },
                orderBy: [{ id: 'asc' }],
              },
            },
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
          });

    const gradeFormDetails = allFormDetails.filter((item) => item.isVisible);
    const courseIds = classCourses.map((item) => item.courseId);
    // Only abstract types with a usable expression are calculated; an abstract
    // type without one is entered directly, so its saved scores are shown.
    const abstractRecipes = this.buildAbstractRecipes(allFormDetails);
    const calculatedTypeIds = new Set(
      abstractRecipes.map((item) => item.gradeTypeId),
    );
    const gradeTypeIds = Array.from(
      new Set(
        allFormDetails.flatMap((item) => [
          item.gradeTypeId,
          ...item.percentages.map((row) => row.sourceGradeTypeId!),
        ]),
      ),
    );

    // Parent course id -> component course ids. Only components whose parent
    // ClassCourse is active on this card are rolled up; a component whose
    // parent is inactive keeps its standalone behaviour.
    const childrenByParent = new Map<number, number[]>();
    for (const item of classCourses) {
      if (item.parentClassCourseId == null) {
        continue;
      }
      const parent = classCourses.find(
        (candidate) => candidate.id === item.parentClassCourseId,
      );
      if (!parent) {
        continue;
      }
      const children = childrenByParent.get(parent.courseId) ?? [];
      children.push(item.courseId);
      childrenByParent.set(parent.courseId, children);
    }
    const childCourseIds = new Set([...childrenByParent.values()].flat());
    // Parents whose active components do not yet cover the parent
    // coefficient (allocation in progress, e.g. 40 of 60). Component marks are
    // never scaled up, so such a parent cannot show a completed total.
    const coefficientByCourseId = new Map(
      classCourses.map((item) => [item.courseId, Number(item.coefficient)]),
    );
    const allocationIncompleteParentIds = new Set<number>();
    for (const [parentCourseId, componentIds] of childrenByParent) {
      const allocated = componentIds.reduce(
        (sum, id) => sum + (coefficientByCourseId.get(id) ?? 0),
        0,
      );
      const parentCoefficient = coefficientByCourseId.get(parentCourseId) ?? 0;
      if (Math.round(allocated * 100) < Math.round(parentCoefficient * 100)) {
        allocationIncompleteParentIds.add(parentCourseId);
      }
    }

    return {
      gradeFormRow, classCourses, allFormDetails, gradeFormDetails, courseIds, abstractRecipes, calculatedTypeIds, gradeTypeIds, childrenByParent, childCourseIds, coefficientByCourseId, allocationIncompleteParentIds,
    };
  }

  /**
   * Pure grade-card calculation from already-loaded data (no I/O). The single
   * source of truth for card cells, parent subtotals, summaries and results.
   */
  private buildGradeCard(
    context: GradeCardContext,
    registration: GradeCardRegistration,
    gradeDetails: GradeCardDetailRow[],
    hiddenDirectParentKeys: Set<string>,
    query: DashboardGradeCardOptions,
  ): { card: DashboardGradeCardResponseDto; incompleteParentKeys: Set<string> } {
    const {
      gradeFormRow, classCourses, allFormDetails, gradeFormDetails, courseIds, abstractRecipes, calculatedTypeIds, gradeTypeIds, childrenByParent, childCourseIds, coefficientByCourseId, allocationIncompleteParentIds,
    } = context;
    const { section } = registration;

    const allowedCourseIds = new Set(courseIds);
    const allowedGradeTypeIds = new Set(gradeTypeIds);

    const cells: Record<string, DashboardGradeCardCellDto> = {};
    const conflictWarnings = new Set<string>();
    for (const detail of gradeDetails) {
      const { courseId, gradeTypeId, maxGrade } = detail.gradeSheet;
      if (
        !allowedCourseIds.has(courseId) ||
        (allowedGradeTypeIds.size > 0 &&
          !allowedGradeTypeIds.has(gradeTypeId))
      ) {
        continue;
      }

      if (calculatedTypeIds.has(gradeTypeId)) {
        continue;
      }

      const key = `${courseId}-${gradeTypeId}`;
      cells[key] = {
        score: detail.grade == null ? null : Number(detail.grade),
        maxGrade: Number(maxGrade),
        comment: detail.comment ?? null,
        display: null,
      };
    }

    // A parent total is only meaningful when every component has a saved
    // score. Partially entered or partially published components are never
    // counted as zero: the parent cell stays empty and the parent/assessment
    // is flagged incomplete. A direct parent grade always takes priority and
    // component marks are never added to it. Types calculated from an
    // expression are combined afterwards by applyAbstractGradeScores.
    const incompleteParentKeys = new Set<string>();
    for (const [parentCourseId, componentCourseIds] of query.hideGrades
      ? []
      : childrenByParent) {
      for (const gradeTypeId of gradeTypeIds) {
        if (calculatedTypeIds.has(gradeTypeId)) {
          continue;
        }
        const key = `${parentCourseId}-${gradeTypeId}`;
        const existing = cells[key];
        const childCells = componentCourseIds.map(
          (childCourseId) => cells[`${childCourseId}-${gradeTypeId}`],
        );
        const scoredChildren = childCells.filter(
          (cell): cell is DashboardGradeCardCellDto =>
            cell?.score != null && !Number.isNaN(Number(cell.score)),
        );

        if (existing?.score != null) {
          if (scoredChildren.length > 0) {
            conflictWarnings.add(
              `Course ${parentCourseId}, assessment ${gradeTypeId}: a direct parent grade and component grades both exist; the direct parent grade is used and component grades were not added to it.`,
            );
          }
          continue;
        }
        if (hiddenDirectParentKeys.has(key)) {
          // The authoritative direct grade is not published yet.
          incompleteParentKeys.add(key);
          continue;
        }
        if (scoredChildren.length === 0) {
          // Nothing entered: same as any course without a grade.
          continue;
        }
        if (
          scoredChildren.length < childCells.length ||
          allocationIncompleteParentIds.has(parentCourseId)
        ) {
          incompleteParentKeys.add(key);
          continue;
        }

        const score = scoredChildren.reduce(
          (sum, cell) => sum + Number(cell.score),
          0,
        );
        const maxGrade = scoredChildren.reduce(
          (sum, cell) => sum + Number(cell.maxGrade ?? 0),
          0,
        );
        cells[key] = {
          score: Math.round(score * 100) / 100,
          maxGrade: maxGrade > 0 ? Math.round(maxGrade * 100) / 100 : null,
          comment: existing?.comment ?? null,
          display: null,
          calculated: true,
        };
      }
    }

    this.applyAbstractGradeScores(courseIds, abstractRecipes, cells);

    // An expression fed by an incomplete parent total is itself incomplete.
    let propagated = true;
    while (propagated) {
      propagated = false;
      for (const parentCourseId of childrenByParent.keys()) {
        for (const recipe of abstractRecipes) {
          const key = `${parentCourseId}-${recipe.gradeTypeId}`;
          if (incompleteParentKeys.has(key)) {
            continue;
          }
          if (
            recipe.sources.some((source) =>
              incompleteParentKeys.has(
                `${parentCourseId}-${source.sourceGradeTypeId}`,
              ),
            )
          ) {
            incompleteParentKeys.add(key);
            delete cells[key];
            propagated = true;
          }
        }
      }
    }
    // A parent expression fed by component-calculated values is itself a
    // calculated subtotal (never shown as a directly entered grade).
    for (const parentCourseId of childrenByParent.keys()) {
      for (const recipe of abstractRecipes) {
        const cell = cells[`${parentCourseId}-${recipe.gradeTypeId}`];
        if (
          cell &&
          recipe.sources.some(
            (source) =>
              cells[`${parentCourseId}-${source.sourceGradeTypeId}`]
                ?.calculated === true,
          )
        ) {
          cell.calculated = true;
        }
      }
    }
    const incompleteParentTypeIds = new Set(
      [...incompleteParentKeys].map((key) => Number(key.split('-')[1])),
    );
    const incompleteParentCourseIds = new Set(
      [...incompleteParentKeys].map((key) => Number(key.split('-')[0])),
    );

    const averageScale = Number(gradeFormRow?.average ?? 0);
    const passMinimum = Number(gradeFormRow?.minimum ?? 0);
    const gradeFormatId = Number(gradeFormRow?.gradeFormatId ?? 1);
    // Components are already represented by their parent's coefficient.
    const coefficientsTotal = classCourses
      .filter((item) => !childCourseIds.has(item.courseId))
      .reduce((sum, item) => sum + Number(item.coefficient), 0);
    const summaryTypeIds = gradeFormDetails
      .filter((item) => !calculatedTypeIds.has(item.gradeTypeId))
      .map((item) => item.gradeTypeId);

    const courses = classCourses.map((item) => {
      const coefficient = Number(item.coefficient);
      const summary = incompleteParentCourseIds.has(item.courseId)
        ? { marksSum: null, scaledAverage: null, passed: null }
        : this.calculateCourseSummary(
            item.courseId,
            coefficient,
            summaryTypeIds,
            cells,
            averageScale,
            passMinimum,
          );
      return {
        classCourseId: item.id,
        courseId: item.courseId,
        courseTitle: item.course.title,
        parentClassCourseId: childCourseIds.has(item.courseId)
          ? item.parentClassCourseId
          : null,
        componentsIncomplete: incompleteParentCourseIds.has(item.courseId),
        componentAllocationIncomplete: allocationIncompleteParentIds.has(
          item.courseId,
        ),
        coefficient,
        marksSum: summary.marksSum,
        scaledAverage: summary.scaledAverage,
        passed: summary.passed,
        displayAverage: this.formatGradeDisplay(
          summary.scaledAverage,
          averageScale,
          gradeFormatId,
        ),
        yearlyAverage: null,
      };
    });

    for (const course of courses) {
      for (const detail of gradeFormDetails) {
        const key = `${course.courseId}-${detail.gradeTypeId}`;
        const cell = cells[key];
        if (!cell) {
          continue;
        }
        const maxGrade =
          cell.maxGrade != null &&
          Number.isFinite(cell.maxGrade) &&
          cell.maxGrade > 0
            ? cell.maxGrade
            : course.coefficient > 0
              ? course.coefficient
              : averageScale > 0
                ? averageScale
                : null;
        cell.display = this.formatGradeDisplay(
          cell.score,
          maxGrade,
          gradeFormatId,
        );
      }
    }

    const gradeTypes = gradeFormDetails.map((item) => {
      const expressionTotal = item.percentages.reduce(
        (sum, row) => sum + Number(row.percentage),
        0,
      );
      const typeSummary = incompleteParentTypeIds.has(item.gradeTypeId)
        ? { marksSum: null, scaledAverage: null, passed: null }
        : this.calculateGradeTypeSummary(
            item.gradeTypeId,
            courses
              .filter((course) => !childCourseIds.has(course.courseId))
              .map((course) => ({
                courseId: course.courseId,
                coefficient: course.coefficient,
              })),
            cells,
            coefficientsTotal,
            averageScale,
            passMinimum,
          );
      return {
        detailId: item.id,
        gradeTypeId: item.gradeTypeId,
        gradeTypeTitle: item.gradeType.title,
        position: item.position,
        percentage: item.gradeType.isAbstract
          ? expressionTotal > 0
            ? expressionTotal
            : null
          : null,
        marksSum: typeSummary.marksSum,
        scaledAverage: typeSummary.scaledAverage,
        passed: typeSummary.passed,
        displayAverage: this.formatGradeDisplay(
          typeSummary.scaledAverage,
          averageScale,
          gradeFormatId,
        ),
      };
    });

    const card: DashboardGradeCardResponseDto = {
      gradesAvailable: !query.hideGrades,
      conflictWarnings:
        query.includeConflictWarnings === false || query.hideGrades
          ? []
          : [...conflictWarnings],
      student: {
        registrationId: registration.id,
        studentId: registration.student.id,
        studentName: studentNameFromRow(registration.student).studentFullName,
        classId: section.classId,
        className: section.class.className,
        sectionId: section.id,
        sectionTitle: section.sectionTitle.title,
        yearId: section.year.id,
        yearTitle: section.year.title,
      },
      gradeForm: gradeFormRow
        ? {
            id: gradeFormRow.id,
            title: gradeFormRow.title,
            direction: gradeFormRow.direction,
            tableFormat: gradeFormRow.tableFormat,
            gradeFormatId,
            average: Number(gradeFormRow.average),
            minimum: Number(gradeFormRow.minimum),
            gradeBackground: safeGradeBackground(gradeFormRow.gradeBackground),
          }
        : null,
      courses,
      gradeTypes,
      cells,
      coefficientsTotal: query.hideGrades ? 0 : coefficientsTotal,
    };
    return { card, incompleteParentKeys };
  }

  /**
   * Internal class-wide report for one assessment of a class/section.
   *
   * Loads the shared grade-card context once, every active registration once
   * and all their grade details in a single query, then runs the same
   * buildGradeCard calculation used by the individual card for each student,
   * so both always agree. Read-only; School Admin only (internal view, no
   * publication filtering).
   */
  async getClassGradeReport(
    user: AuthenticatedSchool,
    query: DashboardClassGradeReportQueryDto,
  ): Promise<DashboardClassGradeReportResponseDto> {
    const schoolId = user.schoolId;
    const section = await this.prisma.section.findFirst({
      where: { id: query.sectionId, schoolId },
      select: {
        id: true,
        classId: true,
        yearId: true,
        class: { select: { className: true } },
        sectionTitle: { select: { title: true } },
        year: { select: { id: true, title: true } },
        school: { select: { id: true, name: true, logo: true } },
      },
    });
    if (!section) {
      throw new NotFoundException('Section not found');
    }
    if (section.classId !== query.classId) {
      throw new BadRequestException('Section does not belong to the selected class');
    }
    if (query.yearId !== undefined && section.yearId !== query.yearId) {
      throw new BadRequestException('Section does not belong to the selected year');
    }

    const context = await this.loadGradeCardContext(schoolId, section);
    const { gradeFormRow, gradeFormDetails, allFormDetails, courseIds, gradeTypeIds } =
      context;

    // Periods come from the grade form itself: an expression column is a
    // period whose assessments are its visible sources; a plain column that is
    // not a source of another column is a period on its own.
    const visible = gradeFormDetails;
    const visibleTypeIds = new Set(visible.map((item) => item.gradeTypeId));
    const titleOf = (gradeTypeId: number) =>
      visible.find((item) => item.gradeTypeId === gradeTypeId)?.gradeType.title ?? '';
    const sourcesOf = (gradeTypeId: number) => {
      const detail = allFormDetails.find((item) => item.gradeTypeId === gradeTypeId);
      if (!detail || !detail.gradeType.isAbstract) {
        return [];
      }
      return [
        ...new Set(
          detail.percentages
            .map((row) => row.sourceGradeTypeId)
            .filter((id): id is number => id != null && visibleTypeIds.has(id)),
        ),
      ].sort(
        (a, b) =>
          visible.findIndex((item) => item.gradeTypeId === a) -
          visible.findIndex((item) => item.gradeTypeId === b),
      );
    };
    const usedAsSource = new Set(visible.flatMap((item) => sourcesOf(item.gradeTypeId)));
    const periods = visible
      .filter(
        (item) => sourcesOf(item.gradeTypeId).length > 0 || !usedAsSource.has(item.gradeTypeId),
      )
      .map((item) => {
        const isCalculated = sourcesOf(item.gradeTypeId).length > 0;
        return {
          gradeTypeId: item.gradeTypeId,
          title: item.gradeType.title,
          isCalculated,
          assessments: [
            { gradeTypeId: item.gradeTypeId, title: item.gradeType.title, isCalculated },
            ...sourcesOf(item.gradeTypeId).map((id) => ({
              gradeTypeId: id,
              title: titleOf(id),
              isCalculated: sourcesOf(id).length > 0,
            })),
          ],
        };
      });

    if (query.gradeTypeId !== undefined && !visibleTypeIds.has(query.gradeTypeId)) {
      throw new BadRequestException(
        'The selected assessment is not a visible column of this class grade form',
      );
    }
    const selectedTypeId = query.gradeTypeId ?? periods[0]?.gradeTypeId ?? null;
    const selectedPeriod =
      selectedTypeId == null
        ? null
        : (periods.find((period) =>
            period.assessments.some((item) => item.gradeTypeId === selectedTypeId),
          ) ?? null);

    const registrations = await this.prisma.registration.findMany({
      where: { sectionId: section.id, schoolId, status: true },
      select: {
        id: true,
        student: {
          select: {
            id: true,
            person: { select: { firstName: true, middleName: true, lastName: true } },
            parent: { select: { person: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
      orderBy: [
        { student: { person: { firstName: 'asc' } } },
        { student: { parent: { person: { firstName: 'asc' } } } },
        { id: 'asc' },
      ],
    });

    const details =
      registrations.length > 0 && courseIds.length > 0 && selectedTypeId != null
        ? await this.prisma.gradeDetail.findMany({
            where: {
              registrationId: { in: registrations.map((row) => row.id) },
              gradeSheet: {
                schoolId,
                sectionId: section.id,
                courseId: { in: courseIds },
                ...(gradeTypeIds.length > 0 ? { gradeTypeId: { in: gradeTypeIds } } : {}),
              },
            },
            select: {
              registrationId: true,
              grade: true,
              comment: true,
              gradeSheet: { select: { courseId: true, gradeTypeId: true, maxGrade: true } },
            },
          })
        : [];
    const detailsByRegistration = new Map<number, GradeCardDetailRow[]>();
    for (const row of details) {
      const list = detailsByRegistration.get(row.registrationId) ?? [];
      list.push(row);
      detailsByRegistration.set(row.registrationId, list);
    }

    const sectionForCard = {
      id: section.id,
      classId: section.classId,
      yearId: section.yearId,
      class: section.class,
      sectionTitle: section.sectionTitle,
      year: section.year,
    };
    let coursesView: ClassGradeReportCourseDto[] = [];
    let coefficientsTotal = 0;
    const students: ClassGradeReportStudentDto[] = registrations.map((registration) => {
      const { card, incompleteParentKeys } = this.buildGradeCard(
        context,
        { id: registration.id, student: registration.student, section: sectionForCard },
        detailsByRegistration.get(registration.id) ?? [],
        new Set<string>(),
        {},
      );
      if (coursesView.length === 0) {
        coefficientsTotal = card.coefficientsTotal;
        coursesView = card.courses.map((course) => ({
          classCourseId: course.classCourseId,
          courseId: course.courseId,
          courseTitle: course.courseTitle,
          coefficient: course.coefficient,
          parentClassCourseId: course.parentClassCourseId,
          isParent: card.courses.some(
            (other) => other.parentClassCourseId === course.classCourseId,
          ),
          componentAllocationIncomplete: course.componentAllocationIncomplete,
        }));
      }
      const summary =
        selectedTypeId == null
          ? undefined
          : card.gradeTypes.find((type) => type.gradeTypeId === selectedTypeId);
      const cells: Record<string, ClassGradeReportCellDto> = {};
      if (selectedTypeId != null) {
        for (const course of card.courses) {
          const key = `${course.courseId}-${selectedTypeId}`;
          const cell = card.cells[key];
          cells[String(course.courseId)] = {
            score: cell?.score ?? null,
            maxGrade: cell?.maxGrade ?? null,
            display: cell?.display ?? null,
            calculated: cell?.calculated === true,
            incomplete: incompleteParentKeys.has(key),
          };
        }
      }
      const result: ClassGradeReportResult =
        summary?.passed == null || summary.scaledAverage == null
          ? 'incomplete'
          : summary.passed
            ? 'passed'
            : 'failed';
      return {
        registrationId: registration.id,
        studentId: registration.student.id,
        studentName: card.student.studentName,
        cells,
        marksSum: summary?.marksSum ?? null,
        scaledAverage: summary?.scaledAverage ?? null,
        displayAverage: summary?.displayAverage ?? null,
        result,
        appreciation:
          Number(gradeFormRow?.gradeFormatId ?? 1) === 2
            ? (summary?.displayAverage ?? null)
            : null,
        rank: null,
        hasHierarchyConflict: card.conflictWarnings.length > 0,
      };
    });

    if (students.length === 0) {
      const empty = this.buildGradeCard(
        context,
        {
          id: 0,
          student: { id: 0, person: { firstName: '', middleName: '', lastName: '' } },
          section: sectionForCard,
        },
        [],
        new Set<string>(),
        {},
      ).card;
      coefficientsTotal = empty.coefficientsTotal;
      coursesView = empty.courses.map((course) => ({
        classCourseId: course.classCourseId,
        courseId: course.courseId,
        courseTitle: course.courseTitle,
        coefficient: course.coefficient,
        parentClassCourseId: course.parentClassCourseId,
        isParent: empty.courses.some(
          (other) => other.parentClassCourseId === course.classCourseId,
        ),
        componentAllocationIncomplete: course.componentAllocationIncomplete,
      }));
    }

    const ranks = competitionRanks(
      students.map((student) => ({
        key: student.registrationId,
        average: student.result === 'incomplete' ? null : student.scaledAverage,
      })),
    );
    for (const student of students) {
      student.rank = ranks.get(student.registrationId) ?? null;
    }
    const cardSettings = await loadGradeCardPresentation(
      this.prisma,
      schoolId,
      section.yearId,
    );

    const passed = students.filter((student) => student.result === 'passed').length;
    const failed = students.filter((student) => student.result === 'failed').length;
    const complete = passed + failed;

    return {
      school: {
        id: section.school.id,
        name: section.school.name,
        logo: section.school.logo ?? null,
      },
      year: { id: section.year.id, title: section.year.title },
      class: { id: section.classId, name: section.class.className },
      section: { id: section.id, title: section.sectionTitle.title },
      gradeForm: gradeFormRow
        ? {
            id: gradeFormRow.id,
            title: gradeFormRow.title,
            direction: gradeFormRow.direction,
            gradeFormatId: Number(gradeFormRow.gradeFormatId ?? 1),
            average: Number(gradeFormRow.average),
            minimum: Number(gradeFormRow.minimum),
            gradeBackground: safeGradeBackground(gradeFormRow.gradeBackground),
          }
        : null,
      cardSettings,
      periods,
      selected:
        selectedTypeId == null || !selectedPeriod
          ? null
          : {
              gradeTypeId: selectedTypeId,
              title: titleOf(selectedTypeId),
              periodGradeTypeId: selectedPeriod.gradeTypeId,
              periodTitle: selectedPeriod.title,
            },
      courses: coursesView,
      coefficientsTotal,
      students,
      summary: {
        totalStudents: students.length,
        passed,
        failed,
        incomplete: students.length - complete,
        passRate: complete === 0 ? null : Math.round((passed / complete) * 1000) / 10,
      },
    };
  }

  private percentToLetterGrade(percent: number): string {
    if (percent >= 95) return 'A+';
    if (percent >= 90) return 'A';
    if (percent >= 85) return 'A-';
    if (percent >= 80) return 'B+';
    if (percent >= 75) return 'B';
    if (percent >= 70) return 'B-';
    if (percent >= 65) return 'C+';
    if (percent >= 60) return 'C';
    if (percent >= 55) return 'C-';
    if (percent >= 50) return 'D';
    return 'F';
  }

  private formatGradeDisplay(
    score: number | null | undefined,
    max: number | null | undefined,
    gradeFormatId: number,
  ): string | null {
    if (score == null || Number.isNaN(Number(score))) {
      return null;
    }
    const numeric = Number(score);
    if (gradeFormatId !== 2) {
      return numeric.toFixed(2);
    }
    const maxValue =
      max != null && Number.isFinite(Number(max)) && Number(max) > 0
        ? Number(max)
        : null;
    if (maxValue == null) {
      return null;
    }
    return this.percentToLetterGrade((numeric / maxValue) * 100);
  }

  private calculateGradeTypeSummary(
    gradeTypeId: number,
    courses: Array<{ courseId: number; coefficient: number }>,
    cells: Record<string, DashboardGradeCardCellDto>,
    coefficientsTotal: number,
    averageScale: number,
    passMinimum: number,
  ): {
    marksSum: number | null;
    scaledAverage: number | null;
    passed: boolean | null;
  } {
    let marksSum = 0;
    let hasAnyScore = false;

    for (const course of courses) {
      const cell = cells[`${course.courseId}-${gradeTypeId}`];
      const hasScore =
        cell?.score != null && !Number.isNaN(Number(cell.score));
      if (hasScore) {
        hasAnyScore = true;
      }
      marksSum += hasScore ? Number(cell!.score) : 0;
    }

    if (!hasAnyScore) {
      return { marksSum: null, scaledAverage: null, passed: null };
    }

    const roundedSum = Math.round(marksSum * 100) / 100;
    const scaledAverage =
      averageScale > 0 && coefficientsTotal > 0
        ? Math.round((marksSum / coefficientsTotal) * averageScale * 100) / 100
        : null;
    const passed =
      scaledAverage == null ? null : scaledAverage >= passMinimum;

    return {
      marksSum: roundedSum,
      scaledAverage,
      passed,
    };
  }

  private calculateCourseSummary(
    courseId: number,
    courseCoefficient: number,
    gradeTypeIds: number[],
    cells: Record<string, DashboardGradeCardCellDto>,
    averageScale: number,
    passMinimum: number,
  ): {
    marksSum: number | null;
    scaledAverage: number | null;
    passed: boolean | null;
  } {
    let marksSum = 0;
    let maxSum = 0;
    let hasAnyScore = false;

    for (const gradeTypeId of gradeTypeIds) {
      const cell = cells[`${courseId}-${gradeTypeId}`];
      const hasScore =
        cell?.score != null && !Number.isNaN(Number(cell.score));
      if (hasScore) {
        hasAnyScore = true;
      }
      const maxGrade =
        cell?.maxGrade != null &&
        Number.isFinite(cell.maxGrade) &&
        cell.maxGrade > 0
          ? cell.maxGrade
          : courseCoefficient > 0
            ? courseCoefficient
            : averageScale > 0
              ? averageScale
              : null;
      if (maxGrade == null) {
        continue;
      }
      // Missing scores count as 0 once the course has any entered grade.
      marksSum += hasScore ? Number(cell!.score) : 0;
      maxSum += maxGrade;
    }

    if (!hasAnyScore) {
      return { marksSum: null, scaledAverage: null, passed: null };
    }

    const roundedSum = Math.round(marksSum * 100) / 100;
    const scaledAverage =
      averageScale > 0 && maxSum > 0
        ? Math.round((marksSum / maxSum) * averageScale * 100) / 100
        : null;
    const passed =
      scaledAverage == null ? null : scaledAverage >= passMinimum;

    return {
      marksSum: roundedSum,
      scaledAverage,
      passed,
    };
  }

  private buildAbstractRecipes(
    formDetails: Array<{
      gradeTypeId: number;
      gradeType: { isAbstract: boolean };
      percentages: Array<{
        sourceGradeTypeId: number | null;
        percentage: Prisma.Decimal | number;
      }>;
    }>,
  ): AbstractGradeRecipe[] {
    return formDetails
      .filter((item) => item.gradeType.isAbstract)
      .map((item) => ({
        gradeTypeId: item.gradeTypeId,
        sources: item.percentages.flatMap((row) => {
          const percentage = Number(row.percentage);
          if (
            row.sourceGradeTypeId == null ||
            !Number.isFinite(percentage) ||
            percentage <= 0
          ) {
            return [];
          }
          return [
            {
              sourceGradeTypeId: row.sourceGradeTypeId,
              percentage,
            },
          ];
        }),
      }))
      .filter((item) => item.sources.length > 0);
  }

  private applyAbstractGradeScores(
    courseIds: number[],
    recipes: AbstractGradeRecipe[],
    cells: Record<string, DashboardGradeCardCellDto>,
  ): void {
    if (recipes.length === 0) {
      return;
    }

    const abstractIds = new Set(recipes.map((item) => item.gradeTypeId));

    for (const courseId of courseIds) {
      const pending = new Set(abstractIds);
      let progressed = true;

      while (pending.size > 0 && progressed) {
        progressed = false;

        for (const recipe of recipes) {
          if (!pending.has(recipe.gradeTypeId)) {
            continue;
          }
          if (
            recipe.sources.some((source) =>
              pending.has(source.sourceGradeTypeId),
            )
          ) {
            continue;
          }

          let weightedSum = 0;
          let totalPercentage = 0;
          for (const source of recipe.sources) {
            const cell = cells[`${courseId}-${source.sourceGradeTypeId}`];
            if (cell?.score == null || Number.isNaN(cell.score)) {
              continue;
            }
            weightedSum += cell.score * source.percentage;
            totalPercentage += source.percentage;
          }

          pending.delete(recipe.gradeTypeId);
          progressed = true;

          if (totalPercentage <= 0) {
            continue;
          }

          const existing = cells[`${courseId}-${recipe.gradeTypeId}`];
          cells[`${courseId}-${recipe.gradeTypeId}`] = {
            score: Math.round((weightedSum / totalPercentage) * 100) / 100,
            maxGrade: existing?.maxGrade ?? null,
            comment: existing?.comment ?? null,
            display: null,
          };
        }
      }
    }
  }

  async listGradesByCourse(
    user: AuthenticatedSchool,
    query: DashboardGradesByCourseQueryDto,
  ): Promise<DashboardGradesByCourseResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    const yearId =
      query.yearId ?? (await this.currentYearId(user.schoolId)) ?? undefined;
    const where = this.buildWhere(user.schoolId, { ...query, yearId });
    const orderBy = this.buildOrderBy(query.sortBy, query.sortOrder);

    const [total, rows] = await this.prisma.$transaction([
      this.prisma.grade.count({ where }),
      this.prisma.grade.findMany({
        where,
        include: {
          course: { select: { id: true, title: true } },
          gradeType: { select: { id: true, title: true } },
          section: {
            select: {
              id: true,
              class: { select: { className: true } },
              sectionTitle: { select: { title: true } },
              year: { select: { id: true, title: true } },
            },
          },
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

  async getGradeByCourse(
    user: AuthenticatedSchool,
    id: number,
  ): Promise<DashboardGradeByCourseDetailResponseDto> {
    const row = await this.findGradeSheetForSchool(user.schoolId, id);
    const diagnostics = await this.sheetHierarchyDiagnostics(user.schoolId, {
      classId: row.section.classId,
      yearId: row.section.year.id,
      sectionId: row.section.id,
      courseId: row.course.id,
      gradeTypeId: row.gradeType.id,
      registrationIds: row.details.map((detail) => detail.registrationId),
    });
    return this.toDetail(row as unknown as GradeSheetRecord, diagnostics);
  }

  private async sheetHierarchyDiagnostics(
    schoolId: number,
    params: {
      classId: number;
      yearId: number;
      sectionId: number;
      courseId: number;
      gradeTypeId: number;
      registrationIds: number[];
    },
  ): Promise<GradeHierarchyDiagnostics> {
    const hierarchy = await findGradeHierarchy(this.prisma, {
      schoolId,
      classId: params.classId,
      yearId: params.yearId,
      courseId: params.courseId,
    });
    return loadGradeHierarchyDiagnostics(this.prisma, hierarchy, {
      schoolId,
      sectionId: params.sectionId,
      gradeTypeId: params.gradeTypeId,
      registrationIds: params.registrationIds,
    });
  }

  private hierarchyContext(
    diagnostics: GradeHierarchyDiagnostics,
  ): DashboardGradeHierarchyContextDto {
    return {
      ...diagnostics.metadata,
      studentsWithMissingComponents: diagnostics.studentsWithMissingComponents,
      conflictWarnings: diagnostics.conflictWarnings,
    };
  }

  private studentHierarchyStatus(
    diagnostics: GradeHierarchyDiagnostics,
    registrationId: number,
  ): StudentHierarchyStatus {
    return (
      diagnostics.byRegistration.get(registrationId) ?? {
        missingComponentCount: null,
        hasHierarchyConflict: false,
      }
    );
  }

  async getGradeByCourseCandidates(
    user: AuthenticatedSchool,
    sectionId: number,
    courseId: number,
    gradeTypeId: number,
  ): Promise<DashboardGradeByCourseCandidatesResponseDto> {
    const section = await this.findSectionForSchool(user.schoolId, sectionId);
    await this.assertCourseForSection(section, courseId);
    await this.assertGradeType(user.schoolId, gradeTypeId);

    const registrations = await this.prisma.registration.findMany({
      where: {
        sectionId,
        status: true,
        schoolId: user.schoolId,
      },
      include: {
        student: {
          include: {
            person: {
              select: {
                firstName: true,
                middleName: true,
                lastName: true,
              },
            },
            parent: {
              select: {
                person: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [
        { student: { person: { firstName: 'asc' } } },
        { student: { parent: { person: { firstName: 'asc' } } } },
        { student: { parent: { person: { lastName: 'asc' } } } },
        { id: 'asc' },
      ],
    });

    const existing = await this.prisma.grade.findFirst({
      where: {
        schoolId: user.schoolId,
        sectionId,
        courseId,
        gradeTypeId,
      },
      include: {
        details: {
          select: {
            registrationId: true,
            grade: true,
            comment: true,
          },
        },
      },
    });

    const detailByRegistration = new Map(
      (existing?.details ?? []).map((detail) => [
        detail.registrationId,
        detail,
      ]),
    );
    const diagnostics = await this.sheetHierarchyDiagnostics(user.schoolId, {
      classId: section.classId,
      yearId: section.yearId,
      sectionId,
      courseId,
      gradeTypeId,
      registrationIds: registrations.map((registration) => registration.id),
    });

    return {
      hierarchy: this.hierarchyContext(diagnostics),
      gradeSheetId: existing?.id ?? null,
      maxGrade: existing ? Number(existing.maxGrade) : DEFAULT_MAX_GRADE,
      publishDate: existing?.publishDate
        ? this.formatDateOnly(existing.publishDate)
        : this.formatDateOnly(new Date()),
      students: registrations.map((registration) => {
        const detail = detailByRegistration.get(registration.id);
        return {
          registrationId: registration.id,
          studentId: registration.student.id,
          studentName: studentNameFromRow(registration.student).studentFullName,
          grade: detail?.grade == null ? null : Number(detail.grade),
          comment: detail?.comment ?? null,
          ...this.studentHierarchyStatus(diagnostics, registration.id),
        };
      }),
    };
  }

  async saveGradeByCourse(
    user: AuthenticatedSchool,
    body: SaveDashboardGradeByCourseDto,
  ): Promise<DashboardGradeByCourseDetailResponseDto> {
    await this.assertCreatorPersonExists();

    const section = await this.findSectionForSchool(
      user.schoolId,
      body.sectionId,
    );
    await this.assertCourseForSection(section, body.courseId);
    await this.assertGradeType(user.schoolId, body.gradeTypeId);

    const registrationIds = new Set(
      (
        await this.prisma.registration.findMany({
          where: {
            sectionId: body.sectionId,
            schoolId: user.schoolId,
            status: true,
          },
          select: { id: true },
        })
      ).map((item) => item.id),
    );

    for (const entry of body.entries) {
      if (!registrationIds.has(entry.registrationId)) {
        throw new BadRequestException(
          `Registration ${entry.registrationId} is not in this section`,
        );
      }
      if (entry.grade != null && entry.grade > body.maxGrade) {
        throw new BadRequestException(
          `Grade cannot be greater than max grade (${body.maxGrade})`,
        );
      }
    }

    const publishDate = body.publishDate
      ? new Date(`${body.publishDate}T00:00:00.000Z`)
      : null;

    const gradeId = await runSerializableTransaction(this.prisma, async (tx) => {
      await guardGradeSheetWrite(tx, {
        schoolId: user.schoolId,
        classId: section.classId,
        yearId: section.yearId,
        sectionId: body.sectionId,
        courseId: body.courseId,
        gradeTypeId: body.gradeTypeId,
        entries: body.entries.map((entry) => ({
          registrationId: entry.registrationId,
          score: entry.grade,
        })),
      });

      const existing = await tx.grade.findFirst({
        where: {
          schoolId: user.schoolId,
          sectionId: body.sectionId,
          courseId: body.courseId,
          gradeTypeId: body.gradeTypeId,
        },
        select: { id: true },
      });

      let sheetId: number;
      if (existing) {
        await tx.grade.update({
          where: { id: existing.id },
          data: {
            maxGrade: body.maxGrade,
            publishDate,
          },
        });
        sheetId = existing.id;
      } else {
        const created = await tx.grade.create({
          data: {
            schoolId: user.schoolId,
            sectionId: body.sectionId,
            courseId: body.courseId,
            gradeTypeId: body.gradeTypeId,
            maxGrade: body.maxGrade,
            publishDate,
            personId: DASHBOARD_CREATOR_PERSON_ID,
          },
        });
        sheetId = created.id;
      }

      for (const entry of body.entries) {
        const hasValue =
          entry.grade != null ||
          (entry.comment != null && entry.comment.trim().length > 0);

        if (!hasValue) {
          await tx.gradeDetail.deleteMany({
            where: {
              gradeId: sheetId,
              registrationId: entry.registrationId,
            },
          });
          continue;
        }

        await tx.gradeDetail.upsert({
          where: {
            gradeId_registrationId: {
              gradeId: sheetId,
              registrationId: entry.registrationId,
            },
          },
          create: {
            gradeId: sheetId,
            registrationId: entry.registrationId,
            grade: entry.grade ?? null,
            comment: entry.comment?.trim() || null,
          },
          update: {
            grade: entry.grade ?? null,
            comment: entry.comment?.trim() || null,
          },
        });
      }

      return sheetId;
    });

    return this.getGradeByCourse(user, gradeId);
  }

  private async findGradeSheetForSchool(schoolId: number, id: number) {
    const row = await this.prisma.grade.findFirst({
      where: { id, schoolId },
      include: gradeSheetInclude,
    });

    if (!row) {
      throw new NotFoundException('Grade sheet not found');
    }

    return row;
  }

  private async findSectionForSchool(schoolId: number, sectionId: number) {
    const section = await this.prisma.section.findFirst({
      where: {
        id: sectionId,
        schoolId,
        status: 1,
      },
      select: {
        id: true,
        classId: true,
        yearId: true,
      },
    });

    if (!section) {
      throw new BadRequestException('Section not found');
    }

    return section;
  }

  private async assertCourseForSection(
    section: { classId: number; yearId: number },
    courseId: number,
  ): Promise<void> {
    const classCourse = await this.prisma.classCourse.findFirst({
      where: {
        classId: section.classId,
        yearId: section.yearId,
        courseId,
        status: true,
      },
      select: { id: true },
    });

    if (!classCourse) {
      throw new BadRequestException(
        'Course is not assigned to this class for the section year',
      );
    }
  }

  private async assertGradeType(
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

  private buildWhere(
    schoolId: number,
    query: DashboardGradesByCourseQueryDto & { yearId?: number },
  ): Prisma.GradeWhereInput {
    const search = query.search?.trim();
    return {
      schoolId,
      ...(query.sectionId ? { sectionId: query.sectionId } : {}),
      ...(query.courseId ? { courseId: query.courseId } : {}),
      ...(query.gradeTypeId ? { gradeTypeId: query.gradeTypeId } : {}),
      section: {
        ...(query.classId ? { classId: query.classId } : {}),
        ...(query.yearId ? { yearId: query.yearId } : {}),
      },
      ...(search
        ? {
            OR: [
              { course: { title: { contains: search, mode: 'insensitive' } } },
              {
                gradeType: {
                  title: { contains: search, mode: 'insensitive' },
                },
              },
              {
                section: {
                  sectionTitle: {
                    title: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                section: {
                  class: {
                    className: { contains: search, mode: 'insensitive' },
                  },
                },
              },
              {
                section: {
                  year: { title: { contains: search, mode: 'insensitive' } },
                },
              },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(
    sortBy?: DashboardGradesByCourseQueryDto['sortBy'],
    sortOrder?: DashboardGradesByCourseQueryDto['sortOrder'],
  ): Prisma.GradeOrderByWithRelationInput[] {
    const direction = sortOrder === 'asc' ? 'asc' : 'desc';
    const idTieBreaker: Prisma.GradeOrderByWithRelationInput = { id: 'asc' };

    switch (sortBy) {
      case 'year':
        return [{ section: { year: { title: direction } } }, idTieBreaker];
      case 'course':
        return [{ course: { title: direction } }, idTieBreaker];
      case 'section':
        return [
          { section: { sectionTitle: { title: direction } } },
          idTieBreaker,
        ];
      case 'maxGrade':
        return [{ maxGrade: direction }, idTieBreaker];
      case 'gradeType':
        return [{ gradeType: { title: direction } }, idTieBreaker];
      case 'date':
        return [{ createdAt: direction }, idTieBreaker];
      case 'id':
      default:
        return [{ id: direction }];
    }
  }

  private toListItem(row: {
    id: number;
    maxGrade: Prisma.Decimal;
    publishDate: Date | null;
    createdAt: Date;
    course: { id: number; title: string };
    gradeType: { id: number; title: string };
    section: {
      id: number;
      class: { className: string };
      sectionTitle: { title: string };
      year: { id: number; title: string };
    };
    _count: { details: number };
  }): DashboardGradeByCourseItemDto {
    return {
      id: row.id,
      yearId: row.section.year.id,
      yearTitle: row.section.year.title,
      courseId: row.course.id,
      courseTitle: row.course.title,
      sectionId: row.section.id,
      sectionTitle: row.section.sectionTitle.title,
      className: row.section.class.className,
      gradeTypeId: row.gradeType.id,
      gradeTypeTitle: row.gradeType.title,
      maxGrade: Number(row.maxGrade),
      publishDate: row.publishDate?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      studentCount: row._count.details,
    };
  }

  private toDetail(
    row: GradeSheetRecord,
    diagnostics: GradeHierarchyDiagnostics,
  ): DashboardGradeByCourseDetailResponseDto {
    return {
      hierarchy: this.hierarchyContext(diagnostics),
      id: row.id,
      yearId: row.section.year.id,
      yearTitle: row.section.year.title,
      classId: row.section.classId,
      className: row.section.class.className,
      courseId: row.course.id,
      courseTitle: row.course.title,
      sectionId: row.section.id,
      sectionTitle: row.section.sectionTitle.title,
      gradeTypeId: row.gradeType.id,
      gradeTypeTitle: row.gradeType.title,
      maxGrade: Number(row.maxGrade),
      publishDate: row.publishDate?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      students: row.details.map((detail) => ({
        registrationId: detail.registrationId,
        studentId: detail.registration.student.id,
        studentName: studentNameFromRow(detail.registration.student)
          .studentFullName,
        grade: detail.grade == null ? null : Number(detail.grade),
        comment: detail.comment,
        ...this.studentHierarchyStatus(diagnostics, detail.registrationId),
      })),
    };
  }

  private formatDateOnly(value: Date): string {
    return value.toISOString().slice(0, 10);
  }

  /**
   * Build orderBy for Grade Card course list.
   *
   * Rules:
   * - Sorts by position ASC first (position=0 means "not configured")
   * - Then by course title ASC for tiebreaking
   * - Then by ClassCourse ID ASC for ultimate tiebreaking
   * - When ALL positions are 0, this is effectively alphabetical order
   * - When some positions > 0, those courses appear first, then unpositioned ones alphabetically
   */
  private buildGradeCardCourseOrder(): Prisma.ClassCourseOrderByWithRelationInput[] {
    return [
      { position: 'asc' },
      { course: { title: 'asc' } },
      { id: 'asc' },
    ];
  }

  private async currentYearId(schoolId: number): Promise<number | null> {
    const year = await this.prisma.year.findFirst({
      where: { schoolId, isCurrent: true },
      select: { id: true },
    });
    return year?.id ?? null;
  }

  private async assertCreatorPersonExists(): Promise<void> {
    const person = await this.prisma.person.findUnique({
      where: { id: DASHBOARD_CREATOR_PERSON_ID },
      select: { id: true },
    });
    if (!person) {
      throw new BadRequestException('Creator person not found');
    }
  }
}
