"""Configuration loader for TenderNinja scraper."""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    database_url: str = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'tender_scraper.db'}")
    supabase_url: str = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    supabase_service_key: str = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    user_agent: str = os.getenv(
        "USER_AGENT",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    )
    request_timeout: float = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "30"))
    max_retries: int = int(os.getenv("MAX_RETRIES", "3"))
    retry_backoff: float = float(os.getenv("RETRY_BACKOFF_SECONDS", "1.5"))
    rate_limit_seconds: float = float(os.getenv("RATE_LIMIT_SECONDS", "1.0"))
    max_pdf_bytes: int = int(os.getenv("MAX_PDF_MB", "15")) * 1024 * 1024
    # GeM & UP settings
    gem_enabled: bool = os.getenv("GEM_ENABLED", "true").lower() == "true"
    up_enabled: bool = os.getenv("UP_ENABLED", "false").lower() == "true"
    gem_keywords: tuple[str, ...] = tuple(
        k.strip()
        for k in os.getenv("GEM_DEFAULT_KEYWORDS", "steel almirah,office chair,library rack,furniture").split(",")
        if k.strip()
    )
    gem_pages_per_keyword: int = int(os.getenv("GEM_PAGES_PER_KEYWORD", "2"))
    discovery_interval_minutes: int = int(os.getenv("DISCOVERY_INTERVAL_MINUTES", "30"))
    corrigendum_interval_minutes: int = int(os.getenv("CORRIGENDUM_INTERVAL_MINUTES", "120"))
    full_refresh_hour_ist: int = int(os.getenv("FULL_REFRESH_HOUR_IST", "6"))
    full_refresh_minute_ist: int = int(os.getenv("FULL_REFRESH_MINUTE_IST", "30"))
    log_level: str = os.getenv("LOG_LEVEL", "INFO")
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip()
    gemini_pdf_model: str = os.getenv("GEMINI_PDF_MODEL", "gemini-3.8-flash").strip()


def setup_logging(level: str = "INFO") -> Path:
    log_dir = BASE_DIR / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    log_file = log_dir / "scraper.log"
    fmt = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format=fmt,
        handlers=[
            logging.StreamHandler(),
            logging.FileHandler(log_file, encoding="utf-8"),
        ],
        force=True,
    )
    return log_file


settings = Settings()
