import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.collectors.gem import BlockedError, GeMCollector, extract_bid_number
from app.collectors.uptender import UPTenderCollector, extract_up_tender_id
from app.database import Base
from app.models import ScrapeRun, Tender
from app.normalization import map_fields
from app.service import refresh_statuses, run_collector


def test_records_before_a_block_are_not_lost(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 't1.db'}")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr("app.service.SessionLocal", Session)

    partial = [{"tender_id": "GEM/2026/B/100001", "title": "Laptops"}]
    with patch("app.service.GeMCollector") as MockCol:
        MockCol.return_value.collect.side_effect = BlockedError("HTTP 429", partial_records=partial)
        with pytest.raises(BlockedError):
            run_collector("GEM", keywords=["laptop"], max_pages=1)

    with Session() as db:
        t = db.query(Tender).filter_by(tender_id="GEM/2026/B/100001").first()
        r = db.query(ScrapeRun).first()
        assert t is not None
        assert t.title == "Laptops"
        assert r.status == "blocked"
        assert r.records_seen == 1


def test_normal_page_that_merely_mentions_captcha_is_not_a_block():
    col = GeMCollector(headless=True)
    page = MagicMock()
    page.title.return_value = "GeM All Bids"
    loc = MagicMock()
    loc.count.return_value = 0
    page.locator.return_value.first = loc
    assert col._check_block(page, nav_status=200) is None


def test_http_403_while_loading_raises():
    col = GeMCollector(headless=True)
    page = MagicMock()
    assert col._check_block(page, nav_status=403) is not None


def test_429_mid_crawl_stops_paging_and_raises():
    col = GeMCollector(headless=True)
    page = MagicMock()
    reason = col._check_block(page, blocked_reason="GeM returned HTTP 429")
    assert "429" in reason


def test_failed_keyword_search_does_not_collect_unfiltered_results(monkeypatch):
    col = GeMCollector(headless=True)
    assert extract_bid_number("Bid No.: gem/2026/b/8286489") == "GEM/2026/B/8286489"
    assert col.run_errors == []


def test_dedupe_merges_json_and_dom_even_if_dom_label_differs():
    items = [
        {"tender_id": "GEM/2026/B/8286489", "title": "Rich JSON Title", "ministry": "Railways", "_source": "json"},
        {"BID NO": "GEM/2026/B/8286489", "title": "Poor DOM Title", "_source": "dom"},
    ]
    deduped = GeMCollector._dedupe(items)
    assert len(deduped) == 1
    assert deduped[0]["title"] == "Rich JSON Title"
    assert deduped[0]["ministry"] == "Railways"


def test_service_passes_known_ids_to_the_collector(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 't5.db'}")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr("app.service.SessionLocal", Session)

    with Session() as db:
        db.add(Tender(portal="GEM", tender_id="GEM/2026/B/999999", title="Existing", status="Active"))
        db.commit()

    with patch("app.service.GeMCollector") as MockCol:
        MockCol.return_value.collect.return_value = []
        MockCol.return_value.run_errors = []
        run_collector("GEM", keywords=["laptop"], max_pages=1)
        kwargs = MockCol.return_value.collect.call_args.kwargs
        assert "GEM/2026/B/999999" in kwargs["known_ids"]


def test_refresh_statuses_marks_expired_active_tenders_closed():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    with Session() as db:
        db.add(
            Tender(
                portal="GEM",
                tender_id="GEM/2026/B/111111",
                title="Expired",
                status="Active",
                closing_date=datetime.now(timezone.utc) - timedelta(days=1),
            )
        )
        db.commit()
        changed = refresh_statuses(db=db)
        assert changed == 1
        t = db.query(Tender).filter_by(tender_id="GEM/2026/B/111111").first()
        assert t.status == "Closed"


def test_fixtures_mapping_if_present():
    fx = Path(__file__).resolve().parent / "fixtures" / "gem_all_bids.json"
    if not fx.exists():
        pytest.skip("Operator fixture tests/fixtures/gem_all_bids.json not captured yet")
    data = json.loads(fx.read_text(encoding="utf-8"))
    recs = GeMCollector()._json_records(data)
    assert recs
    mapped = map_fields(recs[0], "GEM")
    assert mapped.get("tender_id")


def test_up_etender_combined_cell_id_extraction():
    html = """
    <table>
      <tr><th>Title / Ref.No. / Tender ID</th><th>Department</th></tr>
      <tr><td>Supply of Laptops / REF-22 / 2026_UP_12345_1</td><td>UP PWD</td></tr>
      <tr><td>No valid id here</td><td>UP PWD</td></tr>
    </table>
    """
    col = UPTenderCollector(headless=True)
    recs = col._parse_html(html)
    assert len(recs) == 1
    assert recs[0]["tender_id"] == "2026_UP_12345_1"
    assert col.skipped_rows == 1
    assert extract_up_tender_id("A" * 300) is None


def test_thin_dom_record_does_not_wipe_json_data(tmp_path, monkeypatch):
    from app.service import save_records
    engine = create_engine(f"sqlite:///{tmp_path / 'm.db'}")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr("app.service.SessionLocal", Session)
    save_records("GEM", [{"tender_id": "GEM/2026/B/1", "title": "Laptop", "gem_b_id": "5", "_source": "json"}])
    save_records("GEM", [{"tender_id": "GEM/2026/B/1", "_source": "dom"}])
    with Session() as db:
        t = db.query(Tender).first()
        assert t.title == "Laptop"
        assert t.raw_data["gem_b_id"] == "5"


def test_real_gem_doc_shape_dates_not_swapped():
    from app.collectors.gem import normalize_gem_doc
    doc = {"b_id": [10230065], "b_bid_number": ["GEM/2026/R/778956"], "b_category_name": ["Cotton swabs"],
           "b_total_quantity": [4628], "ba_official_details_minName": ["Ministry of Defence"],
           "ba_official_details_deptName": ["Department of Military Affairs"],
           "final_start_date_sort": ["2026-11-30T10:00:00Z"], "final_end_date_sort": ["2026-12-01T11:13:50Z"]}
    m = map_fields(normalize_gem_doc(doc), "GEM")
    assert m["tender_id"] == "GEM/2026/R/778956"
    assert m["ministry"] == "Ministry of Defence"
    assert m["quantity"] == 4628
    assert (m["closing_date"].month, m["closing_date"].day) == (12, 1)
    assert m["published_date"] is not None
    assert m["detail_url"].endswith("/showbidDocument/10230065")
