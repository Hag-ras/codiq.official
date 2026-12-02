import { LegalPage } from '@/components/legal-page';
import { pageMeta } from '@/lib/seo';
export const metadata = pageMeta('/terms', 'Terms of Use', 'The terms for using Codiq online programming classes.');
export default function Terms() { return <LegalPage kind="terms" />; }
