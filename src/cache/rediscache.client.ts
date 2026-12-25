import { CacheConf, CacheConfRedis, configService } from '@config/env.config';
import { Logger } from '@config/logger.config';
import { createClient, RedisClientType } from 'redis';

class Redis {
  private logger = new Logger('Redis');
  private client: RedisClientType = null;
  private conf: CacheConfRedis;
  private connected = false;

  constructor() {
    this.conf = configService.get<CacheConf>('CACHE')?.REDIS;
  }

  getConnection(): RedisClientType {
    if (this.client) {
      return this.client;
    }

    this.client = createClient({
      url: this.conf.URI,
    });

    this.client.on('connect', () => {
      this.logger.verbose('redis connecting');
    });

    this.client.on('ready', () => {
      this.logger.verbose('redis ready');
      this.connected = true;
    });

    this.client.on('error', (err) => {
      this.logger.error(`redis error: ${err?.message || err}`);
      this.connected = false;
    });

    this.client.on('end', () => {
      this.logger.verbose('redis connection ended');
      this.connected = false;
    });

    this.client.connect().catch((e) => {
      this.connected = false;
      this.logger.error('redis connect exception caught: ' + e);
    });

    return this.client;
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect().catch(() => {});
      } finally {
        this.client = null;
        this.connected = false;
      }
    }
  }
}

export const redisClient = new Redis();
