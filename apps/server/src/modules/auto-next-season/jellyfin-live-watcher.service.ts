import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { z } from 'zod';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { SettingsDataService } from '../settings/settings-data.service';
import {
  AUTO_NEXT_SEASON_SETTINGS_UPDATED,
  AutoNextSeasonSettingsService,
} from './auto-next-season-settings.service';

const SESSION_INTERVAL = 5_000;
const STALE_SOCKET = 45_000;
const RETRY_COOLDOWN = 30_000;
const CHECK_COOLDOWN = 5 * 60_000;
const TARGET_COOLDOWN = 60 * 60_000;

const sessionSchema = z.object({
  UserId: z.string().min(1),
  NowPlayingItem: z.object({
    Id: z.string().min(1),
    Type: z.literal('Episode'),
    SeriesId: z.string().min(1),
    ParentIndexNumber: z.number().int().positive(),
    IndexNumber: z.number().int().positive(),
  }),
  PlayState: z.object({ IsPaused: z.literal(false) }),
});

const messageSchema = z.object({
  MessageType: z.string(),
  Data: z.unknown(),
});

type PlaybackSession = z.infer<typeof sessionSchema>;

interface ConnectionSettings {
  jellyfinUrl: string;
  jellyfinKey: string;
  seerrUrl: string;
  seerrKey: string;
  episodesRemaining: number;
}

interface Connection {
  socket: WebSocket;
  settings: ConnectionSettings;
  lastSessionsAt: number;
}

@Injectable()
export class JellyfinLiveWatcherService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private connection?: Connection;
  private timer?: ReturnType<typeof setInterval>;
  private reconnectAt = 0;
  private reconnectDelay = SESSION_INTERVAL;
  private readonly episodeChecks = new Set<string>();
  private readonly targetChecks = new Set<string>();
  private readonly cooldowns = new Map<string, number>();

  constructor(
    private readonly settings: SettingsDataService,
    private readonly automation: AutoNextSeasonSettingsService,
    private readonly mediaServer: MediaServerFactory,
    private readonly seerr: SeerrApiService,
    private readonly logger: MaintainerrLogger,
  ) {
    this.logger.setContext(JellyfinLiveWatcherService.name);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.automation.initialize();
    this.timer = setInterval(() => this.reconcile(), SESSION_INTERVAL);
    this.reconcile();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.disconnect();
  }

  @OnEvent(AUTO_NEXT_SEASON_SETTINGS_UPDATED)
  onSettingsUpdated(): void {
    this.reconnectAt = 0;
    this.reconnectDelay = SESSION_INTERVAL;
    this.reconcile();
  }

  private reconcile(): void {
    if (!this.timer) return;

    const settings = this.getConnectionSettings();
    if (
      this.connection &&
      !this.matchesSettings(this.connection.settings, settings)
    ) {
      this.disconnect();
      this.cooldowns.clear();
      this.reconnectAt = 0;
      this.reconnectDelay = SESSION_INTERVAL;
    }

    const now = Date.now();
    if (
      this.connection &&
      now - this.connection.lastSessionsAt >= STALE_SOCKET
    ) {
      this.reconnect(this.connection);
    }
    if (!settings || this.connection || now < this.reconnectAt) return;

    try {
      const url = new URL(settings.jellyfinUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('Unsupported Jellyfin URL scheme');
      }
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      url.pathname = url.pathname.replace(/\/+$/, '') + '/socket';
      url.search = '';
      url.hash = '';
      url.searchParams.set('api_key', settings.jellyfinKey);
      url.searchParams.set(
        'deviceId',
        `maintainerr-next-season-${this.settings.clientId || 'default'}`,
      );

      const socket = new WebSocket(url);
      const connection = { socket, settings, lastSessionsAt: now };
      this.connection = connection;
      socket.addEventListener('open', () => {
        if (this.connection === connection) {
          socket.send(
            JSON.stringify({
              MessageType: 'SessionsStart',
              Data: `0,${SESSION_INTERVAL}`,
            }),
          );
        }
      });
      socket.addEventListener('message', (event) =>
        this.receive(connection, event.data),
      );
      socket.addEventListener('close', () => this.reconnect(connection));
      socket.addEventListener('error', () => this.reconnect(connection));
    } catch {
      this.deferReconnect();
    }
  }

  private getConnectionSettings(): ConnectionSettings | undefined {
    if (
      !this.automation.current.enabled ||
      !this.automation.connectionsConfigured()
    ) {
      return;
    }

    return {
      jellyfinUrl: this.settings.jellyfin_url,
      jellyfinKey: this.settings.jellyfin_api_key,
      seerrUrl: this.settings.seerr_url,
      seerrKey: this.settings.seerr_api_key,
      episodesRemaining: this.automation.current.episodesRemaining,
    };
  }

  private matchesSettings(
    previous: ConnectionSettings,
    current?: ConnectionSettings,
  ): boolean {
    return Boolean(
      current &&
      previous.jellyfinUrl === current.jellyfinUrl &&
      previous.jellyfinKey === current.jellyfinKey &&
      previous.seerrUrl === current.seerrUrl &&
      previous.seerrKey === current.seerrKey &&
      previous.episodesRemaining === current.episodesRemaining,
    );
  }

  private isCurrent(connection: Connection): boolean {
    return (
      this.connection === connection &&
      this.matchesSettings(connection.settings, this.getConnectionSettings())
    );
  }

  private disconnect(): void {
    const connection = this.connection;
    this.connection = undefined;
    connection?.socket.close();
  }

  private reconnect(connection: Connection): void {
    if (this.connection !== connection) return;
    this.disconnect();
    this.deferReconnect();
  }

  private deferReconnect(): void {
    this.logger.debug(
      'Jellyfin playback socket unavailable. Retrying connection.',
    );
    this.reconnectAt = Date.now() + this.reconnectDelay;
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60_000);
  }

  private receive(connection: Connection, raw: unknown): void {
    if (!this.isCurrent(connection) || typeof raw !== 'string') return;

    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const parsed = messageSchema.safeParse(message);
    if (!parsed.success) return;

    if (parsed.data.MessageType === 'ForceKeepAlive') {
      if (connection.socket.readyState === WebSocket.OPEN) {
        connection.socket.send(JSON.stringify({ MessageType: 'KeepAlive' }));
      }
      return;
    }
    if (
      parsed.data.MessageType !== 'Sessions' ||
      !Array.isArray(parsed.data.Data)
    )
      return;

    this.reconnectDelay = SESSION_INTERVAL;
    const now = Date.now();
    connection.lastSessionsAt = now;
    for (const [key, expires] of this.cooldowns) {
      if (expires <= now) this.cooldowns.delete(key);
    }

    for (const session of parsed.data.Data) {
      const playback = sessionSchema.safeParse(session);
      if (!playback.success) continue;
      const key = `episode:${playback.data.UserId}:${playback.data.NowPlayingItem.Id}`;
      if (this.episodeChecks.has(key) || this.cooldowns.has(key)) continue;

      this.episodeChecks.add(key);
      void this.checkEpisode(connection, playback.data)
        .then((cooldown) => {
          if (this.isCurrent(connection))
            this.cooldowns.set(key, Date.now() + cooldown);
        })
        .catch(() => {
          if (this.isCurrent(connection)) {
            this.cooldowns.set(key, Date.now() + RETRY_COOLDOWN);
            this.logger.warn(
              'Could not check Jellyfin playback for a next-season request.',
            );
          }
        })
        .finally(() => this.episodeChecks.delete(key));
    }
  }

  private async checkEpisode(
    connection: Connection,
    session: PlaybackSession,
  ): Promise<number> {
    const { SeriesId, ParentIndexNumber, IndexNumber } = session.NowPlayingItem;
    const mediaServer = await this.mediaServer.getService();
    const series = await mediaServer.getMetadata(SeriesId);
    const tmdbId = Number(series?.providerIds.tmdb?.[0]);
    if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) return CHECK_COOLDOWN;

    const targetSeason = ParentIndexNumber + 1;
    const targetKey = `target:${tmdbId}:${targetSeason}`;
    if (this.cooldowns.has(targetKey)) return CHECK_COOLDOWN;

    const currentSeason = await this.seerr.getSeason(
      tmdbId,
      String(ParentIndexNumber),
    );
    if (!currentSeason) return RETRY_COOLDOWN;
    if (!Array.isArray(currentSeason.episodes)) return RETRY_COOLDOWN;
    const episodes = new Set(
      currentSeason.episodes.map((episode) => episode.episodeNumber),
    );
    if (!episodes.has(IndexNumber)) return CHECK_COOLDOWN;
    const laterEpisodes = [...episodes].filter(
      (number) => number > IndexNumber,
    ).length;
    if (laterEpisodes > connection.settings.episodesRemaining)
      return CHECK_COOLDOWN;

    if (!this.isCurrent(connection) || this.targetChecks.has(targetKey))
      return RETRY_COOLDOWN;
    if (this.cooldowns.has(targetKey)) return CHECK_COOLDOWN;

    this.targetChecks.add(targetKey);
    try {
      const outcome = await this.seerr.requestNextSeason(
        tmdbId,
        targetSeason,
        session.UserId,
        () => this.isCurrent(connection),
      );
      if (this.isCurrent(connection)) {
        if (outcome === 'requested' || outcome === 'covered') {
          this.cooldowns.set(targetKey, Date.now() + TARGET_COOLDOWN);
        } else if (outcome === 'missing') {
          this.cooldowns.set(targetKey, Date.now() + CHECK_COOLDOWN);
        }
      }
      return outcome === 'retry' ? RETRY_COOLDOWN : CHECK_COOLDOWN;
    } finally {
      this.targetChecks.delete(targetKey);
    }
  }
}
