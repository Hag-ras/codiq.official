import { join } from 'path';
import PDFDocument from 'pdfkit';
import { Exam, ExamQuestion } from '@prisma/client';
import { Rubric } from './grading';

const INK = '#1c1d21', MUTED = '#6b6a66', BLUE = '#2b62b3', LINE = '#cfcac0';
const letter = (i: number) => String.fromCharCode(65 + i);

/** A4 question paper (name line and answer space), or the separate model answers. */
export function examPdf(exam: Exam, questions: ExamQuestion[], answers: boolean): Promise<Buffer> {
  const fonts = join(process.cwd(), 'assets', 'fonts');
  const doc = new PDFDocument({ size: 'A4', margin: 54, bufferPages: true, info: { Title: `${exam.title}${answers ? ' (model answers)' : ''}`, Author: 'Codiq' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((ok, fail) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => ok(Buffer.concat(chunks))); doc.on('error', fail); });
  doc.registerFont('R', join(fonts, 'DejaVuSans.ttf')).registerFont('B', join(fonts, 'DejaVuSans-Bold.ttf'));
  const left = 54, width = doc.page.width - 108, bottom = () => doc.page.height - 66;
  const room = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };
  const write = (text: string, font: 'R' | 'B', size: number, color = INK, indent = 0) => doc.font(font).fontSize(size).fillColor(color).text(text, left + indent, doc.y, { width: width - indent });
  const height = (text: string, font: 'R' | 'B', size: number, indent = 0) => doc.font(font).fontSize(size).heightOfString(text, { width: width - indent });
  const rule = (y: number) => doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.7).strokeColor(LINE).stroke();

  const total = questions.reduce((n, q) => n + q.marks, 0);
  write('codiq', 'B', 12, BLUE);
  write(exam.title, 'B', 18);
  write(answers ? `${exam.subject}  |  Model answers` : `${exam.subject}  |  Time: ${exam.durationMin} minutes  |  Total: ${total} marks`, 'R', 10, MUTED);
  doc.y += 14;
  if (!answers) {
    write('Name: ........................................................................', 'R', 11);
    doc.y += 10;
  }
  rule(doc.y);
  doc.y += 14;

  let n = 0;
  for (const [kind, heading] of [['MCQ', 'Multiple choice'], ['WRITTEN', 'Comprehension']] as const) {
    const part = questions.filter((q) => q.kind === kind);
    if (!part.length) continue;
    room(110);
    write(`${heading} (${part.reduce((s, q) => s + q.marks, 0)} marks)`, 'B', 13, BLUE);
    doc.y += 8;
    for (const q of part) {
      const head = `${++n}. ${q.text}  [${q.marks}]`;
      const hint = q.hint ? `Hint: ${q.hint}` : '';
      const rubric = q.rubric as unknown as Rubric | null;
      const ideas = rubric ? `Key ideas: ${rubric.ideas.map((i) => i[0].replace(/\*/g, '')).join('; ')}` : '';
      const body = kind === 'MCQ'
        ? (answers ? height(`Answer: ${letter(q.correctIndex!)}. ${q.options[q.correctIndex!]}`, 'R', 10.5, 18) : q.options.reduce((s, o, i) => s + height(`${letter(i)}. ${o}`, 'R', 10.5, 18) + 3, 0))
        : answers ? height(q.modelAnswer!, 'R', 10.5, 18) + height(ideas, 'R', 9, 18) + 6 : 4 * 24;
      room(height(head, 'B', 11) + (hint ? height(hint, 'R', 9, 18) + 4 : 0) + body + 14);
      write(head, 'B', 11);
      doc.y += 4;
      if (hint) { write(hint, 'R', 9, MUTED, 18); doc.y += 4; }
      if (kind === 'MCQ') {
        if (answers) write(`Answer: ${letter(q.correctIndex!)}. ${q.options[q.correctIndex!]}`, 'R', 10.5, INK, 18);
        else q.options.forEach((o, i) => { write(`${letter(i)}. ${o}`, 'R', 10.5, INK, 18); doc.y += 3; });
      } else if (answers) {
        write(q.modelAnswer!, 'R', 10.5, INK, 18);
        doc.y += 4;
        write(ideas, 'R', 9, MUTED, 18);
      } else {
        for (let i = 0; i < 4; i++) { doc.y += 24; rule(doc.y); }
      }
      doc.y += 12;
    }
  }
  const pages = doc.bufferedPageRange().count;
  for (let i = 0; i < pages; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('R').fontSize(8.5).fillColor(MUTED).text(`Page ${i + 1} of ${pages}`, left, doc.page.height - 40, { width, align: 'center' });
  }
  doc.end();
  return done;
}
