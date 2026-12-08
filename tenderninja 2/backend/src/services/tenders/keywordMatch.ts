/**
 * Keyword relevance helper (shared by the scraper, GeM fetch and the eligibility engine).
 * A keyword matches a text only when the whole phrase is present, or when EVERY significant
 * word of the keyword is present (order does not matter, simple plural tolerance).
 * "steel almirah" matches "Almirah Steel" but NOT a tender that only says "steel".
 */
const STOP = new Set(['and', 'for', 'the', 'with', 'of', 'in', 'on', 'to', 'a', 'an', 'or']);

function stem(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('es')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
  return w;
}

export function keywordTokens(keyword: string): string[] {
  return keyword
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .map(stem);
}

export function keywordMatchesText(keyword: string, text: string): boolean {
  const kl = keyword.toLowerCase().trim();
  if (!kl) return false;
  const hay = text.toLowerCase();
  if (hay.includes(kl)) return true;
  const tokens = keywordTokens(kl);
  return tokens.length > 0 && tokens.every((t) => hay.includes(t));
}

export function matchedKeywords(keywords: string[], text: string): string[] {
  return keywords.filter((k) => keywordMatchesText(k, text));
}
