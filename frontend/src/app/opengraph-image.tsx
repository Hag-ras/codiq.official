import { ImageResponse } from 'next/og';

export const alt = 'Codiq: Think it. Code it. Programming classes in Egypt';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The picture shown when a Codiq link is shared (WhatsApp, Facebook, LinkedIn, X). */
export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: '#111214', color: '#f4f2ec', backgroundImage: 'radial-gradient(circle at 12% 0%, rgba(79,134,214,.35), transparent 55%), radial-gradient(circle at 100% 100%, rgba(201,106,66,.3), transparent 55%)' }}>
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 54, fontWeight: 800, letterSpacing: -2 }}>
          codiq<span style={{ width: 22, height: 54, marginLeft: 8, background: '#4f86d6', display: 'flex' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: 104, fontWeight: 800, lineHeight: 1, letterSpacing: -4 }}>Think it.</div>
          <div style={{ fontSize: 104, fontWeight: 800, lineHeight: 1, letterSpacing: -4, color: '#6fa0e8' }}>Code it.</div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 32, color: '#b4b2ac' }}>
          <span>Live programming classes for kids, school and college</span>
          <span>codiq.academy</span>
        </div>
      </div>
    ),
    size,
  );
}
