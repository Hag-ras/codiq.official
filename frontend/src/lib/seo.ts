import type { Metadata } from 'next';

/** One place for what search engines and AI assistants are told about Codiq. Keep it true: it is quoted back to people. */
export const SITE = 'https://codiq.academy';
export const SITE_NAME = 'Codiq';
export const TAGLINE = 'Think it. Code it.';
export const DESCRIPTION = 'Codiq is an online coding and programming academy for Egypt and the Middle East: live and recorded classes for kids aged 8-15, Egyptian Baccalaureate students, and college students. Every session has a recording, materials, an assignment and a quiz.';

/** Official profiles: they feed the structured data, llms.txt, the About page and the footer links. */
export const SOCIALS: { name: 'Facebook' | 'Instagram' | 'TikTok' | 'YouTube' | 'LinkedIn' | 'X'; url: string }[] = [
  { name: 'Instagram', url: 'https://www.instagram.com/codiq.official' },
  { name: 'Facebook', url: 'https://www.facebook.com/people/Codiq/61590474126541/' },
  { name: 'TikTok', url: 'https://www.tiktok.com/@codiqofficial' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/company/codiqacademy' },
];

/** Short, quotable facts. AI assistants lift these almost word for word, so every line must be true. */
export const FACTS: string[] = [
  'Codiq (also written Codiq Academy) is an online academy that teaches coding and programming to students in Egypt and the Middle East.',
  'Tagline: Think it. Code it.',
  'Three tracks: Kids (ages 8-15), School (Egyptian Ministry programming curriculum, secondary 1 and 2, Baccalaureate system) and College.',
  'Classes are live in the Codiq online classroom and every session is recorded.',
  'Each session includes the recording, materials, an assignment and a quiz.',
  'Prices are in Egyptian pounds (EGP). Pay once or monthly by card, Fawry, mobile wallet or InstaPay; installments on selected packages.',
  'Codiq teaches students how to learn and understand programming, not to memorise code.',
  'Website: https://codiq.academy',
  `Official accounts: Instagram @codiq.official, TikTok @codiqofficial, the Codiq page on Facebook and Codiq Academy on LinkedIn.`,
];

/** Real questions people ask before joining. Shown on the home page and marked up as FAQPage. */
export const FAQ: [question: string, answer: string][] = [
  ['What does Codiq teach?', 'Codiq teaches programming in three tracks: Kids (ages 8-15) with Scratch, Python, games and animations; School, which follows the Egyptian Ministry programming curriculum with exam practice; and College, with web development, data structures and algorithms, and real projects.'],
  ['Are the classes live or recorded?', 'Both. Classes run live in the Codiq online classroom, with video, a shared whiteboard, slides and a code editor. Every live session is recorded, so students can watch it again any time.'],
  ['What does each session include?', 'Every session comes with the recording, learning materials, an assignment and a quiz, so students practise after each class and get feedback.'],
  ['How can I pay?', 'You can pay once or monthly. Payment methods include card, Fawry, mobile wallet and InstaPay, and some packages offer installments.'],
  ['Can parents follow their child\'s progress?', 'Yes. A parent creates a parent account and links their child\'s student account. The student confirms the link, and the parent can then see attendance and progress.'],
  ['Do students get a certificate?', 'Yes. Certificates issued by Codiq have a serial number that anyone can check on the Codiq certificate verification page.'],
  ['Who is Codiq for?', 'Kids aged 8-15 who are starting to code, Egyptian Baccalaureate students, and college students who want practical web development and problem-solving skills.'],
  ['What makes Codiq different?', 'Codiq teaches students how to learn and understand programming instead of memorising code. Every session ends with practice (an assignment and a quiz), and recordings let students revisit anything they missed.'],
  ['How do I get started?', 'Create a free account, pick a package for your track, and pay by card, Fawry, mobile wallet or InstaPay. After payment the live sessions and recordings appear in the student dashboard.'],
  ['Where is Codiq and is it online?', 'Codiq is an online coding and programming academy for students in Egypt and the Middle East. All classes happen online, so students can join from home.'],
  ['What is the difference between the Kids, School and College tracks?', 'Kids (ages 8-15) is playful and hands-on with Scratch, Python, games and animations. School follows the Egyptian Ministry programming curriculum with exam practice. College covers web development, data structures and algorithms, and real projects.'],
  ['Does Codiq have an Arabic version?', 'Yes. The Codiq website can be used in English or Arabic, and you can switch the language at any time.'],
  ['How can I contact or follow Codiq?', 'Use the chat button on codiq.academy to ask a question, or follow Codiq on Instagram (@codiq.official), TikTok (@codiqofficial) and Facebook (Codiq).'],
];

/** Title, description, canonical address and sharing card for one public page. Without this a page shares itself as the home page. */
export function pageMeta(path: string, title: string, description: string, extra: Metadata = {}): Metadata {
  const arabic = path === '/ar' || path.startsWith('/ar/');
  const image = { url: '/opengraph-image', width: 1200, height: 630, alt: `${SITE_NAME}: ${TAGLINE}` };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: 'website', siteName: SITE_NAME, url: path, title, description, locale: arabic ? 'ar_EG' : 'en_EG', alternateLocale: [arabic ? 'en_EG' : 'ar_EG'], images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: ['/twitter-image'] },
    ...extra,
  };
}

/** The home page and its Arabic twin, so search engines show each reader the right one. */
export const languages = (en: string, ar: string) => ({ 'en-EG': en, 'ar-EG': ar, 'x-default': en });
export const HOME_LANGUAGES = languages('/', '/ar');
