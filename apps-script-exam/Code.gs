/*
 * Codiq protected exam, Google Apps Script version. See README.md.
 * The questions and answers live in Questions.gs. Answers never leave the server.
 *
 * Every function WITHOUT a trailing underscore can be called from the exam page by anyone who has the link,
 * so keep new helpers private (name_) unless the page really needs them.
 */
var GRACE_MS = 15000;
var SAME_EVENT_MS = 2000;
var AWAY = ['TAB_HIDDEN', 'FOCUS_LOST', 'FULLSCREEN_EXIT'];
var EVENTS = AWAY.concat(['SCREENSHOT_KEY', 'COPY', 'CUT', 'PASTE', 'RIGHT_CLICK', 'PRINT', 'NO_FULLSCREEN', 'RELOADED']);
var NOT_COUNTED = ['NO_FULLSCREEN', 'RELOADED'];
var ATTEMPT_COLS = ['key', 'name', 'token', 'started', 'deadline', 'violations', 'submitted', 'reason', 'layout', 'answers', 'lastEvent', 'lastEventAt'];
var GREEN = '#d9ead3', RED = '#f4cccc', AMBER = '#fff2cc';

/* ---------- setup ---------- */

/** Run once from the editor. Works in a standalone script. Running it again changes nothing; a new EXAM.id makes new files. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var done = props.getProperty('exam:' + EXAM.id);
  if (done) {
    Logger.log('Already set up. ' + done);
    return JSON.parse(done);
  }
  checkQuestions_();
  var name = EXAM.title + ' (' + EXAM.id + ')';
  var ss = SpreadsheetApp.create(name + ' grades');
  var grades = ss.getSheets()[0].setName('Grades');
  var head = ['Submitted', 'Name', 'MCQ score', 'Written score', 'Total', 'Out of', 'Violations', 'How it ended', 'Source']
    .concat(EXAM.questions.map(function (q, i) { return 'Q' + (i + 1) + ': ' + q.text; }));
  grades.getRange(1, 1, 1, head.length).setValues([head.map(safe_)]).setFontWeight('bold');
  grades.setFrozenRows(1);
  ss.insertSheet('Alerts').appendRow(['Time', 'Name', 'Event', 'Violation count']);
  ss.insertSheet('Attempts').appendRow(ATTEMPT_COLS);

  var form = FormApp.create(name);
  form.setDescription('Record of the answers. Do NOT share this form: students use the protected exam page.');
  form.addTextItem().setTitle('Full name').setRequired(true);
  EXAM.questions.forEach(function (q, i) {
    var title = (i + 1) + '. ' + q.text;
    if (q.type === 'mcq') form.addMultipleChoiceItem().setTitle(title).setChoiceValues(q.options);
    else form.addParagraphTextItem().setTitle(title);
  });

  ScriptApp.newTrigger('onExamFormSubmit').forForm(form).onFormSubmit().create();
  ScriptApp.newTrigger('closeExpiredAttempts').timeBased().everyMinutes(5).create();
  var info = { sheet: ss.getId(), form: form.getId(), sheetUrl: ss.getUrl(), formEditUrl: form.getEditUrl() };
  props.setProperty('exam:' + EXAM.id, JSON.stringify(info));
  Logger.log('Grades spreadsheet: ' + info.sheetUrl);
  Logger.log('Form (keep private): ' + info.formEditUrl);
  Logger.log('Now deploy as a web app and share that link with students.');
  return info;
}

function checkQuestions_() {
  var problems = [];
  EXAM.questions.forEach(function (q, i) {
    if (q.type === 'mcq') {
      if (!(q.answer >= 0 && q.answer < q.options.length)) problems.push('Q' + (i + 1) + ': bad answer');
    } else if (gradeWritten_(q.modelAnswer, q).fraction !== 1) problems.push('Q' + (i + 1) + ': the model answer would not get full marks');
  });
  if (problems.length) throw new Error(problems.join('; '));
}

function files_() {
  var info = PropertiesService.getScriptProperties().getProperty('exam:' + EXAM.id);
  if (!info) throw new Error('The exam is not set up yet. Run setup() first.');
  return JSON.parse(info);
}
function sheet_(name) { return SpreadsheetApp.openById(files_().sheet).getSheetByName(name); }
/** Text that starts like a formula must stay text in a spreadsheet. */
function safe_(v) { return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v; }

/* ---------- web page ---------- */

function doGet() {
  var page = HtmlService.createTemplateFromFile('Exam');
  page.info = JSON.stringify({ title: EXAM.title, subject: EXAM.subject, minutes: EXAM.minutes, maxViolations: EXAM.maxViolations, questions: EXAM.questions.length, marks: outOf_() }).replace(/</g, '\\u003c');
  return page.evaluate().setTitle(EXAM.title).addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** One attempt per name. The same browser (same token) comes back to it with the same deadline. */
function startExam(name, token) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return locked_(function () {
    var a = token ? findAttempt_('token', String(token)) : null;
    if (!a) {
      if (name.split(' ').length < 2) throw new Error('Write your full name (first and family name).');
      var key = nameKey_(name);
      var old = findAttempt_('key', key);
      if (old) {
        // An empty token cell is the teacher letting this student continue on another device
        if (old.token || old.submitted) throw new Error('An exam was already taken under this name. Ask your teacher.');
        old.token = Utilities.getUuid();
        saveAttempt_(old);
        a = old;
      } else {
        var now = Date.now();
        a = { key: key, name: name, token: Utilities.getUuid(), started: now, deadline: now + EXAM.minutes * 60000, violations: 0, submitted: '', reason: '', layout: makeLayout_(), answers: {}, lastEvent: '', lastEventAt: 0 };
        sheet_('Attempts').appendRow(row_(a));
        a.row = sheet_('Attempts').getLastRow();
      }
    }
    if (!a.submitted && Date.now() >= a.deadline) finish_(a, 'Time ran out');
    return a.submitted ? { submitted: true, reason: a.reason } : paper_(a);
  });
}

function saveAnswers(token, sent) {
  return during_(token, function (a) { merge_(a, sent); saveAttempt_(a); });
}

function logEvent(token, kind) {
  if (EVENTS.indexOf(kind) < 0) throw new Error('Unknown event');
  return during_(token, function (a) {
    var group = AWAY.indexOf(kind) >= 0 ? 'AWAY' : kind;
    if (a.lastEvent === group && Date.now() - a.lastEventAt < SAME_EVENT_MS) return;
    a.lastEvent = group;
    a.lastEventAt = Date.now();
    var counted = NOT_COUNTED.indexOf(kind) < 0;
    if (counted) a.violations++;
    var alerts = sheet_('Alerts');
    if (alerts.getLastRow() < 3000) alerts.appendRow([new Date(), safe_(a.name), counted ? kind : kind + ' (note)', a.violations]);
    saveAttempt_(a);
    if (counted && a.violations >= EXAM.maxViolations) finish_(a, 'Auto-submitted: too many violations');
  });
}

function submitExam(token, sent) {
  return during_(token, function (a) { merge_(a, sent); finish_(a, 'Submitted by the student'); });
}

/** Grades attempts that were abandoned. Runs on a timer. */
function closeExpiredAttempts() {
  locked_(function () {
    attempts_().forEach(function (a) { if (!a.submitted && Date.now() > a.deadline + GRACE_MS) finish_(a, 'Time ran out'); });
  });
}

function during_(token, work) {
  return locked_(function () {
    var a = token && findAttempt_('token', String(token));
    if (!a) throw new Error('This exam session is no longer valid. Reload the page.');
    if (!a.submitted && Date.now() > a.deadline + GRACE_MS) finish_(a, 'Time ran out');
    if (!a.submitted) work(a);
    return { submitted: !!a.submitted, reason: a.reason, violations: a.violations, remainingMs: Math.max(0, a.deadline - Date.now()) };
  });
}

function locked_(work) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var out = work();
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- attempts ---------- */

function row_(a) {
  return ATTEMPT_COLS.map(function (c) { return c === 'layout' || c === 'answers' ? JSON.stringify(a[c]) : safe_(a[c]); });
}
function attempts_() {
  return sheet_('Attempts').getDataRange().getValues().slice(1).map(function (r, i) {
    var a = { row: i + 2 };
    ATTEMPT_COLS.forEach(function (c, n) { a[c] = r[n]; });
    a.layout = JSON.parse(a.layout || '{}');
    a.answers = JSON.parse(a.answers || '{}');
    ['started', 'deadline', 'violations', 'lastEventAt'].forEach(function (c) { a[c] = Number(a[c]) || 0; });
    return a;
  });
}
function findAttempt_(field, value) {
  return attempts_().filter(function (a) { return String(a[field]) === value; })[0] || null;
}
function saveAttempt_(a) {
  sheet_('Attempts').getRange(a.row, 1, 1, ATTEMPT_COLS.length).setValues([row_(a)]);
}
/** The same name written with extra spaces, capitals, punctuation or Arabic spelling variants is one student. */
function nameKey_(name) {
  return 'n:' + clean_(name).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function shuffle_(list) {
  var a = list.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1)), t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}
function makeLayout_() {
  var of = function (type) { return shuffle_(EXAM.questions.map(function (q, i) { return i; }).filter(function (i) { return EXAM.questions[i].type === type; })); };
  var options = {};
  EXAM.questions.forEach(function (q, i) { if (q.type === 'mcq') options[i] = shuffle_(q.options.map(function (o, n) { return n; })); });
  return { order: of('mcq').concat(of('written')), options: options };
}

/** What the page receives. No answers, model answers or key ideas. */
function paper_(a) {
  var shown = {};
  Object.keys(a.answers).forEach(function (i) {
    shown[i] = typeof a.answers[i] === 'number' ? a.layout.options[i].indexOf(a.answers[i]) : a.answers[i];
  });
  return {
    submitted: false, token: a.token, name: a.name, remainingMs: Math.max(0, a.deadline - Date.now()), violations: a.violations, answers: shown,
    questions: a.layout.order.map(function (i) {
      var q = EXAM.questions[i];
      return { id: String(i), type: q.type, text: q.text, marks: q.marks || 1, hint: q.hint || '', options: q.type === 'mcq' ? a.layout.options[i].map(function (n) { return q.options[n]; }) : null };
    })
  };
}

function merge_(a, sent) {
  EXAM.questions.forEach(function (q, i) {
    if (!sent || !Object.prototype.hasOwnProperty.call(sent, i)) return;
    var v = sent[i];
    if (v === null || v === '') delete a.answers[i];
    else if (q.type === 'mcq' && a.layout.options[i][v] !== undefined && typeof v === 'number') a.answers[i] = a.layout.options[i][v];
    else if (q.type === 'written' && typeof v === 'string') a.answers[i] = v.slice(0, 2000);
  });
}

/* ---------- grading ---------- */

function outOf_() { return EXAM.questions.reduce(function (n, q) { return n + (q.marks || 1); }, 0); }

function grade_(answers) {
  var mcq = 0, written = 0;
  var cells = EXAM.questions.map(function (q, i) {
    var marks = q.marks || 1, a = answers[i], score, note, text;
    if (q.type === 'mcq') {
      score = a === q.answer ? marks : 0;
      mcq += score;
      text = typeof a === 'number' ? 'ABCDEF'.charAt(a) + '. ' + q.options[a] : '(not answered)';
      note = score ? 'Correct' : 'Correct answer: ' + 'ABCDEF'.charAt(q.answer) + '. ' + q.options[q.answer];
    } else {
      var g = gradeWritten_(typeof a === 'string' ? a : '', q);
      score = g.fraction * marks;
      written += score;
      text = a || '(not answered)';
      note = 'Mark: ' + score + ' of ' + marks + ' (' + g.found + ' of ' + g.needed + ' key ideas)\nModel answer: ' + q.modelAnswer;
    }
    return { text: text, note: note, color: score === marks ? GREEN : score === 0 ? RED : AMBER };
  });
  return { mcq: mcq, written: written, total: mcq + written, cells: cells };
}

function writeGrade_(name, answers, violations, reason, source) {
  var g = grade_(answers);
  var sheet = sheet_('Grades');
  var values = [new Date(), name, g.mcq, g.written, g.total, outOf_(), violations, reason, source].concat(g.cells.map(function (c) { return c.text; }));
  sheet.appendRow(values.map(safe_));
  var range = sheet.getRange(sheet.getLastRow(), 10, 1, g.cells.length);
  range.setBackgrounds([g.cells.map(function (c) { return c.color; })]);
  range.setNotes([g.cells.map(function (c) { return c.note; })]);
}

function finish_(a, reason) {
  writeGrade_(a.name, a.answers, a.violations, reason, 'Protected page');
  a.submitted = Date.now();
  a.reason = reason;
  saveAttempt_(a);
  record_(a);
}

/** Copies the answers into the Google Form too. A script submission does not fire the form's submit trigger. */
function record_(a) {
  try {
    var form = FormApp.openById(files_().form), items = form.getItems();
    var response = form.createResponse().withItemResponse(items[0].asTextItem().createResponse(a.name));
    EXAM.questions.forEach(function (q, i) {
      var v = a.answers[i];
      if (v === undefined) return;
      var item = items[i + 1];
      response.withItemResponse(q.type === 'mcq' ? item.asMultipleChoiceItem().createResponse(q.options[v]) : item.asParagraphTextItem().createResponse(v));
    });
    response.submit();
  } catch (e) {
    console.error('The grade is saved, but the form copy failed: ' + e.message);
  }
}

/** Fires only when somebody fills in the Google Form itself, which skips every protection, so it is flagged. */
function onExamFormSubmit(e) {
  if (!e || !e.response || typeof e.response.getItemResponses !== 'function') return;
  if (e.source.getId() !== files_().form) return;
  var form = e.source.getItems(), answers = {}, name = '';
  e.response.getItemResponses().forEach(function (r) {
    var index = form.map(function (it) { return it.getId(); }).indexOf(r.getItem().getId());
    if (index === 0) name = String(r.getResponse());
    if (index < 1) return;
    var q = EXAM.questions[index - 1], v = r.getResponse();
    answers[index - 1] = q.type === 'mcq' ? q.options.indexOf(v) : String(v);
  });
  locked_(function () {
    writeGrade_(name, answers, 0, 'Filled in the form directly', 'Google Form (NOT protected)');
    sheet_('Alerts').appendRow([new Date(), safe_(name), 'FORM_USED_DIRECTLY', 0]);
  });
}

/* ---------- written answers: key ideas with synonyms, no AI service ---------- */

var STOP = ('a an the is are was were be been being am of to in on at for and or it its this that these those with by as from so then their they them he she we you your can will would which what who into if do does did has have had').split(' ');
var NEGATORS = ['not', 'no', 'never', 'without', 'cannot', 'cant', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'wont', 'لا', 'ليس', 'ليست', 'مش', 'غير', 'بدون', 'لن', 'لم'];
var NO_ANSWER = /^(i (really )?(do ?not|dont) know|i have no idea|no idea|idk|not sure|dont know|لا اعرف|مش عارف|لا ادري)(?![a-z])/;

function clean_(text) {
  return String(text).normalize('NFKC').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[’']/g, '');
}
function stem_(w) {
  if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
  var s = w;
  if (s.length > 4 && /ies$/.test(s)) s = s.slice(0, -3) + 'y';
  else if (s.length > 5 && /ing$/.test(s)) s = s.slice(0, -3);
  else if (s.length > 4 && /ed$/.test(s)) s = s.slice(0, -2);
  else if (s.length > 4 && /(ss|x|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (/s$/.test(s) && !/ss$/.test(s)) s = s.slice(0, -1);
  if (s.length > 3 && /e$/.test(s)) s = s.slice(0, -1);
  if (s.length > 3 && s[s.length - 1] === s[s.length - 2] && 'lsz'.indexOf(s[s.length - 1]) < 0) s = s.slice(0, -1);
  return s;
}
function tokens_(s) {
  return s.split(/[^\p{L}\p{N}+#]+/u).filter(function (w) { return w && STOP.indexOf(w) < 0; }).map(function (w) { return NEGATORS.indexOf(w) >= 0 ? w : stem_(w); });
}
function clauses_(text) {
  return clean_(text).split(/[.,;:!?\n،؛؟()]+|\bbut\b|\bwhereas\b/).map(tokens_).filter(function (c) { return c.length; });
}
function same_(a, b) {
  if (a === b) return true;
  if (a.length < 6 || b.length < 6 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  var i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  var long = a.length > b.length ? a : b, short = long === a ? b : a;
  return long.slice(i + 1) === short.slice(i);
}
/* A word of a wording written with a trailing * ("communicat*") also matches any word that starts that way. */
function wanted_(phrase) {
  var out = [];
  clean_(phrase).split(/\s+/).forEach(function (part) {
    tokens_(part).forEach(function (w) { out.push(/\*$/.test(part) ? w + '*' : w); });
  });
  return out;
}
function fits_(said, want) { return /\*$/.test(want) ? said.indexOf(want.slice(0, -1)) === 0 : same_(said, want); }
function saysPhrase_(answer, phrase) {
  var want = wanted_(phrase);
  if (!want.length) return false;
  var negative = want.some(function (w) { return NEGATORS.indexOf(w.replace('*', '')) >= 0; });
  return answer.some(function (clause) {
    for (var start = 0; start < clause.length; start++) {
      var window = clause.slice(start, start + want.length + 3), used = [];
      var all = want.every(function (w) {
        for (var n = 0; n < window.length; n++) if (used.indexOf(n) < 0 && fits_(window[n], w)) { used.push(n); return true; }
        return false;
      });
      if (!all) continue;
      if (negative) return true;
      var first = start + Math.min.apply(null, used), last = start + Math.max.apply(null, used);
      if (!clause.slice(Math.max(0, first - 3), last).some(function (t) { return NEGATORS.indexOf(t) >= 0; })) return true;
    }
    return false;
  });
}
/* True when the answer says nothing the question did not already say. */
function echoes_(answer, question) {
  var asked = tokens_(clean_(question));
  var said = tokens_(clean_(answer)).filter(function (w, i, all) { return all.indexOf(w) === i; });
  return said.length > 3 && said.filter(function (w) { return asked.some(function (a) { return same_(w, a); }); }).length >= said.length * 0.9;
}
function gradeWritten_(answer, q) {
  var full = Math.min(Math.max(q.full || q.ideas.length, 1), q.ideas.length);
  var half = q.half !== undefined ? q.half : full > 1 ? Math.ceil(full / 2) : 0;
  var text = clean_(answer).replace(/\s+/g, ' ').trim();
  if (!text || NO_ANSWER.test(text) || (q.text && echoes_(answer, q.text))) return { fraction: 0, found: 0, needed: full };
  var parts = clauses_(answer);
  var found = q.ideas.filter(function (wordings) { return wordings.some(function (w) { return saysPhrase_(parts, w); }); }).length;
  return { fraction: found >= full ? 1 : half > 0 && found >= half ? 0.5 : 0, found: found, needed: full };
}
