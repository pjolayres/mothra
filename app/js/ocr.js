// On-device OCR with Tesseract.js. Engine files are served from ./vendor and
// cached by the service worker on first use, so later scans work offline.

import { wordsFromTesseract, groupLines } from './recognition/lines.js';
import { OCR_PARAMS } from './ocr-params.js';

const BASE = new URL('../vendor/tesseract/', import.meta.url).href;
let workerP = null;
let progressCb = null;
let idleTimer = null;

function loadScript() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = BASE + 'tesseract.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load the OCR engine. Open the app once while online.'));
    document.head.append(s);
  });
}

function getWorker() {
  clearTimeout(idleTimer);
  if (!workerP) {
    workerP = (async () => {
      await loadScript();
      const T = window.Tesseract;
      const w = await T.createWorker('eng', T.OEM.LSTM_ONLY, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE,
        langPath: BASE.replace(/\/$/, ''),
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: (m) => progressCb?.(m),
      });
      await w.setParameters(OCR_PARAMS);
      return w;
    })().catch((e) => { workerP = null; throw e; });
  }
  return workerP;
}

function scheduleIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const p = workerP;
    workerP = null;
    try { (await p)?.terminate(); } catch { /* ignore */ }
  }, 120000);
}

async function toCanvas(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    bmp = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not open this image.'));
      img.src = URL.createObjectURL(file);
    });
  }
  const max = 2400;
  const w0 = bmp.width, h0 = bmp.height;
  const scale = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * scale);
  c.height = Math.round(h0 * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

// Returns { lines, width, height, text }
export async function ocrImage(file, onProgress) {
  const canvas = await toCanvas(file);
  progressCb = (m) => {
    if (m.status === 'recognizing text') onProgress?.(`Reading text… ${Math.round(m.progress * 100)}%`, m.progress);
    else if (/loading|initializ/i.test(m.status)) onProgress?.('Loading OCR engine…', 0);
  };
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
    const lines = groupLines(wordsFromTesseract(data));
    return { lines, width: canvas.width, height: canvas.height, text: lines.map((l) => l.text).join('\n') };
  } finally {
    progressCb = null;
    scheduleIdle();
  }
}

// Downloads the engine now so OCR works later without a connection.
export async function warmUp() {
  await getWorker();
  scheduleIdle();
}
