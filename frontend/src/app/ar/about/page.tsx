import type { Metadata } from 'next';
import { languages, pageMeta } from '@/lib/seo';
import About from '../../about/page';

export const metadata: Metadata = pageMeta('/ar/about', 'عن كوديك: أكاديمية تعليم البرمجة في مصر والشرق الأوسط', 'كوديك (codiq.academy) أكاديمية أونلاين لتعليم البرمجة في مصر والشرق الأوسط. حصص لايف ومتسجلة للأطفال وطلاب المدارس والجامعة.', { alternates: { canonical: '/ar/about', languages: languages('/about', '/ar/about') } });
export default About;
