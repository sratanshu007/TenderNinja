import type { NormalizedBusinessProfile } from './profileExtractor.js';
import { keywordMatchesText } from './keywordMatch.js';

export type CheckStatus = 'PASS' | 'FAIL' | 'UNKNOWN' | 'EXEMPTED';

export interface EligibilityCheck {
  key:
    | 'turnover'
    | 'tender_amount'
    | 'project_experience'
    | 'gem_registration'
    | 'msme_udyam'
    | 'gst_pan'
    | 'oem'
    | 'certifications'
    | 'geography'
    | 'technical'
    | 'financial'
    | 'other_clauses';
  status: CheckStatus;
  mandatory: boolean;
  reason: string;
}

export interface TenderRequirements {
  id: string;
  source: string;
  title: string;
  department?: string | null;
  organisation?: string | null;
  ministry?: string | null;
  location?: string | null;
  estValueRs?: number | null;
  emdRs?: number | null;
  turnoverReqLakh?: number | null;
  experienceReqYears?: number | null;
  minSimilarProjects?: number | null;
  minProjectValueLakh?: number | null;
  mseExemption?: boolean | null;
  startupExemption?: boolean | null;
  msePreference?: boolean | null;
  gemRequired?: boolean | null;
  gstPanRequired?: boolean | null;
  oemRequired?: boolean | null;
  requiredCerts?: string[];
  keywordsHit?: string[];
  rawText?: string | null;
  /** True when the bid document (PDF) of this tender has been read. Then a missing requirement means "none required". */
  documentRead?: boolean;
}

export interface MatchEvaluation {
  verdict: 'eligible' | 'maybe' | 'not_eligible';
  score: number; // 0-100
  checks: EligibilityCheck[];
  scoreBreakdown: {
    relevance: number; // max 20
    financial: number; // max 20
    experience: number; // max 20
    technical: number; // max 15
    registrations: number; // max 10
    location: number; // max 5
    other: number; // max 10
  };
  needsManualVerification: boolean;
  reasonEn: string;
  reasonHi: string;
}

/**
 * Evaluates a tender against a NormalizedBusinessProfile using the 12 mandatory/relaxation checks
 * and the 0-100 weighted scoring rubric (20+20+20+15+10+5+10).
 */
export function evaluateTenderEligibility(
  profile: NormalizedBusinessProfile,
  tender: TenderRequirements,
): MatchEvaluation | null {
  const hay = [
    tender.title,
    tender.department,
    tender.organisation,
    tender.ministry,
    ...(tender.keywordsHit ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  // Hard exclusion check
  if (profile.offerings.excludeWords.some((w) => hay.includes(w.toLowerCase()))) {
    return null;
  }

  // Relevance is judged on the tender's own item/category title only. A department or ministry name that happens
  // to contain a product word ("... Cement Corporation ...") says nothing about what is being bought, and
  // keywords_hit only records which search returned the tender, so neither can make a tender relevant.
  // Every significant word of a keyword (or of one part of "A & B") must be present as a whole word.
  const itemText = tender.title ?? '';
  const matchedKeywords = profile.offerings.keywords.filter((k) => keywordMatchesText(k, itemText));
  if (profile.offerings.keywords.length > 0 && matchedKeywords.length === 0) {
    // Also check the free-text products list, with the same strict word rule
    const prodTokens = (profile.offerings.productsText ?? '')
      .split(/[,;/]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3);
    if (!prodTokens.some((tok) => keywordMatchesText(tok, itemText))) {
      return null;
    }
  }

  const checks: EligibilityCheck[] = [];
  const bizTurnover = profile.financial.avgTurnoverLakh ?? profile.financial.annualTurnoverLakh;

  // 1. Turnover (distinguishes tender est_value from turnover_req_lakh; MSME/Startup exemption only when tender allows)
  if (tender.turnoverReqLakh == null && tender.documentRead) {
    checks.push({ key: 'turnover', status: 'PASS', mandatory: false, reason: 'No turnover requirement found in the bid document' });
  } else if (tender.turnoverReqLakh == null) {
    checks.push({ key: 'turnover', status: 'UNKNOWN', mandatory: true, reason: 'Tender turnover requirement not specified (bid document not read yet)' });
  } else if ((profile.registrations.isMsme && tender.mseExemption === true) || (profile.registrations.isStartup && tender.startupExemption === true)) {
    checks.push({ key: 'turnover', status: 'EXEMPTED', mandatory: true, reason: 'Exempted under tender MSE/Startup relaxation clause' });
  } else if (bizTurnover == null) {
    checks.push({ key: 'turnover', status: 'UNKNOWN', mandatory: true, reason: 'Business turnover missing in profile' });
  } else if (bizTurnover >= tender.turnoverReqLakh) {
    checks.push({ key: 'turnover', status: 'PASS', mandatory: true, reason: `Avg turnover ₹${bizTurnover}L meets ₹${tender.turnoverReqLakh}L` });
  } else {
    checks.push({ key: 'turnover', status: 'FAIL', mandatory: true, reason: `Avg turnover ₹${bizTurnover}L below ₹${tender.turnoverReqLakh}L` });
  }

  // 2. Tender Amount vs Business Max Desired Capacity (preference, NOT official disqualification)
  const estLakh = tender.estValueRs != null ? tender.estValueRs / 1e5 : null;
  if (estLakh == null || profile.financial.maxDesiredTenderLakh == null) {
    checks.push({ key: 'tender_amount', status: 'UNKNOWN', mandatory: false, reason: 'Estimated value or max capacity not specified' });
  } else if (estLakh <= profile.financial.maxDesiredTenderLakh) {
    checks.push({ key: 'tender_amount', status: 'PASS', mandatory: false, reason: `Est. value ₹${estLakh.toFixed(1)}L within target cap ₹${profile.financial.maxDesiredTenderLakh}L` });
  } else {
    checks.push({ key: 'tender_amount', status: 'FAIL', mandatory: false, reason: `Est. value ₹${estLakh.toFixed(1)}L exceeds target cap ₹${profile.financial.maxDesiredTenderLakh}L` });
  }

  // 3. Project Experience (years & verified completed projects)
  if (tender.experienceReqYears == null && tender.minSimilarProjects == null && tender.documentRead) {
    checks.push({ key: 'project_experience', status: 'PASS', mandatory: false, reason: 'No experience requirement found in the bid document' });
  } else if (tender.experienceReqYears == null && tender.minSimilarProjects == null) {
    checks.push({ key: 'project_experience', status: 'UNKNOWN', mandatory: true, reason: 'Experience requirement not specified (bid document not read yet)' });
  } else if ((profile.registrations.isMsme && tender.mseExemption === true) || (profile.registrations.isStartup && tender.startupExemption === true)) {
    checks.push({ key: 'project_experience', status: 'EXEMPTED', mandatory: true, reason: 'Experience relaxed under tender MSE/Startup clause' });
  } else if (profile.experience.yearsInOperation == null) {
    checks.push({ key: 'project_experience', status: 'UNKNOWN', mandatory: true, reason: 'Business experience years missing in profile' });
  } else {
    const yearsOk = tender.experienceReqYears == null || profile.experience.yearsInOperation >= tender.experienceReqYears;
    const projOk = tender.minSimilarProjects == null || profile.experience.verifiedProjectCount >= tender.minSimilarProjects;
    if (yearsOk && projOk) {
      checks.push({ key: 'project_experience', status: 'PASS', mandatory: true, reason: 'Meets experience & verified project criteria' });
    } else {
      checks.push({ key: 'project_experience', status: 'FAIL', mandatory: true, reason: 'Insufficient experience years or verified similar projects' });
    }
  }

  // 4. GeM Registration
  if (tender.source === 'GEM' || tender.gemRequired) {
    checks.push({
      key: 'gem_registration',
      status: profile.registrations.hasGemId ? 'PASS' : 'UNKNOWN',
      mandatory: true,
      reason: profile.registrations.hasGemId ? 'GeM Seller ID present' : 'GeM Seller ID not provided in profile',
    });
  } else {
    checks.push({ key: 'gem_registration', status: 'PASS', mandatory: false, reason: 'Not a GeM-exclusive tender' });
  }

  // 5. MSME / Udyam (preference vs mandatory)
  checks.push({
    key: 'msme_udyam',
    status: profile.registrations.isMsme ? 'PASS' : 'UNKNOWN',
    mandatory: false,
    reason: profile.registrations.isMsme
      ? `MSME registered${tender.msePreference ? ' (eligible for MSE preference)' : ''}`
      : 'Not MSME registered',
  });

  // 6. GST / PAN
  if (tender.gstPanRequired === false) {
    checks.push({ key: 'gst_pan', status: 'PASS', mandatory: false, reason: 'Not mandatory' });
  } else if (profile.registrations.hasGst && profile.registrations.hasPan) {
    checks.push({ key: 'gst_pan', status: 'PASS', mandatory: true, reason: 'GST & PAN available' });
  } else {
    checks.push({ key: 'gst_pan', status: 'UNKNOWN', mandatory: true, reason: 'GST or PAN missing in profile' });
  }

  // 7. OEM Authorization
  if (!tender.oemRequired) {
    checks.push({ key: 'oem', status: 'PASS', mandatory: false, reason: 'OEM authorization not flagged as mandatory' });
  } else if (profile.registrations.hasOemAuth) {
    checks.push({ key: 'oem', status: 'PASS', mandatory: true, reason: 'OEM / manufacturer capability present' });
  } else {
    checks.push({ key: 'oem', status: 'UNKNOWN', mandatory: true, reason: 'Tender requires OEM authorization (verify)' });
  }

  // 8. Certifications
  const reqCerts = tender.requiredCerts ?? [];
  if (!reqCerts.length) {
    checks.push({ key: 'certifications', status: profile.registrations.certifications.length ? 'PASS' : 'UNKNOWN', mandatory: false, reason: 'No specific certificate extracted' });
  } else {
    const bizCertLow = profile.registrations.certifications.map((c) => c.toLowerCase());
    const allHave = reqCerts.every((rc) => bizCertLow.some((bc) => bc.includes(rc.toLowerCase())));
    checks.push({
      key: 'certifications',
      status: allHave ? 'PASS' : 'UNKNOWN',
      mandatory: true,
      reason: allHave ? 'Required certifications matched' : `Needs verification for: ${reqCerts.join(', ')}`,
    });
  }

  // 9. Geography
  const loc = (tender.location ?? '').toLowerCase();
  if (!loc || !profile.basic.operatingStates.length) {
    checks.push({ key: 'geography', status: 'UNKNOWN', mandatory: false, reason: 'Pan-India or location not specified' });
  } else if (profile.basic.operatingStates.some((s) => loc.includes(s.toLowerCase()))) {
    checks.push({ key: 'geography', status: 'PASS', mandatory: false, reason: 'Matches business operating state' });
  } else {
    checks.push({ key: 'geography', status: 'UNKNOWN', mandatory: false, reason: `Tender location (${tender.location}) outside primary state` });
  }

  // 10. Technical relevance
  checks.push({
    key: 'technical',
    status: matchedKeywords.length ? 'PASS' : 'UNKNOWN',
    mandatory: true,
    reason: matchedKeywords.length ? `Matches offerings: ${matchedKeywords.slice(0, 3).join(', ')}` : 'Partial capability match',
  });

  // 11. Financial (EMD / Solvency) — MSME only exempts EMD if tender.mseExemption is explicitly true
  if (tender.emdRs == null || tender.emdRs === 0) {
    checks.push({ key: 'financial', status: 'PASS', mandatory: false, reason: 'No EMD or not specified' });
  } else if (profile.registrations.isMsme && tender.mseExemption === true) {
    checks.push({ key: 'financial', status: 'EXEMPTED', mandatory: true, reason: 'EMD exempted for MSME per tender clause' });
  } else {
    checks.push({ key: 'financial', status: 'UNKNOWN', mandatory: true, reason: `EMD ₹${tender.emdRs.toLocaleString('en-IN')} required` });
  }

  // 12. Other clauses
  checks.push({ key: 'other_clauses', status: 'UNKNOWN', mandatory: false, reason: 'Review tender ATC/special conditions' });

  // Weighted Score Calculation (0-100)
  const relevance = Math.min(20, matchedKeywords.length * 10 + 5);
  const turnoverCheck = checks.find((c) => c.key === 'turnover')!;
  const financial =
    turnoverCheck.status === 'PASS' || turnoverCheck.status === 'EXEMPTED'
      ? 20
      : turnoverCheck.status === 'UNKNOWN'
        ? 10
        : 0;
  const expCheck = checks.find((c) => c.key === 'project_experience')!;
  const experience =
    expCheck.status === 'PASS' || expCheck.status === 'EXEMPTED'
      ? 20
      : expCheck.status === 'UNKNOWN'
        ? 10
        : 0;
  const technical = matchedKeywords.length >= 2 ? 15 : matchedKeywords.length === 1 ? 11 : 6;
  const regPass = ['gem_registration', 'gst_pan', 'msme_udyam'].filter(
    (k) => checks.find((c) => c.key === k)?.status === 'PASS',
  ).length;
  const registrations = Math.min(10, regPass * 3 + (profile.registrations.certifications.length ? 1 : 0));
  const location = checks.find((c) => c.key === 'geography')?.status === 'PASS' ? 5 : 2;
  const other = checks.find((c) => c.key === 'tender_amount')?.status === 'FAIL' ? 4 : 8;

  const score = Math.max(0, Math.min(100, relevance + financial + experience + technical + registrations + location + other));

  const mandatoryFail = checks.some((c) => c.mandatory && c.status === 'FAIL');
  const mandatoryUnknown = checks.some((c) => c.mandatory && c.status === 'UNKNOWN');

  const verdict: MatchEvaluation['verdict'] = mandatoryFail
    ? 'not_eligible'
    : mandatoryUnknown || score < 70
      ? 'maybe'
      : 'eligible';

  const kwText = matchedKeywords.slice(0, 3).join(', ') || 'business profile';
  const reasonEn = mandatoryFail
    ? `Failed mandatory check (${checks.find((c) => c.mandatory && c.status === 'FAIL')?.reason}).`
    : verdict === 'eligible'
      ? `Strong match (${score}/100) for ${kwText}.`
      : `Good match (${score}/100) for ${kwText} — verify a few eligibility criteria below.`;

  const reasonHi = mandatoryFail
    ? `अनिवार्य शर्त पूरी नहीं हुई (${checks.find((c) => c.mandatory && c.status === 'FAIL')?.reason})।`
    : verdict === 'eligible'
      ? `${kwText} के लिए मजबूत मैच (${score}/100)।`
      : `${kwText} से अच्छा मेल (${score}/100) — नीचे कुछ पात्रता शर्तें जांचें।`;

  return {
    verdict,
    score,
    checks,
    scoreBreakdown: { relevance, financial, experience, technical, registrations, location, other },
    needsManualVerification: mandatoryUnknown,
    reasonEn,
    reasonHi,
  };
}
