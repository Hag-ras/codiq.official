import { LegalPage } from '@/components/legal-page';
import { languages, pageMeta } from '@/lib/seo';
export const metadata = pageMeta('/privacy', 'Privacy Policy', 'How Codiq handles the personal data of students and parents.', { alternates: { canonical: '/privacy', languages: languages('/privacy', '/ar/privacy') } });
export default function Privacy() { return <LegalPage kind="privacy" />; }
