export type FieldStatus =
  | 'extracted'
  | 'not_specified'
  | 'not_found'
  | 'extraction_failed'
  | 'needs_manual_review';

export interface AttributedField<T = unknown> {
  value: T | null;
  status: FieldStatus;
  source_document: string | null;
  source_url: string | null;
  page_number: number | null;
  original_text: string | null;
  extraction_method: 'portal_listing' | 'regex' | 'gemini' | 'parent_bid_fallback';
  confidence: 'high' | 'medium' | 'low';
}

export function buildAttributedField<T>(
  value: T | null | undefined,
  opts: {
    source_document?: string | null;
    source_url?: string | null;
    page_number?: number | null;
    original_text?: string | null;
    extraction_method?: AttributedField['extraction_method'];
    confidence?: AttributedField['confidence'];
    contradicted?: boolean;
  } = {},
): AttributedField<T> {
  const hasValue = value !== null && value !== undefined && value !== '';
  const status: FieldStatus = opts.contradicted
    ? 'needs_manual_review'
    : hasValue
      ? 'extracted'
      : 'not_specified';
  return {
    value: hasValue ? (value as T) : null,
    status,
    source_document: opts.source_document ?? null,
    source_url: opts.source_url ?? null,
    page_number: opts.page_number ?? null,
    original_text: opts.original_text ?? null,
    extraction_method: opts.extraction_method ?? 'portal_listing',
    confidence: opts.confidence ?? (hasValue ? 'high' : 'low'),
  };
}

export function buildStructuredGemRecord(row: Record<string, unknown>) {
  const raw = (row.raw && typeof row.raw === 'object' ? row.raw : {}) as Record<string, unknown>;
  const meta = (row.extraction_meta && typeof row.extraction_meta === 'object'
    ? row.extraction_meta
    : {}) as Record<string, unknown>;
  const docUrl = (row.link as string | null) ?? null;
  const sourceDoc = meta.from_parent_bid
    ? `Parent Bid PDF (${String(meta.parent_bid_number ?? '')})`
    : 'GeM Bid Listing / PDF';
  const method: AttributedField['extraction_method'] = meta.from_parent_bid
    ? 'parent_bid_fallback'
    : row.extraction_status === 'parsed'
      ? 'regex'
      : 'portal_listing';

  const extId = String(row.external_id ?? '');
  const bidType = extId.includes('/R/') ? 'RA' : 'BID';

  return {
    basic: {
      bid_number: buildAttributedField(extId, { source_document: 'GeM Listing', source_url: docUrl }),
      bid_type: buildAttributedField(bidType, { source_document: 'GeM Listing', source_url: docUrl }),
      title: buildAttributedField(row.title ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      ministry: buildAttributedField(row.ministry ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      department: buildAttributedField(row.department ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      organisation: buildAttributedField(row.organisation ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      buyer: buildAttributedField(row.organisation ?? row.department ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      item_category: buildAttributedField(raw.category ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      quantity: buildAttributedField(row.quantity ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      closing_date: buildAttributedField(row.end_date ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
      delivery_location: buildAttributedField(row.location ?? null, { source_document: 'GeM Listing', source_url: docUrl }),
    },
    financial: {
      estimated_bid_value: buildAttributedField(row.est_value ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      emd_required: buildAttributedField(
        row.emd != null ? Number(row.emd) > 0 : null,
        { source_document: sourceDoc, source_url: docUrl, extraction_method: method },
      ),
      emd_amount: buildAttributedField(row.emd ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      emd_exemption: buildAttributedField(row.mse_exemption ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
    },
    eligibility: {
      annual_turnover_lakh: buildAttributedField(row.turnover_req_lakh ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      experience_years: buildAttributedField(row.experience_req_years ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      mse_exemption: buildAttributedField(row.mse_exemption ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      mse_purchase_preference: buildAttributedField(row.mse_preference ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
      startup_exemption: buildAttributedField(row.startup_exemption ?? null, { source_document: sourceDoc, source_url: docUrl, extraction_method: method }),
    },
    documents: Array.isArray(row.documents) ? row.documents : [],
    technical_and_atc: {
      summary_hi: row.summary_hi ?? null,
      summary_en: row.summary_en ?? null,
      parent_bid_number: meta.parent_bid_number ?? null,
    },
  };
}
