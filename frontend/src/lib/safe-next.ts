/** Only same-site paths may be used as a "go here after login" target. Blocks //evil.com, /\\evil.com and full URLs (open redirect). */
export function safeNext(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || /[\u0000-\u001f]/.test(next)) return fallback;
  return next;
}
