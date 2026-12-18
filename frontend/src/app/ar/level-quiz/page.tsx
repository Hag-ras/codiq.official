import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import LevelQuizPage from '../../level-quiz/page';

export const metadata: Metadata = pageMeta('/ar/level-quiz', 'اختبار مستوى البرمجة المجاني', 'أربع أسئلة قصيرة تعرّفك مستواك في البرمجة، وبعدها احجز أول حصة مجانية مع كوديك.', { alternates: { canonical: '/ar/level-quiz', languages: languages('/level-quiz', '/ar/level-quiz') } });
export default LevelQuizPage;
