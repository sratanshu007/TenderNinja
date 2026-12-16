import { describe, expect, it } from 'vitest';
import { keywordMatchesText } from '../src/services/tenders/keywordMatch.js';

describe('strict keyword rules (no loose single-word matches)', () => {
  it('needs every word of a part, as whole words', () => {
    expect(keywordMatchesText('Structural Steel & Roofing Sheets', 'A4 Copier Paper Sheets')).toBe(false);
    expect(keywordMatchesText('Structural Steel & Roofing Sheets', 'GI Roofing Sheets 0.5mm')).toBe(true);
    expect(keywordMatchesText('Structural Steel & Roofing Sheets', 'Structural Steel Angle')).toBe(true);
  });
  it('splits compound labels into separate products', () => {
    expect(keywordMatchesText('Cement & TMT Steel Bars', 'Portland Cement OPC 53')).toBe(true);
    expect(keywordMatchesText('Cement & TMT Steel Bars', 'TMT Steel Bars Fe500D')).toBe(true);
    expect(keywordMatchesText('Cement & TMT Steel Bars', 'Paper Bar Code Labels')).toBe(false);
  });
  it('never matches inside a longer word', () => {
    expect(keywordMatchesText('Bitumen, Aggregates & Road Material', 'Barcode Scanner')).toBe(false);
    expect(keywordMatchesText('pipe', 'Pipeline inspection robot')).toBe(false);
    expect(keywordMatchesText('pipe', 'GI Pipes 25mm')).toBe(true);
  });
  it('ignores vague words that cannot mean a product on their own', () => {
    expect(keywordMatchesText('Bitumen, Aggregates & Road Material', 'Printing Paper Material')).toBe(false);
    expect(keywordMatchesText('Bitumen, Aggregates & Road Material', 'Bitumen VG-30')).toBe(true);
    expect(keywordMatchesText('Bitumen, Aggregates & Road Material', 'Road Marking Material')).toBe(true);
    expect(keywordMatchesText('Interior & Exterior Paints & Primers', 'Interior Design Consultancy')).toBe(false);
    expect(keywordMatchesText('Interior & Exterior Paints & Primers', 'Exterior Emulsion Paints')).toBe(true);
  });
  it('handles simple plurals both ways', () => {
    expect(keywordMatchesText('Laptops & Notebooks', 'Laptop (Q2)')).toBe(true);
    expect(keywordMatchesText('battery', 'Lithium Batteries')).toBe(true);
    expect(keywordMatchesText('HDPE, PVC & GI Pipes', 'PVC Pipe')).toBe(true);
  });
});
