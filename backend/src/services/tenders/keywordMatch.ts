/**
 * Keyword relevance helper (shared by the matcher, the candidate filter and the eligibility engine).
 *
 * A keyword is a list of alternatives. "Cement & TMT Steel Bars" is two alternatives: "cement" and
 * "tmt steel bars". An alternative matches a text only when EVERY significant word of it is present as a whole
 * word (order does not matter, simple plural tolerance), so
 *   - "tmt steel bars" matches "TMT Bars Steel Fe500" but NOT "Steel Pipes" and NOT "Paper Sheets",
 *   - "roofing sheets" does not match "A4 Paper Sheets" (only one of the two words is there),
 *   - a word is never matched inside a longer word ("bar" is not found in "barcode").
 * Words that are too common to mean anything alone ("material", "sheets" ...) cannot make a match by themselves.
 */
const STOP = new Set(['and', 'for', 'the', 'with', 'of', 'in', 'on', 'to', 'a', 'an', 'or', 'by', 'at', 'as']);

/**
 * Words that describe, but do not name, a product. An alternative made only of these never matches
 * ("interior" alone would match every interior-design tender). They still count when they sit next to a real
 * product word: "road material" needs both words.
 */
const GENERIC = new Set([
  'material', 'materials', 'item', 'items', 'equipment', 'equipments', 'supply', 'supplies', 'set', 'sets',
  'kit', 'kits', 'type', 'types', 'general', 'misc', 'other', 'others', 'new', 'product', 'products',
  'service', 'services', 'work', 'works', 'system', 'systems', 'size', 'grade', 'ready', 'interior',
  'exterior', 'structural', 'electrical', 'industrial', 'office', 'machine', 'machines', 'machinery',
  'tool', 'tools', 'accessories', 'fittings', 'parts', 'spares', 'support', 'hiring', 'version', 'basis',
  'based', 'resource', 'resources', 'professional', 'agency', 'with', 'from',
]);

const WORD_CHAR = '[\\p{L}\\p{N}]';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits free text into lowercase words (letters and digits only). */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP.has(w));
}

/**
 * "Cement & TMT Steel Bars" -> [["cement"], ["tmt", "steel", "bars"]].
 * Alternatives are split on & , / ; + | and the word "and". An alternative that has no real product word is dropped.
 */
export function keywordAlternatives(keyword: string): string[][] {
  const out: string[][] = [];
  const seen = new Set<string>();
  for (const part of keyword.toLowerCase().split(/[&,/;+|]+|\sand\s/)) {
    const ws = words(part);
    if (!ws.length || ws.every((w) => GENERIC.has(w))) continue;
    const key = [...ws].sort().join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ws);
  }
  return out;
}

/** The spellings of one word that count as the same word: the word itself and its simple singular/plural forms. */
function wordForms(word: string): string[] {
  const bases = new Set<string>([word]);
  if (word.length > 4 && word.endsWith('ies')) bases.add(word.slice(0, -3) + 'y');
  if (word.length > 5 && word.endsWith('es')) bases.add(word.slice(0, -2));
  if (word.length > 3 && word.endsWith('s')) bases.add(word.slice(0, -1));
  const forms = new Set<string>();
  for (const b of bases) {
    forms.add(escapeRe(b) + '(?:s|es)?');
    if (b.length > 2 && b.endsWith('y')) forms.add(escapeRe(b.slice(0, -1)) + 'ies');
  }
  return [...forms];
}

const regexCache = new Map<string, RegExp>();

function wordRegex(word: string): RegExp {
  let re = regexCache.get(word);
  if (!re) {
    re = new RegExp(`(?<!${WORD_CHAR})(?:${wordForms(word).join('|')})(?!${WORD_CHAR})`, 'u');
    regexCache.set(word, re);
  }
  return re;
}

/** True when every word of the alternative is present in the text as a whole word. */
export function wordsMatchText(alternative: string[], text: string): boolean {
  const hay = text.toLowerCase();
  return alternative.length > 0 && alternative.every((w) => wordRegex(w).test(hay));
}

export function keywordMatchesText(keyword: string, text: string): boolean {
  return keywordAlternatives(keyword).some((alt) => wordsMatchText(alt, text));
}

export function matchedKeywords(keywords: string[], text: string): string[] {
  return keywords.filter((k) => keywordMatchesText(k, text));
}

/**
 * The same rule as a Postgres regular expression (one per alternative), so the database can pre-select tenders
 * exactly the way keywordMatchesText() will judge them. Use with: lower(text) ~ any($1::text[]).
 */
export function keywordSqlPatterns(keyword: string): string[] {
  return keywordAlternatives(keyword).map(
    (alt) => '^' + alt.map((w) => `(?=.*\\m(?:${wordForms(w).join('|')})\\M)`).join(''),
  );
}
