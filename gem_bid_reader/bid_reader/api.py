"""Small HTTP service your app can call to get a tender's conditions.

    uvicorn bid_reader.api:app --host 127.0.0.1 --port 8100

GET  /conditions?url=https://bidplus.gem.gov.in/showbidDocument/10230065
POST /conditions   (form field "file" = the PDF)

If READER_API_KEY is set, send it as header  X-API-Key: <key>
(or  Authorization: Bearer <key>, so an app that already sends a bearer token works too).
"""
from __future__ import annotations

import os
import secrets
import time

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from bid_reader.extract import extract_conditions
from bid_reader.fetch import download_pdf

API_KEY = os.getenv("READER_API_KEY", "")
CACHE_SECONDS = int(os.getenv("READER_CACHE_SECONDS", "86400"))
MAX_PDF_BYTES = int(os.getenv("READER_MAX_PDF_MB", "25")) * 1024 * 1024
_cache: dict[str, tuple[float, dict]] = {}

app = FastAPI(title="GeM Bid Document Reader")
origins = [o.strip() for o in os.getenv("READER_CORS_ORIGINS", "").split(",") if o.strip()]
if origins:
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["*"])


def auth(x_api_key: str | None = Header(default=None), authorization: str | None = Header(default=None)):
    if not API_KEY:
        return
    token = x_api_key or ""
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not secrets.compare_digest(token, API_KEY):
        raise HTTPException(401, "Invalid or missing API key")


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/pdf", dependencies=[Depends(auth)])
def raw_pdf_from_url(url: str = Query(..., description="GeM bid document link")):
    try:
        data = download_pdf(url)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        raise HTTPException(502, f"Could not download the bid document: {exc}")
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "PDF too large")
    return Response(content=data, media_type="application/pdf")


@app.get("/conditions", dependencies=[Depends(auth)])
def conditions_from_url(url: str = Query(..., description="GeM bid document link")):
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < CACHE_SECONDS:
        return hit[1]
    try:
        data = download_pdf(url)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except Exception as exc:
        raise HTTPException(502, f"Could not download the bid document: {exc}")
    result = _parse(data)
    result["source_url"] = url
    _cache[url] = (time.time(), result)
    return result


@app.post("/conditions", dependencies=[Depends(auth)])
async def conditions_from_file(file: UploadFile = File(...)):
    data = await file.read(MAX_PDF_BYTES + 1)
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(413, "PDF too large")
    return _parse(data)


def _parse(data: bytes) -> dict:
    try:
        return extract_conditions(data)
    except ValueError as exc:
        raise HTTPException(422, str(exc))
