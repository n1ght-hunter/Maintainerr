import { z } from 'zod'

export const autoNextSeasonSettingsSchema = z.object({
  enabled: z.boolean(),
  episodesRemaining: z.number().int().min(0).max(20),
})

export type AutoNextSeasonSettings = z.infer<
  typeof autoNextSeasonSettingsSchema
>

export type AutoNextSeasonStatus = AutoNextSeasonSettings & {
  connectionsConfigured: boolean
}
