import type { DbClient } from '../../db/pool.js';
import type { NormalizedBusinessProfile } from './profileExtractor.js';

/**
 * Picks the open tenders worth scoring for one business, in SQL, so a database holding tens of thousands of
 * tenders is searched completely instead of only "the newest 300".
 *
 * The patterns follow the same word rules as evaluateTenderEligibility(): a keyword matches when the whole phrase,
 * or any word of it with 4+ letters, appears in the tender text; products-text tokens (3+ letters) count too.
 * The engine still makes the final decision, so this only removes tenders it would reject anyway.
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
}

const MAX_PATTERNS = 300;
/** Used only when a business has no keywords at all (the engine then accepts every tender). */
const NO_KEYWORD_FALLBACK_LIMIT = 300;

export function keywordPatterns(profile: Pick<NormalizedBusinessProfile, 'offerings'>): string[] {
  const out = new Set<string>();
  for (const k of profile.offerings.keywords) {
    const kl = k.toLowerCase().trim();
    if (!kl) continue;
    out.add(kl);
    for (const w of kl.split(/[\s&,/]+/).filter((x) => x.length >= 4)) out.add(w);
  }
  const tokens = (profile.offerings.productsText ?? '')
    .toLowerCase()
    .split(/[,;/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
  for (const t of tokens) out.add(t);
  return [...out].slice(0, MAX_PATTERNS);
}

/** Escapes LIKE wildcards so a keyword like "50%" is matched literally. */
export const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const COLUMNS = `id, source, title, department, organisation, ministry, location, est_value, emd,
       turnover_req_lakh, experience_req_years, mse_exemption, startup_exemption, mse_preference, keywords_hit`;

export async function loadCandidates(
  db: DbClient,
  profile: Pick<NormalizedBusinessProfile, 'offerings'>,
  cap: number,
): Promise<CandidateRow[]> {
  const sources = profile.offerings.sources.length ? profile.offerings.sources : ['GEM'];
  const patterns = profile.offerings.keywords.length ? keywordPatterns(profile) : [];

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
       and lower(concat_ws(' ', title, department, organisation, ministry, array_to_string(keywords_hit, ' ')))
           like any($2::text[])
     order by created_at desc
     limit $3`,
    [sources, patterns.map((p) => `%${likeEscape(p)}%`), cap],
  );
  return res.rows;
}
