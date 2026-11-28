"""Automated test suite for TenderNinja Government Tender Scraper."""
from __future__ import annotations

import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pytest
from reportlab.pdfgen import canvas
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from database.models import Base, Tender, TenderCorrigendum
from database.supabase_sync import SupabaseAppBridge
from extraction.pdf_parser import extract_text_from_pdf_bytes, parse_gem_pdf_text
from extraction.tender_parser import (
    ParsedTender,
    parse_gem_doc,
    parse_iso_date,
    parse_nic_date,
    parse_up_detail_html,
    parse_up_listing_html,
)
from scrapers.base_scraper import PortalAccessBlocked
from scrapers.gem_scraper import GemScraper
from scrapers.up_tender_scraper import UpTenderScraper
from services.change_detector import save_tenders_with_history
from services.deduplication import deduplicate_tenders
from services.search import search_tenders

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _make_sample_pdf_bytes() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.drawString(72, 760, "Bid Number: GEM/2026/B/6218840")
    c.drawString(72, 740, "Estimated Bid Value: 8,50,000")
    c.drawString(72, 720, "EMD Amount: 17,000")
    c.drawString(72, 700, "Minimum Average Annual Turnover of the bidder: 15 Lakh")
    c.drawString(72, 680, "Years of Past Experience Required for same/similar service: 3 Year (s)")
    c.drawString(72, 660, "MSE Exemption for Years of Experience and Turnover: Yes")
    c.drawString(72, 640, "Startup Exemption for Years of Experience and Turnover: Yes")
    c.drawString(72, 620, "MSE Purchase Preference: Yes")
    c.drawString(72, 600, "Document required from seller: GST Certificate, Udyam Registration, ITR")
    c.save()
    return buf.getvalue()


@pytest.fixture()
def db_session():
    eng = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=eng)
    Session = sessionmaker(bind=eng)
    with Session() as s:
        yield s


def test_date_parsing():
    dt = parse_nic_date("05-Dec-2026 05:00 PM")
    assert dt is not None
    # 17:00 IST = 11:30 UTC
    assert dt.year == 2026 and dt.month == 12 and dt.day == 5
    assert dt.hour == 11 and dt.minute == 30

    iso = parse_iso_date("2026-12-15T12:00:00Z")
    assert iso == datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
    assert parse_nic_date("invalid-date") is None
    assert parse_iso_date(None) is None


def test_up_listing_and_detail_extraction():
    listing_html = (FIXTURES / "up_listing.html").read_text(encoding="utf-8")
    tenders = parse_up_listing_html(listing_html)
    assert len(tenders) == 2
    assert tenders[0].tender_id == "2026_NPP_418275_1"
    assert tenders[0].source_portal == "UP"
    assert tenders[0].state == "Uttar Pradesh"

    detail_html = (FIXTURES / "up_detail.html").read_text(encoding="utf-8")
    enriched = parse_up_detail_html(detail_html, tenders[0])
    assert enriched.city == "Kanpur Nagar"
    assert enriched.estimated_value == 850000.0
    assert enriched.emd_amount == 17000.0
    assert enriched.tender_fee == 1180.0
    assert any(u.endswith("nit_418275.pdf") for u in enriched.document_urls)


def test_gem_listing_and_missing_fields():
    doc = {
        "b_id": "6218840",
        "b_bid_number": "GEM/2026/B/6218840",
        "b_category_name": "Steel Almirah",
        "ba_official_details_minName": "Ministry of Education",
        "final_start_date_sort": "2026-12-01T10:00:00Z",
        "final_end_date_sort": "2026-12-15T10:00:00Z",
    }
    parsed = parse_gem_doc(doc, keyword="almirah")
    assert parsed is not None
    assert parsed.tender_id == "GEM/2026/B/6218840"
    assert parsed.estimated_value is None  # Missing fields stay None
    assert parsed.emd_amount is None
    assert parsed.keywords_hit == ["almirah"]


def test_pdf_text_extraction_and_parsing():
    pdf_bytes = _make_sample_pdf_bytes()
    text, digest = extract_text_from_pdf_bytes(pdf_bytes)
    assert len(digest) == 64
    res = parse_gem_pdf_text(text, url="https://bidplus.gem.gov.in/showbidDocument/6218840", content_hash=digest)
    assert res.est_value == 850000.0
    assert res.emd == 17000.0
    assert res.turnover_req_lakh == 15.0
    assert res.experience_req_years == 3.0
    assert res.mse_exemption is True
    assert res.startup_exemption is True
    assert res.mse_preference is True
    assert "GST Certificate" in res.required_documents


def test_duplicate_detection_merges_keywords():
    t1 = ParsedTender(tender_id="GEM/1", source_portal="GEM", title="Almirah", notice_url="https://gem.gov.in/1", keywords_hit=["almirah"])
    t2 = ParsedTender(tender_id="GEM/1", source_portal="GEM", title="Almirah", notice_url="https://gem.gov.in/1", keywords_hit=["furniture"], estimated_value=500000.0)
    unique, dups = deduplicate_tenders([t1, t2])
    assert dups == 1
    assert len(unique) == 1
    assert unique[0].keywords_hit == ["almirah", "furniture"]
    assert unique[0].estimated_value == 500000.0


def test_db_insertion_corrigendum_and_search(db_session):
    t1 = ParsedTender(
        tender_id="GEM/2026/B/100",
        source_portal="GEM",
        title="Supply of Steel Almirah",
        department="Education Department",
        state="Uttar Pradesh",
        city="Kanpur",
        estimated_value=750000.0,
        emd_amount=15000.0,
        bid_closing_date=datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc),
        notice_url="https://bidplus.gem.gov.in/showbidDocument/100",
    )
    s1 = save_tenders_with_history(db_session, [t1])
    db_session.commit()
    assert s1.new_count == 1

    # Deadline changed -> corrigendum recorded
    t1_updated = ParsedTender(
        tender_id="GEM/2026/B/100",
        source_portal="GEM",
        title="Supply of Steel Almirah",
        bid_closing_date=datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc),
        notice_url="https://bidplus.gem.gov.in/showbidDocument/100",
        document_urls=["https://bidplus.gem.gov.in/corrigendum/100.pdf"],
    )
    s2 = save_tenders_with_history(db_session, [t1_updated])
    db_session.commit()
    assert s2.corrigenda_count == 1
    corrs = db_session.query(TenderCorrigendum).all()
    assert len(corrs) >= 1
    assert corrs[0].change_type == "deadline_changed"

    # Search filtering
    found = search_tenders(db_session, state="Uttar Pradesh", keywords=["almirah"], max_value=1000000.0)
    assert len(found) == 1
    assert found[0].tender_id == "GEM/2026/B/100"


def test_network_retry_and_access_gate_detection():
    attempts = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if request.url.path == "/all-bids":
            attempts["n"] += 1
            if attempts["n"] == 1:
                return httpx.Response(503, text="Temporary error")
            return httpx.Response(200, text=(FIXTURES / "gem_all_bids.html").read_text())
        if request.url.path == "/all-bids-data":
            return httpx.Response(
                200,
                json={
                    "response": {
                        "response": {
                            "docs": [
                                {"b_id": "1", "b_bid_number": "GEM/2026/B/1", "b_category_name": "Office Chair"}
                            ]
                        }
                    }
                },
            )
        return httpx.Response(404)

    scraper = GemScraper(rate_limit_seconds=0.0, transport=httpx.MockTransport(handler))
    res = scraper.scrape(keywords=["chair"], enrich_pdfs=False)
    scraper.close()
    assert attempts["n"] == 2
    assert len(res.tenders) == 1
    assert res.tenders[0].tender_id == "GEM/2026/B/1"

    # CAPTCHA / access restriction must stop cleanly without bypassing
    def blocked_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, text="<html><body>Please complete CAPTCHA to continue</body></html>")

    blocked_scraper = UpTenderScraper(rate_limit_seconds=0.0, transport=httpx.MockTransport(blocked_handler))
    blocked_res = blocked_scraper.scrape()
    blocked_scraper.close()
    assert blocked_res.blocked_reason is not None
    assert "captcha" in blocked_res.blocked_reason.lower()


def test_keyword_and_eligibility_matching():
    biz = {
        "id": "biz-1",
        "keywords": ["steel almirah", "office chair"],
        "exclude_words": ["cartridge"],
        "sources": ["GEM"],
        "max_value_lakh": 10,
        "turnover_lakh": 15,
        "experience_years": 2,
        "is_mse": True,
        "is_startup": False,
    }
    good_tender = {
        "id": "t-1",
        "source": "GEM",
        "title": "Supply of Steel Almirah for School",
        "department": "Education",
        "organisation": "BSA",
        "keywords_hit": ["steel almirah"],
        "est_value": 800000,
        "turnover_req_lakh": 20,
        "mse_exemption": True,
    }
    m = SupabaseAppBridge.evaluate_match(biz, good_tender)
    assert m is not None
    assert m["verdict"] == "eligible"
    assert m["score"] >= 80
    excluded_tender = {**good_tender, "title": "Steel Almirah and Toner Cartridge"}
    assert SupabaseAppBridge.evaluate_match(biz, excluded_tender) is None


def test_broken_hindi_detection_and_clean_summary():
    from extraction.pdf_parser import build_structured_summary, clean_pdf_text, has_broken_hindi_encoding, parse_gem_pdf_text

    broken = "\x01बड\x01बड ववरणववरण//Bid Details\nमं ालयमं ालय//Ministry/State Name Ministry Of Defence"
    assert has_broken_hindi_encoding(broken) is True
    cleaned = clean_pdf_text(broken)
    assert "बडबड" not in cleaned
    assert "Bid Details" in cleaned
    assert "Ministry Of Defence" in cleaned

    parsed = parse_gem_pdf_text("Estimated Bid Value: 500000\nEMD Amount: 10000\nMSE Exemption: Yes")
    summary = build_structured_summary(parsed, title="Steel Almirah")
    assert "Steel Almirah" in summary
    assert "500,000" in summary
    assert "10,000" in summary
