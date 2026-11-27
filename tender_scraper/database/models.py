"""SQLAlchemy ORM models for the Government Tender Scraper."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class TenderSource(Base):
    __tablename__ = "tender_sources"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)  # GEM, UP
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    base_url: Mapped[str] = mapped_column(String(500), nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    rate_limit_seconds: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    last_scraped_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class Tender(Base):
    __tablename__ = "tenders"
    __table_args__ = (UniqueConstraint("tender_id", "source_portal", name="uq_tender_source"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tender_id: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    source_portal: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # GEM | UP
    title: Mapped[str] = mapped_column(Text, nullable=False)
    department: Mapped[Optional[str]] = mapped_column(Text, nullable=True, index=True)
    organization: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ministry: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[Optional[str]] = mapped_column(String(200), nullable=True, index=True)
    state: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)
    city: Mapped[Optional[str]] = mapped_column(String(120), nullable=True, index=True)

    publishing_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    bid_start_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    bid_closing_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    technical_open_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    estimated_value: Mapped[Optional[float]] = mapped_column(Float, nullable=True, index=True)
    emd_amount: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    tender_fee: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    turnover_req_lakh: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    experience_req_years: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    mse_exemption: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    startup_exemption: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    mse_preference: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    quantity: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    work_description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    eligibility_criteria: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    required_documents: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    notice_url: Mapped[str] = mapped_column(Text, nullable=False)
    keywords_hit: Mapped[Optional[list]] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    raw_payload: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)

    collected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    documents: Mapped[list["TenderDocument"]] = relationship(back_populates="tender", cascade="all, delete-orphan")
    corrigenda: Mapped[list["TenderCorrigendum"]] = relationship(back_populates="tender", cascade="all, delete-orphan")


class TenderDocument(Base):
    __tablename__ = "tender_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tender_pk: Mapped[int] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), nullable=False, index=True)
    document_url: Mapped[str] = mapped_column(Text, nullable=False)
    document_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    content_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    extracted_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    downloaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    tender: Mapped["Tender"] = relationship(back_populates="documents")


class TenderCorrigendum(Base):
    __tablename__ = "tender_corrigenda"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tender_pk: Mapped[int] = mapped_column(ForeignKey("tenders.id", ondelete="CASCADE"), nullable=False, index=True)
    change_type: Mapped[str] = mapped_column(String(64), nullable=False)  # deadline_changed, doc_changed, fields_updated
    field_name: Mapped[str] = mapped_column(String(64), nullable=False)
    old_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    new_value: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    corrigendum_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    tender: Mapped["Tender"] = relationship(back_populates="corrigenda")


class ScrapeJob(Base):
    __tablename__ = "scrape_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_name: Mapped[str] = mapped_column(String(64), nullable=False)
    source_portal: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="running", nullable=False)  # running, completed, failed, blocked
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    tenders_found: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tenders_new: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tenders_updated: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    corrigenda_found: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    errors_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class ScrapeLog(Base):
    __tablename__ = "scrape_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[Optional[int]] = mapped_column(ForeignKey("scrape_jobs.id", ondelete="SET NULL"), nullable=True, index=True)
    source_portal: Mapped[str] = mapped_column(String(32), nullable=False)
    level: Mapped[str] = mapped_column(String(16), nullable=False)  # INFO, WARNING, ERROR
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)  # fetch_ok, request_failed, parse_error, pdf_failed, duplicate, deadline_changed, blocked
    tender_id: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
