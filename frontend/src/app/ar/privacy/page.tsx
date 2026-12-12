import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import Privacy from '../../privacy/page';

export const metadata: Metadata = pageMeta('/ar/privacy', 'سياسة الخصوصية | كوديك', 'إزاي كوديك بتتعامل مع بيانات الطلاب وأولياء الأمور.', { alternates: { canonical: '/ar/privacy', languages: languages('/privacy', '/ar/privacy') } });
export default Privacy;
