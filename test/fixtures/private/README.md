# Private screenshots (not committed)

Put real screenshots here when developing a new screenshot format. Everything
in this folder except this README is ignored by git, because real screenshots
and their OCR output contain names, account numbers and purchases.

    npm run ocr -- test/fixtures/private/my-screenshot.jpg --out-dir test/fixtures/private

Committed tests use synthetic screenshots instead: `test/samples/*.html`,
rendered with `npm run samples`.
