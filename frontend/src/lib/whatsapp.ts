/** Ready-to-send WhatsApp messages for the people on the Leads page. Opens a chat with the text filled in; a person still presses Send. */
export type LeadLike = { name: string; phone: string; track: string | null; whoFor: string | null; level: string | null; lang: string };
export type TemplateId = 'first' | 'welcome' | 'checkIn' | 'confirm' | 'dayBefore' | 'hourBefore' | 'after' | 'nudge';

export const TEMPLATE_LABEL: Record<TemplateId, string> = {
  first: 'First reply (quiz lead)', welcome: 'Welcome (new sign-up)', checkIn: 'Check-in (enrolled)', confirm: 'Booking confirmed', dayBefore: 'Reminder: day before', hourBefore: 'Reminder: 1 hour before', after: 'After the class', nudge: 'Nudge (no reply)',
};

const TRACK = { en: { KIDS: 'Kids', SCHOOL: 'School', COLLEGE: 'College' }, ar: { KIDS: 'الأطفال', SCHOOL: 'المدرسة', COLLEGE: 'الجامعة' } } as const;
const LEVEL = { en: { starting: 'Starting out', building: 'Building up', ready: 'Ready for more' }, ar: { starting: 'لسه في البداية', building: 'بتبني مستواك', ready: 'جاهز لمستوى أعلى' } } as const;

/** 01012345678, +201012345678 and 00201012345678 all become 201012345678 for wa.me. */
export function waNumber(phone: string) {
  const d = phone.replace(/\D/g, '');
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return `20${d.slice(1)}`;
  return d;
}

/** Anything still in [BRACKETS] is something only a person knows (time, link): fill it in WhatsApp before sending. */
export function message(id: TemplateId, l: LeadLike, sender: string) {
  const ar = l.lang === 'ar';
  const parent = l.whoFor === 'parent';
  const lang = ar ? 'ar' : 'en';
  const track = l.track ? TRACK[lang][l.track as keyof typeof TRACK.en] ?? l.track : '[TRACK]';
  const level = l.level ? LEVEL[lang][l.level as keyof typeof LEVEL.en] : '[LEVEL]';
  const me = sender.trim() || '[YOUR NAME]';
  const n = l.name;
  if (ar) {
    const who = parent ? 'نتيجة الطالب/ة' : 'نتيجتك';
    return {
      first: `أهلاً ${n} 👋\nأنا ${me} من أكاديمية كوديك. شكراً إنك جرّبت اختبار المستوى.\n${who} في مسار ${track} كانت "${level}". عايزين نحجز أول حصة مجانية.\nإيه أنسب معاد ${parent ? 'ليكم' : 'ليك'} الأسبوع ده؟`,
      welcome: `أهلاً ${n} 👋\nأنا ${me} من أكاديمية كوديك. شفت إنك سجّلت عندنا، وحبيت أساعدك تختار الباقة المناسبة. تحب نحجز لك حصة مجانية؟ قولّي المعاد المناسب.`,
    checkIn: `أهلاً ${n} 👋\nأنا ${me} من أكاديمية كوديك. حبيت أطمّن عليك، ${parent ? 'الحصص ماشية إزاي مع ابنك/بنتك؟' : 'الحصص ماشية معاك إزاي؟'} لو في أي حاجة محتاجة مساعدة قولّي.`,
    confirm: `تمام يا ${n} ✅\nأول حصة مجانية يوم [DAY/TIME]، ومدتها [DURATION].\nالرابط: [LINK]\nمحتاج بس جهاز ونت كويس. لو حصل أي ظرف قولّي ونغيّر المعاد.`,
      dayBefore: `تذكير ودّي يا ${n}: حصتك المجانية مع كوديك بكرة [TIME]. الرابط: [LINK]. نشوفك بكرة! 🙂`,
      hourBefore: `الحصة بعد ساعة يا ${n}. الرابط: [LINK]`,
      after: `شكراً إنك حضرت يا ${n} 🙌\nكان نفسي أسمع رأيك: إيه اللي كان واضح وإيه اللي كان محتاج توضيح؟\nلو حبيت تكمّل، عندنا باقات في مسار ${track}. تحب أشرحلك التفاصيل والأسعار؟`,
      nudge: `أهلاً ${n}، بس حبيت أطمّن إن رسالتي وصلت. لو لسه مهتم/ة بأول حصة مجانية قولّي المعاد الأنسب، ولو مش مناسب دلوقتي مفيش أي مشكلة 🌱`,
    }[id];
  }
  const who = parent ? 'The result' : 'Your result';
  return {
    first: `Hello ${n} 👋\nThis is ${me} from Codiq Academy. Thanks for taking the level quiz.\n${who} in the ${track} track was "${level}". We'd like to book your free first class. What time works ${parent ? 'for you' : 'for you'} this week?`,
    welcome: `Hello ${n} 👋\nThis is ${me} from Codiq Academy. I saw you signed up and I'd love to help you choose the right package. Would you like a free first class? Tell me a time that works.`,
    checkIn: `Hello ${n} 👋\nThis is ${me} from Codiq Academy. Just checking in: how are ${parent ? "your child's" : 'your'} classes going? If you need help with anything, tell me.`,
    confirm: `Confirmed, ${n} ✅\nYour free first class is on [DAY/TIME], and it lasts [DURATION].\nLink: [LINK]\nYou just need a device and a stable connection. If anything comes up, tell me and we'll move it.`,
    dayBefore: `Friendly reminder, ${n}: your free Codiq class is tomorrow at [TIME]. Link: [LINK]. See you then! 🙂`,
    hourBefore: `Your class starts in one hour, ${n}. Link: [LINK]`,
    after: `Thanks for joining, ${n} 🙌\nI'd love your honest feedback: what was clear and what needed more explanation?\nIf you'd like to continue, we have packages in the ${track} track. Want me to walk you through the details and prices?`,
    nudge: `Hi ${n}, just checking my message reached you. If you'd still like the free first class, tell me a time that works. If now isn't right, no problem at all 🌱`,
  }[id];
}

// Not wa.me: its redirect turns emojis into "\ufffd". api.whatsapp.com keeps them.
export const waTextLink = (phone: string, text: string) => `https://api.whatsapp.com/send?phone=${waNumber(phone)}&text=${encodeURIComponent(text)}`;
export const waLink = (l: LeadLike, id: TemplateId, sender: string) => waTextLink(l.phone, message(id, l, sender));

/** "First reply" talks about the level quiz, so for someone with an account it becomes the welcome or the check-in message. */
export const templateFor = (id: TemplateId, p: { account: boolean; enrolled: boolean }): TemplateId => (id === 'first' && p.account ? (p.enrolled ? 'checkIn' : 'welcome') : id);
