import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import Terms from '../../terms/page';

export const metadata: Metadata = pageMeta('/ar/terms', 'شروط الاستخدام | كوديك', 'شروط استخدام كلاسات كوديك أونلاين لتعليم البرمجة.', { alternates: { canonical: '/ar/terms', languages: languages('/terms', '/ar/terms') } });
export default Terms;
