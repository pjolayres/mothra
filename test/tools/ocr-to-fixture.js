// Runs the app's exact OCR settings in Node and saves the result as a fixture
// for unit tests:   npm run ocr -- path/to/screenshot.png [more images...]
// Output: test/fixtures/ocr/<name>.json (or next to the image with --out-dir).
//
// Real screenshots contain personal data. Keep them in test/fixtures/private/
// (git-ignored) and only commit fixtures made from synthetic samples, or
// anonymise the JSON first.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { wordsFromTesseract, groupLines } from '../../docs/js/recognition/lines.js';
import { OCR_PARAMS } from '../../docs/js/ocr-params.js';

const require = createRequire(import.meta.url);
const { createWorker, OEM } = require('tesseract.js');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  let i = 2;
  while (i < b.length) {
    const m = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc3) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error(`Unknown image format: ${file}`);
}

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out-dir');
const outDir = outIdx >= 0 ? args.splice(outIdx, 2)[1] : path.join(root, 'test/fixtures/ocr');
if (!args.length) { console.log('usage: npm run ocr -- <image> [...] [--out-dir dir]'); process.exit(1); }

const worker = await createWorker('eng', OEM.LSTM_ONLY, { langPath: path.join(root, 'docs/vendor/tesseract'), cacheMethod: 'none' });
await worker.setParameters(OCR_PARAMS);
for (const f of args) {
  const { data } = await worker.recognize(f, {}, { blocks: true });
  const { width, height } = imageSize(f);
  const lines = groupLines(wordsFromTesseract(data));
  const out = path.join(outDir, path.basename(f).replace(/\.\w+$/, '.json'));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ name: path.basename(f), width, height, lines }, null, 0) + '\n');
  console.log(`\n${path.relative(process.cwd(), out)} (${width}×${height})`);
  for (const l of lines) console.log('  ' + l.text);
}
await worker.terminate();
