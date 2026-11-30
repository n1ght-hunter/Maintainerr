import {
  AutoNextSeasonSettings,
  AutoNextSeasonStatus,
  MediaServerType,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SettingsDataService } from '../settings/settings-data.service';
import { AutoNextSeasonSettingsEntity } from './auto-next-season-settings.entities';

export const AUTO_NEXT_SEASON_SETTINGS_UPDATED =
  'auto-next-season.settings-updated';

const SETTINGS_ID = 1;

@Injectable()
export class AutoNextSeasonSettingsService {
  current: AutoNextSeasonSettings = { enabled: false, episodesRemaining: 2 };

  constructor(
    @InjectRepository(AutoNextSeasonSettingsEntity)
    private readonly repository: Repository<AutoNextSeasonSettingsEntity>,
    private readonly settings: SettingsDataService,
    private readonly events: EventEmitter2,
  ) {}

  async initialize(): Promise<void> {
    const saved = await this.repository.findOneBy({ id: SETTINGS_ID });
    if (saved) {
      this.current = {
        enabled: saved.enabled,
        episodesRemaining: saved.episodesRemaining,
      };
    }
  }

  getStatus(): AutoNextSeasonStatus {
    return {
      ...this.current,
      connectionsConfigured: this.connectionsConfigured(),
    };
  }

  connectionsConfigured(): boolean {
    return (
      this.settings.getMediaServerType() === MediaServerType.JELLYFIN &&
      Boolean(this.settings.jellyfin_url && this.settings.jellyfin_api_key) &&
      this.settings.seerrConfigured()
    );
  }

  async update(
    settings: AutoNextSeasonSettings,
  ): Promise<AutoNextSeasonStatus> {
    await this.repository.upsert({ id: SETTINGS_ID, ...settings }, ['id']);
    this.current = settings;
    this.events.emit(AUTO_NEXT_SEASON_SETTINGS_UPDATED);
    return this.getStatus();
  }
}
