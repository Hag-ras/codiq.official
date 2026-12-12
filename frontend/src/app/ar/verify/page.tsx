import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import VerifyHome from '../../verify/page';

export const metadata: Metadata = pageMeta('/ar/verify', 'التحقق من شهادة كوديك', 'اتأكد إن شهادة كوديك حقيقية. اكتب الرقم التسلسلي المكتوب على الشهادة.', { alternates: { canonical: '/ar/verify', languages: languages('/verify', '/ar/verify') } });
export default VerifyHome;
