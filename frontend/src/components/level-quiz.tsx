'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useLang } from './i18n-provider';
import { Button, Card, Field, Input, Select, cx } from './ui';
import type { Track } from '@/lib/types';

type Q = { q: [string, string]; options: [string, string][]; answer: number };

const TRACKS: { id: Track; color: string; label: [string, string]; who: [string, string] }[] = [
  { id: 'KIDS', color: '#2b62b3', label: ['Kids', 'الأطفال'], who: ['Ages 8-15', 'من ٨ لـ ١٥ سنة'] },
  { id: 'SCHOOL', color: '#3d7a5a', label: ['School', 'المدرسة'], who: ['Egyptian Baccalaureate', 'البكالوريا المصرية'] },
  { id: 'COLLEGE', color: '#6a4c9c', label: ['College', 'الجامعة'], who: ['University students', 'طلاب الجامعة'] },
];

/** Four short questions per track. [English, Arabic] pairs; `answer` is the index of the right option. */
const QUESTIONS: Record<Track, Q[]> = {
  KIDS: [
    { q: ['What does a loop do in code?', 'الـ loop في الكود بيعمل إيه؟'], options: [['Stops the program', 'بيوقف البرنامج'], ['Repeats instructions again and again', 'بيكرر الأوامر أكتر من مرة'], ['Deletes a variable', 'بيمسح متغير']], answer: 1 },
    { q: ['A variable is like…', 'المتغير زي…'], options: [['A labelled box that stores a value', 'علبة عليها اسم بتخزن فيها قيمة'], ['A broken line of code', 'سطر كود بايظ'], ['A game level', 'مستوى في لعبة']], answer: 0 },
    { q: ['What will this print?  print(2 + 3)', 'إيه اللي هيتطبع؟  print(2 + 3)'], options: [['23', '23'], ['2 + 3', '2 + 3'], ['5', '5']], answer: 2 },
    { q: ['You want the cat to move only when a key is pressed. What do you use?', 'عايز القطة تتحرك بس لما تدوس على زرار. هتستخدم إيه؟'], options: [['A loop that never ends', 'loop مش بتخلص'], ['An "if" condition', 'شرط "if"'], ['A comment', 'تعليق (comment)']], answer: 1 },
  ],
  SCHOOL: [
    { q: ['Which one is an example of artificial intelligence?', 'أي واحد من دول مثال على الذكاء الاصطناعي؟'], options: [['A calculator adding two numbers', 'آلة حاسبة بتجمع رقمين'], ['A phone that recognises your voice', 'موبايل بيتعرف على صوتك'], ['A light switch', 'مفتاح نور']], answer: 1 },
    { q: ['What is an algorithm?', 'يعني إيه خوارزمية؟'], options: [['Step-by-step instructions to solve a problem', 'خطوات مرتبة لحل مشكلة'], ['A type of computer', 'نوع من الكمبيوتر'], ['A kind of virus', 'نوع من الفيروسات']], answer: 0 },
    { q: ['Which password is the strongest?', 'أنهي باسورد هو الأقوى؟'], options: [['12345678', '12345678'], ['password', 'password'], ['Tr4in!ng-Cairo-92', 'Tr4in!ng-Cairo-92']], answer: 2 },
    { q: ['What does HTML do on a web page?', 'الـ HTML بيعمل إيه في صفحة الويب؟'], options: [['Makes the internet faster', 'بيخلي الإنترنت أسرع'], ['Gives the page its structure', 'بيدّي الصفحة هيكلها'], ['Stores the site data', 'بيخزن بيانات الموقع']], answer: 1 },
  ],
  COLLEGE: [
    { q: ['In Python, what is len([4, 7, 9])?', 'في بايثون، قيمة len([4, 7, 9]) إيه؟'], options: [['9', '9'], ['7', '7'], ['3', '3']], answer: 2 },
    { q: ['Searching a sorted list by repeatedly halving it is called…', 'البحث في قائمة مرتبة بتقسيمها للنص كل مرة اسمه…'], options: [['Binary search', 'البحث الثنائي (Binary search)'], ['Linear search', 'البحث الخطي (Linear search)'], ['Bubble sort', 'ترتيب الفقاعات (Bubble sort)']], answer: 0 },
    { q: ['Which data structure removes items last-in, first-out?', 'أنهي هيكل بيانات بيشيل العناصر بنظام آخر داخل أول خارج؟'], options: [['Queue', 'الطابور (Queue)'], ['Hash table', 'جدول التجزئة (Hash table)'], ['Stack', 'المكدس (Stack)']], answer: 2 },
    { q: ['What does an HTTP 404 status mean?', 'يعني إيه كود HTTP 404؟'], options: [['The server crashed', 'السيرفر وقع'], ['Login succeeded', 'تسجيل الدخول نجح'], ['The page was not found', 'الصفحة مش موجودة']], answer: 2 },
  ],
};

type Level = 'starting' | 'building' | 'ready';
const levelOf = (score: number): Level => (score <= 1 ? 'starting' : score <= 3 ? 'building' : 'ready');
const LEVEL_TEXT: Record<Level, { title: [string, string]; body: [string, string] }> = {
  starting: { title: ['Starting out', 'لسه في البداية'], body: ['You are at the very start, and that is a great place to be. A guided live class will build your base fast.', 'إنت في أول الطريق، وده مكان ممتاز. حصة لايف بتوجيه هتبني أساسك بسرعة.'] },
  building: { title: ['Building up', 'بتبني مستواك'], body: ['You already know the key ideas. A few live classes will turn them into real understanding.', 'إنت عارف الأفكار الأساسية. كام حصة لايف هتحوّلها لفهم حقيقي.'] },
  ready: { title: ['Ready for more', 'جاهز لمستوى أعلى'], body: ['Strong result. You are ready to start building real projects.', 'نتيجة قوية. إنت جاهز تبدأ تعمل مشاريع حقيقية.'] },
};

type Step = 'pick' | 'quiz' | 'result';

/** Free level quiz: pick a track, answer four questions, see a level, then optionally ask for a free first class. */
export function LevelQuiz() {
  const ar = useLang() === 'ar';
  const tx = (p: [string, string]) => (ar ? p[1] : p[0]);
  const [step, setStep] = useState<Step>('pick');
  const [track, setTrack] = useState<Track>('KIDS');
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', whoFor: 'parent', website: '' });
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const qs = QUESTIONS[track];
  const level = levelOf(score);
  const prefix = ar ? '/ar' : '';

  const start = (t: Track) => { setTrack(t); setI(0); setScore(0); setPicked(null); setSent(false); setError(''); setStep('quiz'); };
  const choose = (idx: number) => { if (picked === null) { setPicked(idx); if (idx === qs[i].answer) setScore((s) => s + 1); } };
  const next = () => { if (i + 1 < qs.length) { setI(i + 1); setPicked(null); } else setStep('result'); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      await api('/leads', { method: 'POST', json: { kind: 'free_class', name: form.name, phone: form.phone, email: form.email || undefined, whoFor: form.whoFor, track, score, level, lang: ar ? 'ar' : 'en', website: form.website } });
      setSent(true);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  if (step === 'pick') return (
    <div className="mt-8 grid gap-4 sm:grid-cols-3">
      {TRACKS.map((t) => (
        <button key={t.id} type="button" onClick={() => start(t.id)} className="lift flex flex-col gap-3 rounded-2xl border border-line bg-white p-5 text-start">
          <span className="size-4 rounded-[4px]" style={{ background: t.color }} />
          <span className="text-lg font-bold">{tx(t.label)}</span>
          <span className="text-sm text-muted">{tx(t.who)}</span>
          <span className="mt-auto text-[15px] font-semibold">{ar ? 'ابدأ الاختبار' : 'Start the quiz'} {ar ? '←' : '→'}</span>
        </button>
      ))}
    </div>
  );

  if (step === 'quiz') {
    const q = qs[i];
    return (
      <Card className="mt-8">
        <p className="font-mono text-sm text-muted">{ar ? `سؤال ${i + 1} من ${qs.length}` : `Question ${i + 1} of ${qs.length}`}</p>
        <h2 className="mt-2 text-xl font-bold" dir={ar ? 'rtl' : 'ltr'}>{tx(q.q)}</h2>
        <div className="mt-5 flex flex-col gap-3">
          {q.options.map((o, idx) => {
            const right = picked !== null && idx === q.answer;
            const wrong = picked === idx && idx !== q.answer;
            return (
              <button key={idx} type="button" disabled={picked !== null} onClick={() => choose(idx)}
                className={cx('min-h-12 rounded-xl border px-4 py-3 text-start text-[16px] transition', right ? 'border-[#3d7a5a] bg-[#e1eee6]' : wrong ? 'border-[#b34a2b] bg-[#f6e3dc]' : 'border-line bg-white hover:border-ink')}>
                {tx(o)}
              </button>
            );
          })}
        </div>
        {picked !== null && <div className="mt-5 flex justify-end"><Button onClick={next}>{i + 1 < qs.length ? (ar ? 'التالي' : 'Next') : (ar ? 'شوف النتيجة' : 'See my level')}</Button></div>}
      </Card>
    );
  }

  const L = LEVEL_TEXT[level];
  return (
    <div className="mt-8 flex flex-col gap-6">
      <Card>
        <p className="font-mono text-sm text-muted">{ar ? `نتيجتك: ${score} من ${qs.length}` : `Your score: ${score} of ${qs.length}`}</p>
        <h2 className="mt-1 font-mono text-3xl font-bold tracking-[-0.03em]">{tx(L.title)}</h2>
        <p className="mt-3 text-[17px] leading-relaxed text-[#4a4945]">{tx(L.body)}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href={`${prefix}/pricing?track=${track}`} className="text-[15px] font-semibold underline">{ar ? 'شوف باقات المسار ده' : 'See packages for this track'}</Link>
          <button type="button" onClick={() => setStep('pick')} className="text-[15px] font-semibold text-muted underline">{ar ? 'جرّب مسار تاني' : 'Try another track'}</button>
        </div>
      </Card>

      <Card>
        <h3 className="text-xl font-bold">{ar ? 'احجز أول حصة مجانية' : 'Book a free first class'}</h3>
        <p className="mt-1 text-[15px] text-muted">{ar ? 'سيب رقمك وهنكلمك على واتساب نحدد معاد الحصة. من غير دفع.' : 'Leave your number and we will message you on WhatsApp to set a time. No payment.'}</p>
        {sent ? (
          <p role="status" className="mt-4 rounded-lg bg-[#e1eee6] px-4 py-3 text-[15px] text-[#2f6449]">{ar ? 'وصلتنا بياناتك. هنتواصل معاك قريب.' : 'Thank you! We got your details and will contact you soon.'}</p>
        ) : (
          <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label={ar ? 'الاسم' : 'Name'}><Input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" /></Field>
            <Field label={ar ? 'رقم الموبايل (واتساب)' : 'Mobile number (WhatsApp)'}><Input required dir="ltr" inputMode="tel" placeholder="01XXXXXXXXX" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" /></Field>
            <Field label={ar ? 'الإيميل (اختياري)' : 'Email (optional)'}><Input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" /></Field>
            <Field label={ar ? 'أنا' : 'I am a'}>
              <Select value={form.whoFor} onChange={(e) => setForm({ ...form, whoFor: e.target.value })}>
                <option value="parent">{ar ? 'ولي أمر' : 'Parent'}</option>
                <option value="student">{ar ? 'طالب' : 'Student'}</option>
              </Select>
            </Field>
            {/* Honeypot: hidden from people, bots fill it */}
            <input tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            <div className="flex flex-col gap-2 sm:col-span-2">
              {error && <p role="alert" className="text-sm text-[#b34a2b]">{error}</p>}
              <div><Button type="submit" disabled={busy}>{busy ? (ar ? 'جاري الإرسال…' : 'Sending…') : (ar ? 'احجز الحصة المجانية' : 'Book my free class')}</Button></div>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
