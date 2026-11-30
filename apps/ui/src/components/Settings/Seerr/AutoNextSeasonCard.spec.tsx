import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../../test-utils/render'
import AutoNextSeasonCard from './AutoNextSeasonCard'

const api = vi.hoisted(() => ({
  GetApiHandler: vi.fn(),
  PatchApiHandler: vi.fn(),
}))
vi.mock('../../../utils/ApiHandler', () => api)

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('Automatic next-season settings', () => {
  it('starts off at two episodes and saves edits through the automation endpoint', async () => {
    api.GetApiHandler.mockResolvedValue({
      enabled: false,
      episodesRemaining: 2,
      connectionsConfigured: true,
    })
    api.PatchApiHandler.mockResolvedValue({
      enabled: true,
      episodesRemaining: 0,
      connectionsConfigured: true,
    })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AutoNextSeasonCard />
      </QueryClientProvider>,
    )

    const toggle = screen.getByRole<HTMLInputElement>('switch', {
      name: 'Enable automatic requests',
    })
    const threshold = screen.getByRole<HTMLInputElement>('spinbutton', {
      name: 'Episodes remaining',
    })
    await waitFor(() => expect(toggle.matches(':disabled')).toBe(false))
    expect(toggle.checked).toBe(false)
    expect(threshold.value).toBe('2')

    fireEvent.click(toggle)
    fireEvent.change(threshold, { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }))

    await waitFor(() =>
      expect(api.PatchApiHandler).toHaveBeenCalledWith(
        '/settings/seerr/auto-next-season',
        { enabled: true, episodesRemaining: 0 },
      ),
    )
    expect(await screen.findByText('Settings updated')).toBeTruthy()
  })
})
