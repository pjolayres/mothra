// Turns Tesseract word boxes into reading-order lines.
// We OCR in "sparse text" mode (PSM 11) and rebuild lines ourselves: it keeps
// product thumbnails and badges from being glued onto real text.

export function wordsFromTesseract(data) {
  const words = [];
  for (const b of data.blocks || []) {
    for (const p of b.paragraphs || []) {
      for (const l of p.lines || []) {
        for (const w of l.words || []) {
          const t = (w.text || '').trim();
          if (!t) continue;
          words.push({ t, x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1, c: Math.round(w.confidence) });
        }
      }
    }
  }
  return words;
}

export function groupLines(words) {
  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const lines = [];
  for (const w of sorted) {
    const cy = (w.y0 + w.y1) / 2;
    const h = w.y1 - w.y0;
    let best = null;
    for (const l of lines) {
      const tol = Math.max(8, Math.min(h, l.h) * 0.5);
      const d = Math.abs(l.y - cy);
      if (d < tol && (!best || d < best.d)) best = { l, d };
    }
    if (best) {
      best.l.words.push(w);
    } else {
      lines.push({ y: cy, h, words: [w] });
    }
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.x0 - b.x0);
    l.x0 = l.words[0].x0;
    l.x1 = Math.max(...l.words.map((w) => w.x1));
    l.text = l.words.map((w) => w.t).join(' ');
  }
  return lines.sort((a, b) => a.y - b.y);
}

// Text of a line using only words that start at or right of minX.
export function textFrom(line, minX = 0) {
  return line.words.filter((w) => w.x0 >= minX).map((w) => w.t).join(' ');
}

// ---- page helpers used by profile detectors --------------------------------
// A "page" is { lines, width, height } for one screenshot.

export function pageText(page) {
  if (!page._text) page._text = page.lines.map((l) => l.text).join('\n');
  return page._text;
}

export function has(page, re) {
  return re.test(pageText(page));
}

export function countLines(page, re) {
  return page.lines.filter((l) => re.test(l.text)).length;
}
