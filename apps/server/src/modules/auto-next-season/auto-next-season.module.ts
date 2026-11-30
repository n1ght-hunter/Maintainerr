import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MediaServerModule } from '../api/media-server/media-server.module';
import { SeerrApiModule } from '../api/seerr-api/seerr-api.module';
import { AutoNextSeasonSettingsEntity } from './auto-next-season-settings.entities';
import { AutoNextSeasonSettingsService } from './auto-next-season-settings.service';
import { AutoNextSeasonController } from './auto-next-season.controller';
import { JellyfinLiveWatcherService } from './jellyfin-live-watcher.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AutoNextSeasonSettingsEntity]),
    MediaServerModule,
    SeerrApiModule,
  ],
  controllers: [AutoNextSeasonController],
  providers: [AutoNextSeasonSettingsService, JellyfinLiveWatcherService],
})
export class AutoNextSeasonModule {}
