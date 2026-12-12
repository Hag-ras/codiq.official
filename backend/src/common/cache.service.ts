import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Small read-through cache. Uses Redis when REDIS_URL is set, otherwise an in-process Map
 * (fine for local dev, but not shared between API instances).
 * It fails open: if Redis is down, reads count as a miss and writes are skipped, so the API
 * keeps working from the database, only slower. Values are stored as JSON, so Dates come back as strings.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private log = new Logger('Cache');
  private redis: Redis | null = null;
  private mem = new Map<string, { v: string; exp: number }>();
  private loading = new Map<string, Promise<unknown>>();
  private lastErrorLog = 0;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL');
    if (!url) {
      this.log.log('REDIS_URL is empty: using an in-process memory cache (not shared between instances)');
      return;
    }
    this.redis = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 3000, keyPrefix: 'codiq:' });
    this.redis.on('error', (e) => this.fail('connection', e));
    this.redis.on('ready', () => this.log.log('Redis connected'));
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => null);
  }

  private fail(what: string, e: unknown) {
    if (Date.now() - this.lastErrorLog < 30_000) return;
    this.lastErrorLog = Date.now();
    this.log.warn(`Redis ${what} failed, serving from the database: ${(e as Error).message}`);
  }

  private async read(key: string): Promise<{ v: unknown } | undefined> {
    if (this.redis) {
      try {
        const raw = await this.redis.get(key);
        return raw === null ? undefined : { v: JSON.parse(raw) };
      } catch (e) {
        this.fail('read', e);
        return undefined;
      }
    }
    const hit = this.mem.get(key);
    if (!hit) return undefined;
    if (hit.exp < Date.now()) {
      this.mem.delete(key);
      return undefined;
    }
    return { v: JSON.parse(hit.v) };
  }

  async get<T>(key: string): Promise<T | undefined> {
    return (await this.read(key))?.v as T | undefined;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const raw = JSON.stringify(value);
    if (this.redis) {
      await this.redis.set(key, raw, 'EX', ttlSeconds).catch((e) => this.fail('write', e));
      return;
    }
    if (this.mem.size > 2000) for (const [k, e] of this.mem) if (e.exp < Date.now()) this.mem.delete(k);
    this.mem.set(key, { v: raw, exp: Date.now() + ttlSeconds * 1000 });
  }

  async del(...keys: string[]): Promise<void> {
    if (!keys.length) return;
    if (this.redis) {
      // keyPrefix is applied to commands, so pass the bare keys
      await this.redis.del(...keys).catch((e) => this.fail('delete', e));
      return;
    }
    keys.forEach((k) => this.mem.delete(k));
  }

  /** Deletes every key that starts with `prefix` (e.g. "pkg:"). */
  async delPrefix(prefix: string): Promise<void> {
    if (this.redis) {
      try {
        // SCAN's MATCH is not auto-prefixed by ioredis, so add the prefix ourselves and strip it again for DEL
        const base = this.redis.options.keyPrefix ?? '';
        let cursor = '0';
        do {
          const [next, found] = await this.redis.scan(cursor, 'MATCH', `${base}${prefix}*`, 'COUNT', 200);
          cursor = next;
          if (found.length) await this.redis.del(...found.map((k) => k.slice(base.length)));
        } while (cursor !== '0');
      } catch (e) {
        this.fail('delete', e);
      }
      return;
    }
    for (const k of this.mem.keys()) if (k.startsWith(prefix)) this.mem.delete(k);
  }

  /**
   * Returns the cached value, or runs `load`, caches the result and returns it.
   * Concurrent misses for the same key share one load. null/undefined results are not cached.
   */
  async wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
    const hit = await this.read(key);
    if (hit) return hit.v as T;
    const running = this.loading.get(key);
    if (running) return running as Promise<T>;
    const p = (async () => {
      const value = await load();
      if (value !== null && value !== undefined) await this.set(key, value, ttlSeconds);
      return value;
    })().finally(() => this.loading.delete(key));
    this.loading.set(key, p);
    return p;
  }
}
