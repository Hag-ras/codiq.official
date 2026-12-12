import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import PricingPage from '../../pricing/page';

export const metadata: Metadata = pageMeta('/ar/pricing', 'باقات وأسعار كلاسات البرمجة في مصر | كوديك', 'باقات كوديك لكلاسات البرمجة للأطفال وطلاب المدارس والجامعة. ادفع مرة واحدة أو شهريًا. كل حصة معاها تسجيل ومواد وتكليف وكويز.', { alternates: { canonical: '/ar/pricing', languages: languages('/pricing', '/ar/pricing') } });
export default PricingPage;
