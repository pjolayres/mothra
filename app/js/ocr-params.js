// Tesseract settings shared by the app (ocr.js) and the Node fixture tool
// (test/tools/ocr-to-fixture.js), so tests see exactly what phones see.
// PSM 11 = sparse text: keeps thumbnails and badges from being glued onto
// real text; lines are rebuilt in recognition/lines.js.
export const OCR_PARAMS = { tessedit_pageseg_mode: '11', user_defined_dpi: '300' };
