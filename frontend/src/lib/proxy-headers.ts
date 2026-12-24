/**
 * Tells the API who the visitor really is, for its rate limits. The API believes it only with PROXY_SECRET
 * (set to the same value here and on the API). Server only. Always overwrites what the visitor sent.
 */
export function setProxyHeaders(out: Headers, incoming: { get(name: string): string | null }): Headers {
  out.delete('x-codiq-client-ip');
  out.delete('x-codiq-proxy-secret');
  const secret = process.env.PROXY_SECRET;
  // Vercel sets x-real-ip itself, replacing anything the visitor sent
  const ip = incoming.get('x-real-ip');
  if (secret && ip) {
    out.set('x-codiq-client-ip', ip);
    out.set('x-codiq-proxy-secret', secret);
  }
  return out;
}
