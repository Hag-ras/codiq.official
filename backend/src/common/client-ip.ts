import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { IncomingHttpHeaders } from 'node:http';
import type { Request } from 'express';

const digest = (v: string) => createHash('sha256').update(v).digest();

/**
 * The visitor's real address, for rate limits. X-Forwarded-For is never read: a client can write whatever it likes in it.
 * 1. From the web app (Vercel): the address it saw, believed only with the shared PROXY_SECRET.
 * 2. Direct to the API on Render (mobile app, chat socket): CF-Connecting-IP, which Render's Cloudflare edge sets itself.
 * 3. Anywhere else (local): the address of the connection.
 */
export function clientIp(headers: IncomingHttpHeaders, socketAddress = ''): string {
  const one = (name: string) => { const v = headers[name]; return typeof v === 'string' ? v : ''; };
  const secret = process.env.PROXY_SECRET;
  if (secret && timingSafeEqual(digest(one('x-codiq-proxy-secret')), digest(secret))) {
    const ip = one('x-codiq-client-ip');
    if (isIP(ip)) return ip;
  }
  // Render sets RENDER=true. On a host without Cloudflare in front, anyone could send this header
  if (process.env.RENDER === 'true' && isIP(one('cf-connecting-ip'))) return one('cf-connecting-ip');
  return socketAddress;
}

/** The throttler's own guard, counting per real visitor instead of per proxy. */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const { headers, ip } = req as Request;
    // The parent still groups IPv6 addresses by subnet
    return super.getTracker({ ip: clientIp(headers, ip) });
  }
}
