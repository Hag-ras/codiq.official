import { LegalPage } from '@/components/legal-page';
import { languages, pageMeta } from '@/lib/seo';
export const metadata = pageMeta('/terms', 'Terms of Use', 'The terms for using Codiq online programming classes.', { alternates: { canonical: '/terms', languages: languages('/terms', '/ar/terms') } });
export default function Terms() { return <LegalPage kind="terms" />; }
