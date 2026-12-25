import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalCache } from '@cache/localcache';
import {
  Baileys,
  CacheConf,
  ConfigService,
  Database,
  EvolutionBot,
  HttpServer,
  Log,
  Media,
  Sentry,
  Telemetry,
  Webhook,
} from '@config/env.config';

afterEach(() => {
  vi.unstubAllEnvs();
  LocalCache.localCache.flushAll();
});

describe('Universal PaaS & Low-Resource Config', () => {
  it('prioritizes standard PaaS PORT over SERVER_PORT and fixes DOCKER_ENV without SERVER_TYPE', () => {
    vi.stubEnv('DOCKER_ENV', 'true');
    vi.stubEnv('SERVER_TYPE', undefined);
    vi.stubEnv('SERVER_PORT', '8080');
    vi.stubEnv('PORT', '3000');

    const server = new ConfigService().get<HttpServer>('SERVER');
    expect(server.TYPE).toBe('http');
    expect(server.PORT).toBe(3000);
    expect(server.HOST).toBe('0.0.0.0');
  });

  it('applies conservative defaults when LOW_RESOURCE_MODE=true and allows explicit overrides', () => {
    vi.stubEnv('LOW_RESOURCE_MODE', 'true');
    vi.stubEnv('CACHE_REDIS_ENABLED', 'false');
    vi.stubEnv('CACHE_LOCAL_ENABLED', undefined);
    vi.stubEnv('TELEMETRY_ENABLED', undefined);
    vi.stubEnv('EVOLUTIONBOT_ENABLED', undefined);
    vi.stubEnv('LOG_LEVEL', undefined);
    vi.stubEnv('SERVER_BODY_LIMIT', undefined);
    vi.stubEnv('DATABASE_POOL_MAX', undefined);

    const cfg = new ConfigService();
    expect(cfg.get<boolean>('LOW_RESOURCE_MODE')).toBe(true);
    expect(cfg.get<HttpServer>('SERVER').BODY_LIMIT).toBe('16mb');
    expect(cfg.get<Database>('DATABASE').POOL.MAX).toBe(3);
    expect(cfg.get<CacheConf>('CACHE').LOCAL.ENABLED).toBe(true);
    expect(cfg.get<CacheConf>('CACHE').LOCAL.MAX_KEYS).toBe(2000);
    expect(cfg.get<Baileys>('BAILEYS').HIGH_QUALITY_LINK_PREVIEW).toBe(false);
    expect(cfg.get<Baileys>('BAILEYS').SYNC_HISTORY_ENABLED).toBe(false);
    expect(cfg.get<Baileys>('BAILEYS').SKIP_CONTACT_PROFILE_PIC_ON_UPSERT).toBe(true);
    expect(cfg.get<Media>('MEDIA').FFMPEG_CONCURRENCY).toBe(1);
    expect(cfg.get<Media>('MEDIA').SHARP_CACHE).toBe(false);
    expect(cfg.get<Media>('MEDIA').SHARP_CONCURRENCY).toBe(1);
    expect(cfg.get<Telemetry>('TELEMETRY').ENABLED).toBe(false);
    expect(cfg.get<EvolutionBot>('EVOLUTIONBOT').ENABLED).toBe(false);
    expect(cfg.get<Log>('LOG').LEVEL).toEqual(['ERROR', 'WARN', 'LOG']);
    expect(cfg.get<Webhook>('WEBHOOK').MAX_CONCURRENT).toBe(5);
    expect(cfg.get<Sentry>('SENTRY').TRACES_SAMPLE_RATE).toBe(0.1);

    // Explicit override takes precedence over LOW_RESOURCE_MODE
    vi.stubEnv('DATABASE_POOL_MAX', '8');
    vi.stubEnv('TELEMETRY_ENABLED', 'true');
    const overridden = new ConfigService();
    expect(overridden.get<Database>('DATABASE').POOL.MAX).toBe(8);
    expect(overridden.get<Telemetry>('TELEMETRY').ENABLED).toBe(true);
  });
});

describe('LocalCache hash TTL', () => {
  it('applies configured TTL to hSet entries so hashes do not leak indefinitely', async () => {
    vi.stubEnv('CACHE_LOCAL_TTL', '60');
    const cache = new LocalCache(new ConfigService(), 'hash-ttl-test');
    const before = Date.now();
    await cache.hSet('session-1', 'field-a', { ok: true });
    const expiresAt = LocalCache.localCache.getTtl(cache.buildKey('session-1'));
    expect(expiresAt).toBeGreaterThanOrEqual(before + 60_000);
    expect(await cache.hGet('session-1', 'field-a')).toEqual({ ok: true });
  });
});
