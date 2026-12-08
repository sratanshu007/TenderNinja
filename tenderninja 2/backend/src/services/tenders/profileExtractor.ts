export interface CompletedProject {
  title: string;
  client: string;
  isGovt: boolean;
  valueLakh: number | null;
  year: number | null;
  verified: boolean;
}

export interface NormalizedBusinessProfile {
  id: string;
  ownerId: string;
  basic: {
    name: string;
    legalName: string | null;
    firmType: string | null;
    establishedYear: number | null;
    state: string | null;
    district: string | null;
    city: string | null;
    operatingStates: string[];
    description: string | null;
  };
  financial: {
    annualTurnoverLakh: number | null;
    turnoverY1: number | null;
    turnoverY2: number | null;
    turnoverY3: number | null;
    avgTurnoverLakh: number | null;
    maxDesiredTenderLakh: number | null;
    netWorthLakh: number | null;
  };
  experience: {
    yearsInOperation: number | null;
    completedProjects: CompletedProject[];
    verifiedProjectCount: number;
    maxVerifiedProjectLakh: number | null;
  };
  registrations: {
    hasGemId: boolean;
    gemSellerId: string | null;
    isMsme: boolean;
    msmeCategory: string | null;
    udyam: string | null;
    hasGst: boolean;
    hasPan: boolean;
    isStartup: boolean;
    dpiitNumber: string | null;
    certifications: string[];
    hasOemAuth: boolean;
  };
  offerings: {
    businessTypes: string[];
    productsText: string | null;
    keywords: string[];
    excludeWords: string[];
    sources: string[];
  };
}

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Normalizes a raw `public.businesses` DB row into an explicit eligibility profile.
 * Missing values remain `null` (never assumed or guessed).
 */
export function normalizeBusinessProfile(row: Record<string, unknown>): NormalizedBusinessProfile {
  const y1 = numOrNull(row.turnover_y1);
  const y2 = numOrNull(row.turnover_y2);
  const y3 = numOrNull(row.turnover_y3);
  const years = [y1, y2, y3].filter((x): x is number => x !== null);
  const explicitTurnover = numOrNull(row.turnover_lakh);
  const avgTurnoverLakh = years.length
    ? Math.round((years.reduce((a, b) => a + b, 0) / years.length) * 100) / 100
    : explicitTurnover;

  const rawOrders = Array.isArray(row.past_orders) ? row.past_orders : [];
  const completedProjects: CompletedProject[] = rawOrders
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => {
      const buyer = String(o.buyer ?? '').trim();
      const item = String(o.item ?? '').trim();
      const val = numOrNull(o.value_lakh);
      const yr = numOrNull(o.year);
      const hasRef = Boolean(String(o.work_order_ref ?? o.contract_no ?? '').trim());
      const hasCert = Boolean(o.completion_cert ?? o.verified ?? hasRef);
      return {
        title: item || 'Project',
        client: buyer || 'Unknown Client',
        isGovt: /gov|psu|defence|defense|ministry|gem|aiims|iit|state|central/i.test(buyer),
        valueLakh: val,
        year: yr,
        // Do not count unverified projects as certified experience
        verified: hasCert,
      };
    });

  const verifiedProjects = completedProjects.filter((p) => p.verified);
  const verifiedValues = verifiedProjects
    .map((p) => p.valueLakh)
    .filter((v): v is number => v !== null);

  const certs = Array.isArray(row.certifications)
    ? row.certifications.map((c) => String(c).trim()).filter(Boolean)
    : [];
  const bizTypes = Array.isArray(row.business_types)
    ? row.business_types.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
    : [];

  const state = row.state ? String(row.state).trim() : null;
  const prefStates = Array.isArray(row.preferred_states)
    ? row.preferred_states.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const operatingStates = [...new Set([...(state ? [state] : []), ...prefStates])];

  return {
    id: String(row.id),
    ownerId: String(row.owner_id ?? ''),
    basic: {
      name: String(row.name ?? '').trim(),
      legalName: row.legal_name ? String(row.legal_name).trim() : null,
      firmType: row.firm_type ? String(row.firm_type).trim() : null,
      establishedYear: numOrNull(row.established_year),
      state,
      district: row.district ? String(row.district).trim() : null,
      city: row.city ? String(row.city).trim() : null,
      operatingStates,
      description: row.notes ? String(row.notes).trim() : null,
    },
    financial: {
      annualTurnoverLakh: explicitTurnover ?? y1,
      turnoverY1: y1,
      turnoverY2: y2,
      turnoverY3: y3,
      avgTurnoverLakh,
      maxDesiredTenderLakh: numOrNull(row.max_value_lakh),
      netWorthLakh: numOrNull(row.net_worth_lakh),
    },
    experience: {
      yearsInOperation: numOrNull(row.experience_years),
      completedProjects,
      verifiedProjectCount: verifiedProjects.length,
      maxVerifiedProjectLakh: verifiedValues.length ? Math.max(...verifiedValues) : null,
    },
    registrations: {
      hasGemId: Boolean(row.gem_seller_id && String(row.gem_seller_id).trim()),
      gemSellerId: row.gem_seller_id ? String(row.gem_seller_id).trim() : null,
      isMsme: Boolean(row.is_mse),
      msmeCategory: row.msme_category ? String(row.msme_category).trim() : null,
      udyam: row.udyam ? String(row.udyam).trim() : null,
      hasGst: Boolean(row.gstin && String(row.gstin).trim()),
      hasPan: Boolean(row.pan && String(row.pan).trim()),
      isStartup: Boolean(row.is_startup),
      dpiitNumber: row.dpiit_number ? String(row.dpiit_number).trim() : null,
      certifications: certs,
      hasOemAuth: bizTypes.includes('oem') || certs.some((c) => /oem/i.test(c)),
    },
    offerings: {
      businessTypes: bizTypes,
      productsText: row.products ? String(row.products).trim() : null,
      keywords: Array.isArray(row.keywords) ? row.keywords.map((k) => String(k).trim()).filter(Boolean) : [],
      excludeWords: Array.isArray(row.exclude_words) ? row.exclude_words.map((k) => String(k).trim()).filter(Boolean) : [],
      sources: Array.isArray(row.sources) && row.sources.length ? row.sources.map(String) : ['GEM'],
    },
  };
}
