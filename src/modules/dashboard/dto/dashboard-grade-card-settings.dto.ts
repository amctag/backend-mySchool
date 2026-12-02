import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  GRADE_CARD_FONT_SCALE,
  GRADE_CARD_DIRECTIONS,
  GRADE_CARD_HEADER_ALIGNMENTS,
  GRADE_CARD_ORIENTATIONS,
  GRADE_CARD_LABEL_MAX,
  GRADE_CARD_LOGO_SIZE,
  GRADE_CARD_TEXT_LIMITS,
  HEX_COLOR_PATTERN,
  SAFE_TEXT_PATTERN,
  type GradeCardAppearance,
  type GradeCardHeader,
  type GradeCardDirection,
  type GradeCardHeaderAlignment,
  type GradeCardOrientation,
  type GradeCardLabels,
  type GradeCardPresentation,
  type GradeCardVisibility,
} from '../grade-card-settings';

const UNSAFE_TEXT = 'must not contain < > or control characters';

function toOptionalBoolean({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (value === true || value === 'true' || value === '1' || value === 1) {
    return true;
  }
  if (value === false || value === 'false' || value === '0' || value === 0) {
    return false;
  }
  return value;
}

/** Any language, multiline allowed; never markup. */
function SafeText(max: number) {
  return applyDecorators(
    ApiPropertyOptional({ maxLength: max }),
    IsOptional(),
    IsString(),
    MaxLength(max),
    Matches(SAFE_TEXT_PATTERN, { message: `$property ${UNSAFE_TEXT}` }),
  );
}

function Label() {
  return SafeText(GRADE_CARD_LABEL_MAX);
}

function Flag() {
  return applyDecorators(
    ApiPropertyOptional({ type: Boolean }),
    IsOptional(),
    Transform(toOptionalBoolean),
    IsBoolean(),
  );
}

/** Null clears the colour (renderer fallback); otherwise #RGB or #RRGGBB. */
function Color() {
  return applyDecorators(
    ApiPropertyOptional({ nullable: true, example: '#000000' }),
    IsOptional(),
    ValidateIf((_, value) => value !== null),
    IsString(),
    Matches(HEX_COLOR_PATTERN, {
      message: '$property must be a hex colour such as #1a7f5a',
    }),
  );
}

export class GradeCardSettingsYearQueryDto {
  @ApiProperty({ example: 12 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  yearId!: number;
}

export class GradeCardLabelsDto implements Partial<GradeCardLabels> {
  @Label() studentName?: string;
  @Label() studentNumber?: string;
  @Label() classSection?: string;
  @Label() academicYear?: string;
  @Label() exportDate?: string;
  @Label() courses?: string;
  /** Corner heading of the courses-as-columns table. */
  @Label() gradeType?: string;
  @Label() maxGrade?: string;
  @Label() totalGrades?: string;
  @Label() average?: string;
  @Label() ranking?: string;
  @Label() appreciation?: string;
  @Label() result?: string;
  @Label() passed?: string;
  @Label() failed?: string;
  @Label() incomplete?: string;
  @Label() notice?: string;
  @Label() absenceDays?: string;
  @Label() schoolSignature?: string;
  @Label() parentSignature?: string;
}

export class GradeCardVisibilityDto implements Partial<GradeCardVisibility> {
  @Flag() logo?: boolean;
  @Flag() schoolInfo?: boolean;
  @Flag() slogan?: boolean;
  @Flag() studentNameLabel?: boolean;
  @Flag() studentNumber?: boolean;
  @Flag() classSectionLabel?: boolean;
  @Flag() academicYearLabel?: boolean;
  @Flag() exportDate?: boolean;
  @Flag() totalGrades?: boolean;
  @Flag() average?: boolean;
  @Flag() ranking?: boolean;
  @Flag() appreciation?: boolean;
  @Flag() result?: boolean;
  @Flag() notice?: boolean;
  @Flag() absenceDays?: boolean;
  @Flag() schoolSignature?: boolean;
  @Flag() parentSignature?: boolean;
  @Flag() signatureBoxes?: boolean;
}

export class GradeCardAppearanceDto implements Partial<GradeCardAppearance> {
  @Color() headerBackground?: string | null;
  @Color() headerText?: string | null;
  @Color() courseColumnBackground?: string | null;
  @Color() studentInfoBackground?: string | null;
  @Color() parentSubtotalBackground?: string | null;
  @Color() totalRowBackground?: string | null;
  @Color() alternateRowBackground?: string | null;
  @Color() textColor?: string | null;
  @Color() borderColor?: string | null;
  @Color() passedColor?: string | null;
  @Color() failedColor?: string | null;
  @Color() incompleteColor?: string | null;

  @ApiPropertyOptional({
    minimum: GRADE_CARD_FONT_SCALE.min,
    maximum: GRADE_CARD_FONT_SCALE.max,
    description: 'Card text size in percent of the standard size',
  })
  @IsOptional()
  @IsInt()
  @Min(GRADE_CARD_FONT_SCALE.min)
  @Max(GRADE_CARD_FONT_SCALE.max)
  fontScale?: number;

  @ApiPropertyOptional({
    minimum: GRADE_CARD_LOGO_SIZE.min,
    maximum: GRADE_CARD_LOGO_SIZE.max,
    description: 'Logo height in CSS pixels',
  })
  @IsOptional()
  @IsInt()
  @Min(GRADE_CARD_LOGO_SIZE.min)
  @Max(GRADE_CARD_LOGO_SIZE.max)
  logoSize?: number;

  @ApiPropertyOptional({ enum: GRADE_CARD_HEADER_ALIGNMENTS })
  @IsOptional()
  @IsIn(GRADE_CARD_HEADER_ALIGNMENTS)
  headerAlignment?: GradeCardHeaderAlignment;

  @ApiPropertyOptional({
    enum: GRADE_CARD_DIRECTIONS,
    default: 'form',
    description:
      'Card direction: form = use the Grade Form, rtl = Arabic, ltr = French/English',
  })
  @IsOptional()
  @IsIn(GRADE_CARD_DIRECTIONS)
  direction?: GradeCardDirection;

  @ApiPropertyOptional({
    enum: GRADE_CARD_ORIENTATIONS,
    default: 'form',
    description:
      'Individual card table: form = use the Grade Form, grade_on_top = courses as rows, course_on_top = courses as columns',
  })
  @IsOptional()
  @IsIn(GRADE_CARD_ORIENTATIONS)
  tableOrientation?: GradeCardOrientation;
}

/**
 * Full replacement of one year's settings. Omitted fields take their default
 * value; nothing is merged from other years.
 */
export class UpdateGradeCardSettingsDto {
  @SafeText(GRADE_CARD_TEXT_LIMITS.schoolName) leftSchoolName?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.schoolName) rightSchoolName?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.address) leftSchoolAddress?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.address) rightSchoolAddress?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.phones) leftSchoolPhones?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.phones) rightSchoolPhones?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.slogan) slogan?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.cardTitle) cardTitle?: string;
  @SafeText(GRADE_CARD_TEXT_LIMITS.footerText) footerText?: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'https URL returned by POST /dashboard/uploads, or a logo the school already uses',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(GRADE_CARD_TEXT_LIMITS.logoUrl)
  logoUrl?: string | null;

  @ApiPropertyOptional({ type: GradeCardLabelsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GradeCardLabelsDto)
  labels?: GradeCardLabelsDto;

  @ApiPropertyOptional({ type: GradeCardAppearanceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GradeCardAppearanceDto)
  appearance?: GradeCardAppearanceDto;

  @ApiPropertyOptional({ type: GradeCardVisibilityDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GradeCardVisibilityDto)
  visibility?: GradeCardVisibilityDto;
}

export class CopyGradeCardSettingsDto {
  @ApiProperty({ example: 11, description: 'Year to copy from (same school)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  sourceYearId!: number;

  @ApiProperty({ example: 12, description: 'Year to create or replace' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  targetYearId!: number;

  @ApiPropertyOptional({
    default: false,
    description:
      'Must be true to replace settings already saved for the target year',
  })
  @Flag()
  overwrite?: boolean;
}

export class GradeCardPresentationDto implements GradeCardPresentation {
  @ApiProperty() yearId!: number;
  @ApiProperty({ enum: ['saved', 'default'] }) source!: 'saved' | 'default';
  @ApiProperty() header!: GradeCardHeader;
  @ApiProperty({ type: GradeCardLabelsDto }) labels!: GradeCardLabels;
  @ApiProperty({ type: GradeCardAppearanceDto })
  appearance!: GradeCardAppearance;
  @ApiProperty({ type: GradeCardVisibilityDto })
  visibility!: GradeCardVisibility;
  @ApiProperty() footerText!: string;
}

export class GradeCardSettingsYearDto {
  @ApiProperty() id!: number;
  @ApiProperty() title!: string;
  @ApiProperty() isCurrent!: boolean;
  @ApiProperty({ description: 'Settings have been saved for this year' })
  hasSettings!: boolean;
}

export class GradeCardSettingsResponseDto {
  @ApiProperty({ type: GradeCardSettingsYearDto })
  year!: GradeCardSettingsYearDto;

  @ApiProperty({
    description: 'False when defaults are returned (nothing saved yet)',
  })
  saved!: boolean;

  @ApiPropertyOptional({ nullable: true })
  updatedAt!: string | null;

  @ApiProperty({ type: GradeCardPresentationDto })
  settings!: GradeCardPresentationDto;

  @ApiProperty({
    description: 'Current school profile, used to pre-fill a new configuration',
  })
  schoolProfile!: {
    name: string;
    logo: string | null;
    phone: string | null;
    address: string | null;
  };

  @ApiProperty({ type: [GradeCardSettingsYearDto] })
  years!: GradeCardSettingsYearDto[];
}
