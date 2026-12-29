import { NextResponse, type NextRequest } from 'next/server';
import { jwtVerify } from 'jose';
import { setProxyHeaders } from '@/lib/proxy-headers';

type Role = 'STUDENT' | 'PARENT' | 'INSTRUCTOR' | 'ASSISTANT' | 'ADMIN';
const ALL: Role[] = ['STUDENT', 'PARENT', 'INSTRUCTOR', 'ASSISTANT', 'ADMIN'];

// Most specific prefix first. The API enforces the same rules; this is for UX.
const RULES: [string, Role[]][] = [
  ['/dashboard/admin', ['ADMIN']],
  ['/dashboard/teach', ['INSTRUCTOR', 'ADMIN']],
  ['/dashboard/grading', ['INSTRUCTOR', 'ASSISTANT', 'ADMIN']],
  ['/dashboard/children', ['PARENT']],
  ['/dashboard/support', ['STUDENT', 'PARENT', 'INSTRUCTOR']],
  ['/dashboard/inbox', ['ADMIN', 'ASSISTANT']],
  ['/dashboard/billing', ['STUDENT', 'PARENT']],
  ['/dashboard/exams', ['STUDENT']],
  ['/dashboard/assignments', ['STUDENT']],
  ['/exam', ['STUDENT']],
  ['/dashboard/courses', ['STUDENT']],
  ['/dashboard/catalog', ['STUDENT', 'PARENT']],
  ['/checkout', ['STUDENT', 'PARENT']],
  ['/live', ['STUDENT', 'INSTRUCTOR', 'ASSISTANT', 'ADMIN']],
  ['/dashboard', ALL],
];

const API = process.env.API_URL ?? 'http://localhost:4000';
const secret = new TextEncoder().encode(process.env.JWT_ACCESS_SECRET);

async function roleFrom(token?: string): Promise<Role | null> {
  if (!token) return null;
  try {
    return (await jwtVerify(token, secret)).payload.role as Role;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Passed on to the API by the rewrite in next.config.ts
  if (pathname.startsWith('/api/')) return NextResponse.next({ request: { headers: setProxyHeaders(new Headers(req.headers), req.headers) } });
  if (pathname === '/ar' || pathname.startsWith('/ar/')) {
    const headers = new Headers(req.headers);
    headers.set('x-lang', 'ar');
    const res = NextResponse.next({ request: { headers } });
    // Keep a visitor who opens an Arabic address in Arabic as they move on. Only on a real page load, so link prefetching never switches the language
    if (req.headers.get('sec-fetch-dest') === 'document') res.cookies.set('lang', 'ar', { path: '/', maxAge: 31536000, sameSite: 'lax' });
    return res;
  }
  const rule = RULES.find(([p]) => pathname.startsWith(p));
  if (!rule) return NextResponse.next();

  const role = await roleFrom(req.cookies.get('access_token')?.value);
  if (!role) {
    // Access token expired: try a silent refresh before sending to login
    if (req.cookies.get('refresh_token')) {
      const r = await fetch(`${API}/api/auth/refresh`, { method: 'POST', headers: setProxyHeaders(new Headers({ cookie: req.headers.get('cookie') ?? '' }), req.headers) }).catch(() => null);
      if (r?.ok) {
        const res = NextResponse.redirect(req.nextUrl);
        r.headers.getSetCookie().forEach((c) => res.headers.append('set-cookie', c));
        return res;
      }
      // API asleep, busy or restarting: the sign-in may well be fine, so keep the cookies and try again shortly
      if (r?.status !== 401) {
        return new NextResponse('<!doctype html><meta charset="utf-8"><title>Codiq</title><p style="font-family:sans-serif;text-align:center;margin-top:20vh">Reconnecting…<br><span dir="rtl">جارٍ إعادة الاتصال…</span></p>', {
          status: 503,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', refresh: '5' },
        });
      }
    }
    // Not signed in (or the session is dead): drop stale cookies so the public home page works again
    const res = NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(pathname + search)}`, req.url));
    res.cookies.delete('access_token');
    res.cookies.delete('refresh_token');
    return res;
  }
  if (!rule[1].includes(role)) return NextResponse.redirect(new URL('/dashboard?denied=1', req.url));
  return NextResponse.next();
}

export const config = { matcher: ['/api/:path*', '/ar/:path*', '/dashboard/:path*', '/checkout/:path*', '/live/:path*', '/exam/:path*'] };
