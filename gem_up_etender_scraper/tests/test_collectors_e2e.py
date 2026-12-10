"""End-to-end: real browser against the fake portal in tests/mock_portal.

Skipped automatically when no browser is available. Run with e.g.
    BROWSER_CHANNEL=chrome pytest tests/test_collectors_e2e.py
"""
import os
import shutil

import pytest

from app.config import settings
from app.normalization import map_fields
from tests.mock_portal.server import start


def _browser_available():
    if os.environ.get("BROWSER_CHANNEL") or shutil.which("google-chrome"):
        return True
    return os.path.isdir(os.path.expanduser("~/.cache/ms-playwright"))


pytestmark = pytest.mark.skipif(not _browser_available(), reason="no browser for e2e test")


@pytest.fixture()
def portal(tmp_path, monkeypatch):
    srv, url = start()
    monkeypatch.setattr(settings, "gem_base_url", url)
    monkeypatch.setattr(settings, "up_etender_base_url", url)
    monkeypatch.setattr(settings, "browser_profile_dir", str(tmp_path / "profile"))
    monkeypatch.setattr(settings, "debug_dump_dir", str(tmp_path / "debug"))
    monkeypatch.setattr(settings, "request_delay_min", 0)
    monkeypatch.setattr(settings, "request_delay_max", 0)
    if not settings.browser_channel and shutil.which("google-chrome"):
        monkeypatch.setattr(settings, "browser_channel", os.environ.get("BROWSER_CHANNEL", "chrome"))
    yield url
    srv.shutdown()


def test_gem_keyword_search_and_pagination(portal):
    from app.collectors.gem import GeMCollector
    col = GeMCollector(headless=True)
    recs = col.collect(keywords=["laptop"], max_pages=5)
    assert col.run_errors == []
    ids = sorted(r["tender_id"] for r in recs)
    # laptop lots are the odd ones: 1,3,5,7 -> 2 result pages
    assert ids == ["GEM/2026/B/700001", "GEM/2026/B/700003", "GEM/2026/B/700005", "GEM/2026/B/700007"]
    m = map_fields(next(r for r in recs if r["tender_id"].endswith("700003")), "GEM")
    assert m["title"].startswith("Laptop")
    assert m["ministry"] == "Ministry of Railways"
    assert m["quantity"] == 4
    assert m["closing_date"].day == 25 and m["closing_date"].month == 12
    assert m["detail_url"].endswith("/showbidDocument/9003")


def test_gem_no_keyword_reads_all_pages(portal):
    from app.collectors.gem import GeMCollector
    recs = GeMCollector(headless=True).collect(keywords=None, max_pages=10)
    assert len(recs) == 8


def test_up_list_pagination_and_keyword_filter(portal):
    from app.collectors.uptender import UPTenderCollector
    col = UPTenderCollector(headless=True)
    everything = col.collect(keywords=None, max_pages=10)
    assert len(everything) == 7
    roads = UPTenderCollector(headless=True).collect(keywords=["road"], max_pages=10)
    assert sorted(r["tender_id"] for r in roads) == [f"2026_UPPWD_{880000 + i}_1" for i in (0, 2, 4, 6)]
    m = map_fields(roads[0], "UP_ETENDER")
    assert m["title"].startswith("Construction of CC road")
    assert m["department"].startswith("Public Works Department")
    assert m["closing_date"].day == 20 and m["closing_date"].month == 12
    assert "DirectLink" in m["detail_url"]


def test_gem_direct_api_path_does_not_need_the_page_ui(portal, monkeypatch):
    """The default path calls /all-bids-data itself: no card parsing, no Next button."""
    from app.collectors.gem import GeMCollector

    def no_dom(self, page):
        raise AssertionError("DOM path must not run when the direct API call works")

    monkeypatch.setattr(GeMCollector, "_dom_records", no_dom)
    pages = []
    col = GeMCollector(headless=True)
    recs = col.collect(keywords=["laptop"], max_pages=5, on_page=pages.append)
    assert sorted(r["tender_id"] for r in recs) == [f"GEM/2026/B/{700000 + i}" for i in (1, 3, 5, 7)]
    assert pages == [1, 2]  # 4 laptop lots, 3 per page
    assert all(r["_source"] == "json" for r in recs)
    assert col.run_errors == []


def test_gem_direct_api_respects_max_pages(portal):
    from app.collectors.gem import GeMCollector
    recs = GeMCollector(headless=True).collect(keywords=None, max_pages=2)
    assert len(recs) == 6  # 2 pages x 3


def test_gem_falls_back_to_page_when_api_call_fails(portal, monkeypatch):
    from app.collectors.gem import GeMCollector

    def broken(self, *a, **k):
        raise RuntimeError("api down")

    monkeypatch.setattr(GeMCollector, "_api_search", broken)
    recs = GeMCollector(headless=True).collect(keywords=["laptop"], max_pages=5)
    assert len(recs) == 4


def test_gem_all_keywords_failing_is_reported_as_failure(portal, monkeypatch):
    from app.collectors.gem import GeMCollector
    monkeypatch.setattr(settings, "gem_use_api", False)
    monkeypatch.setattr(settings, "search_max_retries", 0)
    monkeypatch.setattr(settings, "retry_base_seconds", 0)
    monkeypatch.setattr(GeMCollector, "_dom_records", lambda self, page: [])
    import app.collectors.gem as gem
    monkeypatch.setattr(gem, "SEARCH_INPUT_SELECTORS", "#searchBid")
    # make the search itself fail: no all-bids-data answer for a keyword the fake search cannot answer in time
    real_retry = gem.retry

    def retry_fail_search(op, label="operation", max_retries=None):
        if label.startswith("GeM search"):
            raise RuntimeError("search timed out")
        return real_retry(op, label, max_retries)

    monkeypatch.setattr(gem, "retry", retry_fail_search)
    col = GeMCollector(headless=True)
    with pytest.raises(RuntimeError, match="Keyword search failed for 'laptop': search timed out"):
        col.collect(keywords=["laptop"], max_pages=1)


def test_gem_run_stops_at_its_time_budget_and_keeps_partial_data(portal):
    """The daily scrape must not run past its window: with a zero budget nothing is fetched and it says so."""
    from app.collectors.gem import GeMCollector
    col = GeMCollector(headless=True)
    recs = col.collect(keywords=["laptop", "desktop"], max_pages=5, max_seconds=0)
    assert recs == []
    assert col.timed_out is True
    assert any("Time budget reached" in e for e in col.run_errors)


def test_gem_time_budget_cuts_pagination_midway(portal, monkeypatch):
    import app.collectors.gem as gem
    from app.collectors.gem import GeMCollector
    clock = {"t": 1000.0}
    monkeypatch.setattr(gem.time, "monotonic", lambda: clock["t"])
    col = GeMCollector(headless=True)
    seen = []

    def tick(n):  # every page "takes" 40 s of a 60 s budget
        seen.append(n)
        clock["t"] += 40

    recs = col.collect(keywords=None, max_pages=10, max_seconds=60, on_page=tick)
    assert seen == [1, 2]  # page 3 never starts
    assert len(recs) == 6 and col.timed_out is True
