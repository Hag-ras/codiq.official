import { ImageResponse } from 'next/og';

export const alt = 'Codiq: Think it. Code it. Coding academy for Egypt and the Middle East';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The picture shown when a Codiq link is shared (WhatsApp, Facebook, LinkedIn, X). */
export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 36, background: '#111214', color: '#f4f2ec', backgroundImage: 'radial-gradient(circle at 15% 0%, rgba(79,134,214,.35), transparent 55%), radial-gradient(circle at 100% 100%, rgba(201,106,66,.3), transparent 55%)' }}>
        {/* everything sits in the middle, because WhatsApp and others crop the sides of this picture */}
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 64, fontWeight: 800, letterSpacing: -2 }}>
          codiq<span style={{ width: 26, height: 64, marginLeft: 10, background: '#4f86d6', display: 'flex' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div style={{ fontSize: 112, fontWeight: 800, lineHeight: 1, letterSpacing: -4 }}>Think it.</div>
          <div style={{ fontSize: 112, fontWeight: 800, lineHeight: 1, letterSpacing: -4, color: '#6fa0e8' }}>Code it.</div>
        </div>
        <div style={{ display: 'flex', fontSize: 34, color: '#b4b2ac' }}>codiq.academy</div>
      </div>
    ),
    size,
  );
}
