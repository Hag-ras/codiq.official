/*
 * Tests for bulk email from the Leads page: who is included and skipped, languages, no double sending, failures and retry, stop, unsubscribe.
 * Starts its own fake email service on port 4999, so nothing real is sent. LOCAL database only, demo data seeded. Start the API with:
 *   RESEND_API_KEY=test RESEND_API_URL=http://localhost:4999 MAIL_FROM="Codiq <hello@codiq.test>" JOBS_ENABLED=false
 *   npm run test:broadcasts
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { createServer } from 'http';

const API = process.env.API_URL ?? 'http://localhost:4000';
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? '')) throw new Error('Refusing to run: DATABASE_URL is not a local database');
const prisma = new PrismaClient();
const tag = Date.now().toString(36);
let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== '' ? ` (${JSON.stringify(detail)})` : ''}`); if (!ok) failures++; };
const section = (n: string) => console.log(`\n${n}`);

type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string>; key?: string };
const inbox: Mail[] = [];
const reject = new Map<string, { status: number; body: string; times: number }>();
const fake = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', () => {
    const m = JSON.parse(raw);
    const r = reject.get(m.to[0]);
    if (r && r.times-- > 0) return res.writeHead(r.status).end(r.body);
    inbox.push({ ...m, to: m.to[0], key: req.headers['idempotency-key'] as string });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"id":"x"}');
  });
});

async function call(jar: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(`${API}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(jar ? { cookie: jar } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
}
async function login(email: string) {
  const r = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Password123!' }) });
  if (!r.ok) throw new Error(`login failed for ${email}: ${r.status}`);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}
const until = async (f: () => Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await f()) return true; await new Promise((ok) => setTimeout(ok, 250)); } return false; };

async function main() {
  await new Promise<void>((ok) => fake.listen(4999, ok));
  const at = (n: string) => `${n}-${tag}@example.test`;
  const user = (n: string, extra = {}) => prisma.user.create({ data: { name: n, email: at(n.toLowerCase()), passwordHash: 'x', role: 'STUDENT', ...extra } });
  const [mona, adam, off, staff, last] = await Promise.all([
    user('Mona', { language: 'ar' }), user('Adam', { name: 'Adam <b>$&</b>' }), user('Off', { emailNotifications: false }), user('Staff', { role: 'INSTRUCTOR' }), user('Last', { role: 'PARENT' }),
  ]);
  const lead = (name: string, email: string | null, lang = 'en') => prisma.lead.create({ data: { kind: 'free_class', name, phone: '01000000000', email, lang } });
  const leads = await Promise.all([lead('Lead', at('lead')), lead('NoMail', null), lead('Twin', at('adam')), lead('OffLead', at('off'))]);
  const userIds = [mona, adam, off, staff, last].map((u) => u.id);
  const leadIds = leads.map((l) => l.id);
  const text = { subjectEn: `News ${tag} for {name}`, bodyEn: 'Hello {name}\n\nSee https://codiq.academy/pricing.\nBye <script>', subjectAr: `أخبار ${tag}`, bodyAr: 'أهلاً {name}' };
  const id = (n: string) => `req-${n}-${tag}-0000000000`;
  const done = (bid: string) => until(async () => !(await prisma.broadcastRecipient.count({ where: { broadcastId: bid, status: { in: ['PENDING', 'SENDING'] } } })));
  const rows = (bid: string) => prisma.broadcastRecipient.findMany({ where: { broadcastId: bid } });

  try {
    const admin = await login('sara@codiq.app');
    const student = await login('omar@codiq.app');

    section('Access');
    for (const [m, p] of [['GET', ''], ['GET', '/people'], ['POST', '/preview'], ['POST', '/test'], ['POST', ''], ['POST', '/x/stop'], ['POST', '/x/retry']] as const) {
      const [a, b] = [await call(student, m, `/admin/broadcasts${p}`, m === 'POST' ? {} : undefined), await call(null, m, `/admin/broadcasts${p}`, m === 'POST' ? {} : undefined)];
      check(`${m} ${p || '/'} is closed to students and visitors`, a.status === 403 && b.status === 401, [a.status, b.status]);
    }

    section('Select everyone who matches');
    const all = (await call(admin, 'GET', `/admin/broadcasts/people?q=${tag}`)).json.ids as string[];
    check('students and parents only', all.length === 4 && !all.includes(staff.id), all.length);
    const parents = (await call(admin, 'GET', `/admin/broadcasts/people?q=${tag}&role=PARENT`)).json.ids;
    check('the type filter works, and staff can never be asked for', parents.length === 1 && (await call(admin, 'GET', `/admin/broadcasts/people?q=${tag}&role=INSTRUCTOR`)).json.ids.every((x: string) => x !== staff.id));
    const list = await call(admin, 'GET', `/users?role=STUDENT,PARENT&page=1&q=${tag}`);
    check('same number as the list on the page', list.json.total === 4, list.json.total);

    section('Preview');
    const pre = (await call(admin, 'POST', '/admin/broadcasts/preview', { ...text, userIds, leadIds })).json;
    check('counts who gets it', pre.total === 4, pre.total);
    check('counts who is skipped and why', pre.skipped.optedOut === 1 && pre.skipped.duplicate === 2 && pre.skipped.noEmail === 1, pre.skipped);
    check('one sample per language', pre.samples.map((s: any) => `${s.lang}${s.count}`).join() === 'en3,ar1', pre.samples.map((s: any) => `${s.lang}${s.count}`));
    check('nothing was sent', inbox.length === 0);
    const bad = await Promise.all([{ subjectEn: 'x' }, {}, { subjectEn: 'Hi', bodyEn: 'Class at [DAY/TIME]' }].map((b) => call(admin, 'POST', '/admin/broadcasts/preview', { ...b, userIds, leadIds })));
    check('refuses half-written, empty and unfilled [BRACKETS]', bad.every((r) => r.status === 400), bad.map((r) => r.status));

    section('Test email');
    await call(admin, 'POST', '/admin/broadcasts/test', text);
    check('both languages, only to the admin', inbox.length === 2 && inbox.every((m) => m.to === 'sara@codiq.app'));
    inbox.length = 0;

    section('Send');
    reject.set(at('lead'), { status: 422, body: 'bad address', times: 1 });
    reject.set(at('last'), { status: 429, body: 'rate_limit_exceeded', times: 1 });
    const body = { ...text, userIds, leadIds, requestId: id('a') };
    const twice = await Promise.all([call(admin, 'POST', '/admin/broadcasts', body), call(admin, 'POST', '/admin/broadcasts', body)]);
    const bid = twice[0].json.id;
    check('two clicks make one email', twice.every((r) => r.status === 201 && r.json.id === bid), twice.map((r) => r.status));
    check('finishes', await done(bid));
    check('each person got exactly one', inbox.map((m) => m.to).sort().join() === [at('adam'), at('last'), at('mona')].sort().join(), inbox.map((m) => m.to));
    const get = (n: string) => inbox.find((m) => m.to === at(n))!;
    check('Arabic account gets Arabic', get('mona').subject === `أخبار ${tag}` && get('mona').html.includes('dir="rtl"') && get('mona').text.startsWith('أهلاً Mona'));
    check('the name is filled in and escaped', get('adam').subject === `News ${tag} for Adam <b>$&</b>` && get('adam').html.includes('Hello Adam &lt;b&gt;$&amp;&lt;/b&gt;') && !get('adam').html.includes('<script>'));
    check('links are clickable without the full stop', get('adam').html.includes('<a href="https://codiq.academy/pricing"'));
    check('a "too fast" answer is tried again by itself', !!get('last'));
    const failed = (await rows(bid)).filter((r) => r.status === 'FAILED');
    check('a refused address is marked failed with the reason', failed.length === 1 && failed[0].email === at('lead') && failed[0].error === 'bad address', failed);
    await call(admin, 'POST', `/admin/broadcasts/${bid}/retry`);
    check('try again sends only that one', (await done(bid)) && inbox.length === 4 && inbox[3].to === at('lead'), inbox.length);
    check('every email carries its own key', new Set(inbox.map((m) => m.key)).size === 4 && inbox.every((m) => m.key?.startsWith('broadcast-')));

    section('Same text again');
    const again = await call(admin, 'POST', '/admin/broadcasts', { ...body, requestId: id('b') });
    check('nobody gets it twice', again.status === 400 && inbox.length === 4, again.json);

    section('Unsubscribe');
    const token = (await rows(bid)).find((r) => r.email === at('mona'))!.token;
    check('the link and the one-click header are there', get('mona').text.includes(`/unsubscribe/${token}`) && !!get('mona').headers?.['List-Unsubscribe']?.includes(`/api/unsubscribe/${token}`) && get('mona').headers?.['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
    const look = await call(null, 'GET', `/unsubscribe/${token}`);
    check('opening the link changes nothing and hides the address', look.json.done === false && !look.json.email.includes('mona'), look.json);
    const oneClick = await fetch(`${API}/api/unsubscribe/${token}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
    check('the mail app\'s own button works', oneClick.status === 200 && (await call(null, 'GET', `/unsubscribe/${token}`)).json.done === true, oneClick.status);
    check('a wrong link is refused', (await call(null, 'POST', '/unsubscribe/nope')).status === 404);
    check('class reminders stay on', (await prisma.user.findUniqueOrThrow({ where: { id: mona.id } })).emailNotifications === true);
    const next = { subjectEn: `Only English ${tag}`, bodyEn: 'Hi {name}' };
    const p2 = (await call(admin, 'POST', '/admin/broadcasts/preview', { ...next, userIds, leadIds })).json;
    check('left out of the next email', p2.total === 3 && p2.skipped.optedOut === 2, p2);

    section('Stop, and unsubscribing while it is being sent');
    inbox.length = 0;
    const many = await Promise.all(Array.from({ length: 8 }, (_, i) => user(`Bulk${i}`)));
    const s = (await call(admin, 'POST', '/admin/broadcasts', { ...next, userIds: many.map((u) => u.id), leadIds: [], requestId: id('c') })).json.id;
    const lastRow = (await prisma.broadcastRecipient.findMany({ where: { broadcastId: s }, orderBy: { id: 'desc' }, take: 1 }))[0];
    await call(null, 'POST', `/unsubscribe/${lastRow.token}`);
    await until(async () => inbox.length >= 2);
    const stop = await call(admin, 'POST', `/admin/broadcasts/${s}/stop`);
    await done(s); await new Promise((ok) => setTimeout(ok, 1500));
    check('stops the rest', stop.json.stopped > 0 && inbox.length + stop.json.stopped === 8, [inbox.length, stop.json]);
    inbox.length = 0;
    await prisma.broadcastRecipient.updateMany({ where: { id: lastRow.id }, data: { status: 'FAILED' } });
    await call(admin, 'POST', `/admin/broadcasts/${s}/retry`); await done(s);
    check('someone who unsubscribed meanwhile is not emailed', inbox.length === 0 && (await prisma.broadcastRecipient.findUniqueOrThrow({ where: { id: lastRow.id } })).status === 'STOPPED');
    const hist = (await call(admin, 'GET', '/admin/broadcasts')).json;
    const h = hist.items.find((x: any) => x.id === bid);
    check('the history adds up', hist.ready === true && h.sent === 4 && h.failed === 0 && h.waiting === 0, h);

    section('Existing emails still go out');
    inbox.length = 0;
    await call(null, 'POST', '/auth/forgot-password', { email: 'omar@codiq.app' });
    check('password reset', await until(async () => inbox.some((m) => m.to === 'omar@codiq.app')));
  } finally {
    await prisma.broadcast.deleteMany({ where: { requestId: { contains: tag } } });
    await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${tag}@example.test` } } });
    await prisma.$disconnect(); fake.close();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
