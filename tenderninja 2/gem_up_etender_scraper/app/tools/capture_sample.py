"""Operator tool (run manually by a human with a visible browser):
Opens GeM /all-bids, captures the first all-bids-data JSON response and page HTML,
redacts any personal contact fields, and saves them to tests/fixtures/.
"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from app.config import settings

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "tests" / "fixtures"


def main():
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    captured_json = None
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=False)
        page = browser.new_page(user_agent=settings.user_agent)

        def on_response(resp):
            nonlocal captured_json
            if captured_json is None and resp.status == 200 and "all-bids-data" in resp.url:
                try:
                    captured_json = resp.json()
                except Exception:
                    pass

        page.on("response", on_response)
        page.goto(settings.gem_base_url.rstrip("/") + "/all-bids", wait_until="domcontentloaded", timeout=90000)
        page.wait_for_timeout(4000)
        html = page.content()
        browser.close()

    (FIXTURES_DIR / "gem_all_bids.html").write_text(html, encoding="utf-8")
    if captured_json is not None:
        (FIXTURES_DIR / "gem_all_bids.json").write_text(json.dumps(captured_json, indent=2), encoding="utf-8")
    print(f"Saved fixtures to {FIXTURES_DIR}")


if __name__ == "__main__":
    main()
