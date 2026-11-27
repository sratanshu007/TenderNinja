"""Change detection, corrigendum history, and DB persistence."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from database.models import ScrapeLog, Tender, TenderCorrigendum, TenderDocument
from extraction.tender_parser import ParsedTender


@dataclass
class PersistSummary:
    new_count: int = 0
    updated_count: int = 0
    corrigenda_count: int = 0
    saved_tenders: list[Tender] = field(default_factory=list)
    all_tenders: list[Tender] = field(default_factory=list)


def _norm_dt(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def save_tenders_with_history(
    db: Session,
    items: list[ParsedTender],
    job_id: int | None = None,
) -> PersistSummary:
    """Inserts new tenders or updates existing ones while recording corrigendum history."""
    summary = PersistSummary()

    for item in items:
        existing = (
            db.query(Tender)
            .filter_by(tender_id=item.tender_id, source_portal=item.source_portal)
            .first()
        )
        if existing is None:
            t = Tender(
                tender_id=item.tender_id,
                source_portal=item.source_portal,
                title=item.title,
                department=item.department,
                organization=item.organization,
                ministry=item.ministry,
                category=item.category,
                state=item.state,
                city=item.city,
                publishing_date=_norm_dt(item.publishing_date),
                bid_start_date=_norm_dt(item.bid_start_date),
                bid_closing_date=_norm_dt(item.bid_closing_date),
                technical_open_date=_norm_dt(item.technical_open_date),
                estimated_value=item.estimated_value,
                emd_amount=item.emd_amount,
                tender_fee=item.tender_fee,
                turnover_req_lakh=item.turnover_req_lakh,
                experience_req_years=item.experience_req_years,
                mse_exemption=item.mse_exemption,
                startup_exemption=item.startup_exemption,
                mse_preference=item.mse_preference,
                quantity=item.quantity,
                work_description=item.work_description,
                eligibility_criteria=item.eligibility_criteria,
                required_documents=item.required_documents or None,
                notice_url=item.notice_url,
                keywords_hit=item.keywords_hit or None,
                raw_payload=item.raw_payload or None,
            )
            for url in item.document_urls:
                t.documents.append(TenderDocument(document_url=url))
            db.add(t)
            db.flush()
            summary.new_count += 1
            summary.saved_tenders.append(t)
            summary.all_tenders.append(t)
            continue

        changed = False
        # 1. Closing date change -> corrigendum history
        old_close = _norm_dt(existing.bid_closing_date)
        new_close = _norm_dt(item.bid_closing_date)
        if old_close and new_close and int(old_close.timestamp()) != int(new_close.timestamp()):
            db.add(
                TenderCorrigendum(
                    tender_pk=existing.id,
                    change_type="deadline_changed",
                    field_name="bid_closing_date",
                    old_value=old_close.isoformat(),
                    new_value=new_close.isoformat(),
                    corrigendum_url=item.notice_url,
                )
            )
            db.add(
                ScrapeLog(
                    job_id=job_id,
                    source_portal=item.source_portal,
                    level="INFO",
                    event_type="deadline_changed",
                    tender_id=item.tender_id,
                    message=f"Closing date changed: {old_close.isoformat()} -> {new_close.isoformat()}",
                )
            )
            existing.bid_closing_date = new_close
            summary.corrigenda_count += 1
            changed = True

        # 2. Document URL change detection
        known_urls = {d.document_url for d in existing.documents}
        for url in item.document_urls:
            if url not in known_urls:
                existing.documents.append(TenderDocument(document_url=url))
                db.add(
                    TenderCorrigendum(
                        tender_pk=existing.id,
                        change_type="doc_changed",
                        field_name="document_urls",
                        old_value=None,
                        new_value=url,
                        corrigendum_url=url,
                    )
                )
                changed = True

        # 3. Merge keywords & update missing/updated fields
        merged_kws = sorted({*(existing.keywords_hit or []), *(item.keywords_hit or [])})
        if merged_kws != (existing.keywords_hit or []):
            existing.keywords_hit = merged_kws
            changed = True

        for attr in (
            "department", "organization", "ministry", "category", "state", "city",
            "estimated_value", "emd_amount", "tender_fee", "turnover_req_lakh",
            "experience_req_years", "mse_exemption", "startup_exemption", "mse_preference",
            "quantity", "work_description", "eligibility_criteria",
        ):
            new_val = getattr(item, attr)
            if new_val is not None and getattr(existing, attr) != new_val:
                setattr(existing, attr, new_val)
                changed = True

        summary.all_tenders.append(existing)
        if changed:
            summary.updated_count += 1
            summary.saved_tenders.append(existing)

    return summary
