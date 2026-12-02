import { LegalPage } from '@/components/legal-page';
import { pageMeta } from '@/lib/seo';
export const metadata = pageMeta('/privacy', 'Privacy Policy', 'How Codiq handles the personal data of students and parents.');
export default function Privacy() { return <LegalPage kind="privacy" />; }
