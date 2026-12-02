import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PrismaModule } from '../../database/prisma/prisma.module';
import { DashboardAttendancesController } from './dashboard-attendances.controller';
import { DashboardAttendancesService } from './dashboard-attendances.service';
import { DashboardAttendanceReasonsController } from './dashboard-attendance-reasons.controller';
import { DashboardAttendanceReasonsService } from './dashboard-attendance-reasons.service';
import { DashboardAgendasController } from './dashboard-agendas.controller';
import { DashboardAgendasService } from './dashboard-agendas.service';
import { DashboardAgendaSectionsController } from './dashboard-agenda-sections.controller';
import { DashboardAgendaSectionsService } from './dashboard-agenda-sections.service';
import { DashboardSessionsController } from './dashboard-sessions.controller';
import { DashboardSessionsService } from './dashboard-sessions.service';
import { DashboardLookupsController } from './dashboard-lookups.controller';
import { DashboardLookupsService } from './dashboard-lookups.service';
import { DashboardChildrenController } from './dashboard-children.controller';
import { DashboardChildrenService } from './dashboard-children.service';
import { DashboardStudentsController } from './dashboard-students.controller';
import { DashboardStudentsService } from './dashboard-students.service';
import { DashboardTeachersController } from './dashboard-teachers.controller';
import { DashboardTeachersService } from './dashboard-teachers.service';
import { DashboardDirectorsController } from './dashboard-directors.controller';
import { DashboardDirectorsService } from './dashboard-directors.service';
import { DashboardClassesController } from './dashboard-classes.controller';
import { DashboardClassesService } from './dashboard-classes.service';
import { DashboardCoursesController } from './dashboard-courses.controller';
import { DashboardCoursesService } from './dashboard-courses.service';
import { DashboardSectionsController } from './dashboard-sections.controller';
import { DashboardSectionsService } from './dashboard-sections.service';
import { DashboardTeachesController } from './dashboard-teaches.controller';
import { DashboardTeachesService } from './dashboard-teaches.service';
import { DashboardTeacherSupervisorsController } from './dashboard-teacher-supervisors.controller';
import { DashboardTeacherSupervisorsService } from './dashboard-teacher-supervisors.service';
import { DashboardAnnouncementsController } from './dashboard-announcements.controller';
import { DashboardAnnouncementsService } from './dashboard-announcements.service';
import { DashboardWeeklySchedulesController } from './dashboard-weekly-schedules.controller';
import { DashboardWeeklySchedulesService } from './dashboard-weekly-schedules.service';
import { DashboardExamSchedulesController } from './dashboard-exam-schedules.controller';
import { DashboardExamSchedulesService } from './dashboard-exam-schedules.service';
import { DashboardRegistrationsController } from './dashboard-registrations.controller';
import { DashboardRegistrationsService } from './dashboard-registrations.service';
import { DashboardGradesController } from './dashboard-grades.controller';
import { DashboardGradesService } from './dashboard-grades.service';
import { DashboardGradeCardSettingsController } from './dashboard-grade-card-settings.controller';
import { DashboardGradeCardSettingsService } from './dashboard-grade-card-settings.service';
import { DashboardGradeFormsController } from './dashboard-grade-forms.controller';
import { DashboardGradeFormsService } from './dashboard-grade-forms.service';
import { DashboardParentsController } from './dashboard-parents.controller';
import { DashboardParentsService } from './dashboard-parents.service';
import { DashboardScheduleGeneratorController } from './dashboard-schedule-generator.controller';
import { DashboardScheduleGeneratorService } from './dashboard-schedule-generator.service';
import { DashboardFcmController } from './dashboard-fcm.controller';
import { DashboardFcmService } from './dashboard-fcm.service';
import { DashboardNoticesController } from './dashboard-notices.controller';
import { DashboardNoticesService } from './dashboard-notices.service';
import { DashboardNoticeTypesController } from './dashboard-notice-types.controller';
import { DashboardNoticeTypesService } from './dashboard-notice-types.service';
import { DashboardActivitiesController } from './dashboard-activities.controller';
import { DashboardActivitiesService } from './dashboard-activities.service';
import { DashboardAlbumsController } from './dashboard-albums.controller';
import { DashboardAlbumsService } from './dashboard-albums.service';
import { DashboardUploadsController } from './dashboard-uploads.controller';
import { DashboardSchoolSettingsController } from './dashboard-school-settings.controller';
import { DashboardSchoolSettingsService } from './dashboard-school-settings.service';
import { DashboardOverviewController } from './dashboard-overview.controller';
import { DashboardOverviewService } from './dashboard-overview.service';
import { DashboardTeacherTasksController } from './dashboard-teacher-tasks.controller';
import { DashboardTeacherTasksService } from './dashboard-teacher-tasks.service';
import { AccountCodeService } from './account-code.service';
import { DashboardAccountingController } from './dashboard-accounting.controller';
import { DashboardAccountingService } from './dashboard-accounting.service';
import { DashboardAccountingConfigService } from './dashboard-accounting-config.service';
import { MediaUploadService } from '../../upload/media-upload.service';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [
    DashboardOverviewController,
    DashboardParentsController,
    DashboardChildrenController,
    DashboardStudentsController,
    DashboardTeachersController,
    DashboardDirectorsController,
    DashboardClassesController,
    DashboardCoursesController,
    DashboardSectionsController,
    DashboardTeachesController,
    DashboardTeacherSupervisorsController,
    DashboardAnnouncementsController,
    DashboardWeeklySchedulesController,
    DashboardExamSchedulesController,
    DashboardRegistrationsController,
    DashboardGradesController,
    DashboardGradeCardSettingsController,
    DashboardGradeFormsController,
    DashboardAttendancesController,
    DashboardAttendanceReasonsController,
    DashboardAgendasController,
    DashboardAgendaSectionsController,
    DashboardSessionsController,
    DashboardLookupsController,
    DashboardScheduleGeneratorController,
    DashboardFcmController,
    DashboardNoticesController,
    DashboardNoticeTypesController,
    DashboardActivitiesController,
    DashboardAlbumsController,
    DashboardUploadsController,
    DashboardSchoolSettingsController,
    DashboardTeacherTasksController,
    DashboardAccountingController,
  ],
  providers: [
    DashboardParentsService,
    DashboardChildrenService,
    DashboardStudentsService,
    DashboardTeachersService,
    DashboardDirectorsService,
    DashboardClassesService,
    DashboardCoursesService,
    DashboardSectionsService,
    DashboardTeachesService,
    DashboardTeacherSupervisorsService,
    DashboardAnnouncementsService,
    DashboardWeeklySchedulesService,
    DashboardExamSchedulesService,
    DashboardRegistrationsService,
    DashboardGradesService,
    DashboardGradeCardSettingsService,
    DashboardGradeFormsService,
    DashboardAttendancesService,
    DashboardAttendanceReasonsService,
    DashboardAgendasService,
    DashboardAgendaSectionsService,
    DashboardSessionsService,
    DashboardLookupsService,
    DashboardScheduleGeneratorService,
    DashboardFcmService,
    DashboardNoticesService,
    DashboardNoticeTypesService,
    DashboardActivitiesService,
    DashboardAlbumsService,
    DashboardSchoolSettingsService,
    DashboardOverviewService,
    DashboardTeacherTasksService,
    AccountCodeService,
    DashboardAccountingService,
    DashboardAccountingConfigService,
    MediaUploadService,
  ],
  exports: [DashboardGradesService],
})
export class DashboardModule {}
