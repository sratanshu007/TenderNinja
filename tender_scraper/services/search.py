"""Reusable search and filtering queries for scraped tenders."""
from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from database.models import Tender


def search_tenders(
    db: Session,
    *,
    state: Optional[str] = None,
    city: Optional[str] = None,
    department: Optional[str] = None,
    category: Optional[str] = None,
    keywords: Optional[list[str]] = None,
    min_value: Optional[float] = None,
    max_value: Optional[float] = None,
    max_emd: Optional[float] = None,
    closing_after: Optional[datetime] = None,
    closing_before: Optional[datetime] = None,
    published_after: Optional[datetime] = None,
    source_portal: Optional[str] = None,
    limit: int = 100,
) -> list[Tender]:
    """Filters tenders across all required criteria."""
    q = db.query(Tender)
    conds = []

    if state:
        conds.append(Tender.state.ilike(f"%{state.strip()}%"))
    if city:
        conds.append(Tender.city.ilike(f"%{city.strip()}%"))
    if department:
        conds.append(
            or_(
                Tender.department.ilike(f"%{department.strip()}%"),
                Tender.organization.ilike(f"%{department.strip()}%"),
            )
        )
    if category:
        conds.append(Tender.category.ilike(f"%{category.strip()}%"))
    if source_portal:
        conds.append(Tender.source_portal == source_portal.strip().upper())
    if min_value is not None:
        conds.append(Tender.estimated_value >= min_value)
    if max_value is not None:
        conds.append(Tender.estimated_value <= max_value)
    if max_emd is not None:
        conds.append(Tender.emd_amount <= max_emd)
    if closing_after is not None:
        conds.append(Tender.bid_closing_date >= closing_after)
    if closing_before is not None:
        conds.append(Tender.bid_closing_date <= closing_before)
    if published_after is not None:
        conds.append(Tender.publishing_date >= published_after)
    if keywords:
        kw_conds = []
        for kw in keywords:
            k = kw.strip()
            if k:
                kw_conds.append(
                    or_(
                        Tender.title.ilike(f"%{k}%"),
                        Tender.work_description.ilike(f"%{k}%"),
                        Tender.department.ilike(f"%{k}%"),
                        Tender.organization.ilike(f"%{k}%"),
                    )
                )
        if kw_conds:
            conds.append(or_(*kw_conds))

    if conds:
        q = q.filter(and_(*conds))

    return q.order_by(Tender.bid_closing_date.asc().nullslast(), Tender.collected_at.desc()).limit(limit).all()
