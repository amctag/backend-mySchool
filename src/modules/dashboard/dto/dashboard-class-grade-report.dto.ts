import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { GradeCardPresentationDto } from './dashboard-grade-card-settings.dto';

export class DashboardClassGradeReportQueryDto {
  @ApiProperty({ example: 57 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  classId!: number;

  @ApiProperty({ example: 189 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sectionId!: number;

  @ApiPropertyOptional({
    example: 12,
    description: 'Optional guard: must match the section academic year',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  yearId?: number;

  @ApiPropertyOptional({
    example: 70,
    description:
      'Assessment (grade type) to report. Must be a visible column of the class grade form; defaults to the first term.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  gradeTypeId?: number;
}

export class ClassGradeReportAssessmentDto {
  @ApiProperty({ example: 70 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Term 1' })
  title!: string;

  @ApiProperty({
    example: false,
    description:
      'True when calculated from other assessments by a grade form expression',
  })
  isCalculated!: boolean;
}

export class ClassGradeReportPeriodDto extends ClassGradeReportAssessmentDto {
  @ApiProperty({
    type: [ClassGradeReportAssessmentDto],
    description:
      'The period itself followed by the visible assessments its expression combines (if any)',
  })
  assessments!: ClassGradeReportAssessmentDto[];
}

export class ClassGradeReportCourseDto {
  @ApiProperty() classCourseId!: number;
  @ApiProperty() courseId!: number;
  @ApiProperty() courseTitle!: string;
  @ApiProperty() coefficient!: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Parent ClassCourse.id when this course is a component rolled into a parent',
  })
  parentClassCourseId!: number | null;

  @ApiProperty() isParent!: boolean;
  @ApiProperty() componentAllocationIncomplete!: boolean;
}

export class ClassGradeReportCellDto {
  @ApiPropertyOptional({ nullable: true }) score!: number | null;
  @ApiPropertyOptional({ nullable: true }) maxGrade!: number | null;
  @ApiPropertyOptional({ nullable: true }) display!: string | null;
  @ApiProperty({ description: 'Parent value calculated from component grades' })
  calculated!: boolean;
  @ApiProperty({
    description: 'Parent total withheld because components are incomplete',
  })
  incomplete!: boolean;
}

export type ClassGradeReportResult = 'passed' | 'failed' | 'incomplete';

export class ClassGradeReportStudentDto {
  @ApiProperty() registrationId!: number;
  @ApiProperty() studentId!: number;
  @ApiProperty() studentName!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: {
      $ref: '#/components/schemas/ClassGradeReportCellDto',
    },
    description: 'Keyed by Course.id',
  })
  cells!: Record<string, ClassGradeReportCellDto>;

  @ApiPropertyOptional({ nullable: true }) marksSum!: number | null;
  @ApiPropertyOptional({ nullable: true }) scaledAverage!: number | null;
  @ApiPropertyOptional({ nullable: true }) displayAverage!: string | null;
  @ApiProperty({ enum: ['passed', 'failed', 'incomplete'] })
  result!: ClassGradeReportResult;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Letter appreciation when the grade form uses the letter format; otherwise null',
  })
  appreciation!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Competition rank (1, 2, 2, 4) by average among students with a complete result; null when incomplete',
  })
  rank!: number | null;

  @ApiProperty({
    description: 'Internal: student has a parent/component grade conflict',
  })
  hasHierarchyConflict!: boolean;
}

export class ClassGradeReportSummaryDto {
  @ApiProperty() totalStudents!: number;
  @ApiProperty() passed!: number;
  @ApiProperty() failed!: number;
  @ApiProperty() incomplete!: number;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'passed / (passed + failed) × 100, rounded to 1 decimal; null with no complete results',
  })
  passRate!: number | null;
}

export class DashboardClassGradeReportResponseDto {
  @ApiProperty() school!: { id: number; name: string; logo: string | null };
  @ApiProperty() year!: { id: number; title: string };
  @ApiProperty() class!: { id: number; name: string };
  @ApiProperty() section!: { id: number; title: string };

  @ApiPropertyOptional({ nullable: true })
  gradeForm!: {
    id: number;
    title: string;
    direction: string;
    gradeFormatId: number;
    average: number;
    minimum: number;
    gradeBackground: string | null;
  } | null;

  @ApiProperty({
    type: GradeCardPresentationDto,
    description:
      'Grade card settings of the section academic year (branding, labels, colours, summary-column visibility)',
  })
  cardSettings!: GradeCardPresentationDto;

  @ApiProperty({ type: [ClassGradeReportPeriodDto] })
  periods!: ClassGradeReportPeriodDto[];

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Selected assessment; null when the grade form has no visible assessments',
  })
  selected!: {
    gradeTypeId: number;
    title: string;
    periodGradeTypeId: number;
    periodTitle: string;
  } | null;

  @ApiProperty({ type: [ClassGradeReportCourseDto] })
  courses!: ClassGradeReportCourseDto[];

  @ApiProperty({
    description: 'Maximum marks (parents count once; components excluded)',
  })
  coefficientsTotal!: number;

  @ApiProperty({ type: [ClassGradeReportStudentDto] })
  students!: ClassGradeReportStudentDto[];

  @ApiProperty({ type: ClassGradeReportSummaryDto })
  summary!: ClassGradeReportSummaryDto;
}
