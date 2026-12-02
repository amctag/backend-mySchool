-- CreateTable
CREATE TABLE "grade_card_settings" (
    "id" SERIAL NOT NULL,
    "school_id" INTEGER NOT NULL,
    "year_id" INTEGER NOT NULL,
    "left_school_name" VARCHAR(255) NOT NULL DEFAULT '',
    "right_school_name" VARCHAR(255) NOT NULL DEFAULT '',
    "left_school_address" VARCHAR(500) NOT NULL DEFAULT '',
    "right_school_address" VARCHAR(500) NOT NULL DEFAULT '',
    "left_school_phones" VARCHAR(255) NOT NULL DEFAULT '',
    "right_school_phones" VARCHAR(255) NOT NULL DEFAULT '',
    "logo_url" VARCHAR(500),
    "slogan" VARCHAR(500) NOT NULL DEFAULT '',
    "card_title" VARCHAR(255) NOT NULL DEFAULT '',
    "footer_text" VARCHAR(1000) NOT NULL DEFAULT '',
    "labels" JSONB NOT NULL DEFAULT '{}',
    "appearance" JSONB NOT NULL DEFAULT '{}',
    "visibility" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "grade_card_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "grade_card_settings_year_id_idx" ON "grade_card_settings"("year_id");

-- CreateIndex
CREATE UNIQUE INDEX "grade_card_settings_school_id_year_id_key" ON "grade_card_settings"("school_id", "year_id");

-- AddForeignKey
ALTER TABLE "grade_card_settings" ADD CONSTRAINT "grade_card_settings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "school"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grade_card_settings" ADD CONSTRAINT "grade_card_settings_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "years"("id") ON DELETE CASCADE ON UPDATE CASCADE;
