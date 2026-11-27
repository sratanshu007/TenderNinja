"""In-memory and batch deduplication by (tender_id, source_portal)."""
from __future__ import annotations

from extraction.tender_parser import ParsedTender


def deduplicate_tenders(tenders: list[ParsedTender]) -> tuple[list[ParsedTender], int]:
    """Merges duplicate tenders across keywords by (source_portal, tender_id)."""
    by_key: dict[tuple[str, str], ParsedTender] = {}
    duplicates = 0

    for item in tenders:
        key = (item.source_portal, item.tender_id)
        existing = by_key.get(key)
        if existing is None:
            by_key[key] = item
            continue

        duplicates += 1
        existing.keywords_hit = sorted({*existing.keywords_hit, *item.keywords_hit})
        for url in item.document_urls:
            if url not in existing.document_urls:
                existing.document_urls.append(url)
        for doc in item.required_documents:
            if doc not in existing.required_documents:
                existing.required_documents.append(doc)
        # Fill missing fields only when existing is None
        for attr in (
            "department", "organization", "ministry", "category", "state", "city",
            "publishing_date", "bid_start_date", "bid_closing_date", "technical_open_date",
            "estimated_value", "emd_amount", "tender_fee", "turnover_req_lakh",
            "experience_req_years", "mse_exemption", "startup_exemption", "mse_preference",
            "quantity", "work_description", "eligibility_criteria",
        ):
            if getattr(existing, attr) is None and getattr(item, attr) is not None:
                setattr(existing, attr, getattr(item, attr))

    return list(by_key.values()), duplicates
