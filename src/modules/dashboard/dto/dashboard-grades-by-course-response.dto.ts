import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../../common/dto/pagination-meta.dto';

export class DashboardGradeByCourseItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 1 })
  yearId!: number;

  @ApiProperty({ example: '2026-2027' })
  yearTitle!: string;

  @ApiProperty({ example: 1 })
  courseId!: number;

  @ApiProperty({ example: 'Mathematics' })
  courseTitle!: string;

  @ApiProperty({ example: 1 })
  sectionId!: number;

  @ApiProperty({ example: 'A' })
  sectionTitle!: string;

  @ApiProperty({ example: 'Grade 4' })
  className!: string;

  @ApiProperty({ example: 1 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Midterm' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: 100 })
  maxGrade!: number;

  @ApiPropertyOptional({ example: '2026-06-15T08:00:00.000Z' })
  publishDate!: string | null;

  @ApiProperty({ example: '2026-06-10T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: 24 })
  studentCount!: number;
}

export class DashboardGradesByCourseResponseDto {
  @ApiProperty({ type: [DashboardGradeByCourseItemDto] })
  items!: DashboardGradeByCourseItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination!: PaginationMetaDto;
}

export class DashboardGradeByCourseStudentDto {
  @ApiProperty({ example: 1 })
  registrationId!: number;

  @ApiProperty({ example: 1 })
  studentId!: number;

  @ApiProperty({ example: 'Layla Fadi Student' })
  studentName!: string;

  @ApiPropertyOptional({ example: 86.5 })
  grade!: number | null;

  @ApiPropertyOptional({ example: 'Good work' })
  comment!: string | null;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description:
      'Parent sheets only: component courses of this student without a saved score for this assessment (saved 0 counts as graded). Null otherwise.',
  })
  missingComponentCount!: number | null;

  @ApiProperty({
    example: false,
    description:
      'True when this student holds both a direct parent grade and component grades for this assessment.',
  })
  hasHierarchyConflict!: boolean;
}

export class DashboardGradeHierarchyContextDto {
  @ApiPropertyOptional({
    example: 77,
    nullable: true,
    description: 'ClassCourse.id (not Course.id)',
  })
  classCourseId!: number | null;

  @ApiPropertyOptional({
    example: 76,
    nullable: true,
    description: 'Parent ClassCourse.id when this course is a component',
  })
  parentClassCourseId!: number | null;

  @ApiProperty({ example: true })
  isParent!: boolean;

  @ApiProperty({
    example: 3,
    description: 'Active component courses expected for a parent; 0 otherwise',
  })
  componentCount!: number;

  @ApiProperty({
    example: 2,
    description: 'Number of students with at least one missing component grade',
  })
  studentsWithMissingComponents!: number;

  @ApiProperty({
    type: [String],
    description: 'Actual direct-parent/component grade conflicts in this sheet',
  })
  conflictWarnings!: string[];
}

export class DashboardGradeByCourseCandidatesResponseDto {
  @ApiPropertyOptional({ example: 1 })
  gradeSheetId!: number | null;

  @ApiProperty({ example: 100 })
  maxGrade!: number;

  @ApiPropertyOptional({ example: '2026-06-15' })
  publishDate!: string | null;

  @ApiProperty({ type: [DashboardGradeByCourseStudentDto] })
  students!: DashboardGradeByCourseStudentDto[];

  @ApiProperty({ type: DashboardGradeHierarchyContextDto })
  hierarchy!: DashboardGradeHierarchyContextDto;
}

export class DashboardGradeByCourseDetailResponseDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 1 })
  yearId!: number;

  @ApiProperty({ example: '2026-2027' })
  yearTitle!: string;

  @ApiProperty({ example: 1 })
  classId!: number;

  @ApiProperty({ example: 'Grade 4' })
  className!: string;

  @ApiProperty({ example: 1 })
  courseId!: number;

  @ApiProperty({ example: 'Mathematics' })
  courseTitle!: string;

  @ApiProperty({ example: 1 })
  sectionId!: number;

  @ApiProperty({ example: 'A' })
  sectionTitle!: string;

  @ApiProperty({ example: 1 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Midterm' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: 100 })
  maxGrade!: number;

  @ApiPropertyOptional({ example: '2026-06-15T08:00:00.000Z' })
  publishDate!: string | null;

  @ApiProperty({ example: '2026-06-10T12:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ type: [DashboardGradeByCourseStudentDto] })
  students!: DashboardGradeByCourseStudentDto[];

  @ApiProperty({ type: DashboardGradeHierarchyContextDto })
  hierarchy!: DashboardGradeHierarchyContextDto;
}
