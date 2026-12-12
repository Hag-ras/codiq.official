import type { Lang } from './i18n';
import type { Track } from './types';

type Copy = { name: string; title: string; description: string; answer: string; learn: string[]; faq: [string, string][] };
export type TrackPage = { slug: 'kids' | 'school' | 'college'; id: Track; color: string; en: Copy; ar: Copy };

/** One page per track, each answering the question people actually search for. Keep every sentence true. */
export const TRACK_PAGES: TrackPage[] = [
  {
    slug: 'kids', id: 'KIDS', color: '#2b62b3',
    en: {
      name: 'Kids', title: 'Coding classes for kids (ages 8-15) in Egypt and the Middle East',
      description: 'Online coding classes for kids aged 8-15 in Egypt and the Middle East: Scratch, Python, games and animations. Live classes, recordings, assignments and quizzes.',
      answer: 'Codiq Kids is an online programming track for children aged 8-15 in Egypt and the Middle East. Children learn with Scratch and Python by making games and animations, in short hands-on classes that are live and also recorded.',
      learn: ['Scratch', 'Python', 'Making games', 'Making animations'],
      faq: [
        ['What age can my child start coding at Codiq?', 'The Kids track is for ages 8-15.'],
        ['What will my child learn?', 'Programming with Scratch and Python, by building games and animations.'],
        ['Does my child have to attend live?', 'Live classes are recommended, and every session is also recorded so it can be watched again.'],
        ['Can I follow my child\'s progress?', 'Yes. Create a parent account and link your child\'s student account. After your child confirms, you can see attendance and progress.'],
      ],
    },
    ar: {
      name: 'الأطفال', title: 'كورسات برمجة للأطفال من ٨ لـ ١٥ سنة في مصر والشرق الأوسط',
      description: 'حصص برمجة أونلاين للأطفال من ٨ لـ ١٥ سنة في مصر والشرق الأوسط: سكراتش وبايثون وألعاب ورسوم متحركة. حصص لايف وتسجيلات وتكليفات وكويزات.',
      answer: 'مسار كوديك للأطفال هو مسار برمجة أونلاين للأطفال من ٨ لـ ١٥ سنة في مصر والشرق الأوسط. الطفل بيتعلم بسكراتش وبايثون وهو بيعمل ألعاب ورسوم متحركة، في حصص قصيرة وعملية، لايف ومتسجلة كمان.',
      learn: ['سكراتش', 'بايثون', 'عمل الألعاب', 'عمل الرسوم المتحركة'],
      faq: [
        ['ابني يقدر يبدأ برمجة في كوديك من سن كام؟', 'مسار الأطفال من ٨ لـ ١٥ سنة.'],
        ['ابني هيتعلم إيه؟', 'البرمجة بسكراتش وبايثون من خلال عمل ألعاب ورسوم متحركة.'],
        ['لازم يحضر لايف؟', 'الأفضل يحضر لايف، وكل حصة كمان بتتسجل ويقدر يتفرج عليها تاني.'],
        ['أقدر أتابع مستوى ابني؟', 'أيوه. اعمل حساب ولي أمر واربطه بحساب ابنك. بعد ما يوافق تقدر تشوف الحضور والمستوى.'],
      ],
    },
  },
  {
    slug: 'school', id: 'SCHOOL', color: '#3d7a5a',
    en: {
      name: 'School', title: 'Secondary 1 and 2 (Baccalaureate) programming curriculum in Egypt: online classes',
      description: 'Online programming classes following the Egyptian Ministry curriculum for secondary 1 and secondary 2 (Baccalaureate system): explanation, exam practice and past papers, live and recorded.',
      answer: 'Codiq School is an online track that follows the Egyptian Ministry of Education programming curriculum for secondary 1 and secondary 2 students in the Baccalaureate system, with exam practice and past papers. Classes are live and every session is recorded.',
      learn: ['The Egyptian Ministry programming curriculum', 'Exam practice', 'Past papers'],
      faq: [
        ['Which curriculum does Codiq School follow?', 'The Egyptian Ministry of Education programming curriculum for secondary 1 and secondary 2 (Baccalaureate system).'],
        ['Is there exam preparation?', 'Yes. The School track includes exam practice and past papers.'],
        ['Can I revise a lesson before the exam?', 'Yes. Every session is recorded, and comes with materials, an assignment and a quiz.'],
        ['Is Codiq part of the Ministry of Education?', 'No. Codiq is an independent online academy that teaches the Ministry curriculum.'],
      ],
    },
    ar: {
      name: 'المدرسة', title: 'شرح منهج البرمجة أولى وتانية ثانوي (بكالوريا) أونلاين في مصر',
      description: 'حصص برمجة أونلاين على منهج الوزارة لأولى وتانية ثانوي نظام البكالوريا: شرح وتدريب على الامتحانات ونماذج سنين فاتت، لايف ومتسجلة.',
      answer: 'مسار كوديك للمدارس بيمشي على منهج البرمجة بتاع وزارة التربية والتعليم المصرية لطلاب أولى وتانية ثانوي نظام البكالوريا، مع تدريب على الامتحانات ونماذج سنين فاتت. الحصص لايف وكل حصة بتتسجل.',
      learn: ['منهج البرمجة بتاع الوزارة', 'تدريب على الامتحانات', 'نماذج سنين فاتت'],
      faq: [
        ['كوديك ماشي على أنهي منهج؟', 'منهج البرمجة بتاع وزارة التربية والتعليم المصرية لأولى وتانية ثانوي نظام البكالوريا.'],
        ['فيه تحضير للامتحان؟', 'أيوه. مسار المدارس فيه تدريب على الامتحانات ونماذج سنين فاتت.'],
        ['أقدر أراجع الدرس قبل الامتحان؟', 'أيوه. كل حصة متسجلة ومعاها مواد وتكليف وكويز.'],
        ['هل كوديك تابعة لوزارة التربية والتعليم؟', 'لا. كوديك أكاديمية أونلاين مستقلة بتشرح منهج الوزارة.'],
      ],
    },
  },
  {
    slug: 'college', id: 'COLLEGE', color: '#6a4c9c',
    en: {
      name: 'College', title: 'Programming courses for college students in Egypt and the Middle East',
      description: 'Online programming courses for university students in Egypt and the Middle East: web development, data structures and algorithms, and real projects. Live and recorded.',
      answer: 'Codiq College is an online programming track for university students in Egypt and the Middle East, covering web development, data structures and algorithms, and real projects. Classes are live and every session is recorded.',
      learn: ['Web development', 'Data structures', 'Algorithms', 'Real projects'],
      faq: [
        ['What does Codiq College cover?', 'Web development, data structures and algorithms, and real projects.'],
        ['Can I study around my university timetable?', 'Yes. Every live session is recorded, so you can watch it when it suits you.'],
        ['Is there practice after each class?', 'Yes. Every session comes with materials, an assignment and a quiz.'],
        ['Do I get a certificate?', 'Certificates issued by Codiq have a serial number that anyone can check on codiq.academy.'],
      ],
    },
    ar: {
      name: 'الجامعة', title: 'كورسات برمجة لطلاب الجامعة في مصر والشرق الأوسط',
      description: 'كورسات برمجة أونلاين لطلاب الجامعة في مصر والشرق الأوسط: تطوير الويب وهياكل البيانات والخوارزميات ومشاريع حقيقية. لايف ومتسجلة.',
      answer: 'مسار كوديك للجامعة هو مسار برمجة أونلاين لطلاب الجامعة في مصر والشرق الأوسط، بيغطي تطوير الويب وهياكل البيانات والخوارزميات ومشاريع حقيقية. الحصص لايف وكل حصة بتتسجل.',
      learn: ['تطوير الويب', 'هياكل البيانات', 'الخوارزميات', 'مشاريع حقيقية'],
      faq: [
        ['مسار الجامعة بيغطي إيه؟', 'تطوير الويب وهياكل البيانات والخوارزميات ومشاريع حقيقية.'],
        ['أقدر أذاكر على حسب جدول الكلية؟', 'أيوه. كل حصة لايف بتتسجل، فتقدر تتفرج عليها في الوقت اللي يناسبك.'],
        ['فيه تطبيق بعد كل حصة؟', 'أيوه. كل حصة معاها مواد وتكليف وكويز.'],
        ['باخد شهادة؟', 'الشهادات اللي بتصدرها كوديك ليها رقم تسلسلي أي حد يقدر يتأكد منه على codiq.academy.'],
      ],
    },
  },
];

export const trackPath = (slug: TrackPage['slug'], lang: Lang) => `${lang === 'ar' ? '/ar' : ''}/tracks/${slug}`;
