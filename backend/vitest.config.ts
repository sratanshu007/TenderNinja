import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Reading sample PDFs starts Python (pdfplumber): on Windows the first start can take several
    // seconds (antivirus scan), so the default 5 s is too tight.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
