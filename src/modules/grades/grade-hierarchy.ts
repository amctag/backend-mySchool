import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

/**
 * Shared ClassCourse hierarchy rules used by School Admin, Teacher and
 * Director grade services.
 *
 * Hierarchy is one level deep and lives on ClassCourse (class + academic year),
 * never on the global Course.parentId relation. Parent/component links always
 * use ClassCourse.id; grade sheets are keyed by Course.id, so every lookup
 * translates explicitly between the two identifiers.
 */

export type GradeWriteEntry = {
  registrationId: number;
  score?: number | null;
};

export type PendingGradeWrite = {
  courseId: number;
  gradeTypeId: number;
  registrationId: number;
  score?: number | null;
};

export type ClassCourseHierarchyRow = {
  id: number;
  courseId: number;
  parentClassCourseId: number | null;
  status: boolean;
};

export type GradeHierarchyInfo = {
  own: ClassCourseHierarchyRow;
  parent: ClassCourseHierarchyRow | null;
  /** Every component of `own` (active and inactive) when `own` is a parent. */
  children: ClassCourseHierarchyRow[];
  /**
   * Course ids that would conflict with a score on `own` for the same
   * registration and assessment. Presence here does NOT mean a conflict
   * exists; it only defines where to look for one.
   */
  conflictingCourseIds: number[];
  /** Parent/child class-course rows locked to serialize hierarchy and grade writes. */
  lockClassCourseIds: number[];
};

export type GradeHierarchyMetadata = {
  classCourseId: number | null;
  /** ClassCourse.id of the parent when this course is a component, otherwise null. */
  parentClassCourseId: number | null;
  /** True only when this ClassCourse has at least one active component. */
  isParent: boolean;
  /** Number of active components expected for a parent; 0 otherwise. */
  componentCount: number;
};

export type GradeHierarchyConflictCode =
  | 'GRADE_HIERARCHY_PARENT_GRADE_EXISTS'
  | 'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST'
  | 'GRADE_HIERARCHY_PENDING_CONFLICT'
  | 'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE'
  | 'GRADE_HIERARCHY_MOVE_CONFLICT';

/**
 * Raised when a write would create a direct-parent/component grade conflict.
 * Extends BadRequestException so the HTTP status and `message` stay the same
 * for existing clients, and adds a stable `code` for callers and tests.
 */
export class GradeHierarchyConflictException extends BadRequestException {
  constructor(
    readonly code: GradeHierarchyConflictCode,
    message: string,
    readonly registrationIds: number[] = [],
  ) {
    super({ statusCode: 400, error: 'Bad Request', message, code });
  }
}

const RETRYABLE_SQLSTATES = new Set(['40001', '40P01']);
const RETRYABLE_PRISMA_CODES = new Set(['P2034']);
const MAX_TRANSACTION_ATTEMPTS = 4;

function uniqueNumbers(values: Array<number | null | undefined>): number[] {
  return [
    ...new Set(
      values.filter((value): value is number => typeof value === 'number'),
    ),
  ];
}

/** Scores are stored as DECIMAL(7,2); compare at that precision. */
function sameScore(a: number, b: number): boolean {
  return Math.round(a * 100) === Math.round(b * 100);
}

function hasScore(entry: { score?: number | null }): boolean {
  return entry.score != null && Number.isFinite(Number(entry.score));
}

/** Loads every ClassCourse row of one class/year that belongs to the school. */
export async function loadClassCourseHierarchyRows(
  client: Prisma.TransactionClient,
  params: { schoolId: number; classId: number; yearId: number },
): Promise<ClassCourseHierarchyRow[]> {
  return client.classCourse.findMany({
    where: {
      classId: params.classId,
      yearId: params.yearId,
      course: { schoolId: params.schoolId },
    },
    select: {
      id: true,
      courseId: true,
      parentClassCourseId: true,
      status: true,
    },
    orderBy: { id: 'asc' },
  });
}

/** Pure hierarchy resolution over already-loaded class-course rows. */
export function buildGradeHierarchy(
  rows: ClassCourseHierarchyRow[],
  courseId: number,
): GradeHierarchyInfo | null {
  const candidates = rows.filter((row) => row.courseId === courseId);
  const own = candidates.find((row) => row.status) ?? candidates[0];
  if (!own) {
    return null;
  }

  const parent =
    own.parentClassCourseId == null
      ? null
      : (rows.find((row) => row.id === own.parentClassCourseId) ?? null);
  const children =
    own.parentClassCourseId == null
      ? rows.filter((row) => row.parentClassCourseId === own.id)
      : [];

  return {
    own,
    parent,
    children,
    conflictingCourseIds: uniqueNumbers(
      parent ? [parent.courseId] : children.map((row) => row.courseId),
    ).filter((id) => id !== own.courseId),
    lockClassCourseIds: uniqueNumbers(
      own.parentClassCourseId != null
        ? [own.id, own.parentClassCourseId]
        : [own.id, ...children.map((row) => row.id)],
    ),
  };
}

export function describeGradeHierarchy(
  info: GradeHierarchyInfo | null,
): GradeHierarchyMetadata {
  if (!info) {
    return {
      classCourseId: null,
      parentClassCourseId: null,
      isParent: false,
      componentCount: 0,
    };
  }
  const activeChildren = info.children.filter((row) => row.status);
  return {
    classCourseId: info.own.id,
    parentClassCourseId: info.own.parentClassCourseId,
    isParent: activeChildren.length > 0,
    componentCount: activeChildren.length,
  };
}

/** Hierarchy for a course, or null when it is not assigned to the class/year. */
export async function findGradeHierarchy(
  client: Prisma.TransactionClient,
  params: {
    schoolId: number;
    classId: number;
    yearId: number;
    courseId: number;
  },
): Promise<GradeHierarchyInfo | null> {
  const rows = await loadClassCourseHierarchyRows(client, params);
  return buildGradeHierarchy(rows, params.courseId);
}

/** Hierarchy for a grade write; the course must be assigned to the class/year. */
export async function resolveGradeHierarchy(
  client: Prisma.TransactionClient,
  params: {
    schoolId: number;
    classId: number;
    yearId: number;
    courseId: number;
  },
): Promise<GradeHierarchyInfo> {
  const info = await findGradeHierarchy(client, params);
  if (!info) {
    throw new BadRequestException(
      'Course is not assigned to this class for the section year',
    );
  }
  return info;
}

/** Locks class-course rows in ascending id order to avoid lock-order deadlocks. */
export async function lockClassCourseRows(
  client: Prisma.TransactionClient,
  classCourseIds: Array<number | null | undefined>,
): Promise<void> {
  const ids = uniqueNumbers(classCourseIds).sort((a, b) => a - b);
  if (ids.length === 0) {
    return;
  }
  await client.$queryRaw(
    Prisma.sql`SELECT id FROM "class_courses" WHERE id IN (${Prisma.join(
      ids,
    )}) ORDER BY id FOR UPDATE`,
  );
}

export async function lockGradeHierarchy(
  client: Prisma.TransactionClient,
  info: GradeHierarchyInfo,
): Promise<void> {
  await lockClassCourseRows(client, info.lockClassCourseIds);
}

/**
 * Rejects a write that would create a NEW direct-parent/component conflict.
 *
 * - Clearing a score (null) never conflicts, so an existing conflict can be
 *   corrected without deleting historical rows.
 * - Re-submitting a student's unchanged stored score is always allowed, so a
 *   full-sheet save is not blocked by an existing historical conflict.
 * - Changing the score of a student who has a historical conflict is
 *   rejected until one side is cleared; historical rows are never touched.
 * - Saved zero is a real score.
 */
export async function assertNoGradeHierarchyConflicts(
  client: Prisma.TransactionClient,
  info: GradeHierarchyInfo,
  params: {
    schoolId: number;
    sectionId: number;
    gradeTypeId: number;
    entries: GradeWriteEntry[];
    pendingWrites?: PendingGradeWrite[];
  },
): Promise<void> {
  const incoming = params.entries.filter(hasScore);
  if (incoming.length === 0 || info.conflictingCourseIds.length === 0) {
    return;
  }

  const pendingConflicts = (params.pendingWrites ?? []).filter(
    (write) =>
      hasScore(write) &&
      write.gradeTypeId === params.gradeTypeId &&
      info.conflictingCourseIds.includes(write.courseId) &&
      incoming.some((entry) => entry.registrationId === write.registrationId),
  );
  if (pendingConflicts.length > 0) {
    throw new GradeHierarchyConflictException(
      'GRADE_HIERARCHY_PENDING_CONFLICT',
      'This request would create both a direct parent grade and component grades for the same student, academic year and assessment',
      uniqueNumbers(pendingConflicts.map((write) => write.registrationId)),
    );
  }

  const registrationIds = uniqueNumbers(
    incoming.map((entry) => entry.registrationId),
  );
  const sheetScope = {
    schoolId: params.schoolId,
    sectionId: params.sectionId,
    gradeTypeId: params.gradeTypeId,
  };

  // Current score of each incoming student on THIS sheet.
  const ownScores = await client.gradeDetail.findMany({
    where: {
      registrationId: { in: registrationIds },
      grade: { not: null },
      gradeSheet: { ...sheetScope, courseId: info.own.courseId },
    },
    select: { registrationId: true, grade: true },
  });
  const ownScoreByRegistration = new Map(
    ownScores.map((row) => [row.registrationId, Number(row.grade)]),
  );
  const incomingScore = new Map(
    incoming.map((entry) => [entry.registrationId, Number(entry.score)]),
  );
  // Re-submitting the exact stored score is a no-op for the conflict domain,
  // so a full-sheet save is never blocked by an unchanged historical value.
  const toCheck = registrationIds.filter((id) => {
    const stored = ownScoreByRegistration.get(id);
    return stored == null || !sameScore(stored, incomingScore.get(id)!);
  });
  if (toCheck.length === 0) {
    return;
  }

  const conflicting = await client.gradeDetail.findMany({
    where: {
      registrationId: { in: toCheck },
      grade: { not: null },
      gradeSheet: {
        ...sheetScope,
        courseId: { in: info.conflictingCourseIds },
      },
    },
    select: { registrationId: true },
  });

  // A student already scored on this sheet AND on the other side is a
  // historical conflict: changing that score is rejected until one side is
  // cleared. Anyone else would be gaining a brand-new conflict.
  const historical = uniqueNumbers(
    conflicting
      .map((row) => row.registrationId)
      .filter((id) => ownScoreByRegistration.has(id)),
  );
  if (historical.length > 0) {
    throw new GradeHierarchyConflictException(
      'GRADE_HIERARCHY_HISTORICAL_CONFLICT_CHANGE',
      'One or more students already have both a direct parent grade and component grades for this assessment; clear one of them before changing the score',
      historical,
    );
  }

  if (conflicting.length > 0) {
    const ids = uniqueNumbers(conflicting.map((row) => row.registrationId));
    throw info.parent == null
      ? new GradeHierarchyConflictException(
          'GRADE_HIERARCHY_COMPONENT_GRADES_EXIST',
          'Component grades already exist for one or more students; save the component grades or clear them before entering a direct parent grade',
          ids,
        )
      : new GradeHierarchyConflictException(
          'GRADE_HIERARCHY_PARENT_GRADE_EXISTS',
          'A direct parent grade already exists for one or more students; save the parent grade or clear it before entering component grades',
          ids,
        );
  }
}

/**
 * Single entry point for every role's grade-sheet write. Must run inside the
 * same serializable transaction that performs the writes.
 */
export async function guardGradeSheetWrite(
  tx: Prisma.TransactionClient,
  params: {
    schoolId: number;
    classId: number;
    yearId: number;
    sectionId: number;
    courseId: number;
    gradeTypeId: number;
    entries: GradeWriteEntry[];
  },
): Promise<GradeHierarchyInfo | null> {
  // A course without a ClassCourse row has no hierarchy and cannot conflict.
  // Callers keep their own assignment validation (unchanged behaviour).
  const hierarchy = await findGradeHierarchy(tx, params);
  if (!hierarchy) {
    return null;
  }
  await lockGradeHierarchy(tx, hierarchy);
  await assertNoGradeHierarchyConflicts(tx, hierarchy, {
    schoolId: params.schoolId,
    sectionId: params.sectionId,
    gradeTypeId: params.gradeTypeId,
    entries: params.entries,
  });
  return hierarchy;
}

export type StudentHierarchyStatus = {
  /** Components without a saved score; null when the sheet course is not a parent. */
  missingComponentCount: number | null;
  /** True when a direct parent grade and a component grade coexist. */
  hasHierarchyConflict: boolean;
};

export type GradeHierarchyDiagnostics = {
  metadata: GradeHierarchyMetadata;
  byRegistration: Map<number, StudentHierarchyStatus>;
  /** Students with at least one missing component (parent sheets only). */
  studentsWithMissingComponents: number;
  conflictRegistrationIds: number[];
  conflictWarnings: string[];
};

/**
 * Per-student component completion and actual conflict detection for one
 * grade sheet, using one batched query scoped to school, section (and so
 * class/year), assessment, registrations and the related courses.
 *
 * Only counts are returned: component scores are never exposed.
 */
export async function loadGradeHierarchyDiagnostics(
  client: Prisma.TransactionClient,
  info: GradeHierarchyInfo | null,
  params: {
    schoolId: number;
    sectionId: number;
    gradeTypeId: number;
    registrationIds: number[];
  },
): Promise<GradeHierarchyDiagnostics> {
  const metadata = describeGradeHierarchy(info);
  const byRegistration = new Map<number, StudentHierarchyStatus>();
  const registrationIds = uniqueNumbers(params.registrationIds);
  const empty: GradeHierarchyDiagnostics = {
    metadata,
    byRegistration,
    studentsWithMissingComponents: 0,
    conflictRegistrationIds: [],
    conflictWarnings: [],
  };
  for (const id of registrationIds) {
    byRegistration.set(id, {
      missingComponentCount: null,
      hasHierarchyConflict: false,
    });
  }
  if (
    !info ||
    info.conflictingCourseIds.length === 0 ||
    registrationIds.length === 0
  ) {
    return empty;
  }

  const isParent = info.parent == null;
  const parentCourseId = isParent ? info.own.courseId : info.parent!.courseId;
  const componentCourseIds = isParent
    ? uniqueNumbers(info.children.map((row) => row.courseId))
    : [info.own.courseId];
  const expectedComponentIds = isParent
    ? uniqueNumbers(
        info.children.filter((row) => row.status).map((row) => row.courseId),
      )
    : [];

  const scored = await client.gradeDetail.findMany({
    where: {
      registrationId: { in: registrationIds },
      grade: { not: null },
      gradeSheet: {
        schoolId: params.schoolId,
        sectionId: params.sectionId,
        gradeTypeId: params.gradeTypeId,
        courseId: {
          in: uniqueNumbers([parentCourseId, ...componentCourseIds]),
        },
      },
    },
    select: {
      registrationId: true,
      gradeSheet: { select: { courseId: true } },
    },
  });

  const coursesByRegistration = new Map<number, Set<number>>();
  for (const row of scored) {
    const set =
      coursesByRegistration.get(row.registrationId) ?? new Set<number>();
    set.add(row.gradeSheet.courseId);
    coursesByRegistration.set(row.registrationId, set);
  }

  const conflictRegistrationIds: number[] = [];
  let studentsWithMissingComponents = 0;
  for (const registrationId of registrationIds) {
    const courses =
      coursesByRegistration.get(registrationId) ?? new Set<number>();
    const hasParentGrade = courses.has(parentCourseId);
    const hasComponentGrade = componentCourseIds.some((id) => courses.has(id));
    const hasHierarchyConflict = hasParentGrade && hasComponentGrade;
    const missingComponentCount = isParent
      ? expectedComponentIds.filter((id) => !courses.has(id)).length
      : null;
    if (hasHierarchyConflict) {
      conflictRegistrationIds.push(registrationId);
    }
    if (missingComponentCount != null && missingComponentCount > 0) {
      studentsWithMissingComponents += 1;
    }
    byRegistration.set(registrationId, {
      missingComponentCount,
      hasHierarchyConflict,
    });
  }

  return {
    metadata,
    byRegistration,
    studentsWithMissingComponents,
    conflictRegistrationIds,
    conflictWarnings:
      conflictRegistrationIds.length === 0
        ? []
        : [
            `${conflictRegistrationIds.length} student(s) have both a direct parent grade and component grades for this assessment; the direct parent grade takes priority on grade cards. Clear one side to resolve the conflict.`,
          ],
  };
}

/**
 * Prevents a hierarchy edit from linking a parent and components when any
 * registration already holds both a parent score and a component score for the
 * same assessment in that class/year.
 */
export async function assertNoGradeConflictForHierarchyMove(
  client: Prisma.TransactionClient,
  params: {
    schoolId: number;
    classId: number;
    yearId: number;
    parentCourseId: number;
    childCourseIds: number[];
  },
): Promise<void> {
  const childCourseIds = uniqueNumbers(params.childCourseIds).filter(
    (id) => id !== params.parentCourseId,
  );
  if (childCourseIds.length === 0) {
    return;
  }

  const rows = await client.gradeDetail.findMany({
    where: {
      grade: { not: null },
      gradeSheet: {
        schoolId: params.schoolId,
        courseId: { in: [params.parentCourseId, ...childCourseIds] },
        section: { classId: params.classId, yearId: params.yearId },
      },
    },
    select: {
      registrationId: true,
      gradeSheet: { select: { courseId: true, gradeTypeId: true } },
    },
  });

  const parentKeys = new Set<string>();
  const childKeys = new Set<string>();
  for (const row of rows) {
    const key = `${row.registrationId}:${row.gradeSheet.gradeTypeId}`;
    (row.gradeSheet.courseId === params.parentCourseId
      ? parentKeys
      : childKeys
    ).add(key);
  }
  const conflicts = [...parentKeys].filter((key) => childKeys.has(key));
  if (conflicts.length > 0) {
    throw new GradeHierarchyConflictException(
      'GRADE_HIERARCHY_MOVE_CONFLICT',
      'This hierarchy change would create both a direct parent grade and component grades for the same student, academic year and assessment',
      uniqueNumbers(conflicts.map((key) => Number(key.split(':')[0]))),
    );
  }
}

/** True for PostgreSQL serialization failures and deadlocks, however surfaced. */
export function isRetryableTransactionError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current != null && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const candidate = current as {
      code?: unknown;
      originalCode?: unknown;
      meta?: { code?: unknown };
      cause?: unknown;
      message?: unknown;
    };
    for (const code of [
      candidate.code,
      candidate.originalCode,
      candidate.meta?.code,
    ]) {
      if (
        typeof code === 'string' &&
        (RETRYABLE_SQLSTATES.has(code) || RETRYABLE_PRISMA_CODES.has(code))
      ) {
        return true;
      }
    }
    if (
      typeof candidate.message === 'string' &&
      /could not serialize access|deadlock detected/i.test(candidate.message)
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

/**
 * Runs a grade/hierarchy write in a serializable transaction and retries only
 * serialization failures and deadlocks, a bounded number of times. Business
 * and authorization errors propagate immediately. Each retry re-reads the
 * committed state, so a conflicting writer is rejected instead of coexisting.
 */
export async function runSerializableTransaction<T>(
  prisma: PrismaService,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  failureMessage = 'The operation could not be completed safely because another request changed the same grades; please retry',
): Promise<T> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 20_000,
      });
    } catch (error) {
      if (!isRetryableTransactionError(error)) {
        throw error;
      }
      if (attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw new ConflictException(failureMessage);
      }
      await new Promise((resolve) =>
        setTimeout(resolve, 15 * attempt + Math.floor(Math.random() * 25)),
      );
    }
  }
  throw new ConflictException(failureMessage);
}
