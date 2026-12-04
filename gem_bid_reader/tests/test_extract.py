import pytest
from fastapi.testclient import TestClient

from bid_reader.extract import extract_conditions, money
from tests.make_samples import table_pdf, text_pdf


@pytest.fixture(scope="module")
def table_result(tmp_path_factory):
    p = tmp_path_factory.mktemp("s") / "t.pdf"
    table_pdf(str(p))
    return extract_conditions(p.read_bytes())


@pytest.fixture(scope="module")
def text_result(tmp_path_factory):
    p = tmp_path_factory.mktemp("s") / "x.pdf"
    text_pdf(str(p))
    return extract_conditions(p.read_bytes())


def test_table_layout(table_result):
    r = table_result
    assert r["bid_number"] == "GEM/2026/B/8330528"
    assert r["estimated_value"] == 4800000
    assert r["emd_required"] is True and r["emd_amount"] == 96000
    assert r["emd_advisory_bank"] == "State Bank of India"
    assert r["epbg_required"] is False
    assert r["turnover_required"] == 2500000
    assert r["experience_years"] == 3
    assert r["mse_exemption"] is True and r["startup_exemption"] is False
    assert r["mse_preference"] is True
    assert r["past_performance_percent"] == 30
    assert r["bid_offer_validity_days"] == 120
    assert r["bid_end"] == "15-12-2026 15:00:00"
    assert r["ministry"] == "Ministry of Defence"
    assert r["department"] == "Department of Military Affairs"
    assert r["total_quantity"] == 40
    assert r["type_of_bid"] == "Two Packet Bid"
    assert r["bid_to_ra"] is True


def test_text_layout(text_result):
    r = text_result
    assert r["bid_number"] == "GEM/2026/B/8281361"
    assert r["bid_offer_validity_days"] == 90
    assert r["turnover_required"] == 15000000
    assert r["experience_years"] == 2
    assert r["mse_exemption"] is False and r["startup_exemption"] is True
    assert r["estimated_value"] == 23500000
    assert r["emd_required"] is False and r["emd_amount"] is None
    assert r["epbg_required"] is True and r["epbg_percent"] == 3.0
    assert r["department"] == "Panchayats and Rural Housing Department Gujarat"
    assert r["past_performance_percent"] is None


def test_money():
    assert money("25 Lakh (s)") == 2500000
    assert money("INR 5,00,000") == 500000
    assert money("2 Crore") == 20000000


def test_not_pdf():
    with pytest.raises(ValueError):
        extract_conditions(b"<html>blocked</html>")


def test_api_upload_and_key(tmp_path, monkeypatch):
    import bid_reader.api as api
    p = tmp_path / "t.pdf"
    table_pdf(str(p))
    monkeypatch.setattr(api, "API_KEY", "secret")
    c = TestClient(api.app)
    assert c.post("/conditions", files={"file": ("t.pdf", p.read_bytes(), "application/pdf")}).status_code == 401
    r = c.post("/conditions", files={"file": ("t.pdf", p.read_bytes(), "application/pdf")},
               headers={"Authorization": "Bearer secret"})
    assert r.status_code == 200 and r.json()["emd_amount"] == 96000
    assert c.get("/conditions", params={"url": "https://evil.example.com/x.pdf"}, headers={"X-API-Key": "secret"}).status_code == 400


def test_enrich_scraper_db(tmp_path, monkeypatch):
    import json, sqlite3
    import bid_reader.cli as cli
    pdf = tmp_path / "t.pdf"
    table_pdf(str(pdf))
    db = tmp_path / "tenders.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE tenders (portal TEXT, tender_id TEXT, detail_url TEXT, status TEXT, closing_date TEXT)")
    con.executemany("INSERT INTO tenders VALUES (?,?,?,?,?)", [
        ("GEM", "GEM/2026/B/1", "https://bidplus.gem.gov.in/showbidDocument/1", "Active", "2026-12-10"),
        ("GEM", "GEM/2026/B/2", "https://bidplus.gem.gov.in/showbidDocument/2", "Active", "2026-12-11"),
        ("GEM", "GEM/2026/B/3", "https://bidplus.gem.gov.in/showbidDocument/3", "Closed", "2026-11-01"),
    ])
    con.commit(); con.close()

    def fake_download(url):
        if url.endswith("/2"):
            raise RuntimeError("GeM did not return a PDF")
        return pdf.read_bytes()
    monkeypatch.setattr(cli, "download_pdf", fake_download)
    cli.enrich_db(str(db), limit=10, only_open=True, refresh=False, delay=0)
    con = sqlite3.connect(db)
    rows = {r[0]: r for r in con.execute("SELECT tender_id, status, error, conditions_json FROM tender_conditions")}
    assert set(rows) == {"GEM/2026/B/1", "GEM/2026/B/2"}          # closed one skipped
    assert json.loads(rows["GEM/2026/B/1"][3])["emd_amount"] == 96000
    assert rows["GEM/2026/B/2"][1] == "failed"
    assert [c[1] for c in con.execute("PRAGMA table_info(tenders)")] == ["portal", "tender_id", "detail_url", "status", "closing_date"]


def test_cli_parse_json(tmp_path, capsys):
    import json
    from bid_reader.cli_parse import main
    p = tmp_path / "t.pdf"
    table_pdf(str(p))
    assert main(["--file", str(p)]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] and out["result"]["emd_amount"] == 96000 and len(out["content_hash"]) == 64
    bad = tmp_path / "x.pdf"
    bad.write_bytes(b"<html>")
    assert main(["--file", str(bad)]) == 2
    assert json.loads(capsys.readouterr().out)["ok"] is False


def test_split_documents():
    from bid_reader.extract import split_documents
    assert split_documents("Experience Criteria,Bidder Turnover,Certificate (Requested in ATC, if any),OEM Authorization") == [
        "Experience Criteria", "Bidder Turnover", "Certificate (Requested in ATC, if any)", "OEM Authorization"]
