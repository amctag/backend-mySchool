import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { GradeCardPresentationDto } from './dashboard-grade-card-settings.dto';

export class DashboardGradeCardStudentDto {
  @ApiProperty({ example: 1 })
  registrationId!: number;

  @ApiProperty({ example: 1 })
  studentId!: number;

  @ApiProperty({ example: 'Layla Maya Hassan' })
  studentName!: string;

  @ApiProperty({ example: 1 })
  classId!: number;

  @ApiProperty({ example: 'Grade 2' })
  className!: string;

  @ApiProperty({ example: 1 })
  sectionId!: number;

  @ApiProperty({ example: 'A' })
  sectionTitle!: string;

  @ApiProperty({ example: 1 })
  yearId!: number;

  @ApiProperty({ example: '2026-2027' })
  yearTitle!: string;
}

export class DashboardGradeCardFormDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Primary Report Card' })
  title!: string;

  @ApiProperty({ example: 'rtl' })
  direction!: string;

  @ApiProperty({ example: 'grade_on_top' })
  tableFormat!: string;

  @ApiProperty({
    example: 1,
    description: '1 = Numeric, 2 = Letter (A+, A, A-, …)',
  })
  gradeFormatId!: number;

  @ApiProperty({ example: 20, description: 'Average scale (e.g. 20 or 10)' })
  average!: number;

  @ApiProperty({
    example: 10,
    description: 'Pass minimum for نتيجة (ناجح / راسب)',
  })
  minimum!: number;

  @ApiPropertyOptional({
    nullable: true,
    example: '#8ecdb3',
    description:
      'Grade Form background as a validated hex colour (fallback card colour); null when unset or invalid',
  })
  gradeBackground?: string | null;
}

export class DashboardGradeCardCourseDto {
  @ApiProperty({ example: 1 })
  classCourseId!: number;

  @ApiProperty({ example: 1 })
  courseId!: number;

  @ApiProperty({ example: 'Mathematics' })
  courseTitle!: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Parent ClassCourse.id when this row is a component rolled into a parent; null otherwise',
  })
  parentClassCourseId!: number | null;

  @ApiProperty({
    example: false,
    description:
      'True when this parent row has partially entered or unpublished components for at least one assessment; its totals are then withheld rather than shown as complete.',
  })
  componentsIncomplete!: boolean;

  @ApiProperty({
    example: false,
    description:
      'True when this parent\'s active component coefficients do not yet add up to the parent coefficient; its component-based total is withheld.',
  })
  componentAllocationIncomplete!: boolean;

  @ApiProperty({ example: 2 })
  coefficient!: number;

  @ApiPropertyOptional({
    nullable: true,
    example: 280.59,
    description: 'Sum of visible grade-type scores for this course',
  })
  marksSum!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 14.76,
    description:
      'Scaled average: (marksSum / maxSum) * grade_form.average',
  })
  scaledAverage!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: true,
    description: 'true = ناجح, false = راسب, null = not enough data',
  })
  passed!: boolean | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'B+',
    description: 'scaledAverage formatted by grade_form.gradeFormatId',
  })
  displayAverage!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 7.25,
    description: 'Unused legacy field',
  })
  yearlyAverage!: number | null;
}

export class DashboardGradeCardGradeTypeDto {
  @ApiProperty({ example: 1 })
  detailId!: number;

  @ApiProperty({ example: 3 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'First term test' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: 0 })
  position!: number;

  @ApiPropertyOptional({
    nullable: true,
    example: 40,
    description:
      'Sum of Expression percentages when this type is abstract; otherwise unused',
  })
  percentage!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 69,
    description:
      'Sum of this grade type across courses (missing scores count as 0 when any score exists)',
  })
  marksSum!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 13.8,
    description:
      'Scaled average: (marksSum / coefficientsTotal) * grade_form.average',
  })
  scaledAverage!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    example: true,
    description: 'true = ناجح, false = راسب, null = not enough data',
  })
  passed!: boolean | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'C+',
    description: 'scaledAverage formatted by grade_form.gradeFormatId',
  })
  displayAverage!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 2,
    description:
      'Dense rank in the section for this assessment (1, 1, 2, 3): equal averages share a rank and the next average takes the next rank. Present only when the grade card settings of the year show the ranking; null when the result is incomplete.',
  })
  rank?: number | null;

  @ApiPropertyOptional({
    example: 24,
    description: 'Number of ranked students (complete results) in the section',
  })
  rankedCount?: number;
}

export class DashboardGradeCardCellDto {
  @ApiPropertyOptional({ nullable: true, example: 17.5 })
  score!: number | null;

  @ApiPropertyOptional({ nullable: true, example: 20 })
  maxGrade!: number | null;

  @ApiPropertyOptional({ nullable: true })
  comment!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 'A-',
    description: 'score formatted by grade_form.gradeFormatId (numeric or letter)',
  })
  display?: string | null;

  @ApiPropertyOptional({
    example: true,
    description:
      'True when this parent-course value was calculated from its component grades (or from such values through an assessment expression). Absent for directly entered grades.',
  })
  calculated?: boolean;
}

export class DashboardGradeCardResponseDto {
  @ApiProperty({ type: [String], description: 'Internal conflict warnings for direct and component grades' })
  conflictWarnings!: string[];

  @ApiProperty({
    example: true,
    description: 'Whether grade values are available to the external caller.',
  })
  gradesAvailable!: boolean;

  @ApiProperty({ type: DashboardGradeCardStudentDto })
  student!: DashboardGradeCardStudentDto;

  @ApiPropertyOptional({ type: DashboardGradeCardFormDto, nullable: true })
  gradeForm!: DashboardGradeCardFormDto | null;

  @ApiProperty({ type: [DashboardGradeCardCourseDto] })
  courses!: DashboardGradeCardCourseDto[];

  @ApiProperty({ type: [DashboardGradeCardGradeTypeDto] })
  gradeTypes!: DashboardGradeCardGradeTypeDto[];

  @ApiProperty({
    example: { '1-3': { score: 17.5, maxGrade: 20, comment: null, display: 'A-' } },
    description: 'Map key: `${courseId}-${gradeTypeId}`',
    type: 'object',
    additionalProperties: { type: 'object' },
  })
  cells!: Record<string, DashboardGradeCardCellDto>;

  @ApiProperty({
    example: 100,
    description: 'Sum of all course coefficients (reference max for matrix totals)',
  })
  coefficientsTotal!: number;

  @ApiPropertyOptional({
    type: GradeCardPresentationDto,
    description:
      'Presentation settings of the academic year of the card (header, labels, colours, visibility, footer). Display only; does not affect any grade.',
  })
  cardSettings?: GradeCardPresentationDto;

  @ApiPropertyOptional({
    nullable: true,
    example: 3,
    description:
      'Days with a recorded absence in the daily attendance of the section. Present only when the settings show absence days; null when the school records attendance per course.',
  })
  absenceDays?: number | null;
}
