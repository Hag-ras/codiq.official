/*
 * Makes the 480p copy of class recordings that only exist in one size, so the player can offer a quality menu.
 *   node backend/scripts/make-480p.cjs
 * Uses ffmpeg on this computer (no LiveKit minutes). It only adds "<name>.480p.mp4" beside a recording;
 * it never changes or deletes an existing file. Safe to run again: recordings that have the copy are skipped.
 * Storage keys are read from S3_ACCESS_KEY / S3_SECRET_KEY, or asked for here (what you type is not shown or saved).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { execFileSync, spawnSync } = require('child_process');
const { pipeline } = require('stream/promises');
const { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const ENDPOINT = process.env.S3_ENDPOINT || 'https://bba39b4d599f378f4a5a1c6121cf179e.r2.cloudflarestorage.com';
const BUCKET = process.env.S3_BUCKET || 'codiq-videos';
const RENDITION = /\.\d{3,4}p\.mp4$/;

/** Asks one question; with hidden=true nothing typed or pasted appears on screen. */
function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer.trim()); });
    if (hidden) rl._writeToOutput = () => {};
  });
}
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
const heightOf = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=height', '-of', 'csv=p=0', file]).toString().trim());

(async () => {
  if (spawnSync('ffmpeg', ['-version']).status !== 0) throw new Error('ffmpeg is not installed on this computer');
  const accessKeyId = process.env.S3_ACCESS_KEY || (await ask('R2 Access Key ID (hidden): ', true));
  const secretAccessKey = process.env.S3_SECRET_KEY || (await ask('R2 Secret Access Key (hidden): ', true));
  if (!accessKeyId || !secretAccessKey) throw new Error('Both keys are needed');
  const s3 = new S3Client({ endpoint: ENDPOINT, region: 'auto', forcePathStyle: true, credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });

  const all = new Map();
  let token;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: 'recording/', ContinuationToken: token }));
    for (const o of page.Contents || []) all.set(o.Key, o.Size);
    token = page.NextContinuationToken;
  } while (token);

  const todo = [...all.keys()].filter((k) => k.endsWith('.mp4') && !RENDITION.test(k) && !all.has(k.replace(/\.mp4$/, '.480p.mp4')));
  if (!todo.length) { console.log('Every recording already has its 480p copy. Nothing to do.'); return; }
  console.log(`\n${todo.length} recording(s) without a 480p copy:`);
  for (const k of todo) console.log(`  ${k}  (${mb(all.get(k))})`);
  if (!process.argv.includes('--yes') && (await ask('\nMake the copies now? (y/n): ')).toLowerCase() !== 'y') { console.log('Nothing changed.'); return; }

  let failed = 0;
  for (const key of todo) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codiq-480p-'));
    const input = path.join(dir, 'in.mp4'), output = path.join(dir, 'out.mp4');
    try {
      console.log(`\n${key}\n  downloading…`);
      const got = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
      await pipeline(got.Body, fs.createWriteStream(input));
      const height = heightOf(input);
      if (!(height > 480)) { console.log(`  skipped: it is already ${height || 'of unknown size'}p`); continue; }
      console.log(`  shrinking from ${height}p to 480p (this can take a few minutes)…`);
      const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-stats', '-i', input, '-vf', 'scale=-2:480', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '1200k', '-maxrate', '1300k', '-bufsize', '2400k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('ffmpeg failed');
      const size = fs.statSync(output).size;
      console.log(`\n  uploading ${mb(size)}…`);
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key.replace(/\.mp4$/, '.480p.mp4'), Body: fs.createReadStream(output), ContentLength: size, ContentType: 'video/mp4' }));
      console.log('  done');
    } catch (e) {
      failed++;
      console.log(`  FAILED: ${e.message}`);
    } finally {
      for (const f of [input, output]) if (fs.existsSync(f)) fs.unlinkSync(f);
      fs.rmdirSync(dir);
    }
  }
  console.log(failed ? `\nFinished with ${failed} failure(s). Run it again to retry them.` : '\nAll done. Reload a recording page to see the 480p choice.');
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(`\n${e.name === 'InvalidAccessKeyId' || e.name === 'SignatureDoesNotMatch' || e.name === 'AccessDenied' ? 'Cloudflare refused the keys: ' : ''}${e.message}`); process.exit(1); });
