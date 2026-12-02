import { Body, Controller, Get, Post, Put, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthenticatedSchool } from '../../auth/interfaces/jwt-payload.interface';
import { Roles } from '../../common/decorators/roles.decorator';
import { DashboardGradeCardSettingsService } from './dashboard-grade-card-settings.service';
import {
  CopyGradeCardSettingsDto,
  GradeCardSettingsResponseDto,
  GradeCardSettingsYearQueryDto,
  UpdateGradeCardSettingsDto,
} from './dto/dashboard-grade-card-settings.dto';

/**
 * School Admin only. The school always comes from the authenticated token;
 * every year id is checked against that school.
 */
@ApiTags('Dashboard Grade Card Settings v1')
@ApiBearerAuth()
@Roles('school')
@ApiUnauthorizedResponse({ description: 'Missing or invalid school session' })
@ApiForbiddenResponse({ description: 'Not a school admin' })
@Controller({ path: 'dashboard/grade-card-settings', version: '1' })
export class DashboardGradeCardSettingsController {
  constructor(private readonly service: DashboardGradeCardSettingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Get grade card settings for one academic year',
    description:
      'Returns saved settings, or defaults built from the school profile when none are saved (nothing is written).',
  })
  @ApiOkResponse({ type: GradeCardSettingsResponseDto })
  @ApiNotFoundResponse({
    description: 'Academic year not found in this school',
  })
  getSettings(
    @Req() request: Request & { user: AuthenticatedSchool },
    @Query() query: GradeCardSettingsYearQueryDto,
  ): Promise<GradeCardSettingsResponseDto> {
    return this.service.getSettings(request.user, query.yearId);
  }

  @Put()
  @ApiOperation({
    summary: 'Save grade card settings for one academic year',
    description:
      'Creates or replaces the settings of this year only. Other years are never changed.',
  })
  @ApiOkResponse({ type: GradeCardSettingsResponseDto })
  @ApiBadRequestResponse({
    description: 'Invalid text, colour, number or logo',
  })
  @ApiNotFoundResponse({
    description: 'Academic year not found in this school',
  })
  updateSettings(
    @Req() request: Request & { user: AuthenticatedSchool },
    @Query() query: GradeCardSettingsYearQueryDto,
    @Body() dto: UpdateGradeCardSettingsDto,
  ): Promise<GradeCardSettingsResponseDto> {
    return this.service.updateSettings(request.user, query.yearId, dto);
  }

  @Post('copy')
  @ApiOperation({
    summary: 'Copy settings from another academic year of this school',
    description:
      'The source year is only read. Existing target settings require overwrite=true.',
  })
  @ApiOkResponse({ type: GradeCardSettingsResponseDto })
  @ApiNotFoundResponse({
    description:
      'Year not found in this school, or nothing saved for the source year',
  })
  @ApiConflictResponse({
    description:
      'Target year already has settings (code GRADE_CARD_SETTINGS_EXIST)',
  })
  copySettings(
    @Req() request: Request & { user: AuthenticatedSchool },
    @Body() dto: CopyGradeCardSettingsDto,
  ): Promise<GradeCardSettingsResponseDto> {
    return this.service.copySettings(request.user, dto);
  }
}
