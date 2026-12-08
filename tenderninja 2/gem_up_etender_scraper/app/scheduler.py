import logging
from datetime import datetime, timedelta, timezone
from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import select
from app.config import settings
from app.database import SessionLocal
from app.models import ScrapeRun
from app.service import refresh_statuses, run_collector

log = logging.getLogger(__name__)
scheduler = BackgroundScheduler(timezone=settings.timezone)


def is_in_block_cooldown(portal: str) -> bool:
    cooldown_hours = max(0, int(settings.block_cooldown_hours))
    if cooldown_hours <= 0:
        return False
    with SessionLocal() as db:
        last = db.scalar(
            select(ScrapeRun)
            .where(ScrapeRun.portal == portal)
            .order_by(ScrapeRun.started_at.desc())
            .limit(1)
        )
        if not last or last.status != "blocked" or not last.started_at:
            return False
        started = last.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        return started >= datetime.now(timezone.utc) - timedelta(hours=cooldown_hours)


def scheduled_run(portal, raw_keywords):
    if is_in_block_cooldown(portal):
        log.warning("Skipping scheduled %s scrape: within %sh block cooldown", portal, settings.block_cooldown_hours)
        return
    keywords = [x.strip() for x in raw_keywords.split(",") if x.strip()] or None
    try:
        log.info("Scheduled %s scrape: %s", portal, run_collector(portal, keywords=keywords, max_pages=50))
    except Exception:
        log.exception("Scheduled %s scrape failed", portal)


def start_scheduler():
    if not settings.schedule_enabled or scheduler.running:
        return
    # UP eTender requires human CAPTCHA solving; keep manual-only and schedule only GeM.
    scheduler.add_job(
        scheduled_run,
        "cron",
        hour=settings.schedule_hour,
        minute=settings.schedule_minute % 60,
        args=["GEM", settings.gem_keywords],
        id="gem-daily",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        refresh_statuses,
        "cron",
        hour=0,
        minute=5,
        id="refresh-statuses-daily",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.start()


def stop_scheduler():
    if scheduler.running:
        scheduler.shutdown(wait=False)
