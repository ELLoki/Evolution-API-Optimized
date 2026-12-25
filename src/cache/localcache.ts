import { ICache } from '@api/abstract/abstract.cache';
import { CacheConf, CacheConfLocal, ConfigService, configService as defaultConfigService } from '@config/env.config';
import { Logger } from '@config/logger.config';
import { BufferJSON } from 'baileys';
import NodeCache from 'node-cache';

const defaultMaxKeys = defaultConfigService.get<CacheConf>('CACHE')?.LOCAL?.MAX_KEYS || 5000;

export class LocalCache implements ICache {
  private readonly logger = new Logger('LocalCache');
  private conf: CacheConfLocal;
  // useClones: false avoids deep-cloning large objects on every get/set; maxKeys prevents unbounded OOM
  static localCache = new NodeCache({
    useClones: false,
    checkperiod: 120,
    maxKeys: defaultMaxKeys,
  });

  constructor(
    private readonly configService: ConfigService,
    private readonly module: string,
  ) {
    this.conf = this.configService.get<CacheConf>('CACHE')?.LOCAL;
  }

  private safeSet(fullKey: string, value: any, ttl?: number) {
    try {
      return LocalCache.localCache.set(fullKey, value, ttl ?? this.conf?.TTL ?? 0);
    } catch (error) {
      // If maxKeys ceiling is reached, evict the oldest key and retry once
      if ((error as any)?.errorcode === 'ECACHEFULL') {
        const keys = LocalCache.localCache.keys();
        if (keys.length > 0) {
          LocalCache.localCache.del(keys[0]);
          return LocalCache.localCache.set(fullKey, value, ttl ?? this.conf?.TTL ?? 0);
        }
      }
      this.logger.warn(`LocalCache set failed: ${(error as Error)?.message}`);
      return false;
    }
  }

  async get(key: string): Promise<any> {
    return LocalCache.localCache.get(this.buildKey(key));
  }

  async set(key: string, value: any, ttl?: number) {
    return this.safeSet(this.buildKey(key), value, ttl ?? this.conf?.TTL);
  }

  async has(key: string) {
    return LocalCache.localCache.has(this.buildKey(key));
  }

  async delete(key: string) {
    return LocalCache.localCache.del(this.buildKey(key));
  }

  async deleteAll(appendCriteria?: string) {
    const keys = await this.keys(appendCriteria);
    if (!keys?.length) {
      return 0;
    }

    return LocalCache.localCache.del(keys);
  }

  async keys(appendCriteria?: string) {
    const filter = `${this.buildKey('')}${appendCriteria ? `${appendCriteria}:` : ''}`;

    return LocalCache.localCache.keys().filter((key) => key.substring(0, filter.length) === filter);
  }

  buildKey(key: string) {
    return `${this.module}:${key}`;
  }

  async hGet(key: string, field: string) {
    try {
      const data = LocalCache.localCache.get(this.buildKey(key)) as Record<string, any> | undefined;

      if (data && field in data) {
        const stored = data[field];
        return typeof stored === 'string' ? JSON.parse(stored, BufferJSON.reviver) : stored;
      }

      return null;
    } catch (error) {
      this.logger.error(error);
      return null;
    }
  }

  async hSet(key: string, field: string, value: any) {
    try {
      const json = JSON.stringify(value, BufferJSON.replacer);
      const fullKey = this.buildKey(key);

      let hash = LocalCache.localCache.get(fullKey) as Record<string, any> | undefined;

      if (!hash) {
        hash = {};
      }

      hash[field] = json;
      this.safeSet(fullKey, hash, this.conf?.TTL);
    } catch (error) {
      this.logger.error(error);
    }
  }

  async hFields(key: string, prefix: string) {
    const data = LocalCache.localCache.get(this.buildKey(key)) as object;

    return data ? Object.keys(data).filter((field) => field.startsWith(prefix)) : [];
  }

  async hDelete(key: string, field: string) {
    try {
      const fullKey = this.buildKey(key);
      const data = LocalCache.localCache.get(fullKey) as Record<string, any> | undefined;

      if (data && field in data) {
        delete data[field];
        this.safeSet(fullKey, data, this.conf?.TTL);
        return 1;
      }

      return 0;
    } catch (error) {
      this.logger.error(error);
      return 0;
    }
  }
}
