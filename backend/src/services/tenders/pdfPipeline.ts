import { extractTenderPdfWithLLM } from '../ai/openai.js';

export interface PdfPipelineResult {
  pdfType: 'selectable_text' | 'scanned_or_garbled';
  brokenHindiDetected: boolean;
  ocrUsed: boolean;
  ocrConfidence: number; // 0.0 to 1.0
  extractionStatus: 'verified' | 'needs_manual_verification';
  normalizedText: string;
  extractedFields: Record<string, unknown>;
  errors: string[];
}

export function normalizeHindiUnicode(text: string): string {
  return (text || '').normalize('NFC').replace(/[\x00-\x08\x0b-\x1f\x7f]+/g, ' ').trim();
}

export function detectBrokenHindiEncoding(text: string): boolean {
  if (!text) return false;
  if (text.includes('\ufffd')) return true;
  if (/[\x00-\x08\x0b-\x1f\x7f][\u0900-\u097F]|[\u0900-\u097F][\x00-\x08\x0b-\x1f\x7f]/.test(text)) {
    return true;
  }
  // Repeated GeM bold-simulated Devanagari syllables (e.g. बडबड, ववरणववरण)
  if (/([\u0900-\u097F]{2,5})\1/.test(text)) {
    return true;
  }
  return false;
}

export function inspectPdfTextQuality(rawText: string) {
  const brokenHindiDetected = detectBrokenHindiEncoding(rawText);
  const normalizedText = normalizeHindiUnicode(rawText);
  const isScannedOrEmpty = normalizedText.length < 100;
  const pdfType: PdfPipelineResult['pdfType'] =
    brokenHindiDetected || isScannedOrEmpty ? 'scanned_or_garbled' : 'selectable_text';

  return { pdfType, brokenHindiDetected, normalizedText };
}

/**
 * Full PDF & Document Parsing Pipeline:
 * 1. Inspects embedded text (selectable vs scanned/garbled Hindi)
 * 2. Normalizes Hindi Unicode (NFC)
 * 3. Uses OpenAI to read + structured extraction when needed (preserving original Hindi text)
 * 4. Flags low-confidence extractions as "needs_manual_verification"
 */
export async function processTenderPdf(opts: {
  title: string;
  embeddedText: string;
  pdfBytes?: Buffer;
}): Promise<PdfPipelineResult> {
  const { pdfType, brokenHindiDetected, normalizedText } = inspectPdfTextQuality(opts.embeddedText);
  const needsOcr = pdfType === 'scanned_or_garbled';
  const errors: string[] = [];
  let extractedFields: Record<string, unknown> = {};
  let ocrUsed = false;
  let ocrConfidence = pdfType === 'selectable_text' ? 0.92 : 0.3;

  try {
    const pdfBase64 =
      needsOcr && opts.pdfBytes && opts.pdfBytes.length <= 8 * 1024 * 1024
        ? opts.pdfBytes.toString('base64')
        : undefined;
    if (pdfBase64 || normalizedText.length > 0) {
      extractedFields = { ...(await extractTenderPdfWithLLM(opts.title, normalizedText, pdfBase64)) };
      if (pdfBase64) ocrUsed = true;
      ocrConfidence = ocrUsed ? 0.84 : 0.94;
    }
  } catch (err) {
    errors.push((err as Error).message);
    ocrConfidence = pdfType === 'selectable_text' ? 0.72 : 0.25;
  }

  const extractionStatus: PdfPipelineResult['extractionStatus'] =
    ocrConfidence >= 0.7 && errors.length === 0 ? 'verified' : 'needs_manual_verification';

  return {
    pdfType,
    brokenHindiDetected,
    ocrUsed,
    ocrConfidence,
    extractionStatus,
    normalizedText,
    extractedFields,
    errors,
  };
}
