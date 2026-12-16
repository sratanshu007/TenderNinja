import { describe, expect, it } from 'vitest';
import { evaluateTenderEligibility } from '../src/services/tenders/eligibilityEngine.js';
import { normalizeBusinessProfile } from '../src/services/tenders/profileExtractor.js';

const biz = (keywords: string[], extra: Record<string, unknown> = {}) =>
  normalizeBusinessProfile({ id: 'b1', owner_id: 'o1', name: 'Test Traders', keywords, ...extra });

const tender = (title: string, extra: Record<string, unknown> = {}) => ({
  id: 't1',
  source: 'GEM',
  title,
  ...extra,
});

describe('tender matching precision', () => {
  const construction = biz(['Structural Steel & Roofing Sheets', 'Bitumen, Aggregates & Road Material']);

  it('does not match paper tenders to construction keywords', () => {
    expect(evaluateTenderEligibility(construction, tender('A4 Size Copier Paper Sheets'))).toBeNull();
    expect(evaluateTenderEligibility(construction, tender('Printing Paper Material'))).toBeNull();
    expect(evaluateTenderEligibility(construction, tender('Paper Bags'))).toBeNull();
  });

  it('matches the tenders that really are the product', () => {
    expect(evaluateTenderEligibility(construction, tender('GI Roofing Sheets 0.5 mm'))).not.toBeNull();
    expect(evaluateTenderEligibility(construction, tender('Bitumen VG-30'))).not.toBeNull();
    expect(evaluateTenderEligibility(construction, tender('Structural Steel Angles ISA 50x50'))).not.toBeNull();
  });

  it('does not take a match from the department or from the search that returned the tender', () => {
    const t = tender('Paper Reams', {
      department: 'Cement Corporation of India',
      keywordsHit: ['Structural Steel & Roofing Sheets'],
    });
    expect(evaluateTenderEligibility(biz(['Cement & TMT Steel Bars']), t)).toBeNull();
    expect(evaluateTenderEligibility(construction, t)).toBeNull();
  });

  it('the products text uses the same strict rule', () => {
    const p = biz(['Cement & TMT Steel Bars'], { products: 'Roofing sheets; Kerbstones' });
    expect(evaluateTenderEligibility(p, tender('Paper Sheets'))).toBeNull();
    expect(evaluateTenderEligibility(p, tender('Roofing Sheets Colour Coated'))).not.toBeNull();
  });

  it('still drops a tender with an exclude word', () => {
    const p = biz(['Cement & TMT Steel Bars'], { exclude_words: ['white'] });
    expect(evaluateTenderEligibility(p, tender('White Cement 50kg'))).toBeNull();
  });
});
