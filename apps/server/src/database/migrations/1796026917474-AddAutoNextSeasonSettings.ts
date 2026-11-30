import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAutoNextSeasonSettings1796026917474 implements MigrationInterface {
  name = 'AddAutoNextSeasonSettings1796026917474';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "auto_next_season_settings_entity" (
                "id" integer PRIMARY KEY NOT NULL,
                "enabled" boolean NOT NULL,
                "episodesRemaining" integer NOT NULL
            )
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP TABLE "auto_next_season_settings_entity"
        `);
  }
}
