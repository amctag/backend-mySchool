import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationMetaDto } from '../../../common/dto/pagination-meta.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class TeacherGradesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 2, description: 'Class id (not section id)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  classId?: number;

  @ApiPropertyOptional({ example: 5, description: 'Section id' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId?: number;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  courseId?: number;

  @ApiPropertyOptional({ example: 3, description: 'Grade type id' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  gradeTypeId?: number;
}

export class TeacherGradeEntryQueryDto {
  @ApiProperty({ example: 5, description: 'Section id' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId!: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  courseId!: number;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  gradeTypeId!: number;
}

export class TeacherGradeTypeItemDto {
  @ApiProperty({ example: 3 })
  id!: number;

  @ApiProperty({ example: 'Quiz' })
  title!: string;

  @ApiProperty({ example: true })
  isMain!: boolean;
}

export class TeacherGradeCourseOptionDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ example: 'Mathematics' })
  title!: string;

  @ApiProperty({ example: 21, description: 'Teach assignment id' })
  assignmentId!: number;

  @ApiProperty({ example: 2 })
  coefficient!: number;

  @ApiPropertyOptional({
    example: 77,
    nullable: true,
    description:
      'ClassCourse.id of this course in the class/year (not Course.id)',
  })
  classCourseId!: number | null;

  @ApiPropertyOptional({
    example: 76,
    nullable: true,
    description:
      'Parent ClassCourse.id when this course is a component; null otherwise',
  })
  parentClassCourseId!: number | null;

  @ApiProperty({
    example: false,
    description: 'True when this course has component courses',
  })
  isParent!: boolean;
}

export class TeacherGradeSectionOptionDto {
  @ApiProperty({ example: 5, description: 'Section id' })
  id!: number;

  @ApiProperty({ example: 'A' })
  title!: string;

  @ApiProperty({ type: [TeacherGradeCourseOptionDto] })
  courses!: TeacherGradeCourseOptionDto[];
}

export class TeacherGradeClassOptionDto {
  @ApiProperty({ example: 2, description: 'Class id (not section id)' })
  id!: number;

  @ApiProperty({ example: 'Grade 2' })
  name!: string;

  @ApiProperty({ type: [TeacherGradeSectionOptionDto] })
  sections!: TeacherGradeSectionOptionDto[];
}

export class TeacherGradeOptionsResponseDto {
  @ApiProperty({ type: [TeacherGradeClassOptionDto] })
  classes!: TeacherGradeClassOptionDto[];

  @ApiProperty({ type: [TeacherGradeTypeItemDto] })
  gradeTypes!: TeacherGradeTypeItemDto[];
}

export class TeacherGradeSheetItemDto {
  @ApiProperty({ example: 40 })
  id!: number;

  @ApiProperty({ example: 2 })
  classId!: number;

  @ApiProperty({ example: 'Grade 2' })
  className!: string;

  @ApiProperty({ example: 5 })
  sectionId!: number;

  @ApiProperty({ example: 'A' })
  sectionTitle!: string;

  @ApiProperty({ example: 'Grade 2 - Section A' })
  classLabel!: string;

  @ApiProperty({ example: 12 })
  courseId!: number;

  @ApiProperty({ example: 'Mathematics' })
  courseTitle!: string;

  @ApiProperty({ example: 3 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Quiz' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: 20 })
  maxGrade!: number;

  @ApiProperty({ example: 2 })
  coefficient!: number;

  @ApiProperty({ example: '2026-09-08', nullable: true })
  publishDate!: string | null;

  @ApiProperty({ example: true })
  published!: boolean;

  @ApiProperty({
    example: true,
    description:
      'When false, the school publishes grades. The teacher can only save drafts unless they supervise this class.',
  })
  canPublish!: boolean;

  @ApiProperty({ example: 24 })
  entriesCount!: number;
}

export class TeacherGradeSheetsResponseDto {
  @ApiProperty({ type: [TeacherGradeSheetItemDto] })
  items!: TeacherGradeSheetItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  pagination!: PaginationMetaDto;

  @ApiProperty({
    example: true,
    description:
      'When false, teachers cannot publish. Supervisors of the class can still publish.',
  })
  teachersCanPublishGrades!: boolean;
}

export class TeacherGradeEntryStudentDto {
  @ApiProperty({ example: 88 })
  registrationId!: number;

  @ApiProperty({ example: 12 })
  studentId!: number;

  @ApiProperty({ example: 'Layla Ahmad Khalil' })
  fullName!: string;

  @ApiProperty({ example: 1 })
  seatNumber!: number;

  @ApiPropertyOptional({ example: 18, nullable: true })
  score!: number | null;

  @ApiPropertyOptional({ example: 'Strong work', nullable: true })
  comment!: string | null;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description:
      'Parent sheets only: component courses of this student without a saved score for this assessment (saved 0 counts as graded). Null for component and standalone sheets.',
  })
  missingComponentCount!: number | null;

  @ApiProperty({
    example: false,
    description:
      'True when this student holds both a direct parent grade and component grades for this assessment.',
  })
  hasHierarchyConflict!: boolean;
}

export class TeacherGradeEntryContextDto {
  @ApiPropertyOptional({ example: 40, nullable: true })
  gradeSheetId!: number | null;

  @ApiProperty({ example: 21 })
  assignmentId!: number;

  @ApiProperty({ example: 2 })
  classId!: number;

  @ApiProperty({ example: 'Grade 2' })
  className!: string;

  @ApiProperty({ example: 5 })
  sectionId!: number;

  @ApiProperty({ example: 'A' })
  sectionTitle!: string;

  @ApiProperty({ example: 'Grade 2 - Section A' })
  classLabel!: string;

  @ApiProperty({ example: 12 })
  courseId!: number;

  @ApiProperty({ example: 'Mathematics' })
  courseTitle!: string;

  @ApiProperty({ example: 3 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Quiz' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: true })
  isMain!: boolean;

  @ApiProperty({ example: 2 })
  coefficient!: number;

  @ApiProperty({ example: 20 })
  maxGrade!: number;

  @ApiPropertyOptional({ example: '2026-09-08', nullable: true })
  publishDate!: string | null;

  @ApiProperty({ example: true })
  published!: boolean;

  @ApiProperty({
    example: true,
    description:
      'When false, the school publishes grades. The teacher can only save drafts unless they supervise this class.',
  })
  canPublish!: boolean;

  @ApiProperty({ type: [TeacherGradeEntryStudentDto] })
  students!: TeacherGradeEntryStudentDto[];

  @ApiPropertyOptional({
    example: 77,
    nullable: true,
    description:
      'ClassCourse.id of this course in the class/year (not Course.id)',
  })
  classCourseId!: number | null;

  @ApiPropertyOptional({
    example: 76,
    nullable: true,
    description:
      'Parent ClassCourse.id when this course is a component; null for parent and standalone courses',
  })
  parentClassCourseId!: number | null;

  @ApiProperty({
    example: true,
    description: 'True when this course has component courses',
  })
  isParent!: boolean;

  @ApiProperty({
    example: 3,
    description: 'Active component courses expected for a parent; 0 otherwise',
  })
  componentCount!: number;

  @ApiProperty({
    example: 2,
    description:
      'Sheet-level summary kept for compatibility: the NUMBER OF STUDENTS with at least one missing component grade. It is not a per-student count; use students[].missingComponentCount for that.',
  })
  missingComponentCount!: number;

  @ApiProperty({
    type: [String],
    description:
      'Internal warnings describing actual direct-parent/component grade conflicts in this sheet',
  })
  conflictWarnings!: string[];
}

export class TeacherStudentGradeEntryDto {
  @ApiProperty({ example: 88 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  registrationId!: number;

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  score?: number;

  @ApiPropertyOptional({ example: 'Strong work' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}

export class SaveTeacherGradeSheetDto {
  @ApiProperty({ example: 5, description: 'Section id' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId!: number;

  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  courseId!: number;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  gradeTypeId!: number;

  @ApiProperty({ example: 20 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(99999.99)
  maxGrade!: number;

  @ApiPropertyOptional({
    example: '2026-09-08',
    description:
      'Omit or leave empty to save as a draft. Supervisors are notified when a draft is saved.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  publishDate?: string;

  @ApiProperty({ type: [TeacherStudentGradeEntryDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TeacherStudentGradeEntryDto)
  entries!: TeacherStudentGradeEntryDto[];
}
