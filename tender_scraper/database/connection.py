"""Database engine, session factory, and schema initialization."""
from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from config.settings import settings
from database.models import Base, TenderSource

DEFAULT_SOURCES = [
    {
        "code": "GEM",
        "name": "GeM (Government e-Marketplace)",
        "base_url": "https://bidplus.gem.gov.in/all-bids",
        "enabled": True,
        "rate_limit_seconds": 1.0,
    },
    {
        "code": "UP",
        "name": "Uttar Pradesh e-Tender Portal (NIC GePNIC)",
        "base_url": "https://etender.up.nic.in/nicgep/app",
        "enabled": False,
        "rate_limit_seconds": 1.5,
    },
]


def make_engine(database_url: str | None = None):
    url = database_url or settings.database_url
    kwargs = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    return create_engine(url, **kwargs)


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db(target_engine=None) -> None:
    eng = target_engine or engine
    Base.metadata.create_all(bind=eng)
    with sessionmaker(bind=eng)() as db:
        for src in DEFAULT_SOURCES:
            if not db.query(TenderSource).filter_by(code=src["code"]).first():
                db.add(TenderSource(**src))
        db.commit()


@contextmanager
def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
