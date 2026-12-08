"""Machine interface used by the TenderNinja backend.

    python -m bid_reader.cli_parse --file /tmp/bid.pdf
    python -m bid_reader.cli_parse --url https://bidplus.gem.gov.in/showbidDocument/123 [--fallback-url ...]

Always prints one JSON object on stdout: {"ok": true, "result": {...}, "source_url": ...}
or {"ok": false, "error": "..."} (exit code 2).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

from bid_reader.extract import extract_conditions
from bid_reader.fetch import download_pdf


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--file")
    p.add_argument("--url")
    p.add_argument("--fallback-url", default="")
    p.add_argument("--save-to", default="", help="write the downloaded PDF here (so the caller can cache it)")
    a = p.parse_args(argv)
    try:
        source_url = None
        if a.file:
            data = Path(a.file).read_bytes()
        elif a.url:
            data, source_url = None, a.url
            errors = []
            for u in [x for x in (a.url, a.fallback_url) if x]:
                try:
                    data, source_url = download_pdf(u), u
                    break
                except Exception as exc:  # try the parent bid next
                    errors.append(f"{u}: {exc}")
            if data is None:
                raise RuntimeError("; ".join(errors))
        else:
            raise ValueError("give --file or --url")
        if a.save_to and a.url:
            Path(a.save_to).write_bytes(data)
        result = extract_conditions(data)
        out = {"ok": True, "result": result, "source_url": source_url,
               "content_hash": hashlib.sha256(data).hexdigest()}
        print(json.dumps(out, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:500]}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    sys.exit(main())
