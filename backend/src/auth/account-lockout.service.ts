import { Injectable } from '@nestjs/common';

type Rec = { fails: number; firstAt: number; lockedUntil: number };

/** Locks an account for 15 minutes after 10 wrong passwords within an hour, whatever IP they come from. Kept in memory (one instance, resets on deploy). */
@Injectable()
export class AccountLockoutService {
  private readonly rec = new Map<string, Rec>();
  private readonly MAX_FAILS = 10;
  private readonly WINDOW_MS = 60 * 60_000;
  private readonly LOCK_MS = 15 * 60_000;

  locked(key: string): boolean {
    const r = this.rec.get(key);
    return !!r && r.lockedUntil > Date.now();
  }

  fail(key: string): void {
    const now = Date.now();
    if (this.rec.size > 5000) for (const [k, v] of this.rec) if (v.lockedUntil < now && now - v.firstAt > this.WINDOW_MS) this.rec.delete(k);
    let r = this.rec.get(key);
    if (!r || (now - r.firstAt > this.WINDOW_MS && r.lockedUntil < now)) r = { fails: 0, firstAt: now, lockedUntil: 0 };
    r.fails += 1;
    if (r.fails >= this.MAX_FAILS) {
      r.lockedUntil = now + this.LOCK_MS;
      r.fails = 0;
      r.firstAt = now;
    }
    this.rec.set(key, r);
  }

  clear(key: string): void {
    this.rec.delete(key);
  }
}
