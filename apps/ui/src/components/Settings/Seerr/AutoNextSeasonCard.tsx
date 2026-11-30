import { Trans, useLingui } from '@lingui/react/macro'
import {
  autoNextSeasonSettingsSchema,
  type AutoNextSeasonSettings,
  type AutoNextSeasonStatus,
} from '@maintainerr/contracts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { GetApiHandler, PatchApiHandler } from '../../../utils/ApiHandler'
import SaveButton from '../../Common/SaveButton'
import { Input } from '../../Forms/Input'
import ServiceCard, { ServiceCardFooter } from '../ServiceCard'
import { useSettingsFeedback } from '../useSettingsFeedback'

const settingsPath = '/settings/seerr/auto-next-season'
export const autoNextSeasonQueryKey = ['settings', 'seerr', 'auto-next-season']

export default function AutoNextSeasonCard() {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const { data, isError } = useQuery({
    queryKey: autoNextSeasonQueryKey,
    queryFn: ({ signal }) =>
      GetApiHandler<AutoNextSeasonStatus>(settingsPath, signal),
  })
  const { feedback, clear, showUpdated, showUpdateError } =
    useSettingsFeedback()
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<AutoNextSeasonSettings>({
    values: {
      enabled: data?.enabled ?? false,
      episodesRemaining: data?.episodesRemaining ?? 2,
    },
  })

  const onSubmit = async (values: AutoNextSeasonSettings) => {
    clear()
    const settings = autoNextSeasonSettingsSchema.safeParse(values)
    if (!settings.success) {
      setError('episodesRemaining', { type: 'validate' })
      return
    }

    try {
      const saved = await PatchApiHandler<AutoNextSeasonStatus>(
        settingsPath,
        settings.data,
      )
      queryClient.setQueryData(autoNextSeasonQueryKey, saved)
      reset({
        enabled: saved.enabled,
        episodesRemaining: saved.episodesRemaining,
      })
      showUpdated()
    } catch {
      showUpdateError()
    }
  }

  return (
    <ServiceCard title={t`Automatic next-season requests`}>
      <form
        className="flex flex-1 flex-col"
        noValidate
        onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      >
        <fieldset disabled={!data || isSubmitting} className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-zinc-200">
            <Input type="checkbox" role="switch" {...register('enabled')} />
            <Trans>Enable automatic requests</Trans>
          </label>
          <div className="space-y-1">
            <label
              htmlFor="auto-next-season-remaining"
              className="block text-sm text-zinc-200"
            >
              <Trans>Episodes remaining</Trans>
            </label>
            <Input
              id="auto-next-season-remaining"
              type="number"
              min={0}
              max={20}
              step={1}
              className="w-24"
              aria-describedby="auto-next-season-help"
              error={!!errors.episodesRemaining}
              {...register('episodesRemaining', { valueAsNumber: true })}
            />
            {errors.episodesRemaining && (
              <p role="alert" className="text-sm text-error-400">
                <Trans>Enter a whole number from 0 to 20.</Trans>
              </p>
            )}
          </div>
          <p id="auto-next-season-help" className="text-sm">
            <Trans>
              With 2 episodes remaining, starting episode 8 of a 10-episode
              season qualifies. Seerr records the request under the watching
              user?s linked account.
            </Trans>
          </p>
        </fieldset>
        {isError && (
          <p role="alert" className="mt-3 text-sm text-error-400">
            <Trans>Automatic request settings could not be loaded.</Trans>
          </p>
        )}
        {data && !data.connectionsConfigured && (
          <p role="status" className="mt-3 text-sm">
            <Trans>
              Set up Jellyfin as the active media server and connect Seerr to
              use automatic requests.
            </Trans>
          </p>
        )}
        <ServiceCardFooter status={feedback}>
          <SaveButton
            type="submit"
            disabled={!data || !isDirty || isSubmitting}
            isPending={isSubmitting}
          />
        </ServiceCardFooter>
      </form>
    </ServiceCard>
  )
}
