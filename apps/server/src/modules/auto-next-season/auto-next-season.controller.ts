import {
  AutoNextSeasonSettings,
  autoNextSeasonSettingsSchema,
} from '@maintainerr/contracts';
import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import { AutoNextSeasonSettingsService } from './auto-next-season-settings.service';

@Controller('/api/settings/seerr/auto-next-season')
export class AutoNextSeasonController {
  constructor(private readonly settings: AutoNextSeasonSettingsService) {}

  @Get()
  getSettings() {
    return this.settings.getStatus();
  }

  @Patch()
  updateSettings(
    @Body(new ZodValidationPipe(autoNextSeasonSettingsSchema))
    settings: AutoNextSeasonSettings,
  ) {
    return this.settings.update(settings);
  }
}
