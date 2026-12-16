import type { DbClient } from '../../db/pool.js';
import type { NormalizedBusinessProfile } from './profileExtractor.js';
import { keywordSqlPatterns } from './keywordMatch.js';

/**
 * Picks the open tenders worth scoring for one business, in SQL, so a database holding tens of thousands of
 * tenders is searched completely instead of only "the newest 300".
 *
 * The patterns are exactly the word rules of keywordMatchesText() (see keywordMatch.ts): every significant word of
 * a keyword, or of one part of "A & B", must be in the tender TITLE as a whole word. The engine makes the final
 * decision with the same rule, so this only removes tenders it would reject anyway.
 */
export interface CandidateRow {
  id: string;
  source: string;
  title: string;
  department: string | null;
  organisation: string | null;
  ministry: string | null;
  location: string | null;
  est_value: number | null;
  emd: number | null;
  turnover_req_lakh: number | null;
  experience_req_years: number | null;
  mse_exemption: boolean | null;
  startup_exemption: boolean | null;
  mse_preference: boolean | null;
  keywords_hit: string[] | null;
  extraction_status: string | null;
}

const MAX_PATTERNS = 300;
/** Used only when a business has no keywords at all (the engine then accepts every tender). */
const NO_KEYWORD_FALLBACK_LIMIT = 300;

export function keywordPatterns(profile: Pick<NormalizedBusinessProfile, 'offerings'>): string[] {
  const out = new Set<string>();
  for (const k of profile.offerings.keywords) {
    for (const p of keywordSqlPatterns(k)) out.add(p);
  }
  const tokens = (profile.offerings.productsText ?? '')
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  for (const t of tokens) for (const p of keywordSqlPatterns(t)) out.add(p);
  return [...out].slice(0, MAX_PATTERNS);
}

const COLUMNS = `id, source, title, department, organisation, ministry, location, est_value, emd,
       turnover_req_lakh, experience_req_years, mse_exemption, startup_exemption, mse_preference, keywords_hit, extraction_status`;

export async function loadCandidates(
  db: DbClient,
  profile: Pick<NormalizedBusinessProfile, 'offerings'>,
  cap: number,
): Promise<CandidateRow[]> {
  const sources = profile.offerings.sources.length ? profile.offerings.sources : ['GEM'];
  const hasKeywords = profile.offerings.keywords.length > 0;
  const patterns = hasKeywords ? keywordPatterns(profile) : [];
  // Keywords that are only vague words ("material") cannot select anything: better no candidates than random ones.
  if (hasKeywords && !patterns.length) return [];

  if (!patterns.length) {
    const res = await db.query<CandidateRow>(
      `select ${COLUMNS}
       from public.tenders
       where (end_date is null or end_date > now()) and source = any($1::text[])
       order by created_at desc
       limit $2`,
      [sources, NO_KEYWORD_FALLBACK_LIMIT],
    );
    return res.rows;
  }

  const res = await db.query<CandidateRow>(
    `select ${COLUMNS}
     from public.tenders
     where (end_date is null or end_date > now())
       and source = any($1::text[])
       and lower(title) ~ any($2::text[])
     order by created_at desc
     limit $3`,
    [sources, patterns, cap],
  );
  return res.rows;
}
