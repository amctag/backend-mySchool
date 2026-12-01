-- MySchool — READ-ONLY migration readiness check for the ClassCourse hierarchy
-- migration (20261201150000_add_class_course_hierarchy).
--
-- Safe to run against production by an operator: it opens a READ ONLY
-- transaction (any write fails) and always ends with ROLLBACK. It only reads
-- _prisma_migrations and the PostgreSQL catalogs. No secrets are printed.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/check-migration-readiness.sql
--
-- Expected result before deploying the hierarchy feature:
--   1. Both agenda migrations: finished_at NOT NULL, rolled_back_at NULL.
--   2. No rows (no failed/unfinished migrations).
--   3. Grade visibility migration finished, column present.
--   4. The hierarchy migration NOT yet recorded, and column/FK/index absent
--      (or ALL present if it was already applied: then it must be recorded).

BEGIN TRANSACTION READ ONLY;

\echo '== 1. Historical agenda migrations =='
SELECT migration_name,
       started_at,
       finished_at,
       rolled_back_at,
       applied_steps_count,
       CASE
         WHEN finished_at IS NOT NULL AND rolled_back_at IS NULL THEN 'APPLIED'
         WHEN rolled_back_at IS NOT NULL THEN 'ROLLED BACK'
         ELSE 'NOT FINISHED (FAILED?)'
       END AS state
FROM _prisma_migrations
WHERE migration_name IN (
  '20260812120000_agendas',
  '20260812130000_agenda_date_and_timestamps'
)
ORDER BY migration_name, started_at;

\echo '== 1b. agendas.date / agendas.agenda_date columns (expect only agenda_date) =='
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'agendas'
  AND column_name IN ('date', 'agenda_date');

\echo '== 2. Failed or unfinished migrations (expect no rows) =='
SELECT migration_name, started_at, finished_at, rolled_back_at,
       left(coalesce(logs, ''), 300) AS log_excerpt
FROM _prisma_migrations
WHERE finished_at IS NULL
   OR (rolled_back_at IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM _prisma_migrations ok
         WHERE ok.migration_name = _prisma_migrations.migration_name
           AND ok.finished_at IS NOT NULL
           AND ok.rolled_back_at IS NULL))
ORDER BY started_at;

\echo '== 3. Grade visibility migration and column =='
SELECT migration_name, finished_at, rolled_back_at
FROM _prisma_migrations
WHERE migration_name = '20261127120000_add_grade_visibility_setting';

SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'school'
  AND column_name = 'grades_visible_to_parents_and_students';

\echo '== 4. Hierarchy migration record (expect no row before deployment) =='
SELECT migration_name, finished_at, rolled_back_at
FROM _prisma_migrations
WHERE migration_name = '20261201150000_add_class_course_hierarchy';

\echo '== 4a. class_courses.parent_class_course_id column =='
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'class_courses'
  AND column_name = 'parent_class_course_id';

\echo '== 4b. Foreign key class_courses_parent_class_course_id_fkey =='
SELECT con.conname,
       pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class rel ON rel.oid = con.conrelid
JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
WHERE nsp.nspname = 'public'
  AND rel.relname = 'class_courses'
  AND con.conname = 'class_courses_parent_class_course_id_fkey';

\echo '== 4c. Index class_courses_class_id_year_id_parent_class_course_id_idx =='
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'class_courses'
  AND indexname = 'class_courses_class_id_year_id_parent_class_course_id_idx';

\echo '== 5. Summary =='
SELECT
  (SELECT count(*) FROM _prisma_migrations
    WHERE migration_name IN ('20260812120000_agendas',
                             '20260812130000_agenda_date_and_timestamps')
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL) AS agenda_migrations_applied,   -- expect 2
  (SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL) AS unfinished_migrations, -- expect 0
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'school'
             AND column_name = 'grades_visible_to_parents_and_students') AS visibility_column,  -- expect true
  EXISTS (SELECT 1 FROM _prisma_migrations
           WHERE migration_name = '20261201150000_add_class_course_hierarchy') AS hierarchy_recorded,
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'class_courses'
             AND column_name = 'parent_class_course_id') AS hierarchy_column,
  EXISTS (SELECT 1 FROM pg_constraint
           WHERE conname = 'class_courses_parent_class_course_id_fkey') AS hierarchy_fk,
  EXISTS (SELECT 1 FROM pg_indexes
           WHERE schemaname = 'public'
             AND indexname = 'class_courses_class_id_year_id_parent_class_course_id_idx') AS hierarchy_index;

ROLLBACK;
