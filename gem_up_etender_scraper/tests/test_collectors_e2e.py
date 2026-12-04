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
