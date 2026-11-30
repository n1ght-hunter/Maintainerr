import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity()
export class AutoNextSeasonSettingsEntity {
  @PrimaryColumn({ type: 'integer' })
  id: number;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'integer' })
  episodesRemaining: number;
}
