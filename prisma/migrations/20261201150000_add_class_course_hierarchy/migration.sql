ALTER TABLE "class_courses"
ADD COLUMN "parent_class_course_id" INTEGER;

ALTER TABLE "class_courses"
ADD CONSTRAINT "class_courses_parent_class_course_id_fkey"
FOREIGN KEY ("parent_class_course_id") REFERENCES "class_courses"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "class_courses_class_id_year_id_parent_class_course_id_idx"
ON "class_courses"("class_id", "year_id", "parent_class_course_id");
