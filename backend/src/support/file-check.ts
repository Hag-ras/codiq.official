import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FileCheck } from '@prisma/client';
// The package's index file runs a self-test when loaded on its own; the library file does not
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (data: Buffer, opts?: { max?: number }) => Promise<{ text: string }>;
import { StorageService } from '../common/infra.module';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_PDF = 20 * 1024 * 1024;
const MAX_TEXT = 300 * 1024;
const TEXT_CHUNK = 8_000; // characters per moderation input
const MAX_CHUNKS = 10;

/** Plain-English names for OpenAI's moderation categories. */
const LABEL: Record<string, string> = {
  sexual: 'sexual content', 'sexual/minors': 'sexual content involving minors', harassment: 'harassment', 'harassment/threatening': 'threats',
  hate: 'hate', 'hate/threatening': 'hateful threats', illicit: 'illegal activity', 'illicit/violent': 'violent illegal activity',
  'self-harm': 'self-harm', 'self-harm/intent': 'self-harm', 'self-harm/instructions': 'self-harm instructions',
  violence: 'violence', 'violence/graphic': 'graphic violence',
};

export type CheckResult = { check: FileCheck; note: string };
type ModInput = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/**
 * Checks chat files with OpenAI's free moderation API (omni-moderation-latest).
 * Images are checked directly; for PDFs and text files the text is checked (pictures inside a PDF are not).
 * Word, Excel and PowerPoint files, files that are too large, and anything that fails go to an admin (REVIEW),
 * so nothing unchecked is ever shown to students.
 */
@Injectable()
export class FileCheckService {
  private log = new Logger('FileCheck');
  private key: string | undefined;
  constructor(config: ConfigService, private storage: StorageService) {
    this.key = config.get<string>('OPENAI_API_KEY') || undefined;
  }

  async check(file: { key: string; type: string; size: number }): Promise<CheckResult> {
    if (!this.key) return { check: 'REVIEW', note: 'Automatic checking is off (no OPENAI_API_KEY). An admin needs to look at this file.' };
    const isImage = IMAGE_TYPES.includes(file.type);
    if (isImage && file.size > MAX_IMAGE) return { check: 'REVIEW', note: 'Image too large to check automatically (over 10 MB).' };
    if (file.type === 'application/pdf' && file.size > MAX_PDF) return { check: 'REVIEW', note: 'PDF too large to check automatically (over 20 MB).' };
    if (file.type === 'text/plain' && file.size > MAX_TEXT) return { check: 'REVIEW', note: 'Text file too large to check automatically.' };
    if (!isImage && file.type !== 'application/pdf' && file.type !== 'text/plain') return { check: 'REVIEW', note: 'Word, Excel and PowerPoint files are not checked automatically. An admin needs to look at it.' };

    try {
      const bytes = await this.storage.bytes(file.key);
      let inputs: ModInput[];
      let pdfNote = '';
      if (isImage) inputs = [{ type: 'image_url', image_url: { url: `data:${file.type};base64,${bytes.toString('base64')}` } }];
      else {
        const text = (file.type === 'application/pdf' ? (await pdfParse(bytes, { max: 50 })).text : bytes.toString('utf8')).replace(/\s+/g, ' ').trim();
        if (!text) return { check: 'REVIEW', note: 'No text found in this file (maybe a scanned PDF). An admin needs to look at it.' };
        const chunks: ModInput[] = [];
        for (let i = 0; i < text.length && chunks.length < MAX_CHUNKS; i += TEXT_CHUNK) chunks.push({ type: 'text', text: text.slice(i, i + TEXT_CHUNK) });
        inputs = chunks;
        if (file.type === 'application/pdf') pdfNote = ' Text checked; pictures inside the PDF were not.';
        if (text.length > TEXT_CHUNK * MAX_CHUNKS) pdfNote += ' Only the first part of a long document was checked.';
      }

      // One input per request keeps image and text results separate and within the API's limits
      const flagged = new Set<string>();
      for (const input of inputs) {
        const r = await fetch('https://api.openai.com/v1/moderations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
          body: JSON.stringify({ model: 'omni-moderation-latest', input: [input] }),
          signal: AbortSignal.timeout(60_000),
        });
        if (!r.ok) throw new Error(`OpenAI moderation ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const data = (await r.json()) as { results: { flagged: boolean; categories: Record<string, boolean> }[] };
        for (const res of data.results) if (res.flagged) for (const [c, on] of Object.entries(res.categories)) if (on) flagged.add(LABEL[c] ?? c);
      }
      if (flagged.size) return { check: 'FLAGGED', note: `Flagged for: ${[...flagged].join(', ')}.${pdfNote}`.slice(0, 300) };
      return { check: 'SAFE', note: `Nothing harmful found.${pdfNote}` };
    } catch (e) {
      this.log.error(`Check failed for ${file.key}: ${(e as Error).message}`);
      return { check: 'REVIEW', note: 'The automatic check failed. An admin needs to look at it.' };
    }
  }
}
