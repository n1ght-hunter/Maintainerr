import { JellyfinLiveWatcherService } from './jellyfin-live-watcher.service';

class TestSocket extends EventTarget {
  static readonly OPEN = 1;
  static instances: TestSocket[] = [];
  readonly readyState = TestSocket.OPEN;
  readonly send = jest.fn();
  readonly close = jest.fn();

  constructor() {
    super();
    TestSocket.instances.push(this);
  }

  emit(type: string, data?: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
}

function playback(episode: number, user = 'viewer', season = 1) {
  return {
    UserId: user,
    NowPlayingItem: {
      Id: `episode-${episode}`,
      SeriesId: 'series',
      Type: 'Episode',
      IndexNumber: episode,
      ParentIndexNumber: season,
    },
    PlayState: { IsPaused: false, PositionTicks: 0 },
  };
}

const settings = {
  jellyfin_url: 'https://jellyfin.example.test/library',
  jellyfin_api_key: 'jellyfin',
  seerr_url: 'https://seerr.example.test',
  seerr_api_key: 'seerr',
};

const logger = { setContext: jest.fn(), debug: jest.fn(), warn: jest.fn() };

function sessions(socket: TestSocket, ...data: unknown[]) {
  socket.emit(
    'message',
    JSON.stringify({ MessageType: 'Sessions', Data: data }),
  );
}

describe('JellyfinLiveWatcherService', () => {
  let watcher: JellyfinLiveWatcherService;
  let automation: { current: { enabled: boolean; episodesRemaining: number } };
  let requestNextSeason: jest.Mock;
  let getSeason: jest.Mock;

  beforeEach(async () => {
    jest.useFakeTimers();
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: TestSocket,
    });
    TestSocket.instances = [];
    automation = { current: { enabled: true, episodesRemaining: 2 } };
    requestNextSeason = jest.fn().mockResolvedValue('requested');
    getSeason = jest.fn().mockResolvedValue({
      episodes: Array.from({ length: 10 }, (_, index) => ({
        episodeNumber: index + 1,
      })),
    });
    watcher = new JellyfinLiveWatcherService(
      settings as never,
      {
        ...automation,
        initialize: jest.fn(),
        connectionsConfigured: () => true,
      } as never,
      {
        getService: async () => ({
          getMetadata: async () => ({ providerIds: { tmdb: ['42'] } }),
        }),
      } as never,
      { requestNextSeason, getSeason } as never,
      logger as never,
    );
    await watcher.onApplicationBootstrap();
  });

  afterEach(() => {
    watcher.onModuleDestroy();
    Object.defineProperty(globalThis, 'WebSocket', originalSocket);
    jest.useRealTimers();
  });

  const originalSocket = Object.getOwnPropertyDescriptor(
    globalThis,
    'WebSocket',
  );

  it('requests on episode 8 at zero progress and skips episode 7 and specials', async () => {
    const [socket] = TestSocket.instances;
    sessions(socket, playback(7), playback(1, 'viewer', 0));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).not.toHaveBeenCalled();

    sessions(socket, playback(8));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).toHaveBeenCalledWith(
      42,
      2,
      'viewer',
      expect.any(Function),
    );
  });

  it('uses the actual later episodes when episode numbering has gaps', async () => {
    getSeason.mockResolvedValue({
      episodes: [1, 3, 6, 10].map((episodeNumber) => ({ episodeNumber })),
    });
    sessions(TestSocket.instances[0], playback(3));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).toHaveBeenCalledTimes(1);
  });

  it('lets another viewer request after a viewer-specific denial', async () => {
    requestNextSeason.mockResolvedValueOnce('viewer-ineligible');
    const [socket] = TestSocket.instances;

    sessions(socket, playback(8, 'first'), playback(8, 'second'));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30_000);
    sessions(socket, playback(8, 'first'), playback(8, 'second'));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason.mock.calls.map((call) => call[2])).toEqual([
      'first',
      'second',
    ]);

    sessions(socket, playback(9, 'third'));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).toHaveBeenCalledTimes(2);
  });

  it('updates the threshold and disables the active connection immediately', async () => {
    const [first] = TestSocket.instances;
    automation.current.episodesRemaining = 0;
    watcher.onSettingsUpdated();
    expect(first.close).toHaveBeenCalledTimes(1);

    const second = TestSocket.instances[1];
    sessions(second, playback(9));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).not.toHaveBeenCalled();

    sessions(second, playback(10));
    await jest.advanceTimersByTimeAsync(0);
    expect(requestNextSeason).toHaveBeenCalledTimes(1);

    automation.current.enabled = false;
    watcher.onSettingsUpdated();
    expect(second.close).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(TestSocket.instances).toHaveLength(2);
  });

  it('resubscribes on reconnect and responds to Jellyfin keepalive', async () => {
    const [first] = TestSocket.instances;
    first.emit('open');
    first.emit(
      'message',
      JSON.stringify({ MessageType: 'ForceKeepAlive', Data: 60 }),
    );
    expect(
      first.send.mock.calls.map(([message]) => JSON.parse(message)),
    ).toEqual([
      { MessageType: 'SessionsStart', Data: '0,5000' },
      { MessageType: 'KeepAlive' },
    ]);

    first.emit('close');
    await jest.advanceTimersByTimeAsync(5_000);
    const second = TestSocket.instances[1];
    second.emit('open');
    expect(second.send).toHaveBeenCalledWith(
      JSON.stringify({ MessageType: 'SessionsStart', Data: '0,5000' }),
    );
  });
});
