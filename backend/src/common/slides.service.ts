import { BadRequestException, Global, Injectable, Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { StorageService } from './infra.module';

const run = promisify(execFile);
const MAX_PPT_BYTES = 80 * 1024 * 1024;
export const isPresentation = (name: string) => /\.pptx?$/i.test(name);
export const isSlides = (m: { name: string; mimeType: string }) => m.mimeType === 'application/pdf' || isPresentation(m.name);

/**
 * The classroom draws PDF pages. A PowerPoint is converted once with LibreOffice, and the copy is stored
 * next to the original, which students still download untouched.
 */
@Injectable()
export class SlidesService {
  private log = new Logger('Slides');
  private busy = new Map<string, Promise<void>>();
  /** One conversion at a time: LibreOffice needs a lot of memory. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private storage: StorageService) {}

  /** A signed link to the PDF of this material, converting it first if it is a PowerPoint. */
  async url(m: { fileKey: string; name: string; mimeType: string }) {
    if (!isSlides(m)) throw new BadRequestException('These are not slides');
    if (!isPresentation(m.name)) return this.storage.downloadUrl(m.fileKey, m.name);
    const key = `${m.fileKey}.slides.pdf`;
    if (!(await this.storage.head(key))) await this.convert(m.fileKey, m.name, key);
    return this.storage.downloadUrl(key);
  }

  private convert(source: string, name: string, key: string) {
    let job = this.busy.get(key);
    if (!job) {
      job = this.queue.then(() => this.render(source, name, key));
      this.queue = job.catch(() => null);
      this.busy.set(key, job);
      void job.catch(() => null).finally(() => this.busy.delete(key));
    }
    return job;
  }

  private async render(source: string, name: string, key: string) {
    const info = await this.storage.head(source);
    if (!info) throw new BadRequestException('The PowerPoint file is missing');
    if (info.size > MAX_PPT_BYTES) throw new BadRequestException('This PowerPoint is too large to show in class (max 80 MB). Export it as a PDF instead.');
    const dir = await mkdtemp(join(tmpdir(), 'slides-'));
    try {
      const input = join(dir, /\.ppt$/i.test(name) ? 'deck.ppt' : 'deck.pptx');
      await writeFile(input, await this.storage.bytes(source));
      // Its own profile folder, so a running LibreOffice on the same machine does not get in the way
      await run(process.env.SOFFICE_PATH || 'soffice', [`-env:UserInstallation=${pathToFileURL(join(dir, 'profile'))}`, '--headless', '--convert-to', 'pdf', '--outdir', dir, input], { timeout: 180_000 });
      await this.storage.put(key, await readFile(join(dir, 'deck.pdf')), 'application/pdf');
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      this.log.error(`Could not convert ${source}: ${(e as Error).message}`);
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' && (e as Error).message.includes('spawn')) throw new ServiceUnavailableException('PowerPoint slides are not available on this server yet. Upload a PDF instead.');
      throw new BadRequestException('This PowerPoint could not be opened. Export it as a PDF and upload that.');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

@Global()
@Module({ providers: [SlidesService], exports: [SlidesService] })
export class SlidesModule {}
