import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class DashboardGradeFormExpressionItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 12 })
  sourceGradeTypeId!: number;

  @ApiProperty({ example: 'Daily work 1' })
  sourceGradeTypeTitle!: string;

  @ApiProperty({ example: 12.5 })
  percentage!: number;
}

export class DashboardGradeFormDetailRowDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 1 })
  gradeFormId!: number;

  @ApiProperty({ example: 1 })
  gradeTypeId!: number;

  @ApiProperty({ example: 'Midterm' })
  gradeTypeTitle!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiPropertyOptional({ nullable: true, example: 40 })
  percentage!: number | null;

  @ApiProperty({ type: [DashboardGradeFormExpressionItemDto] })
  expressions!: DashboardGradeFormExpressionItemDto[];

  @ApiProperty({ example: true })
  status!: boolean;

  @ApiProperty({ example: true })
  isVisible!: boolean;

  @ApiProperty({ example: '2026-09-01T10:00:00.000Z' })
  createdAt!: string;

  @ApiProperty({ example: '2026-09-01T10:00:00.000Z' })
  updatedAt!: string;
}

export class DashboardGradeFormExpressionTypeOptionDto {
  @ApiProperty({ example: 12 })
  id!: number;

  @ApiProperty({ example: 'Daily work 1' })
  title!: string;

  @ApiProperty({
    example: false,
    description: 'True when this type is already in the saved expression',
  })
  used!: boolean;

  @ApiProperty({ example: 3, description: 'Position in the grade form' })
  position!: number;

  @ApiProperty({
    example: false,
    description:
      'Calculated grade type (abstract, or has its own expression); allowed as a dependency unless circular',
  })
  isCalculated!: boolean;

  @ApiProperty({
    example: false,
    description:
      'True when this type already depends on the edited type, so using it would create a circular dependency',
  })
  circular!: boolean;

  @ApiProperty({
    example: false,
    description:
      'Assigned to this grade form (visible or hidden row). Catalogue types outside the form are allowed as hidden ingredients.',
  })
  inForm!: boolean;

  @ApiProperty({
    example: false,
    description: 'A visible column of this grade form',
  })
  visibleColumn!: boolean;

  @ApiProperty({
    example: false,
    description:
      'Calculated type that is not on this form (no formula here); listed but not selectable',
  })
  calculatedOutsideForm!: boolean;
}

export class DashboardGradeFormExpressionTypesResponseDto {
  @ApiProperty({
    type: [DashboardGradeFormExpressionTypeOptionDto],
    description:
      'The school grade type catalogue (form rows first, in form order) except the edited type; not paginated',
  })
  items!: DashboardGradeFormExpressionTypeOptionDto[];

  @ApiProperty({ example: 20 })
  total!: number;
}

export class DashboardGradeFormExpressionsResponseDto {
  @ApiProperty({ type: [DashboardGradeFormExpressionItemDto] })
  items!: DashboardGradeFormExpressionItemDto[];
}

export class DashboardGradeFormDetailsListResponseDto {
  @ApiProperty({ example: 1 })
  gradeFormId!: number;

  @ApiProperty({ example: 'Primary Report Card' })
  title!: string;

  @ApiProperty({ type: [DashboardGradeFormDetailRowDto] })
  items!: DashboardGradeFormDetailRowDto[];
}
