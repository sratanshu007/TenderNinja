import logging
import os
import secrets
import threading
from contextlib import asynccontextmanager
import requests
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import SessionLocal, get_db, init_db
from app.exports import export_csv, export_json
from app.models import ScrapeRun, Tender
from app.scheduler import start_scheduler, stop_scheduler
from app.service import run_collector

log = logging.getLogger(__name__)

_PORTAL_LOCKS: dict[str, threading.Lock] = {
    "GEM": threading.Lock(),
    "UP_ETENDER": threading.Lock(),
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    if not settings.api_key:
        log.warning("API_KEY is empty! /scrape/* and /export.* are restricted to localhost only.")
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)

cors_origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
if cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )


def auth(x_api_key: str | None = Header(default=None)):
    if not settings.api_key:
        return
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.api_key):
        raise HTTPException(401, "Invalid API key")


def require_write_auth(x_api_key: str | None = Header(default=None)):
    if not settings.api_key:
        if settings.bind_host not in ("127.0.0.1", "localhost", "::1"):
            raise HTTPException(403, "API_KEY is required when not bound to localhost")
        log.warning("Allowing unauthenticated local request because API_KEY is empty on %s", settings.bind_host)
        return
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.api_key):
        raise HTTPException(401, "Invalid API key")


def _run_background_scrape(portal: str, terms, max_pages: int, headless: bool | None, run_id: int, max_seconds: int | None = None):
    lock = _PORTAL_LOCKS[portal]
    try:
        run_collector(portal, terms, max_pages, headless, run_id=run_id, max_seconds=max_seconds)
    except Exception as exc:
        log.error("Background scrape %s (run_id=%s) ended with error: %s", portal, run_id, exc)
    finally:
        lock.release()


@app.get("/health")
def health(db: Session = Depends(get_db)):
    return {"status": "ok", "database": "connected", "tenders": db.scalar(select(func.count(Tender.id))) or 0}


@app.post("/scrape/{portal}", dependencies=[Depends(require_write_auth)])
def scrape(
    portal: str,
    background_tasks: BackgroundTasks,
    keywords: str | None = None,
    max_pages: int = 10,
    headless: bool | None = None,
    max_minutes: int | None = None,
):
    portal = portal.upper()
    if portal not in ("GEM", "UP_ETENDER"):
        raise HTTPException(400, "portal must be GEM or UP_ETENDER")
    lock = _PORTAL_LOCKS[portal]
    if not lock.acquire(blocking=False):
        raise HTTPException(409, f"A scrape for {portal} is already running")

    terms = [x.strip() for x in keywords.split(",") if x.strip()] if keywords else None
    clamped_pages = max(1, min(max_pages, 100))
    try:
        with SessionLocal() as db:
            run = ScrapeRun(portal=portal, status="running")
            db.add(run)
            db.commit()
            db.refresh(run)
            run_id = run.id
        max_seconds = max(1, min(max_minutes, 120)) * 60 if max_minutes else None
        background_tasks.add_task(_run_background_scrape, portal, terms, clamped_pages, headless, run_id, max_seconds)
        return {"run_id": run_id, "portal": portal, "status": "running"}
    except Exception:
        lock.release()
        raise


@app.get("/tenders", dependencies=[Depends(auth)])
def list_tenders(
    portal: str | None = None,
    status: str | None = None,
    keyword: str | None = None,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
):
    stmt = select(Tender)
    if portal:
        stmt = stmt.where(Tender.portal == portal.upper())
    if status:
        stmt = stmt.where(Tender.status == status)
    if keyword:
        stmt = stmt.where(
            Tender.title.ilike(f"%{keyword}%")
            | Tender.description.ilike(f"%{keyword}%")
            | Tender.tender_id.ilike(f"%{keyword}%")
        )
    stmt = (
        stmt.order_by(Tender.scraped_at.desc().nullslast(), Tender.closing_date.asc().nullslast())
        .offset(offset)
        .limit(min(max(limit, 1), 500))
    )
    return [{c.name: getattr(t, c.name) for c in Tender.__table__.columns} for t in db.scalars(stmt).all()]


@app.get("/tenders/{portal}/{tender_id}", dependencies=[Depends(auth)])
def get_tender(portal: str, tender_id: str, db: Session = Depends(get_db)):
    item = db.scalar(select(Tender).where(Tender.portal == portal.upper(), Tender.tender_id == tender_id))
    if not item:
        raise HTTPException(404, "Tender not found")
    return {c.name: getattr(item, c.name) for c in Tender.__table__.columns}


@app.get("/runs", dependencies=[Depends(auth)])
def runs(limit: int = 50, db: Session = Depends(get_db)):
    items = db.scalars(select(ScrapeRun).order_by(ScrapeRun.started_at.desc()).limit(min(max(limit, 1), 200))).all()
    return [{c.name: getattr(x, c.name) for c in ScrapeRun.__table__.columns} for x in items]


@app.get("/runs/{run_id}", dependencies=[Depends(auth)])
def get_run(run_id: int, db: Session = Depends(get_db)):
    item = db.get(ScrapeRun, run_id)
    if not item:
        raise HTTPException(404, "Scrape run not found")
    return {c.name: getattr(item, c.name) for c in ScrapeRun.__table__.columns}


@app.get("/export.csv", dependencies=[Depends(require_write_auth)])
def csv_export(portal: str | None = None, db: Session = Depends(get_db)):
    return Response(
        export_csv(db, portal.upper() if portal else None),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=tenders.csv"},
    )


@app.get("/export.json", dependencies=[Depends(require_write_auth)])
def json_export(portal: str | None = None, db: Session = Depends(get_db)):
    return Response(
        export_json(db, portal.upper() if portal else None),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=tenders.json"},
    )


_GEM_PDF_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


@app.get("/gem-pdf/{bid_id}", dependencies=[Depends(auth)])
def fetch_gem_pdf(bid_id: str):
    if not bid_id.isdigit():
        raise HTTPException(400, "bid_id must be numeric")
    base = settings.gem_base_url.rstrip("/")
    target = f"{base}/showbidDocument/{bid_id}"
    s = requests.Session()
    proxy = (os.getenv("GEM_PROXY_URL") or os.getenv("HTTPS_PROXY") or os.getenv("HTTP_PROXY") or "").strip()
    if proxy:
        s.proxies.update({"http": proxy, "https": proxy})
    s.headers.update({"User-Agent": _GEM_PDF_UA, "Accept": "application/pdf,*/*"})
    try:
        s.get(f"{base}/all-bids", timeout=10)
        r = s.get(target, timeout=12, allow_redirects=True)
    except requests.RequestException as exc:
        raise HTTPException(502, f"GeM request failed: {exc}")
    if r.status_code != 200:
        raise HTTPException(502, f"GeM returned HTTP {r.status_code}")
    if len(r.content) == 0:
        raise HTTPException(422, f"Empty PDF response (0 bytes) from {target}")
    if not r.content.lstrip().startswith(b"%PDF"):
        raise HTTPException(422, f"Invalid PDF document from {target}")
    return Response(content=r.content, media_type="application/pdf")
